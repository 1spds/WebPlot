import {
  AnnotationNode,
  GraphLayer,
  GraphPage,
  SceneNode,
  TransientPreview,
} from './coordinates';
import {
  AnalysisSheetSpec,
  ColumnRole,
  DocumentTab,
  ProjectCommand,
  ProjectSnapshot,
  RangeSelection,
  ToolMode,
  WorkbookDoc,
  WorksheetColumn,
  WorksheetDoc,
} from './types';
import { DataStore } from '../engines/data/DataStore';

export type StoreChangeReason =
  | 'project'
  | 'scene'
  | 'data'
  | 'selection'
  | 'tool'
  | 'preview';

export type StoreListener = (reason: StoreChangeReason) => void;

export function makeColumnDataKey(
  bookId: string,
  sheetId: string,
  colId: string
): string {
  return `${bookId}:${sheetId}:${colId}`;
}

export function parseColumnDataKey(
  key: string
): { bookId: string; sheetId: string; colId: string } | null {
  const parts = key.split(':');
  if (parts.length !== 3) return null;
  return { bookId: parts[0], sheetId: parts[1], colId: parts[2] };
}

function indexToShortName(index: number): string {
  let n = index;
  let name = '';
  while (n >= 0) {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  }
  return name;
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

function cloneJson<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

interface HistoryEntry {
  tabs: DocumentTab[];
  activeTabId: string;
  workbooks: WorkbookDoc[];
  graphs: GraphPage[];
  buffers: Record<string, Float64Array>;
}

export class ProjectStore {
  private dataStore: DataStore;
  private tabs: DocumentTab[] = [];
  private activeTabId = '';
  private workbooks: WorkbookDoc[] = [];
  private graphs: GraphPage[] = [];

  private selectedColumnIds: string[] = [];
  private selectedNodeId: string | null = null;
  private activeTool: ToolMode = 'select';
  private preview: TransientPreview | null = null;
  private rangeSelection: RangeSelection | null = null;
  private zoomHistory = new Map<string, { xMin: number; xMax: number; yMin: number; yMax: number }[]>();

  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private transactionStart: HistoryEntry | null = null;

  private listeners = new Set<StoreListener>();

  constructor(dataStore: DataStore) {
    this.dataStore = dataStore;
  }

  public subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(reason: StoreChangeReason): void {
    for (const listener of this.listeners) {
      listener(reason);
    }
  }

  // =========================================================================
  // SNAPSHOT & UNDO/REDO HISTORY
  // =========================================================================

  private captureHistoryEntry(): HistoryEntry {
    const buffers: Record<string, Float64Array> = {};
    for (const book of this.workbooks) {
      for (const sheet of book.sheets) {
        for (const col of sheet.columns) {
          const key = makeColumnDataKey(book.id, sheet.id, col.id);
          const buf = this.dataStore.getColumn(key);
          if (buf) {
            buffers[key] = new Float64Array(buf);
          }
        }
      }
    }

    return {
      tabs: cloneJson(this.tabs),
      activeTabId: this.activeTabId,
      workbooks: cloneJson(this.workbooks),
      graphs: cloneJson(this.graphs),
      buffers,
    };
  }

  private restoreHistoryEntry(entry: HistoryEntry): void {
    this.tabs = cloneJson(entry.tabs);
    this.activeTabId = entry.activeTabId;
    this.workbooks = cloneJson(entry.workbooks);
    this.graphs = cloneJson(entry.graphs);

    for (const [key, buf] of Object.entries(entry.buffers)) {
      this.dataStore.setColumn(key, new Float64Array(buf));
    }

    this.selectedNodeId = null;
    this.preview = null;
  }

  private pushUndoState(): void {
    if (this.transactionStart) return;
    this.undoStack.push(this.captureHistoryEntry());
    if (this.undoStack.length > 50) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.captureHistoryEntry());
    this.restoreHistoryEntry(prev);
    this.notify('project');
    this.notify('data');
  }

  public redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.captureHistoryEntry());
    this.restoreHistoryEntry(next);
    this.notify('project');
    this.notify('data');
  }

  public getProjectSnapshot(): ProjectSnapshot {
    const columns: Record<string, (number | null)[]> = {};
    for (const book of this.workbooks) {
      for (const sheet of book.sheets) {
        for (const col of sheet.columns) {
          const key = makeColumnDataKey(book.id, sheet.id, col.id);
          const buf = this.dataStore.getColumn(key);
          if (buf) {
            columns[key] = Array.from(buf, (v) =>
              Number.isFinite(v) ? v : null
            );
          }
        }
      }
    }

    return {
      version: 4,
      tabs: cloneJson(this.tabs),
      activeTabId: this.activeTabId,
      workbooks: cloneJson(this.workbooks),
      graphs: cloneJson(this.graphs),
      columns,
    };
  }

  public loadProjectSnapshot(snapshot: ProjectSnapshot): void {
    this.dataStore.clearAll();
    this.tabs = cloneJson(snapshot.tabs);
    this.activeTabId = snapshot.activeTabId;
    this.workbooks = cloneJson(snapshot.workbooks).map((book) => ({
      ...book,
      activeSheetId: book.activeSheetId || book.sheets[0]?.id || '',
    }));
    this.graphs = cloneJson(snapshot.graphs);
    // Expand the original default plot rectangle in older saved projects so the
    // plot uses more of the graph page. Custom layer layouts are left intact.
    for (const graph of this.graphs) {
      if (graph.width !== 900 || graph.height !== 580) continue;
      for (const layer of graph.layers) {
        const { x, y, width, height } = layer.rect;
        const wasDefaultRect = (x === 110 && y === 55 && width === 690 && height === 430)
          || (x === 95 && y === 50 && width === 740 && height === 445);
        if (wasDefaultRect) layer.rect = { x: 64, y: 38, width: 802, height: 477 };
      }
    }

    for (const [key, arr] of Object.entries(snapshot.columns)) {
      const f64 = Float64Array.from(arr, (v) =>
        v === null || v === undefined ? NaN : Number(v)
      );
      this.dataStore.setColumn(key, f64);
    }

    this.undoStack = [];
    this.redoStack = [];
    this.selectedNodeId = null;
    this.rangeSelection = null;

    const activeSheet = this.getActiveSheet();
    this.selectedColumnIds = activeSheet
      ? activeSheet.sheet.columns.slice(0, 2).map((c) => c.id)
      : [];

    this.notify('project');
    this.notify('data');
  }

  // =========================================================================
  // GETTERS & ACTIVE DOCUMENT / LAYER / SHEET SELECTORS
  // =========================================================================

  public getTabs(): DocumentTab[] {
    return this.tabs;
  }

  public getActiveTabId(): string {
    return this.activeTabId;
  }

  public getActiveTab(): DocumentTab | undefined {
    return this.tabs.find((t) => t.id === this.activeTabId);
  }

  public setActiveTab(tabId: string): void {
    if (this.activeTabId === tabId) return;
    if (!this.tabs.some((t) => t.id === tabId)) return;

    this.activeTabId = tabId;
    this.selectedNodeId = null;
    this.preview = null;

    const activeSheet = this.getActiveSheet();
    if (activeSheet) {
      this.selectedColumnIds = activeSheet.sheet.columns
        .slice(0, 2)
        .map((c) => c.id);
    }

    this.notify('project');
  }

  public getWorkbooks(): WorkbookDoc[] {
    return this.workbooks;
  }

  public getBookSheet(bookId: string): { book: WorkbookDoc; sheet: WorksheetDoc } | undefined {
    const book = this.workbooks.find((item) => item.id === bookId);
    if (!book || !book.sheets.length) return undefined;
    const sheet = book.sheets.find((item) => item.id === book.activeSheetId) ?? book.sheets[0];
    return { book, sheet };
  }

  public getGraphs(): GraphPage[] {
    return this.graphs;
  }

  public getActiveSheet():
    | { book: WorkbookDoc; sheet: WorksheetDoc }
    | undefined {
    const activeTab = this.getActiveTab();
    if (!activeTab || activeTab.kind !== 'book') return undefined;

    const book = this.workbooks.find((b) => b.id === activeTab.id);
    if (!book || book.sheets.length === 0) return undefined;

    const sheet =
      book.sheets.find((s) => s.id === book.activeSheetId) ?? book.sheets[0];
    if (book.activeSheetId !== sheet.id) {
      book.activeSheetId = sheet.id;
    }

    return { book, sheet };
  }

  public setActiveSheet(bookId: string, sheetId: string): void {
    this.dispatch({ type: 'SET_ACTIVE_SHEET', bookId, sheetId });
  }

  public getActiveGraph(): GraphPage | undefined {
    const activeTab = this.getActiveTab();
    if (!activeTab || activeTab.kind !== 'graph') return undefined;
    return this.graphs.find((g) => g.id === activeTab.id);
  }

  public getActiveLayer(): GraphLayer | undefined {
    const graph = this.getActiveGraph();
    if (!graph) return undefined;
    return (
      graph.layers.find((l) => l.id === graph.activeLayerId) ?? graph.layers[0]
    );
  }

  public setActiveLayer(layerId: string): void {
    const graph = this.getActiveGraph();
    if (!graph || graph.activeLayerId === layerId) return;
    if (!graph.layers.some((l) => l.id === layerId)) return;
    graph.activeLayerId = layerId;
    this.notify('scene');
  }

  public pushZoomHistory(layer: GraphLayer): void {
    const stack = this.zoomHistory.get(layer.id) ?? [];
    stack.push({ xMin: layer.xAxis.min, xMax: layer.xAxis.max, yMin: layer.yAxis.min, yMax: layer.yAxis.max });
    if (stack.length > 50) stack.shift();
    this.zoomHistory.set(layer.id, stack);
  }

  public zoomOut(layerId: string): boolean {
    const stack = this.zoomHistory.get(layerId);
    const previous = stack?.pop();
    if (!previous) return false;
    this.mutateGraph((graph) => {
      const layer = graph.layers.find((item) => item.id === layerId);
      if (!layer) return;
      layer.xAxis.min = previous.xMin; layer.xAxis.max = previous.xMax;
      layer.yAxis.min = previous.yMin; layer.yAxis.max = previous.yMax;
    });
    return true;
  }

  public getSelectedColumnIds(): string[] {
    return this.selectedColumnIds;
  }

  public setSelectedColumns(colIds: string[]): void {
    this.selectedColumnIds = [...colIds];
    this.notify('selection');
  }

  public toggleSelectedColumn(colId: string, multi: boolean): void {
    if (!multi) {
      this.selectedColumnIds = [colId];
    } else if (this.selectedColumnIds.includes(colId)) {
      this.selectedColumnIds = this.selectedColumnIds.filter(
        (id) => id !== colId
      );
    } else {
      this.selectedColumnIds = [...this.selectedColumnIds, colId];
    }
    this.notify('selection');
  }

  public getActiveTool(): ToolMode {
    return this.activeTool;
  }

  public setActiveTool(tool: ToolMode): void {
    if (this.activeTool === tool) return;
    this.activeTool = tool;
    this.preview = null;
    this.notify('tool');
  }

  public getSelectedNodeId(): string | null {
    return this.selectedNodeId;
  }

  public setSelectedNode(nodeId: string | null): void {
    if (this.selectedNodeId === nodeId) return;
    this.selectedNodeId = nodeId;
    this.notify('selection');
  }

  public togglePointHighlight(seriesId: string, index: number): void {
    this.mutateGraph((graph) => {
      const series = graph.layers.flatMap((layer) => layer.series).find((item) => item.id === seriesId);
      if (!series) return;
      const values = new Set(series.highlightedIndices ?? []);
      if (values.has(index)) values.delete(index); else values.add(index);
      series.highlightedIndices = [...values].sort((a, b) => a - b);
      series.highlightColor ??= '#f43f5e';
    });
  }

  public getSelectedNode(): { layer: GraphLayer; node: SceneNode } | null {
    const graph = this.getActiveGraph();
    if (!graph || !this.selectedNodeId) return null;

    for (const layer of graph.layers) {
      const series = layer.series.find((s) => s.id === this.selectedNodeId);
      if (series) return { layer, node: series };

      const ann = layer.annotations.find((a) => a.id === this.selectedNodeId);
      if (ann) return { layer, node: ann };
    }
    return null;
  }

  public getPreview(): TransientPreview | null {
    return this.preview;
  }

  public setPreview(preview: TransientPreview | null): void {
    this.preview = preview;
    this.notify('preview');
  }

  public getRangeSelection(
    graphId?: string,
    layerId?: string
  ): RangeSelection | null {
    if (!this.rangeSelection) return null;
    if (graphId && this.rangeSelection.graphId !== graphId) return null;
    if (layerId && this.rangeSelection.layerId !== layerId) return null;
    return this.rangeSelection;
  }

  public setRangeSelection(range: RangeSelection | null): void {
    this.rangeSelection = range;
    this.notify('scene');
  }

  // =========================================================================
  // GRAPH SCENE MUTATIONS & INTERACTIVE TRANSACTIONS
  // =========================================================================

  public mutateGraph(mutator: (graph: GraphPage) => void): void {
    const graph = this.getActiveGraph();
    if (!graph) return;
    this.pushUndoState();
    mutator(graph);
    this.notify('scene');
  }

  public beginTransaction(): void {
    if (!this.transactionStart) {
      this.transactionStart = this.captureHistoryEntry();
    }
  }

  public updateLive(mutator: (graph: GraphPage) => void): void {
    const graph = this.getActiveGraph();
    if (!graph) return;
    mutator(graph);
    this.notify('scene');
  }

  public commitTransaction(): void {
    if (!this.transactionStart) return;
    this.undoStack.push(this.transactionStart);
    if (this.undoStack.length > 50) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.transactionStart = null;
    this.notify('scene');
  }

  public addAnnotation(
    layerId: string,
    annotation: AnnotationNode,
    select = false
  ): void {
    const graph = this.getActiveGraph();
    if (!graph) return;
    const layer = graph.layers.find((l) => l.id === layerId);
    if (!layer) return;

    this.pushUndoState();
    layer.annotations.push(annotation);
    if (select) {
      this.selectedNodeId = annotation.id;
    }
    this.notify('scene');
  }

  public deleteNode(nodeId: string): void {
    const graph = this.getActiveGraph();
    if (!graph) return;

    this.pushUndoState();
    for (const layer of graph.layers) {
      layer.series = layer.series.filter((s) => s.id !== nodeId);
      layer.annotations = layer.annotations.filter((a) => a.id !== nodeId);
    }
    if (this.selectedNodeId === nodeId) {
      this.selectedNodeId = null;
    }
    this.notify('scene');
  }

  // =========================================================================
  // COMMAND DISPATCHER (WORKBOOKS, SHEETS, COLUMNS, GRAPHS, ANALYSIS)
  // =========================================================================

  public dispatch(cmd: ProjectCommand): void {
    switch (cmd.type) {
      case 'ADD_BOOK': {
        this.pushUndoState();
        const bookNum = this.workbooks.length + 1;
        const bookId = generateId('book');
        const sheetId = generateId('sheet');
        const colAId = generateId('col');
        const colBId = generateId('col');
        const rowCount = 30;

        const book: WorkbookDoc = {
          id: bookId,
          name: `Book${bookNum}`,
          activeSheetId: sheetId,
          sheets: [
            {
              id: sheetId,
              name: 'Sheet1',
              rowCount,
              columns: [
                {
                  id: colAId,
                  shortName: 'A',
                  role: 'X',
                  longName: '',
                  units: '',
                  comments: '',
                },
                {
                  id: colBId,
                  shortName: 'B',
                  role: 'Y',
                  longName: '',
                  units: '',
                  comments: '',
                },
              ],
            },
          ],
        };

        this.dataStore.setColumn(
          makeColumnDataKey(bookId, sheetId, colAId),
          new Float64Array(rowCount).fill(NaN)
        );
        this.dataStore.setColumn(
          makeColumnDataKey(bookId, sheetId, colBId),
          new Float64Array(rowCount).fill(NaN)
        );

        this.workbooks.push(book);
        this.tabs.push({ id: bookId, kind: 'book', title: book.name });
        this.activeTabId = bookId;
        this.selectedColumnIds = [colAId, colBId];
        this.notify('project');
        this.notify('data');
        break;
      }

      case 'ADD_SHEET': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        if (!book) return;
        this.pushUndoState();

        const sheetId = generateId('sheet');
        const colAId = generateId('col');
        const colBId = generateId('col');
        const rowCount = 30;
        const sheetName = cmd.name ?? `Sheet${book.sheets.length + 1}`;

        const sheet: WorksheetDoc = {
          id: sheetId,
          name: sheetName,
          rowCount,
          columns: [
            {
              id: colAId,
              shortName: 'A',
              role: 'X',
              longName: '',
              units: '',
              comments: '',
            },
            {
              id: colBId,
              shortName: 'B',
              role: 'Y',
              longName: '',
              units: '',
              comments: '',
            },
          ],
        };

        this.dataStore.setColumn(
          makeColumnDataKey(book.id, sheetId, colAId),
          new Float64Array(rowCount).fill(NaN)
        );
        this.dataStore.setColumn(
          makeColumnDataKey(book.id, sheetId, colBId),
          new Float64Array(rowCount).fill(NaN)
        );

        book.sheets.push(sheet);
        book.activeSheetId = sheetId;
        this.selectedColumnIds = [colAId, colBId];
        this.notify('project');
        this.notify('data');
        break;
      }

      case 'SET_ACTIVE_SHEET': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        if (!book) return;
        const target = book.sheets.find((s) => s.id === cmd.sheetId);
        if (!target || book.activeSheetId === target.id) return;

        book.activeSheetId = target.id;
        this.selectedColumnIds = target.columns.slice(0, 2).map((c) => c.id);
        this.notify('project');
        break;
      }

      case 'RENAME_SHEET': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        if (!sheet) return;

        this.pushUndoState();
        sheet.name = cmd.name;
        this.notify('project');
        break;
      }

      case 'DELETE_SHEET': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        if (!book || book.sheets.length <= 1) return;
        const idx = book.sheets.findIndex((s) => s.id === cmd.sheetId);
        if (idx === -1) return;

        this.pushUndoState();
        const [removed] = book.sheets.splice(idx, 1);
        for (const col of removed.columns) {
          this.dataStore.deleteColumn(
            makeColumnDataKey(book.id, removed.id, col.id)
          );
        }

        if (book.activeSheetId === removed.id) {
          const fallback = book.sheets[Math.max(0, idx - 1)];
          book.activeSheetId = fallback.id;
          this.selectedColumnIds = fallback.columns
            .slice(0, 2)
            .map((c) => c.id);
        }

        this.notify('project');
        this.notify('data');
        break;
      }

      case 'RENAME_TAB': {
        const tab = this.tabs.find((t) => t.id === cmd.tabId);
        if (!tab) return;
        this.pushUndoState();
        tab.title = cmd.title;

        if (tab.kind === 'book') {
          const book = this.workbooks.find((b) => b.id === tab.id);
          if (book) book.name = cmd.title;
        } else {
          const graph = this.graphs.find((g) => g.id === tab.id);
          if (graph) graph.name = cmd.title;
        }
        this.notify('project');
        break;
      }

      case 'CLOSE_TAB': {
        if (this.tabs.length <= 1) return;
        const idx = this.tabs.findIndex((t) => t.id === cmd.tabId);
        if (idx === -1) return;

        this.pushUndoState();
        const [removed] = this.tabs.splice(idx, 1);

        if (removed.kind === 'book') {
          const book = this.workbooks.find((b) => b.id === removed.id);
          if (book) {
            for (const sheet of book.sheets) {
              for (const col of sheet.columns) {
                this.dataStore.deleteColumn(
                  makeColumnDataKey(book.id, sheet.id, col.id)
                );
              }
            }
          }
          this.workbooks = this.workbooks.filter((b) => b.id !== removed.id);
        } else {
          this.graphs = this.graphs.filter((g) => g.id !== removed.id);
          if (this.rangeSelection?.graphId === removed.id) {
            this.rangeSelection = null;
          }
        }

        if (this.activeTabId === removed.id) {
          const nextTab = this.tabs[Math.max(0, idx - 1)];
          this.activeTabId = nextTab.id;
        }
        this.notify('project');
        break;
      }

      case 'CREATE_GRAPH': {
        this.pushUndoState();
        this.graphs.push(cmd.graph);
        this.tabs.push({
          id: cmd.graph.id,
          kind: 'graph',
          title: cmd.graph.name,
        });
        this.activeTabId = cmd.graph.id;
        this.selectedNodeId = null;
        this.notify('project');
        break;
      }

      case 'ADD_ROWS': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        if (!book || !sheet || !Number.isFinite(cmd.count) || cmd.count <= 0) return;
        const count = Math.min(10000, Math.floor(cmd.count));
        this.pushUndoState();
        const nextCount = sheet.rowCount + count;
        for (const col of sheet.columns) {
          const key = makeColumnDataKey(book.id, sheet.id, col.id);
          const current = this.dataStore.getColumn(key);
          const next = new Float64Array(nextCount).fill(NaN);
          if (current) next.set(current.subarray(0, Math.min(current.length, sheet.rowCount)));
          this.dataStore.setColumn(key, next);
        }
        sheet.rowCount = nextCount;
        this.notify('project');
        this.notify('data');
        break;
      }

      case 'CLEAR_SHEET': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        if (!book || !sheet) return;
        this.pushUndoState();
        for (const col of sheet.columns) {
          this.dataStore.setColumn(makeColumnDataKey(book.id, sheet.id, col.id), new Float64Array(sheet.rowCount).fill(NaN));
          col.textCells = {};
        }
        this.notify('project');
        this.notify('data');
        break;
      }

      case 'ADD_COLUMN': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        if (!book || !sheet) return;

        this.pushUndoState();
        const colId = generateId('col');
        const shortName = indexToShortName(sheet.columns.length);
        sheet.columns.push({
          id: colId,
          shortName,
          role: cmd.role,
          longName: '',
          units: '',
          comments: '',
        });

        this.dataStore.setColumn(
          makeColumnDataKey(book.id, sheet.id, colId),
          new Float64Array(sheet.rowCount).fill(NaN)
        );

        this.notify('project');
        this.notify('data');
        break;
      }

      case 'DELETE_COLUMN': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        if (!book || !sheet || sheet.columns.length <= 1) return;

        this.pushUndoState();
        sheet.columns = sheet.columns.filter((c) => c.id !== cmd.colId);
        sheet.columns.forEach((c, idx) => {
          c.shortName = indexToShortName(idx);
        });

        this.dataStore.deleteColumn(
          makeColumnDataKey(book.id, sheet.id, cmd.colId)
        );
        this.selectedColumnIds = this.selectedColumnIds.filter(
          (id) => id !== cmd.colId
        );

        this.notify('project');
        this.notify('data');
        break;
      }

      case 'SET_COLUMN_META': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        const col = sheet?.columns.find((c) => c.id === cmd.colId);
        if (!book || !sheet || !col) return;

        if (cmd.patch.formula !== undefined && cmd.patch.formula.trim() !== '') {
          this.validateFormulaExpression(cmd.patch.formula, sheet);
        }

        this.pushUndoState();
        Object.assign(col, cmd.patch);
        this.recomputeSheetFormulas(book.id, sheet);
        this.notify('project');
        this.notify('data');
        break;
      }

      case 'SET_CELL': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        const col = sheet?.columns.find((c) => c.id === cmd.colId);
        if (!book || !sheet || !col) return;

        this.pushUndoState();

        if (cmd.rowIndex >= sheet.rowCount) {
          const nextRowCount = cmd.rowIndex + 1;
          for (const c of sheet.columns) {
            const key = makeColumnDataKey(book.id, sheet.id, c.id);
            const oldBuf = this.dataStore.getColumn(key);
            const nextBuf = new Float64Array(nextRowCount).fill(NaN);
            if (oldBuf) {
              nextBuf.set(oldBuf.subarray(0, Math.min(oldBuf.length, nextRowCount)));
            }
            this.dataStore.setColumn(key, nextBuf);
          }
          sheet.rowCount = nextRowCount;
        }

        const targetKey = makeColumnDataKey(book.id, sheet.id, col.id);
        const buf =
          this.dataStore.getColumn(targetKey) ??
          new Float64Array(sheet.rowCount).fill(NaN);
        const copy = new Float64Array(buf);
        copy[cmd.rowIndex] = cmd.value;
        this.dataStore.setColumn(targetKey, copy);

        if (cmd.textValue !== undefined) {
          col.textCells = { ...(col.textCells ?? {}), [cmd.rowIndex]: cmd.textValue };
        } else if (col.textCells && cmd.rowIndex in col.textCells) {
          const nextText = { ...col.textCells };
          delete nextText[cmd.rowIndex];
          col.textCells = nextText;
        }

        this.recomputeSheetFormulas(book.id, sheet);
        this.notify('data');
        break;
      }

      case 'FILL_ROW_NUMBERS': {
        const book = this.workbooks.find((b) => b.id === cmd.bookId);
        const sheet = book?.sheets.find((s) => s.id === cmd.sheetId);
        const col = sheet?.columns.find((c) => c.id === cmd.colId);
        if (!book || !sheet || !col) return;

        this.pushUndoState();
        const key = makeColumnDataKey(book.id, sheet.id, col.id);
        const buf = new Float64Array(sheet.rowCount);
        for (let i = 0; i < sheet.rowCount; i++) {
          buf[i] = cmd.start + i * cmd.step;
        }
        this.dataStore.setColumn(key, buf);
        this.recomputeSheetFormulas(book.id, sheet);
        this.notify('data');
        break;
      }

      case 'UPSERT_ANALYSIS_OUTPUT': {
        const { payload } = cmd;
        const book = this.workbooks.find((b) => b.id === payload.bookId);
        if (!book) return;

        this.pushUndoState();

        const upsertSheet = (spec: AnalysisSheetSpec): WorksheetDoc => {
          let existing =
            (spec.sheetId
              ? book.sheets.find((s) => s.id === spec.sheetId)
              : undefined) ??
            book.sheets.find((s) => s.name === spec.sheetName);

          if (!existing) {
            existing = {
              id: spec.sheetId ?? generateId('sheet'),
              name: spec.sheetName,
              rowCount: spec.rowCount,
              columns: [],
            };
            book.sheets.push(existing);
          } else {
            for (const oldCol of existing.columns) {
              this.dataStore.deleteColumn(
                makeColumnDataKey(book.id, existing.id, oldCol.id)
              );
            }
            existing.name = spec.sheetName;
            existing.rowCount = spec.rowCount;
            existing.columns = [];
          }

          spec.columns.forEach((colSpec, idx) => {
            const colId = generateId('col');
            const shortName = colSpec.shortName || indexToShortName(idx);
            existing!.columns.push({
              id: colId,
              shortName,
              role: colSpec.role,
              longName: colSpec.longName,
              units: colSpec.units,
              comments: colSpec.comments,
              textCells: colSpec.textCells ? { ...colSpec.textCells } : undefined,
            });

            const buf =
              colSpec.numericData ??
              new Float64Array(spec.rowCount).fill(NaN);
            this.dataStore.setColumn(
              makeColumnDataKey(book.id, existing!.id, colId),
              new Float64Array(buf)
            );
          });

          return existing;
        };

        let reportSheetDoc: WorksheetDoc | undefined;
        if (payload.reportSheet) {
          reportSheetDoc = upsertSheet(payload.reportSheet);
        }

        if (payload.curveSheet) {
          upsertSheet(payload.curveSheet);
        }

        if (payload.graphId && payload.layerId) {
          const graph = this.graphs.find((g) => g.id === payload.graphId);
          const layer = graph?.layers.find((l) => l.id === payload.layerId);

          if (graph && layer) {
            if (payload.fittedSeries) {
              const sIdx = layer.series.findIndex(
                (s) => s.id === payload.fittedSeries!.id
              );
              if (sIdx >= 0) {
                layer.series[sIdx] = cloneJson(payload.fittedSeries);
              } else {
                layer.series.push(cloneJson(payload.fittedSeries));
              }
            }

            if (payload.summaryTable) {
              const aIdx = layer.annotations.findIndex(
                (a) => a.id === payload.summaryTable!.id
              );
              if (aIdx >= 0) {
                layer.annotations[aIdx] = cloneJson(payload.summaryTable);
              } else {
                layer.annotations.push(cloneJson(payload.summaryTable));
              }
              this.selectedNodeId = payload.summaryTable.id;
            }
          }
        }

        if (payload.activateReportSheet && reportSheetDoc) {
          book.activeSheetId = reportSheetDoc.id;
          this.activeTabId = book.id;
          this.selectedColumnIds = reportSheetDoc.columns.map((c) => c.id);
        }

        this.notify('project');
        this.notify('scene');
        this.notify('data');
        break;
      }
    }
  }

  // =========================================================================
  // COLUMN FORMULA EVALUATION (col(A), sin, cos, exp, ln, log10, sqrt, i)
  // =========================================================================

  private compileFormulaFn(
    rawFormula: string
  ): (rowIdx: number, getColVal: (shortName: string, row: number) => number) => number {
    const expr = rawFormula.trim().replace(/^=/, '');
    const fn = new Function(
      'i',
      'col',
      'sin',
      'cos',
      'tan',
      'asin',
      'acos',
      'atan',
      'exp',
      'ln',
      'log',
      'log10',
      'sqrt',
      'abs',
      'pow',
      'PI',
      'E',
      `return Number(${expr});`
    ) as (
      i: number,
      col: (ref: unknown) => number,
      ...mathArgs: unknown[]
    ) => number;

    return (rowIdx, getColVal) => {
      const colAccessor = (ref: unknown): number =>
        getColVal(String(ref).toUpperCase(), rowIdx);
      return fn(
        rowIdx + 1,
        colAccessor,
        Math.sin,
        Math.cos,
        Math.tan,
        Math.asin,
        Math.acos,
        Math.atan,
        Math.exp,
        Math.log,
        Math.log,
        Math.log10,
        Math.sqrt,
        Math.abs,
        Math.pow,
        Math.PI,
        Math.E
      );
    };
  }

  private preprocessColRefs(formula: string, sheet: WorksheetDoc): string {
    let transformed = formula;
    for (const c of sheet.columns) {
      const re = new RegExp(`\\bcol\\(\\s*${c.shortName}\\s*\\)`, 'gi');
      transformed = transformed.replace(re, `col("${c.shortName}")`);
    }
    return transformed;
  }

  private validateFormulaExpression(formula: string, sheet: WorksheetDoc): void {
    const processed = this.preprocessColRefs(formula, sheet);
    const compiled = this.compileFormulaFn(processed);
    compiled(0, () => 1);
  }

  private recomputeSheetFormulas(bookId: string, sheet: WorksheetDoc): void {
    for (let pass = 0; pass < 2; pass++) {
      const colBuffers = new Map<string, Float64Array>();
      for (const c of sheet.columns) {
        const key = makeColumnDataKey(bookId, sheet.id, c.id);
        const buf = this.dataStore.getColumn(key);
        if (buf) colBuffers.set(c.shortName.toUpperCase(), buf);
      }

      for (const col of sheet.columns) {
        if (!col.formula || col.formula.trim() === '') continue;
        try {
          const processed = this.preprocessColRefs(col.formula, sheet);
          const evalRow = this.compileFormulaFn(processed);
          const nextBuf = new Float64Array(sheet.rowCount);

          for (let r = 0; r < sheet.rowCount; r++) {
            const val = evalRow(r, (shortName, row) => {
              const src = colBuffers.get(shortName);
              return src && row < src.length ? src[row] : NaN;
            });
            nextBuf[r] = Number.isFinite(val) ? val : NaN;
          }

          const key = makeColumnDataKey(bookId, sheet.id, col.id);
          this.dataStore.setColumn(key, nextBuf);
          colBuffers.set(col.shortName.toUpperCase(), nextBuf);
        } catch {
          // Leave existing values untouched if an upstream column is temporarily invalid
        }
      }
    }
  }
}
