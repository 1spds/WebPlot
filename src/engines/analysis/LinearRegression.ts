export interface LinearRegressionOptions {
    degree: number;
    fixIntercept?: number;
    weighted?: boolean;
    confidenceLevel?: number;
    curvePoints?: number;
    evalDomain?: [number, number];
  }
  
  export interface RegressionParameter {
    name: string;
    symbol: string;
    value: number;
    stdError: number;
    tStat: number;
    fixed: boolean;
  }
  
  export interface LinearRegressionResult {
    equationLabel: string;
    degree: number;
    weighted: boolean;
    nPoints: number;
    dof: number;
    parameters: RegressionParameter[];
    rSquared: number;
    adjRSquared: number;
    rss: number;
    reducedChiSqr: number;
    residualStdDev: number;
    xSample: Float64Array;
    ySample: Float64Array;
    yFittedSample: Float64Array;
    residuals: Float64Array;
    curveX: Float64Array;
    curveY: Float64Array;
    ciLower: Float64Array;
    ciUpper: Float64Array;
  }
  
  /**
   * Accurate two-tailed Student's t critical value for confidence level (default 0.95).
   */
  export function studentTCritical(dof: number, confidenceLevel = 0.95): number {
    const alpha = 1 - confidenceLevel;
    // Standard normal quantile approximation (Acklam)
    const p = 1 - alpha / 2;
    const a1 = -3.969683028665376e1;
    const a2 = 2.209460984245205e2;
    const a3 = -2.759285104469687e2;
    const a4 = 1.38357751867269e2;
    const a5 = -3.066479806614716e1;
    const a6 = 2.506628277459239;
  
    const b1 = -5.447609879822406e1;
    const b2 = 1.615858368580409e2;
    const b3 = -1.556989798598866e2;
    const b4 = 6.680131188771972e1;
    const b5 = -1.328068155288572e1;
  
    const q = Math.sqrt(-2 * Math.log(1 - p));
    const z =
      (((((a1 * q + a2) * q + a3) * q + a4) * q + a5) * q + a6) /
      (((((b1 * q + b2) * q + b3) * q + b4) * q + b5) * q + 1);
  
    if (dof <= 0 || !Number.isFinite(dof)) return z;
    if (dof === 1) return Math.tan(Math.PI * (p - 0.5));
    if (dof === 2) return Math.sqrt((2 * Math.pow(2 * p - 1, 2)) / (1 - Math.pow(2 * p - 1, 2)));
  
    // Cornish-Fisher expansion for Student's t
    const z2 = z * z;
    const z3 = z2 * z;
    const z5 = z3 * z2;
    const z7 = z5 * z2;
    const z9 = z7 * z2;
  
    const g1 = (z3 + z) / 4;
    const g2 = (5 * z5 + 16 * z3 + 3 * z) / 96;
    const g3 = (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / 384;
    const g4 = (79 * z9 + 776 * z7 + 1482 * z5 - 1920 * z3 - 945 * z) / 92160;
  
    return (
      z +
      g1 / dof +
      g2 / (dof * dof) +
      g3 / (dof * dof * dof) +
      g4 / (dof * dof * dof * dof)
    );
  }
  
  /**
   * Solves weighted or ordinary least squares X * beta ≈ y via Householder QR decomposition,
   * returning beta and (R^T R)^-1 for parameter standard errors and confidence bands.
   */
  function solveHouseholderQR(
    A: Float64Array[],
    b: Float64Array,
    n: number,
    p: number
  ): { beta: Float64Array; xtxInv: Float64Array[] } {
    // Copy columns into mutable working arrays
    const Rcols = A.map((col) => new Float64Array(col));
    const qty = new Float64Array(b);
  
    for (let k = 0; k < p; k++) {
      let normSq = 0;
      for (let i = k; i < n; i++) {
        normSq += Rcols[k][i] * Rcols[k][i];
      }
      const norm = Math.sqrt(normSq);
      if (norm < 1e-15) {
        throw new Error(
          'Singular design matrix encountered. Try lowering polynomial degree or widening the X range.'
        );
      }
  
      const alpha = Rcols[k][k] >= 0 ? -norm : norm;
      const v0 = Rcols[k][k] - alpha;
      const v = new Float64Array(n - k);
      v[0] = v0;
      let vNormSq = v0 * v0;
      for (let i = k + 1; i < n; i++) {
        v[i - k] = Rcols[k][i];
        vNormSq += v[i - k] * v[i - k];
      }
  
      const betaScale = 2 / vNormSq;
  
      // Apply Householder reflector to remaining columns j >= k
      for (let j = k; j < p; j++) {
        let dot = 0;
        for (let i = k; i < n; i++) {
          dot += v[i - k] * Rcols[j][i];
        }
        const factor = betaScale * dot;
        for (let i = k; i < n; i++) {
          Rcols[j][i] -= factor * v[i - k];
        }
      }
  
      // Apply Householder reflector to rhs vector qty
      let dotB = 0;
      for (let i = k; i < n; i++) {
        dotB += v[i - k] * qty[i];
      }
      const factorB = betaScale * dotB;
      for (let i = k; i < n; i++) {
        qty[i] -= factorB * v[i - k];
      }
    }
  
    // Back-substitution for beta
    const beta = new Float64Array(p);
    for (let i = p - 1; i >= 0; i--) {
      let sum = qty[i];
      for (let j = i + 1; j < p; j++) {
        sum -= Rcols[j][i] * beta[j];
      }
      beta[i] = sum / Rcols[i][i];
    }
  
    // Invert upper triangular matrix R (p x p)
    const rInv: Float64Array[] = Array.from({ length: p }, () => new Float64Array(p));
    for (let j = 0; j < p; j++) {
      rInv[j][j] = 1 / Rcols[j][j];
      for (let i = j - 1; i >= 0; i--) {
        let sum = 0;
        for (let k = i + 1; k <= j; k++) {
          sum += Rcols[k][i] * rInv[k][j];
        }
        rInv[i][j] = -sum / Rcols[i][i];
      }
    }
  
    // Compute (R^T R)^-1 = R^-1 * (R^-1)^T
    const xtxInv: Float64Array[] = Array.from({ length: p }, () => new Float64Array(p));
    for (let i = 0; i < p; i++) {
      for (let j = i; j < p; j++) {
        let sum = 0;
        for (let k = Math.max(i, j); k < p; k++) {
          sum += rInv[i][k] * rInv[j][k];
        }
        xtxInv[i][j] = sum;
        xtxInv[j][i] = sum;
      }
    }
  
    return { beta, xtxInv };
  }
  
  export function runLinearRegression(
    rawX: Float64Array,
    rawY: Float64Array,
    rawYErr: Float64Array | undefined,
    options: LinearRegressionOptions
  ): LinearRegressionResult {
    const degree = Math.max(1, Math.min(9, Math.round(options.degree)));
    const useWeights = Boolean(options.weighted && rawYErr);
    const hasFixedIntercept =
      options.fixIntercept !== undefined && Number.isFinite(options.fixIntercept);
    const fixedInterceptVal = hasFixedIntercept ? options.fixIntercept! : 0;
  
    // 1. Collect finite observations
    const xs: number[] = [];
    const ys: number[] = [];
    const ws: number[] = [];
  
    const count = Math.min(rawX.length, rawY.length);
    for (let i = 0; i < count; i++) {
      const xv = rawX[i];
      const yv = rawY[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
  
      if (useWeights && rawYErr) {
        const ev = rawYErr[i];
        if (!Number.isFinite(ev) || ev <= 0) continue;
        ws.push(1 / (ev * ev));
      } else {
        ws.push(1);
      }
  
      xs.push(xv);
      ys.push(yv);
    }
  
    const n = xs.length;
    const freeParamCount = hasFixedIntercept ? degree : degree + 1;
    if (n <= freeParamCount) {
      throw new Error(
        `Insufficient valid points (N = ${n}) for degree-${degree} fit requiring at least ${
          freeParamCount + 1
        } points.`
      );
    }
  
    // 2. Center X around mean for numerical stability on higher-order polynomials,
    // then transform coefficients back to standard basis [1, x, x^2, ...].
    // When intercept is fixed at x = 0, use unshifted basis [x, x^2, ...].
    const xMean = hasFixedIntercept
      ? 0
      : xs.reduce((acc, v) => acc + v, 0) / n;
  
    const A: Float64Array[] = Array.from(
      { length: freeParamCount },
      () => new Float64Array(n)
    );
    const b = new Float64Array(n);
  
    for (let i = 0; i < n; i++) {
      const sqrtW = Math.sqrt(ws[i]);
      const shiftedX = xs[i] - xMean;
      const targetY = hasFixedIntercept ? ys[i] - fixedInterceptVal : ys[i];
      b[i] = targetY * sqrtW;
  
      if (hasFixedIntercept) {
        let xPow = shiftedX;
        for (let d = 0; d < degree; d++) {
          A[d][i] = xPow * sqrtW;
          xPow *= shiftedX;
        }
      } else {
        let xPow = 1;
        for (let d = 0; d <= degree; d++) {
          A[d][i] = xPow * sqrtW;
          xPow *= shiftedX;
        }
      }
    }
  
    const { beta: shiftedBeta, xtxInv: shiftedCov } = solveHouseholderQR(
      A,
      b,
      n,
      freeParamCount
    );
  
    // Build binomial transformation matrix T so beta_orig = T * beta_shifted
    // where (x - xMean)^k = sum_{j=0}^k C(k, j) (-xMean)^(k-j) x^j
    const totalCoeffs = degree + 1;
    const fullBeta = new Float64Array(totalCoeffs);
    const fullCov: Float64Array[] = Array.from(
      { length: totalCoeffs },
      () => new Float64Array(totalCoeffs)
    );
  
    if (hasFixedIntercept) {
      fullBeta[0] = fixedInterceptVal;
      for (let d = 1; d <= degree; d++) {
        fullBeta[d] = shiftedBeta[d - 1];
        for (let k = 1; k <= degree; k++) {
          fullCov[d][k] = shiftedCov[d - 1][k - 1];
        }
      }
    } else {
      const binom = (nVal: number, kVal: number): number => {
        if (kVal === 0 || kVal === nVal) return 1;
        let res = 1;
        for (let i = 1; i <= kVal; i++) {
          res = (res * (nVal - i + 1)) / i;
        }
        return res;
      };
  
      const T: Float64Array[] = Array.from(
        { length: totalCoeffs },
        () => new Float64Array(totalCoeffs)
      );
      for (let k = 0; k <= degree; k++) {
        for (let j = 0; j <= k; j++) {
          T[j][k] = binom(k, j) * Math.pow(-xMean, k - j);
        }
      }
  
      // fullBeta = T * shiftedBeta
      for (let j = 0; j < totalCoeffs; j++) {
        let sum = 0;
        for (let k = j; k < totalCoeffs; k++) {
          sum += T[j][k] * shiftedBeta[k];
        }
        fullBeta[j] = sum;
      }
  
      // fullCov = T * shiftedCov * T^T
      const temp: Float64Array[] = Array.from(
        { length: totalCoeffs },
        () => new Float64Array(totalCoeffs)
      );
      for (let i = 0; i < totalCoeffs; i++) {
        for (let j = 0; j < totalCoeffs; j++) {
          let sum = 0;
          for (let k = i; k < totalCoeffs; k++) {
            sum += T[i][k] * shiftedCov[k][j];
          }
          temp[i][j] = sum;
        }
      }
      for (let i = 0; i < totalCoeffs; i++) {
        for (let j = i; j < totalCoeffs; j++) {
          let sum = 0;
          for (let k = j; k < totalCoeffs; k++) {
            sum += temp[i][k] * T[j][k];
          }
          fullCov[i][j] = sum;
          fullCov[j][i] = sum;
        }
      }
    }
  
    // 3. Evaluate sample residuals and goodness-of-fit statistics
    const xSample = Float64Array.from(xs);
    const ySample = Float64Array.from(ys);
    const yFittedSample = new Float64Array(n);
    const residuals = new Float64Array(n);
  
    let sumW = 0;
    let weightedYSum = 0;
    for (let i = 0; i < n; i++) {
      sumW += ws[i];
      weightedYSum += ws[i] * ys[i];
    }
    const yMean = weightedYSum / sumW;
  
    let rss = 0;
    let tss = 0;
    for (let i = 0; i < n; i++) {
      let yHat = 0;
      let xPow = 1;
      for (let d = 0; d <= degree; d++) {
        yHat += fullBeta[d] * xPow;
        xPow *= xs[i];
      }
      yFittedSample[i] = yHat;
      const res = ys[i] - yHat;
      residuals[i] = res;
      rss += ws[i] * res * res;
      tss += ws[i] * (ys[i] - yMean) * (ys[i] - yMean);
    }
  
    const dof = Math.max(1, n - freeParamCount);
    const reducedChiSqr = rss / dof;
    const residualStdDev = Math.sqrt(reducedChiSqr);
    const rSquared = tss > 0 ? Math.max(0, 1 - rss / tss) : 1;
    const adjRSquared =
      n > freeParamCount + 1
        ? 1 - ((1 - rSquared) * (n - 1)) / dof
        : rSquared;
  
    // 4. Format parameter list (OriginPro convention: Intercept a, Slope b, B2, B3...)
    const parameters: RegressionParameter[] = [];
    for (let d = 0; d <= degree; d++) {
      const isIntercept = d === 0;
      const isFixed = isIntercept && hasFixedIntercept;
      const se = isFixed ? 0 : Math.sqrt(Math.max(0, fullCov[d][d] * reducedChiSqr));
      const val = fullBeta[d];
  
      const symbol =
        degree === 1
          ? d === 0
            ? 'a'
            : 'b'
          : d === 0
          ? 'B0'
          : `B${d}`;
  
      const name =
        degree === 1
          ? d === 0
            ? 'Intercept'
            : 'Slope'
          : d === 0
          ? 'Intercept'
          : `Order ${d} (x^${d})`;
  
      parameters.push({
        name,
        symbol,
        value: val,
        stdError: se,
        tStat: se > 0 ? val / se : Infinity,
        fixed: isFixed,
      });
    }
  
    // 5. Generate dense fitted curve & 95% confidence band
    const curveCount = Math.max(50, options.curvePoints ?? 300);
    const xMin = options.evalDomain
      ? options.evalDomain[0]
      : Math.min(...xs);
    const xMax = options.evalDomain
      ? options.evalDomain[1]
      : Math.max(...xs);
  
    const curveX = new Float64Array(curveCount);
    const curveY = new Float64Array(curveCount);
    const ciLower = new Float64Array(curveCount);
    const ciUpper = new Float64Array(curveCount);
  
    const tCrit = studentTCritical(dof, options.confidenceLevel ?? 0.95);
    const basisVec = new Float64Array(totalCoeffs);
  
    for (let k = 0; k < curveCount; k++) {
      const xg =
        curveCount === 1
          ? xMin
          : xMin + (k / (curveCount - 1)) * (xMax - xMin);
      curveX[k] = xg;
  
      let yHat = 0;
      let xPow = 1;
      for (let d = 0; d <= degree; d++) {
        basisVec[d] = xPow;
        yHat += fullBeta[d] * xPow;
        xPow *= xg;
      }
      curveY[k] = yHat;
  
      // Variance of mean prediction: s^2 * x_g^T * Cov * x_g
      let quadForm = 0;
      for (let i = 0; i < totalCoeffs; i++) {
        let rowDot = 0;
        for (let j = 0; j < totalCoeffs; j++) {
          rowDot += fullCov[i][j] * basisVec[j];
        }
        quadForm += basisVec[i] * rowDot;
      }
  
      const halfWidth = tCrit * Math.sqrt(Math.max(0, reducedChiSqr * quadForm));
      ciLower[k] = yHat - halfWidth;
      ciUpper[k] = yHat + halfWidth;
    }
  
    const equationLabel =
      degree === 1
        ? 'y = a + b·x'
        : `y = B0 + ${Array.from({ length: degree }, (_, idx) =>
            idx === 0 ? 'B1·x' : `B${idx + 1}·x^${idx + 1}`
          ).join(' + ')}`;
  
    return {
      equationLabel,
      degree,
      weighted: useWeights,
      nPoints: n,
      dof,
      parameters,
      rSquared,
      adjRSquared,
      rss,
      reducedChiSqr,
      residualStdDev,
      xSample,
      ySample,
      yFittedSample,
      residuals,
      curveX,
      curveY,
      ciLower,
      ciUpper,
    };
  }
