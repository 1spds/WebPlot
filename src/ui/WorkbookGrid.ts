import { makeColumnDataKey, ProjectStore } from '../core/ProjectStore';
import { ColumnRole } from '../core/types';
import { DataStore } from '../engines/data/DataStore';

const ROLE_CYCLE: ColumnRole[] = ['X', 'Y', 'YErr', 'XErr', 'Z', 'None'];

function formatRoleBadge(role: ColumnRole): string {
  switch (role) {
    case 'YErr':
      return 'yEr±';
    case 'XErr':
      return 'xEr±';
    default:
      return role;
  }
}

export class WorkbookGrid {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private lastClickedColId: string | null = null;
  private getBookId?: () => string | undefined;
  private cellSelection: { anchorRow: number; anchorCol: number; focusRow: number; focusCol: number } | null = null;
  private selectingCells = false;
  private currentSelectionSheetId = '';

  constructor(options: {
    container: HTMLElement;
    store: ProjectStore;
    dataStore: DataStore;
    getBookId?: () => string | undefined;
  }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.getBookId = options.getBookId;

    this.container.ownerDocument.defaultView?.addEventListener('pointerup', () => { this.selectingCells = false; });
    this.container.ownerDocument.defaultView?.addEventListener('pointercancel', () => { this.selectingCells = false; });
    this.container.addEventListener('paste', (event) => this.handlePaste(event));

    this.render();

    this.store.subscribe((reason) => {
      if (reason === 'selection') {
        this.syncColumnSelectionClasses();
        return;
      }
      if (reason === 'project' || reason === 'data') {
        const activeEl = document.activeElement;
        const isEditingCell =
          activeEl instanceof HTMLInputElement &&
          this.container.contains(activeEl);
        if (!isEditingCell) {
          this.render();
        }
      }
    });

    this.dataStore.subscribe(() => {
      const activeEl = document.activeElement;
      const isEditingCell =
        activeEl instanceof HTMLInputElement &&
        this.container.contains(activeEl);
      if (!isEditingCell) {
        this.render();
      }
    });
  }

  public render(): void {
    const activeSheet = this.getBookId
      ? this.store.getBookSheet(this.getBookId() ?? '')
      : this.store.getActiveSheet();
    if (!activeSheet) {
      this.container.innerHTML = '';
      return;
    }

    const { book, sheet } = activeSheet;
    if (sheet.id !== this.currentSelectionSheetId) {
      this.currentSelectionSheetId = sheet.id;
      this.cellSelection = null;
    }
    const selectedCols = new Set(this.store.getSelectedColumnIds());

    this.container.innerHTML = '';
    this.container.className = 'workbook-shell';

    // 1. Sheet identity strip. Workbook actions live in the contextual left dock.
    const actionBar = document.createElement('div');
    actionBar.className = 'workbook-toolbar';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'workbook-title';
    titleSpan.textContent = `${book.name} — ${sheet.name} (${sheet.rowCount} rows × ${sheet.columns.length} cols)`;

    actionBar.append(titleSpan);
    this.container.appendChild(actionBar);

    // 2. Scrollable OriginPro Spreadsheet Grid
    const scrollWrap = document.createElement('div');
    scrollWrap.className = 'workbook-grid-scroll';

    const table = document.createElement('table');
    table.className = 'origin-grid';

    const thead = document.createElement('thead');

    // Row 0: Short Name + Role Designation Header (A(X), B(Y), C(yEr±))
    const headerRow = document.createElement('tr');
    const cornerTh = document.createElement('th');
    cornerTh.className = 'grid-corner';
    cornerTh.textContent = '#';
    cornerTh.title = 'Select all columns';
    cornerTh.addEventListener('click', () => {
      this.store.setSelectedColumns(sheet.columns.map((c) => c.id));
    });
    headerRow.appendChild(cornerTh);

    for (const col of sheet.columns) {
      const th = document.createElement('th');
      th.className = 'grid-col-header';
      th.dataset.colId = col.id;
      if (selectedCols.has(col.id)) {
        th.classList.add('col-selected');
      }

      const nameSpan = document.createElement('span');
      nameSpan.textContent = `${col.shortName}(${formatRoleBadge(col.role)})`;

      const roleBtn = document.createElement('button');
      roleBtn.type = 'button';
      roleBtn.className = 'col-role-cycle';
      roleBtn.textContent = '⇄';
      roleBtn.title = 'Cycle column plot role (X / Y / yEr± / xEr± / Z / None)';
      roleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextIdx = (ROLE_CYCLE.indexOf(col.role) + 1) % ROLE_CYCLE.length;
        this.store.dispatch({
          type: 'SET_COLUMN_META',
          bookId: book.id,
          sheetId: sheet.id,
          colId: col.id,
          patch: { role: ROLE_CYCLE[nextIdx] },
        });
      });

      th.append(nameSpan, roleBtn);
      th.addEventListener('click', (e) => {
        if (e.shiftKey && this.lastClickedColId) {
          const ids = sheet.columns.map((c) => c.id);
          const start = ids.indexOf(this.lastClickedColId);
          const end = ids.indexOf(col.id);
          if (start !== -1 && end !== -1) {
            const [lo, hi] = start < end ? [start, end] : [end, start];
            const rangeIds = ids.slice(lo, hi + 1);
            const merged = Array.from(
              new Set([...this.store.getSelectedColumnIds(), ...rangeIds])
            );
            this.store.setSelectedColumns(merged);
            return;
          }
        }
        this.lastClickedColId = col.id;
        this.store.toggleSelectedColumn(col.id, e.ctrlKey || e.metaKey);
      });

      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);

    // Metadata Rows: Long Name, Units, Comments, F(x)=
    const metaSpecs: {
      key: 'longName' | 'units' | 'comments' | 'formula';
      label: string;
      placeholder: string;
    }[] = [
      { key: 'longName', label: 'Long Name', placeholder: '' },
      { key: 'units', label: 'Units', placeholder: '' },
      { key: 'comments', label: 'Comments', placeholder: '' },
      { key: 'formula', label: 'F(x)=', placeholder: 'e.g. sin(col(A))' },
    ];

    for (const meta of metaSpecs) {
      const tr = document.createElement('tr');
      tr.className = `grid-meta-row meta-${meta.key}`;

      const labelTd = document.createElement('td');
      labelTd.className = 'grid-meta-label';
      labelTd.textContent = meta.label;
      tr.appendChild(labelTd);

      for (const col of sheet.columns) {
        const td = document.createElement('td');
        td.className = 'grid-meta-cell';
        td.dataset.colId = col.id;
        if (selectedCols.has(col.id)) {
          td.classList.add('col-selected');
        }

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'grid-cell-input';
        input.value = col[meta.key] ?? '';
        input.placeholder = meta.placeholder;

        input.addEventListener('focus', () => {
          this.store.setSelectedColumns([col.id]);
        });

        input.addEventListener('change', () => {
          try {
            this.store.dispatch({
              type: 'SET_COLUMN_META',
              bookId: book.id,
              sheetId: sheet.id,
              colId: col.id,
              patch: { [meta.key]: input.value },
            });
          } catch (err) {
            window.alert(
              err instanceof Error ? err.message : 'Invalid column formula.'
            );
            input.value = col[meta.key] ?? '';
          }
        });

        td.appendChild(input);
        tr.appendChild(td);
      }

      thead.appendChild(tr);
    }

    table.appendChild(thead);

    // Body: Numbered Data Rows (supports numeric buffers & report textCells)
    const tbody = document.createElement('tbody');
    const colBuffers = sheet.columns.map((c) =>
      this.dataStore.getColumn(makeColumnDataKey(book.id, sheet.id, c.id))
    );

    for (let r = 0; r < sheet.rowCount; r++) {
      const tr = document.createElement('tr');
      const idxTd = document.createElement('td');
      idxTd.className = 'grid-row-idx';
      idxTd.textContent = String(r + 1);
      tr.appendChild(idxTd);

      sheet.columns.forEach((col, cIdx) => {
        const td = document.createElement('td');
        td.className = 'grid-data-cell';
        td.dataset.colId = col.id;
        td.dataset.row = String(r);
        td.dataset.colIndex = String(cIdx);
        if (selectedCols.has(col.id)) {
          td.classList.add('col-selected');
        }

        const buf = colBuffers[cIdx];
        const rawVal = buf && r < buf.length ? buf[r] : NaN;
        const textOverride = col.textCells?.[r];

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'grid-cell-input num-input';
        input.dataset.row = String(r);
        input.dataset.colIndex = String(cIdx);
        if (textOverride !== undefined) {
          input.classList.add('text-label-cell');
          input.value = textOverride;
        } else {
          input.value = Number.isFinite(rawVal) ? String(rawVal) : '';
        }

        input.addEventListener('focus', () => {
          if (!this.store.getSelectedColumnIds().includes(col.id)) {
            this.store.setSelectedColumns([col.id]);
          }
        });

        input.addEventListener('change', () => {
          const trimmed = input.value.trim();
          if (trimmed === '') {
            this.store.dispatch({
              type: 'SET_CELL',
              bookId: book.id,
              sheetId: sheet.id,
              colId: col.id,
              rowIndex: r,
              value: NaN,
            });
            return;
          }

          const numVal = Number(trimmed);
          if (Number.isFinite(numVal)) {
            this.store.dispatch({
              type: 'SET_CELL',
              bookId: book.id,
              sheetId: sheet.id,
              colId: col.id,
              rowIndex: r,
              value: numVal,
            });
          } else {
            this.store.dispatch({
              type: 'SET_CELL',
              bookId: book.id,
              sheetId: sheet.id,
              colId: col.id,
              rowIndex: r,
              value: NaN,
              textValue: trimmed,
            });
          }
        });

        input.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            this.cellSelection = { anchorRow: 0, anchorCol: 0, focusRow: sheet.rowCount - 1, focusCol: sheet.columns.length - 1 };
            this.paintCellSelection();
            return;
          }
          const moves: Record<string, [number, number]> = {
            Enter: [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
          };
          const movement = moves[e.key];
          if (movement) {
            e.preventDefault();
            let nextRow = r + movement[0];
            let appendedRow = false;
            if (e.key === 'Enter' && nextRow >= sheet.rowCount) {
              this.store.dispatch({ type: 'ADD_ROWS', bookId: book.id, sheetId: sheet.id, count: 1 });
              appendedRow = true;
            } else {
              nextRow = Math.max(0, Math.min(sheet.rowCount - 1, nextRow));
            }
            input.blur();
            const nextCol = Math.max(0, Math.min(sheet.columns.length - 1, cIdx + movement[1]));
            requestAnimationFrame(() => { if (appendedRow) this.render(); this.focusCell(nextRow, nextCol); });
          }
        });

        input.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) return;
          this.selectingCells = true;
          this.cellSelection = { anchorRow: r, anchorCol: cIdx, focusRow: r, focusCol: cIdx };
          this.paintCellSelection();
        });
        input.addEventListener('pointerenter', (event) => {
          if (!this.selectingCells || (event.buttons & 1) === 0) return;
          this.cellSelection = { ...(this.cellSelection ?? { anchorRow: r, anchorCol: cIdx, focusRow: r, focusCol: cIdx }), focusRow: r, focusCol: cIdx };
          this.paintCellSelection();
        });

        td.appendChild(input);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    scrollWrap.appendChild(table);
    this.container.appendChild(scrollWrap);

    // 3. Bottom Multi-Sheet Strip (Sheet1 | FitLinear1 | FitLinearCurve1 | +)
    const sheetBar = document.createElement('div');
    sheetBar.className = 'sheet-tabbar';

    for (const s of book.sheets) {
      const sTab = document.createElement('div');
      sTab.className = 'sheet-tab';
      if (s.id === sheet.id) {
        sTab.classList.add('active');
      }

      const nameEl = document.createElement('span');
      nameEl.textContent = s.name;
      sTab.appendChild(nameEl);

      sTab.addEventListener('click', () => {
        this.store.setActiveSheet(book.id, s.id);
      });

      sTab.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const nextName = window.prompt('Rename worksheet:', s.name);
        if (nextName && nextName.trim()) {
          this.store.dispatch({
            type: 'RENAME_SHEET',
            bookId: book.id,
            sheetId: s.id,
            name: nextName.trim(),
          });
        }
      });

      if (book.sheets.length > 1) {
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'sheet-tab-close';
        closeBtn.textContent = '×';
        closeBtn.title = 'Delete worksheet';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.store.dispatch({
            type: 'DELETE_SHEET',
            bookId: book.id,
            sheetId: s.id,
          });
        });
        sTab.appendChild(closeBtn);
      }

      sheetBar.appendChild(sTab);
    }

    this.container.appendChild(sheetBar);
    this.paintCellSelection();
  }

  private focusCell(row: number, col: number): void {
    const target = this.container.querySelector<HTMLInputElement>(`.num-input[data-row="${row}"][data-col-index="${col}"]`);
    target?.focus();
    target?.select();
  }

  private paintCellSelection(): void {
    const selection = this.cellSelection;
    this.container.querySelectorAll<HTMLElement>('.grid-data-cell').forEach((cell) => {
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.colIndex);
      const selected = selection && row >= Math.min(selection.anchorRow, selection.focusRow) && row <= Math.max(selection.anchorRow, selection.focusRow) && col >= Math.min(selection.anchorCol, selection.focusCol) && col <= Math.max(selection.anchorCol, selection.focusCol);
      cell.classList.toggle('cell-selected', Boolean(selected));
    });
  }

  private handlePaste(event: ClipboardEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.classList.contains('num-input')) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const startRow = Number(target.dataset.row ?? 0);
    const startCol = Number(target.dataset.colIndex ?? 0);
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
    if (!rows.length) return;
    const active = this.getBookId ? this.store.getBookSheet(this.getBookId() ?? '') : this.store.getActiveSheet();
    if (!active) return;
    const { book, sheet } = active;
    const neededRows = startRow + rows.length - sheet.rowCount;
    this.store.beginTransaction();
    try {
      if (neededRows > 0) this.store.dispatch({ type: 'ADD_ROWS', bookId: book.id, sheetId: sheet.id, count: neededRows });
      for (let rowOffset = 0; rowOffset < rows.length; rowOffset++) {
        for (let colOffset = 0; colOffset < rows[rowOffset].length; colOffset++) {
          const col = sheet.columns[startCol + colOffset];
          if (!col) continue;
          const value = rows[rowOffset][colOffset].trim();
          const number = value === '' ? NaN : Number(value);
          this.store.dispatch({
            type: 'SET_CELL', bookId: book.id, sheetId: sheet.id, colId: col.id,
            rowIndex: startRow + rowOffset,
            value: Number.isFinite(number) ? number : NaN,
            ...(value !== '' && !Number.isFinite(number) ? { textValue: value } : {}),
          });
        }
      }
    } finally {
      this.store.commitTransaction();
    }
    this.cellSelection = { anchorRow: startRow, anchorCol: startCol, focusRow: startRow + rows.length - 1, focusCol: Math.min(sheet.columns.length - 1, startCol + Math.max(...rows.map((row) => row.length)) - 1) };
    this.render();
    this.focusCell(startRow, startCol);
  }

  private syncColumnSelectionClasses(): void {
    const selectedCols = new Set(this.store.getSelectedColumnIds());
    const cells = this.container.querySelectorAll<HTMLElement>('[data-col-id]');
    cells.forEach((cell) => {
      const colId = cell.dataset.colId;
      if (colId && selectedCols.has(colId)) {
        cell.classList.add('col-selected');
      } else {
        cell.classList.remove('col-selected');
      }
    });
  }
}
