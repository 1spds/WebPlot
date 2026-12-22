export type CalculusOperation =
  | 'integrate'
  | 'smooth-sg'
  | 'derivative-1'
  | 'derivative-2';

export interface IntegrationResult {
  nPoints: number;
  xStart: number;
  xEnd: number;
  rawArea: number;
  baselineArea: number;
  netPeakArea: number;
  peakX: number;
  peakHeight: number;
  fwhm: number;
  xSorted: Float64Array;
  ySorted: Float64Array;
  cumulativeArea: Float64Array;
  baselineY: Float64Array;
}

export interface SignalTransformResult {
  operation: 'smooth-sg' | 'derivative-1' | 'derivative-2';
  label: string;
  x: Float64Array;
  yInput: Float64Array;
  yOutput: Float64Array;
}

function extractSortedFinitePairs(
  rawX: Float64Array,
  rawY: Float64Array
): { xs: number[]; ys: number[] } {
  const pairs: { x: number; y: number }[] = [];
  const count = Math.min(rawX.length, rawY.length);
  for (let i = 0; i < count; i++) {
    const xv = rawX[i];
    const yv = rawY[i];
    if (Number.isFinite(xv) && Number.isFinite(yv)) {
      pairs.push({ x: xv, y: yv });
    }
  }
  pairs.sort((a, b) => a.x - b.x);
  return {
    xs: pairs.map((p) => p.x),
    ys: pairs.map((p) => p.y),
  };
}

/**
 * Computes Trapezoidal area, linear-baseline-subtracted net peak area, peak center,
 * peak height above baseline, and Full Width at Half Maximum (FWHM).
 */
export function integrateSignal(
  rawX: Float64Array,
  rawY: Float64Array
): IntegrationResult {
  const { xs, ys } = extractSortedFinitePairs(rawX, rawY);
  const n = xs.length;
  if (n < 2) {
    throw new Error('Integration requires at least 2 finite data points.');
  }

  const xStart = xs[0];
  const xEnd = xs[n - 1];
  const yStart = ys[0];
  const yEnd = ys[n - 1];

  const xSorted = Float64Array.from(xs);
  const ySorted = Float64Array.from(ys);
  const cumulativeArea = new Float64Array(n);
  const baselineY = new Float64Array(n);

  const spanX = xEnd - xStart;
  let rawArea = 0;
  cumulativeArea[0] = 0;

  for (let i = 0; i < n; i++) {
    const t = spanX !== 0 ? (xs[i] - xStart) / spanX : 0;
    baselineY[i] = yStart + t * (yEnd - yStart);

    if (i > 0) {
      const dx = xs[i] - xs[i - 1];
      rawArea += 0.5 * (ys[i - 1] + ys[i]) * dx;
      cumulativeArea[i] = rawArea;
    }
  }

  const baselineArea = 0.5 * (yStart + yEnd) * spanX;
  const netPeakArea = rawArea - baselineArea;

  // Locate peak above linear baseline
  let peakIdx = 0;
  let maxNetHeight = -Infinity;
  for (let i = 0; i < n; i++) {
    const netH = ys[i] - baselineY[i];
    if (netH > maxNetHeight) {
      maxNetHeight = netH;
      peakIdx = i;
    }
  }

  const halfMax = maxNetHeight * 0.5;
  let leftHalfX = xs[0];
  for (let i = peakIdx; i > 0; i--) {
    const hCurr = ys[i] - baselineY[i];
    const hPrev = ys[i - 1] - baselineY[i - 1];
    if (hCurr >= halfMax && hPrev <= halfMax && hCurr !== hPrev) {
      const frac = (halfMax - hPrev) / (hCurr - hPrev);
      leftHalfX = xs[i - 1] + frac * (xs[i] - xs[i - 1]);
      break;
    }
  }

  let rightHalfX = xs[n - 1];
  for (let i = peakIdx; i < n - 1; i++) {
    const hCurr = ys[i] - baselineY[i];
    const hNext = ys[i + 1] - baselineY[i + 1];
    if (hCurr >= halfMax && hNext <= halfMax && hCurr !== hNext) {
      const frac = (halfMax - hNext) / (hCurr - hNext);
      rightHalfX = xs[i + 1] - frac * (xs[i + 1] - xs[i]);
      break;
    }
  }

  return {
    nPoints: n,
    xStart,
    xEnd,
    rawArea,
    baselineArea,
    netPeakArea,
    peakX: xs[peakIdx],
    peakHeight: maxNetHeight,
    fwhm: Math.max(0, rightHalfX - leftHalfX),
    xSorted,
    ySorted,
    cumulativeArea,
    baselineY,
  };
}

/**
 * Savitzky-Golay local polynomial smoothing with exact boundary polynomial projection.
 */
export function smoothSavitzkyGolay(
  rawX: Float64Array,
  rawY: Float64Array,
  windowPoints = 9,
  polyOrder = 2
): SignalTransformResult {
  const count = Math.min(rawX.length, rawY.length);
  const halfWin = Math.max(2, Math.floor(windowPoints / 2));
  const winLen = halfWin * 2 + 1;
  const order = Math.min(polyOrder, winLen - 2);

  if (count < winLen) {
    throw new Error(
      `Savitzky-Golay smoothing with ${winLen}-point window requires at least ${winLen} points.`
    );
  }

  const xOut = new Float64Array(count);
  const yIn = new Float64Array(count);
  const yOut = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    xOut[i] = rawX[i];
    yIn[i] = rawY[i];
  }

  // Fit local polynomial of degree `order` over window indices for every point
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(rawY[i])) {
      yOut[i] = NaN;
      continue;
    }

    const start = Math.max(0, Math.min(count - winLen, i - halfWin));
    const end = start + winLen;

    // Collect local finite points relative to index i
    const uList: number[] = [];
    const yList: number[] = [];
    for (let k = start; k < end; k++) {
      if (Number.isFinite(rawY[k])) {
        uList.push(k - i);
        yList.push(rawY[k]);
      }
    }

    const m = uList.length;
    const p = Math.min(order + 1, m);
    if (p <= 1) {
      yOut[i] = rawY[i];
      continue;
    }

    // Normal equations for small local polynomial (order <= 4)
    const ata: Float64Array[] = Array.from(
      { length: p },
      () => new Float64Array(p)
    );
    const aty = new Float64Array(p);

    for (let r = 0; r < m; r++) {
      const u = uList[r];
      const powers = new Float64Array(p * 2);
      powers[0] = 1;
      for (let d = 1; d < p * 2; d++) {
        powers[d] = powers[d - 1] * u;
      }
      for (let a = 0; a < p; a++) {
        aty[a] += powers[a] * yList[r];
        for (let b = 0; b < p; b++) {
          ata[a][b] += powers[a + b];
        }
      }
    }

    // Gaussian elimination for constant term c0 (which is P(u=0))
    const aug = ata.map((row, rIdx) => {
      const r = new Float64Array(p + 1);
      r.set(row);
      r[p] = aty[rIdx];
      return r;
    });

    for (let col = 0; col < p; col++) {
      let maxRow = col;
      for (let r = col + 1; r < p; r++) {
        if (Math.abs(aug[r][col]) > Math.abs(aug[maxRow][col])) maxRow = r;
      }
      if (maxRow !== col) {
        const tmp = aug[col];
        aug[col] = aug[maxRow];
        aug[maxRow] = tmp;
      }
      const piv = aug[col][col];
      if (Math.abs(piv) < 1e-14) continue;
      for (let r = col + 1; r < p; r++) {
        const f = aug[r][col] / piv;
        for (let c = col; c <= p; c++) {
          aug[r][c] -= f * aug[col][c];
        }
      }
    }

    const coeffs = new Float64Array(p);
    for (let r = p - 1; r >= 0; r--) {
      let sum = aug[r][p];
      for (let c = r + 1; c < p; c++) {
        sum -= aug[r][c] * coeffs[c];
      }
      coeffs[r] = Math.abs(aug[r][r]) > 1e-14 ? sum / aug[r][r] : rawY[i];
    }

    yOut[i] = coeffs[0];
  }

  return {
    operation: 'smooth-sg',
    label: `SG Smooth (${winLen} pts, order ${order})`,
    x: xOut,
    yInput: yIn,
    yOutput: yOut,
  };
}

/**
 * Computes 1st (dy/dx) or 2nd (d²y/dx²) derivative using 3-point Lagrange polynomial
 * differentiation, supporting both uniform and non-uniform X grids.
 */
export function differentiateSignal(
  rawX: Float64Array,
  rawY: Float64Array,
  order: 1 | 2 = 1
): SignalTransformResult {
  const count = Math.min(rawX.length, rawY.length);
  if (count < 3) {
    throw new Error('Numerical differentiation requires at least 3 data points.');
  }

  const xOut = new Float64Array(count);
  const yIn = new Float64Array(count);
  const yOut = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    xOut[i] = rawX[i];
    yIn[i] = rawY[i];
  }

  for (let i = 0; i < count; i++) {
    const idx0 = i === 0 ? 0 : i === count - 1 ? count - 3 : i - 1;
    const idx1 = idx0 + 1;
    const idx2 = idx0 + 2;

    const x0 = rawX[idx0];
    const x1 = rawX[idx1];
    const x2 = rawX[idx2];
    const y0 = rawY[idx0];
    const y1 = rawY[idx1];
    const y2 = rawY[idx2];

    if (
      !Number.isFinite(x0) ||
      !Number.isFinite(x1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y0) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(y2)
    ) {
      yOut[i] = NaN;
      continue;
    }

    const d01 = x0 - x1;
    const d02 = x0 - x2;
    const d12 = x1 - x2;
    if (d01 === 0 || d02 === 0 || d12 === 0) {
      yOut[i] = NaN;
      continue;
    }

    if (order === 1) {
      const xi = rawX[i];
      const term0 = (y0 * (2 * xi - x1 - x2)) / (d01 * d02);
      const term1 = (y1 * (2 * xi - x0 - x2)) / (-d01 * d12);
      const term2 = (y2 * (2 * xi - x0 - x1)) / (d02 * d12);
      yOut[i] = term0 + term1 + term2;
    } else {
      const term0 = (2 * y0) / (d01 * d02);
      const term1 = (2 * y1) / (-d01 * d12);
      const term2 = (2 * y2) / (d02 * d12);
      yOut[i] = term0 + term1 + term2;
    }
  }

  return {
    operation: order === 1 ? 'derivative-1' : 'derivative-2',
    label: order === 1 ? '1st Derivative (dy/dx)' : '2nd Derivative (d²y/dx²)',
    x: xOut,
    yInput: yIn,
    yOutput: yOut,
  };
}
