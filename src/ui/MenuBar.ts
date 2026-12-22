import { ProjectStore } from '../core/ProjectStore';
import { importCsvToNewWorkbook } from '../engines/data/CsvImporter';
import { DataStore } from '../engines/data/DataStore';
import {
  deserializeProjectFromJson,
  serializeProjectToJson,
} from '../engines/data/ProjectSerializer';
import { AnalysisMode } from './AnalysisDialog';

export class MenuBar {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private onOpenAnalysis: (mode: AnalysisMode) => void;

  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private csvInput!: HTMLInputElement;
  private projectInput!: HTMLInputElement;

  constructor(options: {
    container: HTMLElement;
    store: ProjectStore;
    dataStore: DataStore;
    onOpenAnalysis: (mode: AnalysisMode) => void;
  }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.onOpenAnalysis = options.onOpenAnalysis;

    this.render();
    this.syncState();
    this.store.subscribe(() => this.syncState());
  }

  private render(): void {
    this.container.innerHTML = '';
    this.container.className = 'app-menubar';

    const brand = document.createElement('div');
    brand.className = 'menubar-brand';
    brand.textContent = 'WebPlot v0.4.1';
    this.container.appendChild(brand);

    // File & Data group
    const fileGroup = document.createElement('div');
    fileGroup.className = 'menubar-group';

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

    fileGroup.append(
      newBookBtn,
      importCsvBtn,
      saveBtn,
      openBtn,
      this.csvInput,
      this.projectInput
    );
    this.container.appendChild(fileGroup);

    // Analysis & Regression group
    const analysisGroup = document.createElement('div');
    analysisGroup.className = 'menubar-group';

    const linearFitBtn = this.makeButton(
      'Linear Fit',
      'Linear or polynomial regression with 95% confidence band',
      () => this.onOpenAnalysis('linear')
    );

    const nlFitBtn = this.makeButton(
      'Nonlinear Fit',
      'Levenberg-Marquardt curve fitting (Gaussian, Lorentzian, Exponential, Boltzmann)',
      () => this.onOpenAnalysis('nonlinear')
    );

    const calculusBtn = this.makeButton(
      'Integrate / Signal',
      'Peak area integration, FWHM, Savitzky-Golay smoothing & derivatives',
      () => this.onOpenAnalysis('calculus')
    );

    analysisGroup.append(linearFitBtn, nlFitBtn, calculusBtn);
    this.container.appendChild(analysisGroup);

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
    this.container.appendChild(historyGroup);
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
  }

  private async handleOpenProject(): Promise<void> {
    const file = this.projectInput.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const snapshot = deserializeProjectFromJson(text);
      this.store.loadProjectSnapshot(snapshot);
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
  }
}
