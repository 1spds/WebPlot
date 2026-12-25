import type { ColumnRole, WorkbookDoc, WorksheetDoc } from './types';

export type { ColumnRole, WorkbookDoc, WorksheetDoc };

export type CoordSpace = 'data' | 'layer' | 'page';
export type ScaleType = 'linear' | 'log10';
export type AxisScale = ScaleType;
export type AxisPosition = 'bottom' | 'top' | 'left' | 'right';
export type TickDirection = 'in' | 'out' | 'both' | 'none';
export type LineDashPattern = 'solid' | 'dashed' | 'dotted' | 'dash-dot';
export type SeriesPlotType = 'line' | 'scatter' | 'line-symbol' | 'column' | 'area' | 'contour' | 'surface' | 'box';
export type TextAlignMode = 'left' | 'center' | 'right' | 'start' | 'end';
export type TextBaselineMode =
  | 'top'
  | 'middle'
  | 'bottom'
  | 'alphabetic'
  | 'hanging'
  | 'ideographic';

export interface AnchorPoint {
  space: CoordSpace;
  x: number;
  y: number;
}

export interface AxisSpec {
  min: number;
  max: number;
  scale: ScaleType;
  label: string;
  position?: AxisPosition;
  tickDirection?: TickDirection;
  minorTicks?: number;
  majorStep?: number;
}

export interface LayerLinkSpec {
  targetLayerId: string;
  linkGeometry?: boolean;
  linkXAxis?: 'none' | 'straight';
  linkYAxis?: 'none' | 'straight';
}

export type LayerLink = LayerLinkSpec;

export interface SeriesStyle {
  strokeColor: string;
  strokeWidth: number;
  lineDash: LineDashPattern;
  showMarkers: boolean;
  markerRadius: number;
  markerFill: string;
  fillArea?: boolean;
  errorBarCapWidth?: number;
  errorBarWidth?: number;
  errorBarColor?: string;
  fillOpacity?: number;
  ciBandOpacity?: number;
}

export interface SeriesNode {
  id: string;
  type: 'series';
  name: string;
  workbookId?: string;
  sheetId?: string;
  xCol: string;
  yCol: string;
  zCol?: string;
  yErrCol?: string;
  xErrCol?: string;
  ciLowerCol?: string;
  ciUpperCol?: string;
  plotType?: SeriesPlotType;
  styleOverrides?: Partial<SeriesStyle>;
  highlightedIndices?: number[];
  highlightColor?: string;
  surfaceAzimuth?: number;
  surfaceElevation?: number;
  boxCategory?: number;
  boxCount?: number;
}

export interface AnnotationStyle {
  strokeColor: string;
  strokeWidth: number;
  lineDash: LineDashPattern;
  fontSize: number;
  fontFamily: string;
  textColor: string;
  arrowHeadSize: number;
}

export interface LegendStyle {
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  fontSize: number;
  fontFamily: string;
  textColor: string;
  padding: number;
}

export interface TableStyle {
  backgroundColor: string;
  borderColor: string;
  headerBackground: string;
  gridColor: string;
  borderWidth: number;
  fontSize: number;
  fontFamily: string;
  textColor: string;
  paddingX: number;
  paddingY: number;
}

export interface LayerStyle {
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  gridColor: string;
  showGrid: boolean;
  tickLength: number;
  minorTickLength: number;
  axisFontSize: number;
  fontFamily: string;
}

export interface ThemeStyle {
  pageBackground: string;
  colorCycle: string[];
  layer: LayerStyle;
  series: SeriesStyle;
  annotation: AnnotationStyle;
  legend: LegendStyle;
  table?: TableStyle;
}

export interface ArrowAnnotation {
  id: string;
  type: 'arrow';
  start: AnchorPoint;
  end: AnchorPoint;
  label?: string;
  styleOverrides?: Partial<AnnotationStyle>;
}

export interface LineAnnotation {
  id: string;
  type: 'line';
  start: AnchorPoint;
  end: AnchorPoint;
  styleOverrides?: Partial<AnnotationStyle>;
}

export interface TextAnnotation {
  id: string;
  type: 'text';
  anchor: AnchorPoint;
  text: string;
  styleOverrides?: Partial<AnnotationStyle>;
}

export interface LegendNode {
  id: string;
  type: 'legend';
  anchor: AnchorPoint;
  showBorder: boolean;
  width?: number;
  height?: number;
  styleOverrides?: Partial<LegendStyle>;
}

export interface TableNode {
  id: string;
  type: 'table';
  anchor: AnchorPoint;
  title?: string;
  rows: string[][];
  showBorder: boolean;
  width?: number;
  height?: number;
  styleOverrides?: Partial<TableStyle>;
}

export type AnnotationNode =
  | ArrowAnnotation
  | LineAnnotation
  | TextAnnotation
  | LegendNode
  | TableNode;

export type SceneNode = SeriesNode | AnnotationNode;

export interface LayerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphLayer {
  id: string;
  name?: string;
  rect: LayerRect;
  xAxis: AxisSpec;
  yAxis: AxisSpec;
  series: SeriesNode[];
  annotations: AnnotationNode[];
  linkTo?: LayerLinkSpec;
}

export interface GraphPage {
  id: string;
  name: string;
  width: number;
  height: number;
  activeLayerId?: string;
  layers: GraphLayer[];
}

export type PrimitiveRole =
  | 'background'
  | 'grid'
  | 'data'
  | 'axis'
  | 'annotation'
  | 'handle'
  | 'preview';

export type HandleKind =
  | 'start'
  | 'end'
  | 'anchor'
  | 'resize-e'
  | 'resize-s'
  | 'resize-se';

export interface BasePrimitive {
  nodeId: string;
  layerId?: string;
  role: PrimitiveRole;
  clipToLayer?: boolean;
}

export interface RectPrimitive extends BasePrimitive {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  lineDash?: number[];
}

export interface LinePrimitive extends BasePrimitive {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  lineDash?: number[];
}

export interface ArrowPrimitive extends BasePrimitive {
  kind: 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  lineDash?: number[];
  headSize: number;
}

export interface PolylinePrimitive extends BasePrimitive {
  kind: 'polyline';
  points: Float64Array;
  stroke: string;
  strokeWidth: number;
  lineDash?: number[];
}

export interface PolygonPrimitive extends BasePrimitive {
  kind: 'polygon';
  points: Float64Array;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface CirclePrimitive extends BasePrimitive {
  kind: 'circle';
  cx: number;
  cy: number;
  radius: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface TextPrimitive extends BasePrimitive {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  font: string;
  fill: string;
  align: TextAlignMode;
  baseline: TextBaselineMode;
  rotationRad?: number;
}

export interface HandlePrimitive extends BasePrimitive {
  kind: 'handle';
  role: 'handle';
  handleKind: HandleKind;
  x: number;
  y: number;
  size: number;
}

export type RenderPrimitive =
  | RectPrimitive
  | LinePrimitive
  | ArrowPrimitive
  | PolylinePrimitive
  | PolygonPrimitive
  | CirclePrimitive
  | TextPrimitive
  | HandlePrimitive;

export interface DisplayList {
  pageWidth: number;
  pageHeight: number;
  layerRects?: Record<string, LayerRect>;
  primitives: RenderPrimitive[];
}

export type TransientPreview =
  | {
      kind: 'arrow' | 'line';
      layerId: string;
      start: AnchorPoint;
      end: AnchorPoint;
    }
  | {
      kind: 'crosshair';
      layerId: string;
      pageX: number;
      pageY: number;
      dataX: number;
      dataY: number;
      seriesName: string;
    };

/**
 * Maps a data coordinate onto normalized [0, 1] axis space.
 */
export function forwardScale(val: number, axis: AxisSpec): number {
  if (axis.scale === 'log10') {
    const safeVal = Math.max(val, 1e-12);
    const safeMin = Math.max(axis.min, 1e-12);
    const safeMax = Math.max(axis.max, safeMin * 10);
    const logMin = Math.log10(safeMin);
    const logMax = Math.log10(safeMax);
    const denom = logMax - logMin;
    return denom === 0 ? 0 : (Math.log10(safeVal) - logMin) / denom;
  }

  const denom = axis.max - axis.min;
  return denom === 0 ? 0 : (val - axis.min) / denom;
}

/**
 * Maps a normalized [0, 1] axis coordinate back into data space.
 */
export function inverseScale(u: number, axis: AxisSpec): number {
  if (axis.scale === 'log10') {
    const safeMin = Math.max(axis.min, 1e-12);
    const safeMax = Math.max(axis.max, safeMin * 10);
    const logMin = Math.log10(safeMin);
    const logMax = Math.log10(safeMax);
    return Math.pow(10, logMin + u * (logMax - logMin));
  }

  return axis.min + u * (axis.max - axis.min);
}

/**
 * Converts an AnchorPoint in data, layer, or page space into page pixel coordinates.
 */
export function resolveAnchorToPage(
  anchor: AnchorPoint,
  layer: GraphLayer
): { x: number; y: number } {
  if (anchor.space === 'page') {
    return { x: anchor.x, y: anchor.y };
  }

  if (anchor.space === 'layer') {
    return {
      x: layer.rect.x + anchor.x * layer.rect.width,
      y: layer.rect.y + (1 - anchor.y) * layer.rect.height,
    };
  }

  const u = forwardScale(anchor.x, layer.xAxis);
  const v = forwardScale(anchor.y, layer.yAxis);
  return {
    x: layer.rect.x + u * layer.rect.width,
    y: layer.rect.y + (1 - v) * layer.rect.height,
  };
}

/**
 * Converts a page pixel coordinate into the requested coordinate space.
 */
export function pageToAnchorSpace(
  pagePt: { x: number; y: number },
  targetSpace: CoordSpace,
  layer: GraphLayer
): AnchorPoint {
  if (targetSpace === 'page') {
    return { space: 'page', x: pagePt.x, y: pagePt.y };
  }

  const u = (pagePt.x - layer.rect.x) / Math.max(1, layer.rect.width);
  const v = 1 - (pagePt.y - layer.rect.y) / Math.max(1, layer.rect.height);

  if (targetSpace === 'layer') {
    return { space: 'layer', x: u, y: v };
  }

  return {
    space: 'data',
    x: inverseScale(u, layer.xAxis),
    y: inverseScale(v, layer.yAxis),
  };
}

export function resolveLineDashArray(
  pattern?: LineDashPattern
): number[] | undefined {
  switch (pattern) {
    case 'dashed':
      return [7, 4];
    case 'dotted':
      return [2, 3];
    case 'dash-dot':
      return [8, 3, 2, 3];
    case 'solid':
    default:
      return undefined;
  }
}
