function clean(values: ArrayLike<number>): number[] { return Array.from(values).filter(Number.isFinite); }
function mean(values: number[]): number { return values.reduce((sum, value) => sum + value, 0) / values.length; }
function variance(values: number[], avg: number): number { return values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1); }

function logGamma(z: number): number {
  const c = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  let x = 0.9999999999998099; const shifted = z - 1;
  c.forEach((value, index) => { x += value / (shifted + index + 1); });
  const t = shifted + c.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}
function betaFraction(a: number, b: number, x: number): number {
  const max = 200; const eps = 3e-14; const tiny = 1e-300;
  const qab = a + b; const qap = a + 1; const qam = a - 1;
  let c = 1; let d = 1 - qab * x / qap; if (Math.abs(d) < tiny) d = tiny; d = 1 / d; let h = d;
  for (let m = 1; m <= max; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d;
    const delta = d * c; h *= delta; if (Math.abs(delta - 1) < eps) break;
  }
  return h;
}
function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2) ? front * betaFraction(a, b, x) / a : 1 - front * betaFraction(b, a, 1 - x) / b;
}

export interface WelchTResult { t: number; degreesFreedom: number; pTwoSided: number; n1: number; n2: number; mean1: number; mean2: number; }
export function welchTTest(firstRaw: ArrayLike<number>, secondRaw: ArrayLike<number>): WelchTResult {
  const first = clean(firstRaw); const second = clean(secondRaw);
  if (first.length < 2 || second.length < 2) throw new Error('Welch t-test requires at least two finite values in each group.');
  const m1 = mean(first); const m2 = mean(second); const v1 = variance(first, m1); const v2 = variance(second, m2);
  const a = v1 / first.length; const b = v2 / second.length; const se2 = a + b;
  if (!(se2 > 0)) throw new Error('Welch t-test is undefined when both groups have zero variance.');
  const degreesFreedom = se2 ** 2 / (a ** 2 / (first.length - 1) + b ** 2 / (second.length - 1));
  const t = (m1 - m2) / Math.sqrt(se2); const pTwoSided = regularizedBeta(degreesFreedom / (degreesFreedom + t * t), degreesFreedom / 2, 0.5);
  return { t, degreesFreedom, pTwoSided, n1: first.length, n2: second.length, mean1: m1, mean2: m2 };
}

export interface AnovaResult { f: number; dfBetween: number; dfWithin: number; p: number; groups: number; observations: number; }
export function oneWayAnova(rawGroups: ArrayLike<number>[]): AnovaResult {
  const groups = rawGroups.map(clean).filter((group) => group.length > 0);
  if (groups.length < 3 || groups.some((group) => group.length < 2)) throw new Error('One-way ANOVA requires at least three groups with two or more finite values each.');
  const totalN = groups.reduce((sum, group) => sum + group.length, 0);
  const grand = groups.reduce((sum, group) => sum + group.reduce((s, value) => s + value, 0), 0) / totalN;
  const between = groups.reduce((sum, group) => sum + group.length * (mean(group) - grand) ** 2, 0);
  const within = groups.reduce((sum, group) => { const avg = mean(group); return sum + group.reduce((s, value) => s + (value - avg) ** 2, 0); }, 0);
  const dfBetween = groups.length - 1; const dfWithin = totalN - groups.length;
  if (!(within > 0)) throw new Error('One-way ANOVA is undefined when within-group variance is zero.');
  const f = (between / dfBetween) / (within / dfWithin);
  return { f, dfBetween, dfWithin, p: regularizedBeta(dfWithin / (dfWithin + dfBetween * f), dfWithin / 2, dfBetween / 2), groups: groups.length, observations: totalN };
}

export interface JarqueBeraResult { statistic: number; p: number; n: number; skewness: number; excessKurtosis: number; }
/** Jarque-Bera normality approximation (chi-square with 2 degrees of freedom). */
export function jarqueBeraTest(raw: ArrayLike<number>): JarqueBeraResult {
  const values = clean(raw);
  if (values.length < 8) throw new Error('Jarque-Bera normality test requires at least eight finite values.');
  const avg = mean(values); let m2 = 0; let m3 = 0; let m4 = 0;
  for (const value of values) { const d = value - avg; m2 += d ** 2; m3 += d ** 3; m4 += d ** 4; }
  m2 /= values.length; m3 /= values.length; m4 /= values.length;
  if (!(m2 > 0)) throw new Error('Normality test is undefined for a constant column.');
  const skewness = m3 / m2 ** 1.5; const excessKurtosis = m4 / (m2 * m2) - 3;
  const statistic = values.length / 6 * (skewness ** 2 + excessKurtosis ** 2 / 4);
  return { statistic, p: Math.exp(-statistic / 2), n: values.length, skewness, excessKurtosis };
}

/** Acklam inverse-normal approximation for probabilities strictly inside (0,1). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new Error('Normal quantile probability must be between zero and one.');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425; const high = 1 - low;
  if (p < low) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  if (p > high) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  const q = p - 0.5; const r = q * q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
