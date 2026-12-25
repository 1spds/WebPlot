import { GraphPage, SeriesNode, TableNode } from './coordinates';

export type ColumnRole = 'X' | 'Y' | 'YErr' | 'XErr' | 'Z' | 'None';

export interface WorksheetColumn {
  id: string;
  shortName: string;
  role: ColumnRole;
  longName: string;
  units: string;
  comments: string;
  formula?: string;
  textCells?: Record<number, string>;
}

export interface WorksheetDoc {
  id: string;
  name: string;
  rowCount: number;
  columns: WorksheetColumn[];
}

export interface WorkbookDoc {
  id: string;
  name: string;
  activeSheetId: string;
  sheets: WorksheetDoc[];
}

export interface DocumentTab {
  id: string;
  kind: 'book' | 'graph';
  title: string;
}

export type ToolMode =
  | 'select'
  | 'scale-in'
  | 'scale-out'
  | 'draw-arrow'
  | 'draw-line'
  | 'add-text'
  | 'add-equation'
  | 'data-reader'
  | 'data-highlight'
  | 'surface-rotate'
  | 'range-select';

export type PlotPreset =
  | 'line'
  | 'scatter'
  | 'error-bar'
  | 'contour'
  | 'surface'
  | 'box'
  | 'line-symbol'
  | 'double-y'
  | 'multi-y'
  | 'stacked-panels'
  | 'column'
  | 'area';

export interface RangeSelection {
  graphId: string;
  layerId: string;
  x1: number;
  x2: number;
}

export interface AnalysisColumnSpec {
  shortName: string;
  role: ColumnRole;
  longName: string;
  units: string;
  comments: string;
  numericData?: Float64Array;
  textCells?: Record<number, string>;
}

export interface AnalysisSheetSpec {
  sheetId?: string;
  sheetName: string;
  rowCount: number;
  columns: AnalysisColumnSpec[];
}

export interface AnalysisOutputPayload {
  bookId: string;
  reportSheet?: AnalysisSheetSpec;
  curveSheet?: AnalysisSheetSpec;
  graphId?: string;
  layerId?: string;
  fittedSeries?: SeriesNode;
  summaryTable?: TableNode;
  activateReportSheet?: boolean;
}

export interface ProjectSnapshot {
  version: number;
  tabs: DocumentTab[];
  activeTabId: string;
  workbooks: WorkbookDoc[];
  graphs: GraphPage[];
  columns: Record<string, (number | null)[]>;
}

export type ProjectCommand =
  | { type: 'ADD_BOOK' }
  | { type: 'ADD_SHEET'; bookId: string; name?: string }
  | { type: 'SET_ACTIVE_SHEET'; bookId: string; sheetId: string }
  | { type: 'RENAME_SHEET'; bookId: string; sheetId: string; name: string }
  | { type: 'DELETE_SHEET'; bookId: string; sheetId: string }
  | { type: 'RENAME_TAB'; tabId: string; title: string }
  | { type: 'CLOSE_TAB'; tabId: string }
  | { type: 'ADD_ROWS'; bookId: string; sheetId: string; count: number }
  | { type: 'CLEAR_SHEET'; bookId: string; sheetId: string }
  | { type: 'CREATE_GRAPH'; graph: GraphPage }
  | {
      type: 'ADD_COLUMN';
      bookId: string;
      sheetId: string;
      role: ColumnRole;
    }
  | {
      type: 'DELETE_COLUMN';
      bookId: string;
      sheetId: string;
      colId: string;
    }
  | {
      type: 'SET_COLUMN_META';
      bookId: string;
      sheetId: string;
      colId: string;
      patch: Partial<
        Pick<
          WorksheetColumn,
          'role' | 'longName' | 'units' | 'comments' | 'formula' | 'textCells'
        >
      >;
    }
  | {
      type: 'SET_CELL';
      bookId: string;
      sheetId: string;
      colId: string;
      rowIndex: number;
      value: number;
      textValue?: string;
    }
  | {
      type: 'FILL_ROW_NUMBERS';
      bookId: string;
      sheetId: string;
      colId: string;
      start: number;
      step: number;
    }
  | {
      type: 'UPSERT_ANALYSIS_OUTPUT';
      payload: AnalysisOutputPayload;
    };

    export type {
      AnchorPoint,
      AnnotationNode,
      AnnotationStyle,
      ArrowAnnotation,
      ArrowPrimitive,
      AxisPosition,
      AxisScale,
      AxisSpec,
      BasePrimitive,
      CirclePrimitive,
      CoordSpace,
      DisplayList,
      GraphLayer,
      GraphPage,
      HandlePrimitive,
      LayerLink,
      LayerRect,
      LayerStyle,
      LegendNode,
      LegendStyle,
      LineAnnotation,
      LineDashPattern,
      LinePrimitive,
      PolygonPrimitive,
      PolylinePrimitive,
      PrimitiveRole,
      RectPrimitive,
      RenderPrimitive,
      SceneNode,
      SeriesNode,
      SeriesPlotType,
      SeriesStyle,
      TableNode,
      TableStyle,
      TextAlignMode,
      TextAnnotation,
      TextBaselineMode,
      TextPrimitive,
      ThemeStyle,
      TickDirection,
      TransientPreview,
    } from './coordinates';
