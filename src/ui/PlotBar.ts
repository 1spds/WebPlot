import { DisplayList } from '../core/coordinates';
import { createGraphFromSelection } from '../core/PlotFactory';
import { ProjectStore } from '../core/ProjectStore';
import { PlotPreset } from '../core/types';
import { downloadSvgFile } from '../engines/canvas/SvgExporter';
import { DataStore } from '../engines/data/DataStore';
import { AnalysisMode } from './AnalysisDialog';

const PRESET_BUTTONS: { preset: PlotPreset; label: string; title: string }[] = [
  { preset: 'line', label: 'Line', title: 'Plot selected columns as Line' },
  {
    preset: 'scatter',
    label: 'Scatter',
    title: 'Plot selected columns as Scatter symbols',
  },
  {
    preset: 'line-symbol',
    label: 'Line + Symbol',
    title: 'Plot selected columns as Line + Symbol',
  },
  {
    preset: 'double-y',
    label: 'Double-Y',
    title: 'Two Y columns on independent Left & Right Y axes',
  },
  {
    preset: 'stacked-panels',
    label: 'Stacked Panels',
    title: 'Multi-panel stacked plot sharing X axis',
  },
  { preset: 'column', label: 'Column', title: 'Vertical Column / Bar chart' },
  { preset: 'area', label: 'Area', title: 'Filled Area curve' },
];

export class PlotBar {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private getDisplayList: () => DisplayList;
  private onExportPng: () => void;
  private onOpenAnalysis: (mode: AnalysisMode) => void;

  constructor(options: {
    container: HTMLElement;
    store: ProjectStore;
    dataStore: DataStore;
    getDisplayList: () => DisplayList;
    onExportPng: () => void;
    onOpenAnalysis: (mode: AnalysisMode) => void;
  }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.getDisplayList = options.getDisplayList;
    this.onExportPng = options.onExportPng;
    this.onOpenAnalysis = options.onOpenAnalysis;

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project' || reason === 'selection' || reason === 'scene') {
        this.render();
      }
    });
  }

  public render(): void {
    this.container.innerHTML = '';
    this.container.className = 'plot-bar';

    const activeTab = this.store.getActiveTab();
    if (!activeTab) return;

    if (activeTab.kind === 'book') {
      const label = document.createElement('span');
      label.className = 'plotbar-label';
      label.textContent = 'Plot Selected:';
      this.container.appendChild(label);

      for (const item of PRESET_BUTTONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'plot-preset-btn';
        btn.textContent = item.label;
        btn.title = item.title;
        btn.addEventListener('click', () => this.handleCreatePlot(item.preset));
        this.container.appendChild(btn);
      }
      return;
    }

    // Graph mode: Quick Analysis & Figure Export bar
    const graphLabel = document.createElement('span');
    graphLabel.className = 'plotbar-label';
    graphLabel.textContent = 'Graph Analysis & Export:';
    this.container.appendChild(graphLabel);

    const linBtn = this.makeActionBtn(
      'Linear Fit',
      'Run Linear or Polynomial Fit on active layer',
      () => this.onOpenAnalysis('linear')
    );

    const nlBtn = this.makeActionBtn(
      'Nonlinear Fit',
      'Run Levenberg-Marquardt nonlinear fit',
      () => this.onOpenAnalysis('nonlinear')
    );

    const intBtn = this.makeActionBtn(
      'Integrate / Calculus',
      'Integrate area, smooth, or differentiate active series',
      () => this.onOpenAnalysis('calculus')
    );

    this.container.append(linBtn, nlBtn, intBtn);

    const graph = this.store.getActiveGraph();
    const layer = this.store.getActiveLayer();
    if (graph && layer && this.store.getRangeSelection(graph.id, layer.id)) {
      const clearRangeBtn = this.makeActionBtn(
        'Clear Range [x1, x2]',
        'Remove sub-domain range cursors',
        () => this.store.setRangeSelection(null)
      );
      this.container.appendChild(clearRangeBtn);
    }

    const pngBtn = this.makeActionBtn(
      'Export PNG (300 DPI)',
      'Download high-DPI raster image',
      () => this.onExportPng()
    );

    const svgBtn = this.makeActionBtn(
      'Export SVG (Vector)',
      'Download publication-grade vector SVG',
      () => {
        const graphName = this.store.getActiveGraph()?.name ?? 'figure';
        downloadSvgFile(this.getDisplayList(), `${graphName}.svg`);
      }
    );

    this.container.append(pngBtn, svgBtn);
  }

  private makeActionBtn(
    label: string,
    title: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'plot-preset-btn';
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private handleCreatePlot(preset: PlotPreset): void {
    const activeSheet = this.store.getActiveSheet();
    if (!activeSheet) return;

    try {
      const graph = createGraphFromSelection({
        preset,
        graphName: `Graph${this.store.getGraphs().length + 1}`,
        bookId: activeSheet.book.id,
        sheet: activeSheet.sheet,
        selectedColIds: this.store.getSelectedColumnIds(),
        dataStore: this.dataStore,
      });

      this.store.dispatch({ type: 'CREATE_GRAPH', graph });
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : 'Unable to create plot.'
      );
    }
  }
}
