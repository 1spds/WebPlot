import { ProjectStore } from '../core/ProjectStore';
import { ToolMode } from '../core/types';

export interface StatusBarOptions {
  container: HTMLElement;
  store: ProjectStore;
  onRescale: () => void;
  onOpenFitDialog: () => void;
}

const TOOL_HINTS: Record<ToolMode, string> = {
  select:
    'Select: Click curves/boxes or drag handles | Drag empty canvas to pan | Shift+Drag to marquee zoom | Double-click to rescale',
  'scale-in': 'Scale In: Drag a rectangle over the plot to zoom into that region',
  'scale-out': 'Scale Out: Click the plot to restore the previous axis bounds',
  'range-select':
    'Range Selector: Drag horizontally across data to isolate analysis interval [x1, x2]',
  'draw-arrow': 'Arrow Callout: Click and drag to place a pinned arrow',
  'draw-line': 'Reference Line: Click and drag to draw a reference line',
  'add-text':
    'Text Tool: Click on the graph to place an annotation (supports $LaTeX$)',
  'add-equation': 'Equation Tool: Click to place an editable LaTeX math annotation',
  'data-reader':
    'Data Reader: Hover or click curves for interpolated (X, Y) data coordinates',
  'data-highlight': 'Data Highlighter: Click a plotted point to toggle a persistent highlight marker',
  'surface-rotate': 'Rotate 3D: Drag the surface to change azimuth and elevation',
};

function fmtCoord(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0.0000';
  const abs = Math.abs(v);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) return v.toExponential(4);
  return v.toFixed(4);
}

export class StatusBar {
  private root: HTMLElement;
  private store: ProjectStore;
  private hintEl: HTMLSpanElement;
  private coordEl: HTMLSpanElement;
  private rangeBadgeEl: HTMLDivElement;
  private rangeTextEl: HTMLSpanElement;
  private rescaleBtn: HTMLButtonElement;
  private actionHint = '';
  private hintTimer: number | undefined;

  constructor(options: StatusBarOptions) {
    this.store = options.store;

    this.root = document.createElement('footer');
    this.root.className = 'ow-statusbar';

    this.hintEl = document.createElement('span');
    this.hintEl.className = 'ow-status-hint';

    this.rangeBadgeEl = document.createElement('div');
    this.rangeBadgeEl.className = 'ow-status-range';
    this.rangeBadgeEl.style.display = 'none';

    this.rangeTextEl = document.createElement('span');

    const fitRangeBtn = document.createElement('button');
    fitRangeBtn.type = 'button';
    fitRangeBtn.className = 'ow-status-mini-btn';
    fitRangeBtn.textContent = 'Fit Range';
    fitRangeBtn.addEventListener('click', () => options.onOpenFitDialog());

    const clearRangeBtn = document.createElement('button');
    clearRangeBtn.type = 'button';
    clearRangeBtn.className = 'ow-status-mini-btn';
    clearRangeBtn.textContent = '×';
    clearRangeBtn.title = 'Clear Active Range';
    clearRangeBtn.addEventListener('click', () =>
      this.store.setRangeSelection(null)
    );

    this.rangeBadgeEl.append(this.rangeTextEl, fitRangeBtn, clearRangeBtn);

    const rightGroup = document.createElement('div');
    rightGroup.className = 'ow-status-right';

    this.coordEl = document.createElement('span');
    this.coordEl.className = 'ow-status-coords';
    this.coordEl.textContent = 'X: —   Y: —';

    this.rescaleBtn = document.createElement('button');
    this.rescaleBtn.type = 'button';
    this.rescaleBtn.className = 'ow-status-mini-btn';
    this.rescaleBtn.textContent = 'Rescale (Ctrl+R)';
    this.rescaleBtn.addEventListener('click', () => options.onRescale());

    rightGroup.append(this.coordEl, this.rescaleBtn);
    this.root.append(this.hintEl, this.rangeBadgeEl, rightGroup);
    options.container.appendChild(this.root);

    this.syncFromStore();
    this.store.subscribe((reason) => {
      if (reason === 'project' || reason === 'tool' || reason === 'scene' || reason === 'selection') {
        this.syncFromStore();
      }
    });
  }

  public setCursorReadout(
    info: { dataX: number; dataY: number; snappedSeries?: string } | null
  ): void {
    if (!info) {
      this.coordEl.textContent = 'X: —   Y: —';
      return;
    }
    const prefix = info.snappedSeries ? `[${info.snappedSeries}]  ` : '';
    this.coordEl.textContent = `${prefix}X: ${fmtCoord(info.dataX)}   Y: ${fmtCoord(info.dataY)}`;
  }

  public showActionHint(message: string): void {
    this.actionHint = message;
    this.syncFromStore();
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => { this.actionHint = ''; this.syncFromStore(); }, 3200);
  }

  private syncFromStore(): void {
    const activeTab = this.store.getActiveTab();
    if (!activeTab) return;

    if (activeTab.kind === 'book') {
      const sheetInfo = this.store.getActiveSheet();
      const selCount = this.store.getSelectedColumnIds().length;
      this.hintEl.textContent = this.actionHint || (sheetInfo
        ? `Workbook: ${sheetInfo.book.name}!${sheetInfo.sheet.name} (${sheetInfo.sheet.rowCount} rows) • ${selCount} column(s) selected — Choose a plot preset above or drop a CSV file anywhere`
        : 'Workbook Mode');
      this.rangeBadgeEl.style.display = 'none';
      this.rescaleBtn.style.display = 'none';
      this.coordEl.textContent = '';
      return;
    }

    this.rescaleBtn.style.display = 'inline-block';
    const tool = this.store.getActiveTool();
    this.hintEl.textContent = this.actionHint || TOOL_HINTS[tool] || '';

    const graph = this.store.getActiveGraph();
    const range = graph ? this.store.getRangeSelection(graph.id) : null;
    if (range) {
      this.rangeBadgeEl.style.display = 'inline-flex';
      this.rangeTextEl.textContent = `Range: [${fmtCoord(range.x1)}, ${fmtCoord(range.x2)}]`;
    } else {
      this.rangeBadgeEl.style.display = 'none';
    }
  }
}
