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
    const selectedCols = new Set(this.store.getSelectedColumnIds());

    this.container.innerHTML = '';
    this.container.className = 'workbook-shell';

    // 1. Top Workbook Action Strip
    const actionBar = document.createElement('div');
    actionBar.className = 'workbook-toolbar';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'workbook-title';
    titleSpan.textContent = `${book.name} — ${sheet.name} (${sheet.rowCount} rows × ${sheet.columns.length} cols)`;

    const addColBtn = document.createElement('button');
    addColBtn.type = 'button';
    addColBtn.className = 'wb-btn';
    addColBtn.textContent = '+ Add Column';
    const addColRole = document.createElement('select');
    addColRole.className = 'wb-role-select'; addColRole.title = 'Role for the new column';
    for (const role of ROLE_CYCLE) { const option = document.createElement('option'); option.value = role; option.textContent = role === 'YErr' ? 'yEr±' : role === 'XErr' ? 'xEr±' : role; option.selected = role === 'Y'; addColRole.append(option); }
    addColBtn.addEventListener('click', () => {
      this.store.dispatch({
        type: 'ADD_COLUMN',
        bookId: book.id,
        sheetId: sheet.id,
        role: addColRole.value as ColumnRole,
      });
    });

    const fillXBtn = document.createElement('button');
    fillXBtn.type = 'button';
    fillXBtn.className = 'wb-btn';
    fillXBtn.textContent = 'Fill Row # in Selected';
    fillXBtn.title = 'Fill primary selected column with 1, 2, 3, ...';
    fillXBtn.addEventListener('click', () => {
      const targetColId =
        this.store.getSelectedColumnIds()[0] ?? sheet.columns[0]?.id;
      if (!targetColId) return;
      this.store.dispatch({
        type: 'FILL_ROW_NUMBERS',
        bookId: book.id,
        sheetId: sheet.id,
        colId: targetColId,
        start: 1,
        step: 1,
      });
    });

    const addRowBtn = document.createElement('button');
    addRowBtn.type = 'button';
    addRowBtn.className = 'wb-btn';
    addRowBtn.textContent = '+ Add Row';
    addRowBtn.title = 'Append one empty row';
    addRowBtn.addEventListener('click', () => {
      this.store.dispatch({
        type: 'ADD_ROWS',
        bookId: book.id,
        sheetId: sheet.id,
        count: 1,
      });
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'wb-btn';
    clearBtn.textContent = 'Clear Sheet';
    clearBtn.title = 'Clear numeric and text cell values; this can be undone';
    clearBtn.addEventListener('click', () => {
      if (!window.confirm(`Clear all values in ${sheet.name}? This can be undone.`)) return;
      this.store.dispatch({ type: 'CLEAR_SHEET', bookId: book.id, sheetId: sheet.id });
    });

    actionBar.append(titleSpan, addColRole, addColBtn, fillXBtn, addRowBtn, clearBtn);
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
        if (selectedCols.has(col.id)) {
          td.classList.add('col-selected');
        }

        const buf = colBuffers[cIdx];
        const rawVal = buf && r < buf.length ? buf[r] : NaN;
        const textOverride = col.textCells?.[r];

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'grid-cell-input num-input';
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
          if (e.key === 'Enter') {
            input.blur();
          }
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

    const addSheetBtn = document.createElement('button');
    addSheetBtn.type = 'button';
    addSheetBtn.className = 'sheet-add-btn';
    addSheetBtn.textContent = '+';
    addSheetBtn.title = 'Add new worksheet to this workbook';
    addSheetBtn.addEventListener('click', () => {
      this.store.dispatch({
        type: 'ADD_SHEET',
        bookId: book.id,
      });
    });

    sheetBar.appendChild(addSheetBtn);
    this.container.appendChild(sheetBar);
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
