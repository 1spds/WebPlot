import { ProjectStore } from '../core/ProjectStore';
import { ToolMode } from '../core/types';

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

  constructor(options: { container: HTMLElement; store: ProjectStore }) {
    this.container = options.container;
    this.store = options.store;

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project' || reason === 'tool') {
        this.render();
      }
    });
  }

  public render(): void {
    this.container.innerHTML = '';
    this.container.className = 'left-toolbar';

    const activeTab = this.store.getActiveTab();
    if (!activeTab) return;

    if (activeTab.kind === 'book') {
      const sheet = this.store.getActiveSheet();
      if (!sheet) return;

      const addColBtn = this.makeToolBtn('+', 'Col', 'Add column to active sheet', () => {
        this.store.dispatch({
          type: 'ADD_COLUMN',
          bookId: sheet.book.id,
          sheetId: sheet.sheet.id,
          role: 'Y',
        });
      });

      const addSheetBtn = this.makeToolBtn('⊞', 'Sheet', 'Add worksheet tab', () => {
        this.store.dispatch({
          type: 'ADD_SHEET',
          bookId: sheet.book.id,
        });
      });

      const addBookBtn = this.makeToolBtn('▤', 'Book', 'Create new workbook', () => {
        this.store.dispatch({ type: 'ADD_BOOK' });
      });

      this.container.append(addColBtn, addSheetBtn, addBookBtn);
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
    btn.innerHTML = `<span class="tool-icon">${icon}</span><span class="tool-lbl">${label}</span>`;
    btn.addEventListener('click', onClick);
    return btn;
  }
}
