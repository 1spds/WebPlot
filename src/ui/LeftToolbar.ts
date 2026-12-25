import { ProjectStore } from '../core/ProjectStore';
import { ToolMode } from '../core/types';
import { importCsvToNewWorkbook } from '../engines/data/CsvImporter';
import { DataStore } from '../engines/data/DataStore';

interface ToolSpec {
  mode: ToolMode;
  icon: string;
  label: string;
  title: string;
}

const GRAPH_TOOLS: ToolSpec[] = [
  {
    mode: 'select',
    icon: '↖',
    label: 'Select',
    title: 'Pointer / Pan / Zoom (Esc)',
  },
  { mode: 'scale-in', icon: '⊞', label: 'Scale In', title: 'Drag a rectangle to zoom into that plot region' },
  { mode: 'scale-out', icon: '⊟', label: 'Scale Out', title: 'Restore the previous axis bounds' },
  {
    mode: 'range-select',
    icon: '⇥⇤',
    label: 'Range',
    title: 'Place/drag [x1, x2] vertical range cursors for sub-domain fitting & integration',
  },
  {
    mode: 'draw-arrow',
    icon: '↗',
    label: 'Arrow',
    title: 'Draw pinned Arrow Callout',
  },
  {
    mode: 'draw-line',
    icon: '╱',
    label: 'Line',
    title: 'Draw Reference Line',
  },
  {
    mode: 'add-text',
    icon: 'T',
    label: 'Text',
    title: 'Add Text Annotation',
  },
  { mode: 'add-equation', icon: 'Σ', label: 'Equation', title: 'Place an editable LaTeX equation annotation' },
  {
    mode: 'data-reader',
    icon: '⊕',
    label: 'Reader',
    title: 'Data Reader Crosshair (Snap to points)',
  },
  { mode: 'data-highlight', icon: '✦', label: 'Highlight', title: 'Click a plotted point to toggle its highlight marker' },
  { mode: 'surface-rotate', icon: '⟳', label: 'Rotate 3D', title: 'Drag a 3D surface to rotate its view' },
];

export class LeftToolbar {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private onStatusHint: (message: string) => void;
  private importInput: HTMLInputElement;

  constructor(options: { container: HTMLElement; store: ProjectStore; dataStore: DataStore; onStatusHint?: (message: string) => void }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.onStatusHint = options.onStatusHint ?? (() => undefined);
    this.importInput = document.createElement('input');
    this.importInput.type = 'file'; this.importInput.accept = '.csv,.tsv,.txt,.xls'; this.importInput.hidden = true;
    this.importInput.addEventListener('change', () => { void this.importSelectedFile(); });
    this.container.append(this.importInput);

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project' || reason === 'tool') {
        this.render();
      }
    });
  }

  public render(): void {
    this.container.replaceChildren(this.importInput);
    this.container.className = 'left-toolbar';

    const activeTab = this.store.getActiveTab();
    if (!activeTab) return;

    if (activeTab.kind === 'book') {
      const sheet = this.store.getActiveSheet();
      if (!sheet) return;
      const tools: Array<{ icon: string; label: string; title: string; action: () => void }> = [
        { icon: '▤', label: 'New Book', title: 'Create a new workbook in this project.', action: () => this.store.dispatch({ type: 'ADD_BOOK' }) },
        { icon: '＋', label: 'Add Column', title: 'Add a column to the active worksheet.', action: () => this.store.dispatch({ type: 'ADD_COLUMN', bookId: sheet.book.id, sheetId: sheet.sheet.id, role: 'Y' }) },
        { icon: '↧', label: 'Add Rows', title: 'Append one blank row to the active worksheet.', action: () => this.store.dispatch({ type: 'ADD_ROWS', bookId: sheet.book.id, sheetId: sheet.sheet.id, count: 1 }) },
        { icon: '⊞', label: 'Add Sheet', title: 'Add a worksheet to the active workbook.', action: () => this.store.dispatch({ type: 'ADD_SHEET', bookId: sheet.book.id }) },
        { icon: '⇧', label: 'Import Data', title: 'Import CSV, TSV, or text data. Legacy .xls parsing is not available in this build.', action: () => this.importInput.click() },
        { icon: '⌫', label: 'Clear Sheet', title: 'Clear active worksheet values; the action can be undone.', action: () => { if (window.confirm(`Clear all values in ${sheet.sheet.name}? This can be undone.`)) this.store.dispatch({ type: 'CLEAR_SHEET', bookId: sheet.book.id, sheetId: sheet.sheet.id }); } },
      ];
      for (const tool of tools) {
        const button = this.makeToolBtn(tool.icon, '', tool.title, () => { tool.action(); this.onStatusHint(`${tool.label}: ${tool.title}`); });
        button.classList.add('workbook-tool-icon'); button.setAttribute('aria-label', tool.label); this.container.append(button);
      }
      return;
    }

    const activeTool = this.store.getActiveTool();
    for (const spec of GRAPH_TOOLS) {
      const btn = this.makeToolBtn(spec.icon, spec.label, spec.title, () => {
        this.store.setActiveTool(spec.mode);
      });
      if (spec.mode === activeTool) {
        btn.classList.add('active');
      }
      this.container.appendChild(btn);
    }
  }

  private async importSelectedFile(): Promise<void> {
    const file = this.importInput.files?.[0];
    if (!file) return;
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('Legacy .xls parsing is unavailable in this offline build. Save the workbook as CSV or TSV and import that file.');
      importCsvToNewWorkbook({ csvText: await file.text(), fileName: file.name, dataStore: this.dataStore, store: this.store });
      this.onStatusHint(`Import Data: Imported ${file.name} into a new workbook.`);
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not import this file.'); }
    finally { this.importInput.value = ''; }
  }

  private makeToolBtn(
    icon: string,
    label: string,
    title: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'left-tool-btn';
    btn.title = title;
    btn.innerHTML = `<span class="tool-icon">${icon}</span>${label ? `<span class="tool-lbl">${label}</span>` : ''}`;
    btn.addEventListener('click', onClick);
    return btn;
  }
}
