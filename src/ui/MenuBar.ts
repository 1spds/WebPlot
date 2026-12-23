import { ProjectStore } from '../core/ProjectStore';
import { ProjectSnapshot } from '../core/types';
import { importCsvToNewWorkbook } from '../engines/data/CsvImporter';
import { DataStore } from '../engines/data/DataStore';
import {
  deserializeProjectFromJson,
  serializeProjectToJson,
} from '../engines/data/ProjectSerializer';
import { AnalysisMode } from './AnalysisDialog';
import { WorkspaceStore } from '../core/WorkspaceStore';
import { makeColumnDataKey } from '../core/ProjectStore';
import { jarqueBeraTest, oneWayAnova, welchTTest } from '../engines/analysis/Statistics';
import { normalQuantile } from '../engines/analysis/Statistics';
import { createGraphFromSelection } from '../core/PlotFactory';

export class MenuBar {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private onOpenAnalysis: (mode: AnalysisMode) => void;
  private workspace: WorkspaceStore;

  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private csvInput!: HTMLInputElement;
  private projectInput!: HTMLInputElement;
  private searchDialog!: HTMLDialogElement;
  private searchInput!: HTMLInputElement;
  private searchResults!: HTMLDivElement;
  private projectTabsHost!: HTMLDivElement;
  private utilityButtons: HTMLButtonElement[] = [];
  private onNewProject: () => void;
  private onLoadProject?: (snapshot: ProjectSnapshot, title: string) => void;
  private onCloseProject?: (projectId: string) => void;

  constructor(options: {
    container: HTMLElement;
    store: ProjectStore;
    dataStore: DataStore;
    onOpenAnalysis: (mode: AnalysisMode) => void;
    workspace: WorkspaceStore;
    onNewProject?: () => void;
    onLoadProject?: (snapshot: ProjectSnapshot, title: string) => void;
    onCloseProject?: (projectId: string) => void;
  }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.onOpenAnalysis = options.onOpenAnalysis;
    this.workspace = options.workspace;
    this.onNewProject = options.onNewProject ?? (() => this.store.dispatch({ type: 'ADD_BOOK' }));
    this.onLoadProject = options.onLoadProject;
    this.onCloseProject = options.onCloseProject;

    this.render();
    this.syncState();
    this.store.subscribe(() => this.syncState());
    this.workspace.subscribe(() => this.syncWorkspaceState());
  }

  private render(): void {
    this.container.innerHTML = '';
    this.container.className = 'app-menubar';
    const topRow = document.createElement('div'); topRow.className = 'menubar-top-row';
    const ribbon = document.createElement('div'); ribbon.className = 'workbar-ribbon';
    this.container.append(topRow, ribbon);

    const brand = document.createElement('div');
    brand.className = 'menubar-brand';
    brand.textContent = 'WebPlot v0.4.1';
    topRow.appendChild(brand);
    this.projectTabsHost = document.createElement('div'); this.projectTabsHost.className = 'workspace-project-tabs'; topRow.append(this.projectTabsHost);

    const searchButton = this.makeButton('⌕ Search', 'Search WebPlot commands (Ctrl+K)', () => this.openSearch());
    topRow.append(searchButton);
    this.searchDialog = document.createElement('dialog'); this.searchDialog.className = 'command-search';
    this.searchInput = document.createElement('input'); this.searchInput.type = 'search'; this.searchInput.placeholder = 'Search commands and help';
    this.searchInput.setAttribute('aria-label', 'Search commands and help');
    this.searchResults = document.createElement('div'); this.searchResults.className = 'command-search-results';
    this.searchInput.addEventListener('input', () => this.renderSearchResults());
    this.searchDialog.append(this.searchInput, this.searchResults);
    this.searchDialog.addEventListener('click', (event) => { if (event.target === this.searchDialog) this.searchDialog.close(); });
    topRow.append(this.searchDialog);

    const utilities = document.createElement('div');
    utilities.className = 'menubar-group workspace-utilities';
    this.utilityButtons = [];
    for (const [kind, label] of [['settings', 'Settings'], ['help', 'Help'], ['profile', 'Profile']] as const) {
      const button = this.makeButton(label, `Open ${label} workspace tab`, () => this.workspace.openUtility(kind, {}));
      this.utilityButtons.push(button); utilities.append(button);
    }
    topRow.append(utilities);

    const section = (label: string): HTMLDivElement => {
      const group = document.createElement('div'); group.className = 'workbar-section';
      const heading = document.createElement('span'); heading.className = 'workbar-section-title'; heading.textContent = label;
      const controls = document.createElement('div'); controls.className = 'menubar-group';
      group.append(heading, controls); ribbon.append(group); return controls;
    };

    const workbookGroup = section('WORKBOOK');
    const fileGroup = section('FILE');

    const newProjectBtn = this.makeButton('New Project', 'Create a separate blank project workspace', () => this.onNewProject());

    const newBookBtn = this.makeButton('New Book', 'Add a new workbook tab', () => {
      this.store.dispatch({ type: 'ADD_BOOK' });
    });

    this.csvInput = document.createElement('input');
    this.csvInput.type = 'file';
    this.csvInput.accept = '.csv,.tsv,.txt';
    this.csvInput.style.display = 'none';
    this.csvInput.addEventListener('change', () => this.handleCsvUpload());

    const importCsvBtn = this.makeButton(
      'Import CSV',
      'Import CSV/TSV numerical data into a new workbook',
      () => this.csvInput.click()
    );

    const saveBtn = this.makeButton(
      'Save Project',
      'Download complete workspace (.wp.json)',
      () => this.handleSaveProject()
    );

    this.projectInput = document.createElement('input');
    this.projectInput.type = 'file';
    this.projectInput.accept = '.json,.wp.json,.owp.json';
    this.projectInput.style.display = 'none';
    this.projectInput.addEventListener('change', () => this.handleOpenProject());

    const openBtn = this.makeButton(
      'Open Project',
      'Restore a saved .wp.json (or legacy .owp.json) workspace',
      () => this.projectInput.click()
    );

    workbookGroup.append(newBookBtn, importCsvBtn, this.csvInput);
    fileGroup.append(newProjectBtn, openBtn, saveBtn, this.projectInput);

    const fittingGroup = section('FITTING');
    const mathGroup = section('MATHEMATICS');
    const statsGroup = section('STATISTICS');

    const linearFitBtn = this.makeButton(
      'Linear Fit',
      'Linear or polynomial regression with 95% confidence band',
      () => this.onOpenAnalysis('linear')
    );

    const nlFitBtn = this.makeButton(
      'Nonlinear Fit',
      'Levenberg-Marquardt curve fitting: Gaussian, Lorentzian, exponential decay, Boltzmann sigmoid, and damped sine',
      () => this.onOpenAnalysis('nonlinear')
    );
    const compareFitBtn = this.makeButton(
      'Model Compare',
      'Compare linear, polynomial, exponential, Gaussian, and damped-sine models with AICc',
      () => this.onOpenAnalysis('model-compare')
    );

    const calculusBtn = this.makeButton(
      'Integrate / Signal',
      'Integration, Savitzky-Golay and moving-average smoothing, FFT low-pass, and derivatives',
      () => this.onOpenAnalysis('calculus')
    );

    fittingGroup.append(linearFitBtn, nlFitBtn, compareFitBtn);
    mathGroup.append(calculusBtn);
    const correlationBtn = this.makeButton('Correlation', 'Pearson correlation for two selected worksheet columns', () => this.showCorrelation());
    const inferentialBtn = this.makeButton('t-Test / ANOVA', 'Welch two-sample t-test for two selected columns; one-way ANOVA for three or more', () => this.showInferentialStats());
    const normalityBtn = this.makeButton('Normality (JB)', 'Jarque-Bera normality approximation for the first selected numeric column', () => this.showNormality());
    const qqBtn = this.makeButton('Q-Q Plot', 'Create a normal quantile plot from the first selected worksheet column', () => this.createQQPlot());
    statsGroup.append(correlationBtn, inferentialBtn, normalityBtn, qqBtn);

    // History group on right
    const historyGroup = document.createElement('div');
    historyGroup.className = 'menubar-group menubar-right';

    this.undoBtn = this.makeButton('Undo', 'Undo last action (Ctrl+Z)', () => {
      this.store.undo();
    });
    this.redoBtn = this.makeButton('Redo', 'Redo action (Ctrl+Y)', () => {
      this.store.redo();
    });

    historyGroup.append(this.undoBtn, this.redoBtn);
    topRow.append(historyGroup);
  }

  private showCorrelation(): void {
    const active = this.store.getActiveSheet();
    const ids = this.store.getSelectedColumnIds();
    if (!active || ids.length < 2) { window.alert('Select two worksheet columns to calculate correlation.'); return; }
    const first = active.sheet.columns.find((col) => col.id === ids[0]);
    const second = active.sheet.columns.find((col) => col.id === ids[1]);
    if (!first || !second) return;
    const value = this.dataStore.getCorrelation(
      makeColumnDataKey(active.book.id, active.sheet.id, first.id),
      makeColumnDataKey(active.book.id, active.sheet.id, second.id)
    );
    window.alert(Number.isFinite(value) ? `Pearson correlation (r)\n${first.shortName} vs ${second.shortName}: ${value.toFixed(6)}` : 'Correlation needs at least two paired numeric values with nonzero variance.');
  }

  private showInferentialStats(): void {
    const active = this.store.getActiveSheet();
    if (!active) { window.alert('Select worksheet columns to run a statistical test.'); return; }
    const columns = active.sheet.columns.filter((column) => this.store.getSelectedColumnIds().includes(column.id));
    if (columns.length < 2) { window.alert('Select at least two numeric columns. Two columns run Welch’s t-test; three or more run one-way ANOVA.'); return; }
    const groups = columns.map((column) => this.dataStore.getColumn(makeColumnDataKey(active.book.id, active.sheet.id, column.id)) ?? new Float64Array());
    try {
      if (groups.length === 2) {
        const result = welchTTest(groups[0], groups[1]);
        window.alert(`Welch two-sample t-test\n${columns[0].shortName} vs ${columns[1].shortName}\nt = ${result.t.toPrecision(6)}\ndf = ${result.degreesFreedom.toPrecision(5)}\ntwo-sided p = ${result.pTwoSided.toPrecision(6)}\nN = ${result.n1}, ${result.n2}`);
      } else {
        const result = oneWayAnova(groups);
        window.alert(`One-way ANOVA\nGroups = ${result.groups}, observations = ${result.observations}\nF(${result.dfBetween}, ${result.dfWithin}) = ${result.f.toPrecision(6)}\np = ${result.p.toPrecision(6)}`);
      }
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Statistical test failed.'); }
  }

  private showNormality(): void {
    const active = this.store.getActiveSheet(); const selectedId = this.store.getSelectedColumnIds()[0];
    const column = active?.sheet.columns.find((item) => item.id === selectedId);
    if (!active || !column) { window.alert('Select one numeric worksheet column first.'); return; }
    const values = this.dataStore.getColumn(makeColumnDataKey(active.book.id, active.sheet.id, column.id));
    if (!values) { window.alert('Selected column data is unavailable.'); return; }
    try {
      const result = jarqueBeraTest(values);
      window.alert(`Jarque–Bera normality test (approximate)\n${column.shortName}: JB = ${result.statistic.toPrecision(6)}\np = ${result.p.toPrecision(6)}\nN = ${result.n}\nSkewness = ${result.skewness.toPrecision(5)}\nExcess kurtosis = ${result.excessKurtosis.toPrecision(5)}\nThis is not the Shapiro–Wilk test.`);
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Normality test failed.'); }
  }

  private createQQPlot(): void {
    const active = this.store.getActiveSheet(); const selectedId = this.store.getSelectedColumnIds()[0];
    const source = active?.sheet.columns.find((item) => item.id === selectedId);
    if (!active || !source) { window.alert('Select one numeric worksheet column to create a Q-Q plot.'); return; }
    const raw = this.dataStore.getColumn(makeColumnDataKey(active.book.id, active.sheet.id, source.id));
    const observed = raw ? Array.from(raw).filter(Number.isFinite).sort((a, b) => a - b) : [];
    if (observed.length < 3) { window.alert('A Q-Q plot needs at least three finite values.'); return; }
    const rows = observed.map((value, index) => `${normalQuantile((index + 0.5) / observed.length)},${value}`).join('\n');
    try {
      importCsvToNewWorkbook({ csvText: rows, fileName: `QQ_${source.shortName}.csv`, dataStore: this.dataStore, store: this.store });
      const target = this.store.getActiveSheet();
      if (!target || target.sheet.columns.length < 2) throw new Error('Could not create Q-Q plot data sheet.');
      target.sheet.rowCount = observed.length;
      const [xCol, yCol] = target.sheet.columns;
      this.store.dispatch({ type: 'SET_COLUMN_META', bookId: target.book.id, sheetId: target.sheet.id, colId: xCol.id, patch: { longName: 'Theoretical Normal Quantile' } });
      this.store.dispatch({ type: 'SET_COLUMN_META', bookId: target.book.id, sheetId: target.sheet.id, colId: yCol.id, patch: { longName: `Observed ${source.longName || source.shortName}` } });
      this.store.setSelectedColumns([xCol.id, yCol.id]);
      const graph = createGraphFromSelection({ preset: 'scatter', graphName: `QQ_${source.shortName}`, bookId: target.book.id, sheet: target.sheet, selectedColIds: [xCol.id, yCol.id], dataStore: this.dataStore });
      graph.layers[0].xAxis.label = 'Theoretical Normal Quantile';
      graph.layers[0].yAxis.label = `Observed ${source.longName || source.shortName}`;
      this.store.dispatch({ type: 'CREATE_GRAPH', graph });
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not create the Q-Q plot.'); }
  }

  public openSearch(): void {
    if (!this.searchDialog.open) this.searchDialog.showModal();
    this.searchInput.value = ''; this.renderSearchResults(); this.searchInput.focus();
  }

  private renderSearchResults(): void {
    const query = this.searchInput.value.trim().toLowerCase();
    this.searchResults.replaceChildren();
    const entries: { label: string; action: () => void }[] = [
      { label: 'New workbook', action: () => this.store.dispatch({ type: 'ADD_BOOK' }) },
      { label: 'Linear fit', action: () => this.onOpenAnalysis('linear') },
      { label: 'Nonlinear fit', action: () => this.onOpenAnalysis('nonlinear') },
      { label: 'Compare fit models (AICc)', action: () => this.onOpenAnalysis('model-compare') },
      { label: 'Integrate and signal analysis', action: () => this.onOpenAnalysis('calculus') },
      { label: 'Savitzky-Golay smoothing', action: () => this.onOpenAnalysis('smooth-sg') },
      { label: 'Moving-average smoothing', action: () => this.onOpenAnalysis('smooth-ma') },
      { label: 'FFT low-pass smoothing', action: () => this.onOpenAnalysis('fft-lowpass') },
      { label: 'First derivative dy/dx', action: () => this.onOpenAnalysis('derivative-1') },
      { label: 'Second derivative d2y/dx2', action: () => this.onOpenAnalysis('derivative-2') },
      { label: 'Correlation', action: () => this.showCorrelation() },
      { label: 't-Test / ANOVA', action: () => this.showInferentialStats() },
      { label: 'Normality (Jarque-Bera)', action: () => this.showNormality() },
      { label: 'Q-Q Plot', action: () => this.createQQPlot() },
      { label: 'Settings', action: () => this.workspace.openUtility('settings', {}) },
      { label: 'Help', action: () => this.workspace.openUtility('help', {}) },
      { label: 'Profile', action: () => this.workspace.openUtility('profile', {}) },
    ];
    const matches = entries.filter((entry) => entry.label.toLowerCase().includes(query));
    for (const entry of matches) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = entry.label;
      button.onclick = () => { this.searchDialog.close(); entry.action(); }; this.searchResults.append(button);
    }
    if (!matches.length) { const empty = document.createElement('p'); empty.textContent = 'No matching commands.'; this.searchResults.append(empty); }
  }

  private makeButton(
    label: string,
    title: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-btn';
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private async handleCsvUpload(): Promise<void> {
    const file = this.csvInput.files?.[0];
    if (!file) return;

    try {
      const csvText = await file.text();
      importCsvToNewWorkbook({
        csvText,
        fileName: file.name,
        dataStore: this.dataStore,
        store: this.store,
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to import CSV.');
    } finally {
      this.csvInput.value = '';
    }
  }

  private handleSaveProject(): void {
    const json = serializeProjectToJson(this.store);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'webplot-project.wp.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    this.workspace.markProjectSaved();
  }

  private async handleOpenProject(): Promise<void> {
    const file = this.projectInput.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const snapshot = deserializeProjectFromJson(text);
      if (this.onLoadProject) this.onLoadProject(snapshot, file.name.replace(/\.(wp|owp)?\.json$/i, '') || 'WebPlot Project');
      else { this.store.loadProjectSnapshot(snapshot); this.workspace.markProjectSaved(file.name.replace(/\.(wp|owp)?\.json$/i, '') || 'WebPlot Project'); }
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : 'Invalid project file.'
      );
    } finally {
      this.projectInput.value = '';
    }
  }

  private syncState(): void {
    this.undoBtn.disabled = !this.store.canUndo();
    this.redoBtn.disabled = !this.store.canRedo();
    this.syncWorkspaceState();
  }

  private syncWorkspaceState(): void {
    this.projectTabsHost.replaceChildren();
    const active = this.workspace.getActiveTab();
    for (const project of this.workspace.getTabs().filter((tab) => tab.kind === 'project')) {
      if (project.kind !== 'project') continue;
      const entry = document.createElement('div'); entry.className = 'workspace-project-entry';
      const button = this.makeButton(`${project.isDirty ? '● ' : ''}${project.title}`, project.isDirty ? 'Unsaved project changes' : 'Switch to project', () => this.workspace.activateProject(project.projectId));
      button.classList.add('workspace-project-tab'); button.classList.toggle('active', active?.id === project.id); entry.append(button);
      if (project.closable) {
        const close = document.createElement('button'); close.type = 'button'; close.className = 'workspace-project-close'; close.textContent = '×'; close.title = `Close ${project.title}`;
        close.onclick = (event) => { event.stopPropagation(); if (project.isDirty && !window.confirm(`Close ${project.title} with unsaved changes?`)) return; this.workspace.closeProject(project.projectId); this.onCloseProject?.(project.projectId); };
        entry.append(close);
      }
      this.projectTabsHost.append(entry);
    }
    const add = this.makeButton('+', 'Create a new project', () => this.onNewProject()); add.classList.add('workspace-project-add'); this.projectTabsHost.append(add);
    this.utilityButtons.forEach((button, index) => {
      const kind = (['settings', 'help', 'profile'] as const)[index];
      const tab = this.workspace.getTabs().find((item) => item.kind === 'utility' && item.utility === kind);
      button.classList.toggle('active', !!tab && active?.id === tab.id);
    });
  }
}
