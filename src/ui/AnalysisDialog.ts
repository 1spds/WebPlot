import { makeColumnDataKey, ProjectStore } from '../core/ProjectStore';
import {
  AnalysisColumnSpec,
  SeriesNode,
  TableNode,
} from '../core/types';
import { DataStore } from '../engines/data/DataStore';
import { differentiateSignal, smoothFftLowPass, smoothMovingAverage, smoothSavitzkyGolay } from '../engines/analysis/SignalCalculus';
import { compileCustomFunction } from '../engines/analysis/CustomFunctionEvaluator';

export type AnalysisModelKind =
  | 'linear'
  | 'poly2'
  | 'poly3'
  | 'poly-custom'
  | 'custom-function'
  | 'exp-decay'
  | 'gaussian'
  | 'lorentzian'
  | 'boltzmann'
  | 'damped-sine'
  | 'stats'
  | 'calculus'
  | 'smooth-sg'
  | 'smooth-ma'
  | 'fft-lowpass'
  | 'derivative-1'
  | 'derivative-2';

export type AnalysisMode =
  | AnalysisModelKind
  | 'polynomial'
  | 'nonlinear'
  | 'statistics';

export interface AnalysisDialogOptions {
  store: ProjectStore;
  dataStore: DataStore;
}

interface DataSourceOption {
  id: string;
  label: string;
  xColKey: string;
  yColKey: string;
  graphId?: string;
  layerId?: string;
  bookId?: string;
}

interface FitComputation {
  label: string;
  formulaTex: string;
  params: Array<{ name: string; value: string; error?: string }>;
  rSquared?: number;
  evalFn?: (x: number) => number;
  sampledX?: Float64Array;
  sampledY?: Float64Array;
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-14) continue;
    for (let c = col; c <= n; c++) M[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function computeRSquared(y: number[], yHat: number[]): number {
  const n = y.length;
  if (n < 2) return 1;
  const mean = y.reduce((s, v) => s + v, 0) / n;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (y[i] - mean) ** 2;
    ssRes += (y[i] - yHat[i]) ** 2;
  }
  return ssTot > 1e-15 ? Math.max(0, 1 - ssRes / ssTot) : 1;
}

function runLevenbergMarquardt(
  xs: number[],
  ys: number[],
  p0: number[],
  fn: (x: number, p: number[]) => number,
  maxIter = 80
): { params: number[]; stdErr: number[] } {
  const n = xs.length;
  const m = p0.length;
  let p = [...p0];
  let lambda = 1e-3;

  const cost = (params: number[]) => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const r = ys[i] - fn(xs[i], params);
      s += r * r;
    }
    return s;
  };

  let curCost = cost(p);

  for (let iter = 0; iter < maxIter; iter++) {
    const J: number[][] = Array.from({ length: n }, () => new Array(m).fill(0));
    const rVec: number[] = new Array(n).fill(0);

    for (let i = 0; i < n; i++) {
      const f0 = fn(xs[i], p);
      rVec[i] = ys[i] - f0;
      for (let j = 0; j < m; j++) {
        const eps = Math.max(1e-6, Math.abs(p[j]) * 1e-6);
        const pPlus = [...p];
        pPlus[j] += eps;
        J[i][j] = (fn(xs[i], pPlus) - f0) / eps;
      }
    }

    const JTJ: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
    const JTr: number[] = new Array(m).fill(0);

    for (let j = 0; j < m; j++) {
      for (let k = 0; k < m; k++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += J[i][j] * J[i][k];
        JTJ[j][k] = sum;
      }
      let rSum = 0;
      for (let i = 0; i < n; i++) rSum += J[i][j] * rVec[i];
      JTr[j] = rSum;
    }

    const damped = JTJ.map((row, j) =>
      row.map((val, k) => (j === k ? val * (1 + lambda) + 1e-9 : val))
    );
    const delta = solveLinearSystem(damped, JTr);
    const candidate = p.map((v, j) => v + delta[j]);
    const nextCost = cost(candidate);

    if (Number.isFinite(nextCost) && nextCost < curCost) {
      p = candidate;
      curCost = nextCost;
      lambda = Math.max(1e-7, lambda * 0.35);
      if (Math.hypot(...delta) < 1e-8) break;
    } else {
      lambda = Math.min(1e6, lambda * 4);
    }
  }

  const dof = Math.max(1, n - m);
  const s2 = curCost / dof;
  const stdErr = new Array<number>(m).fill(0);
  const JFinal: number[][] = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let i = 0; i < n; i++) {
    const f0 = fn(xs[i], p);
    for (let j = 0; j < m; j++) {
      const eps = Math.max(1e-6, Math.abs(p[j]) * 1e-6);
      const pPlus = [...p];
      pPlus[j] += eps;
      JFinal[i][j] = (fn(xs[i], pPlus) - f0) / eps;
    }
  }
  const JTJ: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    for (let k = 0; k < m; k++) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += JFinal[i][j] * JFinal[i][k];
      JTJ[j][k] = j === k ? sum + 1e-12 : sum;
    }
  }
  for (let j = 0; j < m; j++) {
    const ej = new Array<number>(m).fill(0);
    ej[j] = 1;
    const col = solveLinearSystem(JTJ, ej);
    stdErr[j] = Math.sqrt(Math.max(0, col[j] * s2));
  }

  return { params: p, stdErr };
}

export class AnalysisDialog {
  private store: ProjectStore;
  private dataStore: DataStore;
  private backdrop: HTMLDivElement;
  private sourceSelect: HTMLSelectElement;
  private modelSelect: HTMLSelectElement;
  private rangeCheckbox: HTMLInputElement;
  private previewPre: HTMLPreElement;
  private polynomialDegree: HTMLInputElement;
  private polynomialDegreeField: HTMLDivElement;
  private customExpression: HTMLInputElement;
  private customExpressionField: HTMLDivElement;
  private parameterControls: HTMLDivElement;
  private parameterRows: Array<{ name: string; input: HTMLInputElement; fixed: HTMLInputElement }> = [];
  private fitControlKey = '';
  private applyButton!: HTMLButtonElement;
  private sources: DataSourceOption[] = [];
  private currentResult: FitComputation | null = null;

  constructor(options: AnalysisDialogOptions) {
    this.store = options.store;
    this.dataStore = options.dataStore;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'ow-modal-backdrop';
    this.backdrop.style.display = 'none';

    const modal = document.createElement('div');
    modal.className = 'ow-modal';

    const header = document.createElement('div');
    header.className = 'ow-modal-header';
    header.innerHTML = `<strong>Curve Fitting &amp; Mathematical Analysis</strong>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ow-icon-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'ow-modal-body';

    this.sourceSelect = document.createElement('select');
    this.sourceSelect.className = 'ow-input';

    this.modelSelect = document.createElement('select');
    this.modelSelect.className = 'ow-input';
    this.modelSelect.innerHTML = `
      <option value="linear">Linear Fit: y = a + b·x</option>
      <option value="poly2">Polynomial Fit (Order 2): y = c₀ + c₁x + c₂x²</option>
      <option value="poly3">Polynomial Fit (Order 3): y = c₀ + c₁x + c₂x² + c₃x³</option>
      <option value="poly-custom">Enter Polynomial Order…</option>
      <option value="exp-decay">Exponential Decay: y = y₀ + A·exp(-x/τ)</option>
      <option value="gaussian">Gaussian Peak: y = y₀ + A·exp(-(x-x_c)² / 2w²)</option>
      <option value="lorentzian">Lorentzian Peak: y = y₀ + A / (1 + ((x-x_c)/γ)²)</option>
      <option value="boltzmann">Boltzmann Sigmoid</option>
      <option value="damped-sine">Damped Sine: y = y₀ + A·exp(-x/τ)·sin(ωx + φ)</option>
      <option value="custom-function">Enter Custom Function…</option>
      <option value="stats">Descriptive Statistics &amp; Area Integral</option>
      <option value="calculus">Calculus: Numerical Integral ∫y dx &amp; Derivative dy/dx</option>
      <option value="smooth-sg">Savitzky-Golay Smoothing (9 points, order 2)</option>
      <option value="smooth-ma">Moving Average Smoothing (7 points)</option>
      <option value="fft-lowpass">FFT Low-Pass Smoothing (15% Nyquist)</option>
      <option value="derivative-1">First Derivative dy/dx</option>
      <option value="derivative-2">Second Derivative d²y/dx²</option>
    `;

    this.polynomialDegree = document.createElement('input');
    this.polynomialDegree.type = 'number'; this.polynomialDegree.min = '1'; this.polynomialDegree.max = '12'; this.polynomialDegree.step = '1'; this.polynomialDegree.value = '4';
    this.polynomialDegreeField = this.makeField('Polynomial degree (1–12)', this.polynomialDegree);
    this.customExpression = document.createElement('input');
    this.customExpression.type = 'text'; this.customExpression.className = 'ow-input'; this.customExpression.value = 'a * exp(-x / tau) + c'; this.customExpression.placeholder = 'y = a * exp(-x / tau) + c';
    this.customExpressionField = this.makeField('Custom equation y = f(x, parameters)', this.customExpression);
    this.parameterControls = document.createElement('div'); this.parameterControls.className = 'ow-fit-parameters';

    this.rangeCheckbox = document.createElement('input');
    this.rangeCheckbox.type = 'checkbox';
    this.rangeCheckbox.id = 'ow-use-active-range';

    const rangeRow = document.createElement('label');
    rangeRow.className = 'ow-checkbox-row';
    rangeRow.append(
      this.rangeCheckbox,
      document.createTextNode(' Restrict analysis to active Range Selector [x1, x2]')
    );

    this.previewPre = document.createElement('pre');
    this.previewPre.className = 'ow-fit-preview';

    body.append(
      this.makeField('Input Data Series / Sheet Columns', this.sourceSelect),
      this.makeField('Analysis / Fit Model', this.modelSelect),
      this.polynomialDegreeField,
      this.customExpressionField,
      this.parameterControls,
      rangeRow,
      this.previewPre
    );

    const footer = document.createElement('div');
    footer.className = 'ow-modal-footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ow-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => this.close());

    this.applyButton = document.createElement('button');
    this.applyButton.type = 'button';
    this.applyButton.className = 'ow-btn ow-btn-primary';
    this.applyButton.textContent = 'Apply & Generate Report';
    this.applyButton.addEventListener('click', () => this.applyAnalysis());

    footer.append(cancelBtn, this.applyButton);
    modal.append(header, body, footer);
    this.backdrop.appendChild(modal);
    document.body.appendChild(this.backdrop);

    this.sourceSelect.addEventListener('change', () => this.recomputePreview());
    this.modelSelect.addEventListener('change', () => this.recomputePreview());
    this.polynomialDegree.addEventListener('input', () => this.recomputePreview());
    this.customExpression.addEventListener('input', () => this.recomputePreview());
    this.rangeCheckbox.addEventListener('change', () => this.recomputePreview());
  }

  private makeField(label: string, control: HTMLElement): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'ow-field';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    wrap.append(lbl, control);
    return wrap;
  }

  public open(defaultMode?: AnalysisMode): void {
    const aliasMap: Record<AnalysisMode, AnalysisModelKind> = {
      linear: 'linear',
      polynomial: 'poly2',
      poly2: 'poly2',
      poly3: 'poly3',
      'poly-custom': 'poly-custom',
      'custom-function': 'custom-function',
      nonlinear: 'damped-sine',
      'exp-decay': 'exp-decay',
      gaussian: 'gaussian',
      lorentzian: 'lorentzian',
      boltzmann: 'boltzmann',
      'damped-sine': 'damped-sine',
      statistics: 'stats',
      stats: 'stats',
      calculus: 'calculus',
      'smooth-sg': 'smooth-sg',
      'smooth-ma': 'smooth-ma',
      'fft-lowpass': 'fft-lowpass',
      'derivative-1': 'derivative-1',
      'derivative-2': 'derivative-2',
    };
    if (defaultMode) {
      this.modelSelect.value = aliasMap[defaultMode];
    }

    this.sources = this.collectDataSources();
    this.sourceSelect.innerHTML = '';
    for (const src of this.sources) {
      const opt = document.createElement('option');
      opt.value = src.id;
      opt.textContent = src.label;
      this.sourceSelect.appendChild(opt);
    }

    const graph = this.store.getActiveGraph();
    const activeRange = graph ? this.store.getRangeSelection(graph.id) : null;
    this.rangeCheckbox.checked = Boolean(activeRange);
    this.rangeCheckbox.disabled = !activeRange;

    this.recomputePreview();
    this.backdrop.style.display = 'flex';
  }

  public close(): void {
    this.backdrop.style.display = 'none';
  }

  private collectDataSources(): DataSourceOption[] {
    const list: DataSourceOption[] = [];
    const defaultBookId = this.store.getWorkbooks()[0]?.id;

    // 1. Active Graph series first
    const graph = this.store.getActiveGraph();
    if (graph) {
      for (const layer of graph.layers) {
        for (const s of layer.series) {
          const parsedBookId = s.yCol.split(':')[0] || defaultBookId;
          list.push({
            id: `series:${s.id}`,
            label: `${graph.name} (${layer.name ?? layer.id}) → ${s.name}`,
            xColKey: s.xCol,
            yColKey: s.yCol,
            graphId: graph.id,
            layerId: layer.id,
            bookId: parsedBookId,
          });
        }
      }
    }

    // 2. Active Workbook columns
    const activeSheet = this.store.getActiveSheet();
    if (activeSheet) {
      const { book, sheet } = activeSheet;
      const xCol =
        sheet.columns.find((c) => c.role === 'X') ?? sheet.columns[0];
      const yCols = sheet.columns.filter(
        (c) => c.id !== xCol?.id && (c.role === 'Y' || c.role === 'Z')
      );
      if (xCol) {
        for (const yc of yCols) {
          list.push({
            id: `sheet:${yc.id}`,
            label: `${book.name}!${sheet.name}: ${yc.shortName}${yc.longName ? ` (${yc.longName})` : ''} vs ${xCol.shortName}`,
            xColKey: makeColumnDataKey(book.id, sheet.id, xCol.id),
            yColKey: makeColumnDataKey(book.id, sheet.id, yc.id),
            bookId: book.id,
          });
        }
      }
    }

    return list;
  }

  private getFilteredXY(): {
    source: DataSourceOption;
    xs: number[];
    ys: number[];
  } | null {
    const source =
      this.sources.find((s) => s.id === this.sourceSelect.value) ??
      this.sources[0];
    if (!source) return null;

    const xArr = this.dataStore.getColumn(source.xColKey);
    const yArr = this.dataStore.getColumn(source.yColKey);
    if (!xArr || !yArr) return null;

    const graph = this.store.getActiveGraph();
    const range =
      this.rangeCheckbox.checked && graph
        ? this.store.getRangeSelection(graph.id, source.layerId)
        : null;

    const xs: number[] = [];
    const ys: number[] = [];
    const count = Math.min(xArr.length, yArr.length);

    for (let i = 0; i < count; i++) {
      const xv = xArr[i];
      const yv = yArr[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
      if (range && (xv < range.x1 || xv > range.x2)) continue;
      xs.push(xv);
      ys.push(yv);
    }

    return { source, xs, ys };
  }

  private recomputePreview(): void {
    const data = this.getFilteredXY();
    const model = this.modelSelect.value as AnalysisModelKind;
    this.syncFitControls(model, data?.xs ?? [], data?.ys ?? []);
    if (!data || data.xs.length < 2) {
      this.currentResult = null;
      this.applyButton.disabled = true;
      this.previewPre.textContent = 'Insufficient numeric points in selected range.';
      return;
    }

    let result: FitComputation;
    try {
      result = this.evaluateModel(model, data.xs, data.ys);
      result.params = result.params.map((param, index) => this.parameterRows[index]?.fixed.checked
        ? { ...param, value: `${param.value} (fixed)`, error: undefined }
        : param);
    } catch (error) {
      this.currentResult = null;
      this.applyButton.disabled = true;
      this.previewPre.textContent = error instanceof Error ? error.message : 'Could not run this analysis.';
      return;
    }
    this.currentResult = result;
    this.applyButton.disabled = false;

    const lines = [
      `Model: ${result.label}  (N = ${data.xs.length})`,
      ...(result.rSquared !== undefined
        ? [`R² = ${result.rSquared.toFixed(6)}`]
        : []),
      '----------------------------------------',
      ...result.params.map((p) =>
        p.error
          ? `${p.name.padEnd(10)} = ${p.value} ± ${p.error}`
          : `${p.name.padEnd(10)} = ${p.value}`
      ),
    ];
    this.previewPre.textContent = lines.join('\n');
  }

  private evaluateModel(
    model: AnalysisModelKind,
    xs: number[],
    ys: number[]
  ): FitComputation {
    const n = xs.length;
    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);

    if (model === 'stats') {
      const mean = ys.reduce((s, v) => s + v, 0) / n;
      const variance =
        ys.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1);
      const sd = Math.sqrt(variance);
      const sem = sd / Math.sqrt(n);
      const sorted = [...ys].sort((a, b) => a - b);
      const median =
        n % 2 === 1
          ? sorted[(n - 1) / 2]
          : 0.5 * (sorted[n / 2 - 1] + sorted[n / 2]);

      const pairs = xs
        .map((x, i) => ({ x, y: ys[i] }))
        .sort((a, b) => a.x - b.x);
      let area = 0;
      for (let i = 1; i < pairs.length; i++) {
        area +=
          0.5 * (pairs[i].y + pairs[i - 1].y) * (pairs[i].x - pairs[i - 1].x);
      }

      return {
        label: 'Descriptive Statistics',
        formulaTex: '$\\mu, \\sigma, \\int y\\,dx$',
        params: [
          { name: 'N', value: String(n) },
          { name: 'Mean', value: mean.toPrecision(6) },
          { name: 'SD', value: sd.toPrecision(6) },
          { name: 'SEM', value: sem.toPrecision(6) },
          { name: 'Median', value: median.toPrecision(6) },
          { name: 'Min / Max', value: `${yMin.toPrecision(4)} / ${yMax.toPrecision(4)}` },
          { name: 'Area', value: area.toPrecision(6) },
        ],
      };
    }

    if (model === 'calculus') {
      const pairs = xs
        .map((x, i) => ({ x, y: ys[i] }))
        .sort((a, b) => a.x - b.x);

      let integral = 0;
      let arcLength = 0;
      let minDeriv = Infinity;
      let maxDeriv = -Infinity;
      let minDerivX = pairs[0].x;
      let maxDerivX = pairs[0].x;

      for (let i = 0; i < pairs.length; i++) {
        if (i > 0) {
          const dx = pairs[i].x - pairs[i - 1].x;
          const dy = pairs[i].y - pairs[i - 1].y;
          integral += 0.5 * (pairs[i].y + pairs[i - 1].y) * dx;
          arcLength += Math.hypot(dx, dy);
        }
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(pairs.length - 1, i + 1);
        const spanX = pairs[i1].x - pairs[i0].x;
        if (Math.abs(spanX) > 1e-12) {
          const deriv = (pairs[i1].y - pairs[i0].y) / spanX;
          if (deriv < minDeriv) {
            minDeriv = deriv;
            minDerivX = pairs[i].x;
          }
          if (deriv > maxDeriv) {
            maxDeriv = deriv;
            maxDerivX = pairs[i].x;
          }
        }
      }

      const xSpan = pairs[pairs.length - 1].x - pairs[0].x;
      const avgSlope =
        Math.abs(xSpan) > 1e-12
          ? (pairs[pairs.length - 1].y - pairs[0].y) / xSpan
          : 0;

      return {
        label: 'Calculus Analysis',
        formulaTex: '$\\int y\\,dx,\\; \\frac{dy}{dx}$',
        params: [
          { name: '∫ y dx', value: integral.toPrecision(6) },
          { name: 'Avg dy/dx', value: avgSlope.toPrecision(5) },
          { name: 'Max dy/dx', value: `${maxDeriv.toPrecision(5)} (@ x=${maxDerivX.toPrecision(4)})` },
          { name: 'Min dy/dx', value: `${minDeriv.toPrecision(5)} (@ x=${minDerivX.toPrecision(4)})` },
          { name: 'Arc Len', value: arcLength.toPrecision(6) },
        ],
      };
    }

    if (model === 'smooth-sg' || model === 'smooth-ma' || model === 'fft-lowpass' || model === 'derivative-1' || model === 'derivative-2') {
      const pairs = xs.map((x, i) => ({ x, y: ys[i] })).sort((a, b) => a.x - b.x);
      const xData = Float64Array.from(pairs.map((pair) => pair.x));
      const yData = Float64Array.from(pairs.map((pair) => pair.y));
      const transformed = model === 'smooth-sg'
        ? smoothSavitzkyGolay(xData, yData, 9, 2)
        : model === 'smooth-ma'
          ? smoothMovingAverage(xData, yData, 7)
          : model === 'fft-lowpass'
            ? smoothFftLowPass(xData, yData, 0.15)
            : differentiateSignal(xData, yData, model === 'derivative-1' ? 1 : 2);
      return {
        label: transformed.label,
        formulaTex: model === 'smooth-sg' ? 'Savitzky-Golay local polynomial smoothing' : model === 'smooth-ma' ? 'Centered moving average' : model === 'fft-lowpass' ? 'FFT low-pass on a uniform X grid' : model === 'derivative-1' ? '$dy/dx$ (three-point Lagrange)' : '$d^2y/dx^2$ (three-point Lagrange)',
        params: [
          { name: 'Points', value: String(transformed.x.length) },
          { name: 'Method', value: transformed.label },
          ...(model === 'fft-lowpass' ? [{ name: 'Grid', value: 'Uniform X interpolation; reflected boundary padding' }] : []),
        ],
        sampledX: transformed.x,
        sampledY: transformed.yOutput,
      };
    }

    if (model === 'linear' || model === 'poly2' || model === 'poly3' || model === 'poly-custom') {
      const customDegree = Number(this.polynomialDegree.value);
      if (model === 'poly-custom' && (!Number.isInteger(customDegree) || customDegree < 1 || customDegree > 12)) {
        throw new Error('Choose a polynomial degree from 1 to 12.');
      }
      const deg = model === 'linear' ? 1 : model === 'poly2' ? 2 : model === 'poly3' ? 3 : customDegree;
      if (n <= deg) throw new Error(`Polynomial degree ${deg} needs at least ${deg + 1} valid data points.`);
      const m = deg + 1;
      const A: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
      const b: number[] = new Array(m).fill(0);

      for (let r = 0; r < m; r++) {
        for (let c = 0; c < m; c++) {
          let sum = 0;
          for (let i = 0; i < n; i++) sum += xs[i] ** (r + c);
          A[r][c] = sum;
        }
        let bSum = 0;
        for (let i = 0; i < n; i++) bSum += ys[i] * xs[i] ** r;
        b[r] = bSum;
      }

      const coeffs = solveLinearSystem(A, b);
      const evalFn = (x: number) =>
        coeffs.reduce((acc, c, k) => acc + c * x ** k, 0);
      const r2 = computeRSquared(ys, xs.map(evalFn));

      return {
        label: deg === 1 ? 'Linear Fit' : `Polynomial Fit (Order ${deg})`,
        formulaTex:
          deg === 1 ? '$y = a + bx$' : `$y = \\sum_{k=0}^{${deg}} c_k x^k$`,
        rSquared: r2,
        evalFn,
        params: coeffs.map((c, idx) => ({
          name: deg === 1 ? (idx === 0 ? 'Intercept' : 'Slope') : `c_${idx}`,
          value: c.toPrecision(6),
        })),
      };
    }

    if (model === 'custom-function') {
      const compiled = compileCustomFunction(this.customExpression.value);
      if (!compiled.paramNames.length) throw new Error('Add at least one parameter such as a or tau to the custom equation.');
      const p0 = this.parameterRows.map((row) => Number(row.input.value));
      if (p0.some((value) => !Number.isFinite(value))) throw new Error('Enter a finite starting value for every custom parameter.');
      const { params, stdErr } = this.fitNonlinear(xs, ys, p0, compiled.evaluate);
      const evalFn = (x: number) => compiled.evaluate(x, params);
      return {
        label: 'Custom Curve Fit', formulaTex: `y = ${compiled.normalizedExpression}`,
        rSquared: computeRSquared(ys, xs.map(evalFn)), evalFn,
        params: compiled.paramNames.map((name, index) => ({ name, value: params[index].toPrecision(6), error: this.parameterRows[index]?.fixed.checked ? undefined : stdErr[index].toPrecision(3) })),
      };
    }

    if (model === 'exp-decay') {
      const tau0 = Math.max(1e-4, (xMax - xMin) / 3);
      const p0 = [yMin, yMax - yMin, tau0];
      const fn = (x: number, p: number[]) =>
        p[0] + p[1] * Math.exp(-(x - xMin) / Math.max(1e-7, p[2]));
      const { params, stdErr } = this.fitNonlinear(xs, ys, p0, fn);
      const evalFn = (x: number) => fn(x, params);
      return {
        label: 'Exponential Decay',
        formulaTex: '$y = y_0 + A e^{-(x-x_0)/\\tau}$',
        rSquared: computeRSquared(ys, xs.map(evalFn)),
        evalFn,
        params: [
          { name: 'y0', value: params[0].toPrecision(5), error: stdErr[0].toPrecision(3) },
          { name: 'A', value: params[1].toPrecision(5), error: stdErr[1].toPrecision(3) },
          { name: 'tau', value: params[2].toPrecision(5), error: stdErr[2].toPrecision(3) },
        ],
      };
    }

    if (model === 'gaussian') {
      let peakIdx = 0;
      for (let i = 1; i < n; i++) {
        if (ys[i] > ys[peakIdx]) peakIdx = i;
      }
      const p0 = [
        yMin,
        ys[peakIdx] - yMin,
        xs[peakIdx],
        Math.max(1e-4, (xMax - xMin) / 6),
      ];
      const fn = (x: number, p: number[]) =>
        p[0] + p[1] * Math.exp(-((x - p[2]) ** 2) / (2 * Math.max(1e-8, p[3] ** 2)));
      const { params, stdErr } = this.fitNonlinear(xs, ys, p0, fn);
      const evalFn = (x: number) => fn(x, params);
      const fwhm = Math.abs(params[3]) * 2.35482;
      return {
        label: 'Gaussian Peak Fit',
        formulaTex: '$y = y_0 + A e^{-(x-x_c)^2 / 2w^2}$',
        rSquared: computeRSquared(ys, xs.map(evalFn)),
        evalFn,
        params: [
          { name: 'y0', value: params[0].toPrecision(5), error: stdErr[0].toPrecision(3) },
          { name: 'A', value: params[1].toPrecision(5), error: stdErr[1].toPrecision(3) },
          { name: 'x_c', value: params[2].toPrecision(5), error: stdErr[2].toPrecision(3) },
          { name: 'FWHM', value: fwhm.toPrecision(5) },
        ],
      };
    }

    if (model === 'lorentzian') {
      let peakIdx = 0;
      for (let i = 1; i < n; i++) if (ys[i] > ys[peakIdx]) peakIdx = i;
      const p0 = [yMin, ys[peakIdx] - yMin, xs[peakIdx], Math.max(1e-4, (xMax - xMin) / 8)];
      const fn = (x: number, p: number[]) => p[0] + p[1] / (1 + ((x - p[2]) / Math.max(1e-8, Math.abs(p[3]))) ** 2);
      const { params, stdErr } = this.fitNonlinear(xs, ys, p0, fn);
      const evalFn = (x: number) => fn(x, params);
      return {
        label: 'Lorentzian Peak Fit',
        formulaTex: '$y = y_0 + A/(1 + ((x-x_c)/\\gamma)^2)$',
        rSquared: computeRSquared(ys, xs.map(evalFn)),
        evalFn,
        params: [
          { name: 'y0', value: params[0].toPrecision(5), error: stdErr[0].toPrecision(3) },
          { name: 'A', value: params[1].toPrecision(5), error: stdErr[1].toPrecision(3) },
          { name: 'x_c', value: params[2].toPrecision(5), error: stdErr[2].toPrecision(3) },
          { name: 'FWHM', value: (2 * Math.abs(params[3])).toPrecision(5) },
        ],
      };
    }

    if (model === 'boltzmann') {
      const direction = ys[n - 1] >= ys[0] ? -1 : 1;
      const p0 = [yMin, yMax - yMin, 0.5 * (xMin + xMax), direction * Math.max(1e-4, (xMax - xMin) / 10)];
      const fn = (x: number, p: number[]) => p[0] + p[1] / (1 + Math.exp(Math.max(-60, Math.min(60, (x - p[2]) / (Math.sign(p[3] || 1) * Math.max(1e-7, Math.abs(p[3])))))));
      const { params, stdErr } = this.fitNonlinear(xs, ys, p0, fn, 120);
      const evalFn = (x: number) => fn(x, params);
      return {
        label: 'Boltzmann Sigmoidal Fit',
        formulaTex: '$y = y_0 + A/(1 + e^{(x-x_0)/k})$',
        rSquared: computeRSquared(ys, xs.map(evalFn)),
        evalFn,
        params: [
          { name: 'y0', value: params[0].toPrecision(5), error: stdErr[0].toPrecision(3) },
          { name: 'A', value: params[1].toPrecision(5), error: stdErr[1].toPrecision(3) },
          { name: 'x0', value: params[2].toPrecision(5), error: stdErr[2].toPrecision(3) },
          { name: 'k', value: params[3].toPrecision(5), error: stdErr[3].toPrecision(3) },
        ],
      };
    }

    const span = Math.max(1e-4, xMax - xMin);
    const p0 = [
      0.5 * (yMax + yMin),
      0.5 * (yMax - yMin),
      span * 0.5,
      (2 * Math.PI * 3) / span,
      0.2,
    ];
    const fn = (x: number, p: number[]) =>
      p[0] +
      p[1] *
        Math.exp(-Math.max(0, x - xMin) / Math.max(1e-6, p[2])) *
        Math.sin(p[3] * x + p[4]);
    const { params, stdErr } = this.fitNonlinear(xs, ys, p0, fn, 100);
    const evalFn = (x: number) => fn(x, params);

    return {
      label: 'Damped Sine Fit',
      formulaTex: '$y = y_0 + A e^{-t/\\tau}\\sin(\\omega t + \\phi)$',
      rSquared: computeRSquared(ys, xs.map(evalFn)),
      evalFn,
      params: [
        { name: 'y0', value: params[0].toPrecision(4), error: stdErr[0].toPrecision(2) },
        { name: 'A', value: params[1].toPrecision(4), error: stdErr[1].toPrecision(2) },
        { name: 'tau', value: params[2].toPrecision(4), error: stdErr[2].toPrecision(2) },
        { name: 'omega', value: params[3].toPrecision(4), error: stdErr[3].toPrecision(2) },
        { name: 'phi', value: params[4].toPrecision(4), error: stdErr[4].toPrecision(2) },
      ],
    };
  }

  private syncFitControls(model: AnalysisModelKind, xs: number[], ys: number[]): void {
    this.polynomialDegreeField.style.display = model === 'poly-custom' ? '' : 'none';
    this.customExpressionField.style.display = model === 'custom-function' ? '' : 'none';
    const key = `${model}:${model === 'custom-function' ? this.customExpression.value : ''}`;
    if (key === this.fitControlKey) return;
    this.fitControlKey = key;
    this.parameterRows = [];
    this.parameterControls.replaceChildren();

    let names: string[] = [];
    if (model === 'exp-decay') names = ['y0', 'A', 'tau'];
    else if (model === 'gaussian') names = ['y0', 'A', 'xc', 'w'];
    else if (model === 'lorentzian') names = ['y0', 'A', 'xc', 'gamma'];
    else if (model === 'boltzmann') names = ['y0', 'A', 'x0', 'k'];
    else if (model === 'damped-sine') names = ['y0', 'A', 'tau', 'omega', 'phi'];
    else if (model === 'custom-function') {
      try { names = compileCustomFunction(this.customExpression.value).paramNames; }
      catch { this.parameterControls.textContent = 'Enter a valid expression to configure its parameters.'; return; }
    }
    if (!names.length) return;

    const heading = document.createElement('strong'); heading.textContent = 'Starting values and fixed parameters';
    this.parameterControls.appendChild(heading);
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 1;
    const xMin = xs.length ? Math.min(...xs) : 0;
    const xMax = xs.length ? Math.max(...xs) : 1;
    const span = Math.max(1e-4, xMax - xMin);
    const guesses: Record<string, number> = {
      y0: minY, A: maxY - minY, tau: span / 3, xc: xs.length ? xs[ys.indexOf(maxY)] ?? (xMin + xMax) / 2 : 0,
      w: span / 6, gamma: span / 8, x0: (xMin + xMax) / 2, k: (ys.length > 1 && ys[ys.length - 1] >= ys[0] ? -1 : 1) * span / 10,
      omega: (2 * Math.PI * 3) / span, phi: 0.2,
    };
    for (const name of names) {
      const row = document.createElement('div'); row.className = 'fit-parameter-row';
      const valueInput = document.createElement('input'); valueInput.type = 'number'; valueInput.step = 'any'; valueInput.className = 'ow-input'; valueInput.value = String(guesses[name] ?? 1);
      const fixedInput = document.createElement('input'); fixedInput.type = 'checkbox';
      const fixedLabel = document.createElement('label'); fixedLabel.className = 'fit-fixed-control'; fixedLabel.append(fixedInput, document.createTextNode(' Fixed'));
      const label = document.createElement('label'); label.textContent = name; label.append(valueInput);
      row.append(label, fixedLabel); this.parameterControls.appendChild(row);
      this.parameterRows.push({ name, input: valueInput, fixed: fixedInput });
      valueInput.addEventListener('input', () => this.recomputePreview());
      fixedInput.addEventListener('change', () => this.recomputePreview());
    }
  }

  private fitNonlinear(
    xs: number[],
    ys: number[],
    autoGuess: number[],
    fn: (x: number, p: number[]) => number,
    maxIter = 80
  ): { params: number[]; stdErr: number[] } {
    const initial = autoGuess.map((guess, index) => {
      const input = this.parameterRows[index]?.input;
      if (!input || input.value.trim() === '') return guess;
      const value = Number(input.value);
      if (!Number.isFinite(value)) throw new Error(`Enter a finite starting value for parameter ${this.parameterRows[index].name}.`);
      return value;
    });
    const fixed = initial.map((_, index) => Boolean(this.parameterRows[index]?.fixed.checked));
    const freeIndices = initial.map((_, index) => index).filter((index) => !fixed[index]);
    if (!freeIndices.length) return { params: initial, stdErr: initial.map(() => 0) };
    const reducedFn = (x: number, free: number[]): number => {
      const full = [...initial];
      freeIndices.forEach((paramIndex, index) => { full[paramIndex] = free[index]; });
      return fn(x, full);
    };
    const fitted = runLevenbergMarquardt(xs, ys, freeIndices.map((index) => initial[index]), reducedFn, maxIter);
    const params = [...initial]; const stdErr = initial.map(() => 0);
    freeIndices.forEach((paramIndex, index) => { params[paramIndex] = fitted.params[index]; stdErr[paramIndex] = fitted.stdErr[index]; });
    return { params, stdErr };
  }

  private applyAnalysis(): void {
    const data = this.getFilteredXY();
    const res = this.currentResult;
    if (!data || !res) {
      this.close();
      return;
    }

    const { source, xs } = data;
    const stamp = Date.now();
    const targetBook =
      this.store.getWorkbooks().find((b) => b.id === source.bookId) ??
      this.store.getWorkbooks()[0];

    let fittedSeries: SeriesNode | undefined;
    let fitX: Float64Array | undefined;
    let fitY: Float64Array | undefined;

    if (res.sampledX && res.sampledY) {
      fitX = res.sampledX;
      fitY = res.sampledY;
    } else if (res.evalFn) {
      const xMin = Math.min(...xs);
      const xMax = Math.max(...xs);
      const steps = 240;
      fitX = new Float64Array(steps);
      fitY = new Float64Array(steps);
      for (let i = 0; i < steps; i++) {
        const xv = xMin + (i / (steps - 1)) * (xMax - xMin);
        fitX[i] = xv;
        fitY[i] = res.evalFn(xv);
      }

    }

    if (fitX && fitY) {
      const xColKey = `fit:${stamp}:x`;
      const yColKey = `fit:${stamp}:y`;
      this.dataStore.setColumn(xColKey, fitX);
      this.dataStore.setColumn(yColKey, fitY);
      fittedSeries = {
        id: `series-fit-${stamp}`,
        type: 'series',
        name: res.label,
        xCol: xColKey,
        yCol: yColKey,
        plotType: 'line',
        styleOverrides: { strokeColor: '#dc2626', strokeWidth: 2.25, showMarkers: false },
      };
    }

    const rows: string[][] = [['Parameter', 'Value']];
    if (res.rSquared !== undefined) {
      rows.push(['$R^2$', res.rSquared.toFixed(6)]);
    }
    for (const p of res.params) {
      rows.push([p.name, p.error ? `${p.value} ± ${p.error}` : p.value]);
    }

    const summaryTable: TableNode = {
      id: `table-fit-${stamp}`,
      type: 'table',
      title: `${res.label}: ${res.formulaTex}`,
      anchor: { space: 'layer', x: 0.54, y: 0.08 },
      rows,
      showBorder: true,
    };

    const activeGraph = this.store.getActiveGraph();
    const targetGraphId = source.graphId ?? activeGraph?.id;
    const targetLayerId =
      source.layerId ??
      (targetGraphId
        ? this.store.getGraphs().find((g) => g.id === targetGraphId)?.activeLayerId
        : undefined);

    if (targetBook) {
      const paramTextCells: Record<number, string> = {};
      const valTextCells: Record<number, string> = {};
      rows.slice(1).forEach((row, idx) => {
        paramTextCells[idx] = row[0];
        valTextCells[idx] = row[1];
      });

      const reportCols: AnalysisColumnSpec[] = [
        {
          shortName: 'A',
          role: 'None',
          longName: 'Parameter',
          units: '',
          comments: res.label,
          textCells: paramTextCells,
        },
        {
          shortName: 'B',
          role: 'None',
          longName: 'Value',
          units: '',
          comments: '',
          textCells: valTextCells,
        },
      ];

      this.store.dispatch({
        type: 'UPSERT_ANALYSIS_OUTPUT',
        payload: {
          bookId: targetBook.id,
          reportSheet: {
            sheetName: 'FitReport1',
            rowCount: Math.max(1, rows.length - 1),
            columns: reportCols,
          },
          curveSheet:
            fitX && fitY
              ? {
                  sheetName: 'FitCurve1',
                  rowCount: fitX.length,
                  columns: [
                    {
                      shortName: 'A',
                      role: 'X',
                      longName: 'Fit X',
                      units: '',
                      comments: res.label,
                      numericData: fitX,
                    },
                    {
                      shortName: 'B',
                      role: 'Y',
                      longName: res.label,
                      units: '',
                      comments: '',
                      numericData: fitY,
                    },
                  ],
                }
              : undefined,
          graphId: targetGraphId,
          layerId: targetLayerId,
          fittedSeries,
          summaryTable,
          activateReportSheet: !targetGraphId,
        },
      });
    } else if (targetGraphId && targetLayerId) {
      this.store.mutateGraph((g) => {
        const layer = g.layers.find((l) => l.id === targetLayerId);
        if (!layer) return;
        if (fittedSeries) layer.series.push(fittedSeries);
        layer.annotations.push(summaryTable);
      });
    }

    this.close();
  }
}
