import { compileCustomFunction } from './CustomFunctionEvaluator';
import { RegressionParameter, studentTCritical } from './LinearRegression';

export type NonlinearModelId =
  | 'gaussian'
  | 'lorentzian'
  | 'exp-decay1'
  | 'exp-decay2'
  | 'boltzmann';

export interface NonlinearModelSpec {
  id: NonlinearModelId;
  name: string;
  equation: string;
  paramSymbols: string[];
  paramNames: string[];
  evaluate: (x: number, params: number[]) => number;
  estimateInitial: (xs: number[], ys: number[]) => number[];
}

export const NONLINEAR_MODELS: Record<NonlinearModelId, NonlinearModelSpec> = {
  gaussian: {
    id: 'gaussian',
    name: 'Gaussian Peak',
    equation: 'y = y0 + A · exp(-(x - xc)² / (2w²))',
    paramSymbols: ['y0', 'A', 'xc', 'w'],
    paramNames: ['Baseline (y0)', 'Amplitude (A)', 'Center (xc)', 'Width (w)'],
    evaluate: (x, [y0, A, xc, w]) => {
      const safeW = Math.abs(w) < 1e-9 ? 1e-9 : w;
      const z = (x - xc) / safeW;
      return y0 + A * Math.exp(-0.5 * z * z);
    },
    estimateInitial: (xs, ys) => {
      const yMin = Math.min(...ys);
      const yMax = Math.max(...ys);
      const yMed = [...ys].sort((a, b) => a - b)[Math.floor(ys.length / 2)];
      const isPositivePeak = Math.abs(yMax - yMed) >= Math.abs(yMin - yMed);
      const y0 = isPositivePeak ? yMin : yMax;
      const peakVal = isPositivePeak ? yMax : yMin;
      const peakIdx = ys.indexOf(peakVal);
      const xc = xs[peakIdx] ?? (xs[0] + xs[xs.length - 1]) / 2;
      const A = peakVal - y0;
      const span = Math.max(Math.abs(xs[xs.length - 1] - xs[0]), 1e-3);
      return [y0, A, xc, span / 6];
    },
  },

  lorentzian: {
    id: 'lorentzian',
    name: 'Lorentzian Peak',
    equation: 'y = y0 + (2A / π) · (w / (4(x - xc)² + w²))',
    paramSymbols: ['y0', 'A', 'xc', 'w'],
    paramNames: ['Baseline (y0)', 'Area (A)', 'Center (xc)', 'FWHM (w)'],
    evaluate: (x, [y0, A, xc, w]) => {
      const safeW = Math.abs(w) < 1e-9 ? 1e-9 : Math.abs(w);
      const dx = x - xc;
      return y0 + ((2 * A) / Math.PI) * (safeW / (4 * dx * dx + safeW * safeW));
    },
    estimateInitial: (xs, ys) => {
      const yMin = Math.min(...ys);
      const yMax = Math.max(...ys);
      const peakIdx = ys.indexOf(yMax);
      const xc = xs[peakIdx] ?? (xs[0] + xs[xs.length - 1]) / 2;
      const span = Math.max(Math.abs(xs[xs.length - 1] - xs[0]), 1e-3);
      const w = span / 5;
      const A = ((yMax - yMin) * Math.PI * w) / 2;
      return [yMin, A, xc, w];
    },
  },

  'exp-decay1': {
    id: 'exp-decay1',
    name: 'Exponential Decay (1st Order)',
    equation: 'y = y0 + A · exp(-x / τ)',
    paramSymbols: ['y0', 'A', 'tau'],
    paramNames: ['Offset (y0)', 'Amplitude (A)', 'Time Constant (τ)'],
    evaluate: (x, [y0, A, tau]) => {
      const safeTau = Math.abs(tau) < 1e-9 ? (tau >= 0 ? 1e-9 : -1e-9) : tau;
      return y0 + A * Math.exp(-x / safeTau);
    },
    estimateInitial: (xs, ys) => {
      const yEnd = ys[ys.length - 1];
      const yStart = ys[0];
      const span = Math.max(Math.abs(xs[xs.length - 1] - xs[0]), 1e-3);
      const tau = span / 3;
      const A = (yStart - yEnd) * Math.exp(xs[0] / tau);
      return [yEnd, A, tau];
    },
  },

  'exp-decay2': {
    id: 'exp-decay2',
    name: 'Exponential Decay (2nd Order)',
    equation: 'y = y0 + A1·exp(-x/τ1) + A2·exp(-x/τ2)',
    paramSymbols: ['y0', 'A1', 'tau1', 'A2', 'tau2'],
    paramNames: [
      'Offset (y0)',
      'Amplitude 1 (A1)',
      'Fast Tau (τ1)',
      'Amplitude 2 (A2)',
      'Slow Tau (τ2)',
    ],
    evaluate: (x, [y0, A1, tau1, A2, tau2]) => {
      const t1 = Math.abs(tau1) < 1e-9 ? 1e-9 : tau1;
      const t2 = Math.abs(tau2) < 1e-9 ? 1e-9 : tau2;
      return y0 + A1 * Math.exp(-x / t1) + A2 * Math.exp(-x / t2);
    },
    estimateInitial: (xs, ys) => {
      const yEnd = ys[ys.length - 1];
      const yStart = ys[0];
      const span = Math.max(Math.abs(xs[xs.length - 1] - xs[0]), 1e-3);
      const amp = (yStart - yEnd) * 0.5;
      return [yEnd, amp, span / 6, amp, span / 1.5];
    },
  },

  boltzmann: {
    id: 'boltzmann',
    name: 'Boltzmann Sigmoidal',
    equation: 'y = A2 + (A1 - A2) / (1 + exp((x - x0) / dx))',
    paramSymbols: ['A1', 'A2', 'x0', 'dx'],
    paramNames: [
      'Initial Value (A1)',
      'Final Value (A2)',
      'Midpoint (x0)',
      'Slope Width (dx)',
    ],
    evaluate: (x, [A1, A2, x0, dx]) => {
      const safeDx = Math.abs(dx) < 1e-9 ? (dx >= 0 ? 1e-9 : -1e-9) : dx;
      const exponent = Math.max(-60, Math.min(60, (x - x0) / safeDx));
      return A2 + (A1 - A2) / (1 + Math.exp(exponent));
    },
    estimateInitial: (xs, ys) => {
      const A1 = ys[0];
      const A2 = ys[ys.length - 1];
      const x0 = (xs[0] + xs[xs.length - 1]) / 2;
      const span = Math.max(Math.abs(xs[xs.length - 1] - xs[0]), 1e-3);
      return [A1, A2, x0, span / 8];
    },
  },
};

export interface NonlinearFitOptions {
  modelId: NonlinearModelId | 'custom';
  customExpression?: string;
  initialParams?: number[];
  fixedMask?: boolean[];
  weighted?: boolean;
  maxIterations?: number;
  tolerance?: number;
  confidenceLevel?: number;
  curvePoints?: number;
  evalDomain?: [number, number];
}

export interface NonlinearFitResult {
  modelId: NonlinearModelId | 'custom';
  modelName: string;
  equationLabel: string;
  converged: boolean;
  iterations: number;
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

function solveLinearSystem(
  matrix: Float64Array[],
  rhs: Float64Array
): Float64Array | null {
  const n = rhs.length;
  const aug = matrix.map((row, i) => {
    const r = new Float64Array(n + 1);
    r.set(row);
    r[n] = rhs[i];
    return r;
  });

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const absVal = Math.abs(aug[r][col]);
      if (absVal > maxAbs) {
        maxAbs = absVal;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-16) return null;

    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = aug[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  const sol = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = aug[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= aug[i][j] * sol[j];
    }
    sol[i] = sum / aug[i][i];
  }
  return sol;
}

function invertSymmetricMatrix(mat: Float64Array[]): Float64Array[] | null {
  const n = mat.length;
  const inv: Float64Array[] = Array.from(
    { length: n },
    () => new Float64Array(n)
  );
  for (let j = 0; j < n; j++) {
    const e = new Float64Array(n);
    e[j] = 1;
    const col = solveLinearSystem(mat, e);
    if (!col) return null;
    for (let i = 0; i < n; i++) {
      inv[i][j] = col[i];
    }
  }
  return inv;
}

interface ResolvedModelRuntime {
  modelId: NonlinearModelId | 'custom';
  name: string;
  equation: string;
  paramSymbols: string[];
  paramNames: string[];
  evaluate: (x: number, params: number[]) => number;
  estimateInitial: (xs: number[], ys: number[]) => number[];
}

function resolveModelRuntime(options: NonlinearFitOptions): ResolvedModelRuntime {
  if (options.modelId === 'custom') {
    const compiled = compileCustomFunction(options.customExpression ?? '');
    if (compiled.paramNames.length === 0) {
      throw new Error(
        'Custom equation must contain at least one free parameter (e.g. A, k, y0) alongside x.'
      );
    }
    return {
      modelId: 'custom',
      name: 'Custom Fit',
      equation: `y = ${compiled.normalizedExpression}`,
      paramSymbols: compiled.paramNames,
      paramNames: compiled.paramNames,
      evaluate: compiled.evaluate,
      estimateInitial: () => compiled.paramNames.map(() => 1),
    };
  }

  const preset = NONLINEAR_MODELS[options.modelId];
  return {
    modelId: preset.id,
    name: preset.name,
    equation: preset.equation,
    paramSymbols: preset.paramSymbols,
    paramNames: preset.paramNames,
    evaluate: preset.evaluate,
    estimateInitial: preset.estimateInitial,
  };
}

export function runNonlinearFit(
  rawX: Float64Array,
  rawY: Float64Array,
  rawYErr: Float64Array | undefined,
  options: NonlinearFitOptions
): NonlinearFitResult {
  const spec = resolveModelRuntime(options);
  const useWeights = Boolean(options.weighted && rawYErr);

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
  const totalParams = spec.paramSymbols.length;
  const fixedMask = spec.paramSymbols.map(
    (_, idx) => Boolean(options.fixedMask?.[idx])
  );
  const freeIndices: number[] = [];
  fixedMask.forEach((isFixed, idx) => {
    if (!isFixed) freeIndices.push(idx);
  });

  const pFree = freeIndices.length;
  if (n <= pFree) {
    throw new Error(
      `Insufficient valid points (N = ${n}) for ${spec.name} with ${pFree} free parameters.`
    );
  }

  const autoGuess = spec.estimateInitial(xs, ys);
  const theta = spec.paramSymbols.map((_, idx) => {
    const userVal = options.initialParams?.[idx];
    return userVal !== undefined && Number.isFinite(userVal)
      ? userVal
      : autoGuess[idx];
  });

  const computeWeightedRss = (params: number[]): number => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const pred = spec.evaluate(xs[i], params);
      if (!Number.isFinite(pred)) return Infinity;
      const diff = ys[i] - pred;
      sum += ws[i] * diff * diff;
    }
    return sum;
  };

  let currentRss = computeWeightedRss(theta);
  if (!Number.isFinite(currentRss)) {
    throw new Error(
      'Custom equation produced NaN/Infinity at initial parameter values. Adjust initial parameter guesses.'
    );
  }

  let lambda = 1e-3;
  const maxIter = options.maxIterations ?? 250;
  const tol = options.tolerance ?? 1e-10;
  let converged = false;
  let iterations = 0;

  if (pFree === 0) {
    converged = true;
  } else {
    for (let iter = 0; iter < maxIter; iter++) {
      iterations = iter + 1;

      const J: Float64Array[] = Array.from(
        { length: pFree },
        () => new Float64Array(n)
      );
      const rVec = new Float64Array(n);

      for (let i = 0; i < n; i++) {
        const sqrtW = Math.sqrt(ws[i]);
        rVec[i] = (ys[i] - spec.evaluate(xs[i], theta)) * sqrtW;
      }

      for (let fj = 0; fj < pFree; fj++) {
        const paramIdx = freeIndices[fj];
        const baseVal = theta[paramIdx];
        const h = 1e-6 * Math.max(Math.abs(baseVal), 1);

        const plusParams = [...theta];
        const minusParams = [...theta];
        plusParams[paramIdx] = baseVal + h;
        minusParams[paramIdx] = baseVal - h;

        for (let i = 0; i < n; i++) {
          const sqrtW = Math.sqrt(ws[i]);
          const fPlus = spec.evaluate(xs[i], plusParams);
          const fMinus = spec.evaluate(xs[i], minusParams);
          J[fj][i] = ((fPlus - fMinus) / (2 * h)) * sqrtW;
        }
      }

      const jtj: Float64Array[] = Array.from(
        { length: pFree },
        () => new Float64Array(pFree)
      );
      const jtr = new Float64Array(pFree);

      for (let a = 0; a < pFree; a++) {
        let dotR = 0;
        for (let i = 0; i < n; i++) {
          dotR += J[a][i] * rVec[i];
        }
        jtr[a] = dotR;

        for (let b = a; b < pFree; b++) {
          let dot = 0;
          for (let i = 0; i < n; i++) {
            dot += J[a][i] * J[b][i];
          }
          jtj[a][b] = dot;
          jtj[b][a] = dot;
        }
      }

      let acceptedStep = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        const damped = jtj.map((row, idx) => {
          const copy = new Float64Array(row);
          const diagScale = Math.max(copy[idx], 1e-8);
          copy[idx] += lambda * diagScale;
          return copy;
        });

        const delta = solveLinearSystem(damped, jtr);
        if (!delta) {
          lambda *= 10;
          continue;
        }

        const candidate = [...theta];
        let maxRelStep = 0;
        for (let fj = 0; fj < pFree; fj++) {
          const paramIdx = freeIndices[fj];
          candidate[paramIdx] += delta[fj];
          const rel =
            Math.abs(delta[fj]) / Math.max(Math.abs(theta[paramIdx]), 1e-6);
          if (rel > maxRelStep) maxRelStep = rel;
        }

        const candidateRss = computeWeightedRss(candidate);
        if (candidateRss < currentRss) {
          const improvement = Math.abs(currentRss - candidateRss);
          for (let k = 0; k < totalParams; k++) {
            theta[k] = candidate[k];
          }
          currentRss = candidateRss;
          lambda = Math.max(lambda * 0.25, 1e-12);
          acceptedStep = true;

          if (improvement < tol * Math.max(currentRss, 1) || maxRelStep < 1e-8) {
            converged = true;
          }
          break;
        } else {
          lambda *= 10;
        }
      }

      if (converged || !acceptedStep) {
        if (!acceptedStep && lambda > 1e10) {
          converged = true;
        }
        break;
      }
    }
  }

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
    const yHat = spec.evaluate(xs[i], theta);
    yFittedSample[i] = yHat;
    const res = ys[i] - yHat;
    residuals[i] = res;
    rss += ws[i] * res * res;
    tss += ws[i] * (ys[i] - yMean) * (ys[i] - yMean);
  }

  const dof = Math.max(1, n - pFree);
  const reducedChiSqr = rss / dof;
  const residualStdDev = Math.sqrt(reducedChiSqr);
  const rSquared = tss > 0 ? Math.max(0, 1 - rss / tss) : 1;
  const adjRSquared =
    n > pFree + 1 ? 1 - ((1 - rSquared) * (n - 1)) / dof : rSquared;

  const fullCov: Float64Array[] = Array.from(
    { length: totalParams },
    () => new Float64Array(totalParams)
  );

  if (pFree > 0) {
    const Jfinal: Float64Array[] = Array.from(
      { length: pFree },
      () => new Float64Array(n)
    );
    for (let fj = 0; fj < pFree; fj++) {
      const paramIdx = freeIndices[fj];
      const baseVal = theta[paramIdx];
      const h = 1e-6 * Math.max(Math.abs(baseVal), 1);
      const plusP = [...theta];
      const minusP = [...theta];
      plusP[paramIdx] = baseVal + h;
      minusP[paramIdx] = baseVal - h;

      for (let i = 0; i < n; i++) {
        const sqrtW = Math.sqrt(ws[i]);
        Jfinal[fj][i] =
          ((spec.evaluate(xs[i], plusP) - spec.evaluate(xs[i], minusP)) /
            (2 * h)) *
          sqrtW;
      }
    }

    const jtjFinal: Float64Array[] = Array.from(
      { length: pFree },
      () => new Float64Array(pFree)
    );
    for (let a = 0; a < pFree; a++) {
      for (let b = a; b < pFree; b++) {
        let dot = 0;
        for (let i = 0; i < n; i++) {
          dot += Jfinal[a][i] * Jfinal[b][i];
        }
        jtjFinal[a][b] = dot;
        jtjFinal[b][a] = dot;
      }
    }

    const invJtj = invertSymmetricMatrix(jtjFinal);
    if (invJtj) {
      for (let a = 0; a < pFree; a++) {
        for (let b = 0; b < pFree; b++) {
          fullCov[freeIndices[a]][freeIndices[b]] = invJtj[a][b] * reducedChiSqr;
        }
      }
    }
  }

  const parameters: RegressionParameter[] = spec.paramSymbols.map(
    (symbol, idx) => {
      const isFixed = fixedMask[idx];
      const se = isFixed ? 0 : Math.sqrt(Math.max(0, fullCov[idx][idx]));
      const val = theta[idx];
      return {
        name: spec.paramNames[idx],
        symbol,
        value: val,
        stdError: se,
        tStat: se > 0 ? val / se : Infinity,
        fixed: isFixed,
      };
    }
  );

  const curveCount = Math.max(50, options.curvePoints ?? 300);
  const xMin = options.evalDomain ? options.evalDomain[0] : Math.min(...xs);
  const xMax = options.evalDomain ? options.evalDomain[1] : Math.max(...xs);

  const curveX = new Float64Array(curveCount);
  const curveY = new Float64Array(curveCount);
  const ciLower = new Float64Array(curveCount);
  const ciUpper = new Float64Array(curveCount);

  const tCrit = studentTCritical(dof, options.confidenceLevel ?? 0.95);
  const grad = new Float64Array(totalParams);

  for (let k = 0; k < curveCount; k++) {
    const xg =
      curveCount === 1
        ? xMin
        : xMin + (k / (curveCount - 1)) * (xMax - xMin);
    curveX[k] = xg;
    const yHat = spec.evaluate(xg, theta);
    curveY[k] = yHat;

    for (let j = 0; j < totalParams; j++) {
      if (fixedMask[j]) {
        grad[j] = 0;
        continue;
      }
      const h = 1e-6 * Math.max(Math.abs(theta[j]), 1);
      const plusP = [...theta];
      const minusP = [...theta];
      plusP[j] = theta[j] + h;
      minusP[j] = theta[j] - h;
      grad[j] =
        (spec.evaluate(xg, plusP) - spec.evaluate(xg, minusP)) / (2 * h);
    }

    let variance = 0;
    for (let a = 0; a < totalParams; a++) {
      let rowDot = 0;
      for (let b = 0; b < totalParams; b++) {
        rowDot += fullCov[a][b] * grad[b];
      }
      variance += grad[a] * rowDot;
    }

    const halfWidth = tCrit * Math.sqrt(Math.max(0, variance));
    ciLower[k] = yHat - halfWidth;
    ciUpper[k] = yHat + halfWidth;
  }

  return {
    modelId: spec.modelId,
    modelName: spec.name,
    equationLabel: spec.equation,
    converged,
    iterations,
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
