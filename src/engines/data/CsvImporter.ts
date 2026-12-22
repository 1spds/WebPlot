import { makeColumnDataKey, ProjectStore } from '../../core/ProjectStore';
import { ColumnRole } from '../../core/types';
import { DataStore } from './DataStore';

export interface ImportCsvNewWorkbookOptions {
  csvText: string;
  fileName: string;
  dataStore: DataStore;
  store: ProjectStore;
}

function detectDelimiter(lines: string[]): string {
  const candidates = [',', '\t', ';'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let score = 0;
    for (let i = 0; i < Math.min(lines.length, 10); i++) {
      const count = lines[i].split(delim).length - 1;
      if (count > 0) score += count;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  cells.push(current.trim());
  return cells;
}

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.replace(/^["']|["']$/g, '').trim();
  if (cleaned === '') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function sanitizeBookTitle(fileName: string): string {
  const base = fileName.replace(/\.[^/.]+$/, '').trim();
  return base || 'ImportedBook';
}

export function importCsvToNewWorkbook(options: ImportCsvNewWorkbookOptions): void {
  const { csvText, fileName, dataStore, store } = options;

  // Strip UTF-8 BOM and split into non-empty lines
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleanText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    throw new Error('The selected CSV file is empty.');
  }

  const delimiter = detectDelimiter(rawLines);
  const parsedRows = rawLines.map((line) => splitDelimitedLine(line, delimiter));

  // Locate the first row that contains at least one valid numerical value
  const firstNumericRowIdx = parsedRows.findIndex((row) =>
    row.some((cell) => parseNumericCell(cell) !== null)
  );

  if (firstNumericRowIdx === -1) {
    throw new Error('No numerical values found in the CSV file.');
  }

  const numericRows = parsedRows.slice(firstNumericRowIdx);
  const rowCount = numericRows.length;
  const colCount = Math.max(...numericRows.map((r) => r.length));

  if (colCount === 0) {
    throw new Error('No columns detected in the CSV file.');
  }

  // Build typed column buffers starting from the first numerical row
  const buffers: Float64Array[] = Array.from(
    { length: colCount },
    () => new Float64Array(rowCount).fill(NaN)
  );

  for (let r = 0; r < rowCount; r++) {
    const row = numericRows[r];
    for (let c = 0; c < colCount; c++) {
      const rawCell = c < row.length ? row[c] : '';
      const parsed = parseNumericCell(rawCell);
      buffers[c][r] = parsed !== null ? parsed : NaN;
    }
  }

  // 1. Spawn a brand-new workbook and activate it
  store.dispatch({ type: 'ADD_BOOK' });

  const activeTabId = store.getActiveTabId();
  if (activeTabId) {
    store.dispatch({
      type: 'RENAME_TAB',
      tabId: activeTabId,
      title: sanitizeBookTitle(fileName),
    });
  }

  let activeSheet = store.getActiveSheet();
  if (!activeSheet) {
    throw new Error('Failed to create a new workbook for CSV import.');
  }

  const { book, sheet } = activeSheet;

  // 2. Match exact CSV column count in the new sheet
  while (sheet.columns.length < colCount) {
    store.dispatch({
      type: 'ADD_COLUMN',
      bookId: book.id,
      sheetId: sheet.id,
      role: 'Y',
    });
  }
  while (sheet.columns.length > colCount) {
    const lastCol = sheet.columns[sheet.columns.length - 1];
    store.dispatch({
      type: 'DELETE_COLUMN',
      bookId: book.id,
      sheetId: sheet.id,
      colId: lastCol.id,
    });
  }

  // Re-fetch sheet reference after structural column updates
  activeSheet = store.getActiveSheet();
  if (!activeSheet) return;
  const finalSheet = activeSheet.sheet;

  // 3. Assign X/Y roles and keep Long Name, Units, Comments, and F(x) empty
  finalSheet.columns.forEach((col, idx) => {
    const role: ColumnRole = idx === 0 && colCount > 1 ? 'X' : 'Y';
    store.dispatch({
      type: 'SET_COLUMN_META',
      bookId: book.id,
      sheetId: finalSheet.id,
      colId: col.id,
      patch: {
        role,
        longName: '',
        units: '',
        comments: '',
        formula: '',
      },
    });

    const dataKey = makeColumnDataKey(book.id, finalSheet.id, col.id);
    dataStore.setColumn(dataKey, buffers[idx]);
  });

  // 4. Ensure sheet rowCount fits all imported CSV rows
  if (rowCount > 0 && finalSheet.columns[0]) {
    store.dispatch({
      type: 'SET_CELL',
      bookId: book.id,
      sheetId: finalSheet.id,
      colId: finalSheet.columns[0].id,
      rowIndex: rowCount - 1,
      value: buffers[0][rowCount - 1],
    });
  }

  // 5. Select all imported columns so plotting is one click away
  store.setSelectedColumns(finalSheet.columns.map((c) => c.id));
}
