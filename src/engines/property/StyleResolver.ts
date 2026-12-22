import {
  AnnotationStyle,
  ArrowAnnotation,
  LayerStyle,
  LegendNode,
  LegendStyle,
  LineAnnotation,
  SeriesNode,
  SeriesStyle,
  TableNode,
  TableStyle,
  TextAnnotation,
  ThemeStyle,
} from '../../core/coordinates';

export const DEFAULT_TABLE_STYLE: TableStyle = {
  backgroundColor: 'rgba(255, 255, 255, 0.96)',
  borderColor: '#111827',
  headerBackground: '#f3f4f6',
  gridColor: '#d1d5db',
  borderWidth: 1,
  fontSize: 11,
  fontFamily: 'Inter, system-ui, sans-serif',
  textColor: '#111827',
  paddingX: 8,
  paddingY: 4,
};

export const ORIGIN_CLASSIC_THEME: ThemeStyle = {
  pageBackground: '#ffffff',
  colorCycle: [
    '#111827',
    '#dc2626',
    '#2563eb',
    '#059669',
    '#d97706',
    '#7c3aed',
    '#0891b2',
    '#be185d',
  ],
  layer: {
    backgroundColor: '#ffffff',
    borderColor: '#111827',
    borderWidth: 1.25,
    gridColor: '#e5e7eb',
    showGrid: false,
    tickLength: 6,
    minorTickLength: 3,
    axisFontSize: 12,
    fontFamily: 'Inter, system-ui, sans-serif',
  },
  series: {
    strokeColor: '#111827',
    strokeWidth: 1.75,
    lineDash: 'solid',
    showMarkers: false,
    markerRadius: 3.5,
    markerFill: '#ffffff',
    errorBarCapWidth: 6,
    errorBarWidth: 1.1,
    ciBandOpacity: 0.18,
  },
  annotation: {
    strokeColor: '#dc2626',
    strokeWidth: 1.5,
    lineDash: 'solid',
    fontSize: 12,
    fontFamily: 'Inter, system-ui, sans-serif',
    textColor: '#111827',
    arrowHeadSize: 9,
  },
  legend: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderColor: '#111827',
    borderWidth: 1,
    fontSize: 11.5,
    fontFamily: 'Inter, system-ui, sans-serif',
    textColor: '#111827',
    padding: 8,
  },
  table: DEFAULT_TABLE_STYLE,
};

export class StyleResolver {
  private theme: ThemeStyle;
  private layerOverrides = new Map<string, Partial<LayerStyle>>();
  private nodeOverrides = new Map<string, Record<string, unknown>>();
  private listeners = new Set<() => void>();

  constructor(theme: ThemeStyle = ORIGIN_CLASSIC_THEME) {
    this.theme = theme;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  public getTheme(): ThemeStyle {
    return this.theme;
  }

  public setLayerOverride(layerId: string, patch: Partial<LayerStyle>): void {
    const prev = this.layerOverrides.get(layerId) ?? {};
    this.layerOverrides.set(layerId, { ...prev, ...patch });
    this.notify();
  }

  public setNodeOverride(nodeId: string, patch: Record<string, unknown>): void {
    const prev = this.nodeOverrides.get(nodeId) ?? {};
    this.nodeOverrides.set(nodeId, { ...prev, ...patch });
    this.notify();
  }

  public resolveLayerStyle(layerId: string): LayerStyle {
    return {
      ...this.theme.layer,
      ...(this.layerOverrides.get(layerId) ?? {}),
    };
  }

  public resolveSeriesStyle(series: SeriesNode, colorIndex: number): SeriesStyle {
    const cycleColor =
      this.theme.colorCycle[colorIndex % this.theme.colorCycle.length];
    const runtimePatch = (this.nodeOverrides.get(series.id) ??
      {}) as Partial<SeriesStyle>;

    const merged: SeriesStyle = {
      ...this.theme.series,
      strokeColor: cycleColor,
      ...(series.styleOverrides ?? {}),
      ...runtimePatch,
    };

    if (!series.styleOverrides?.markerFill && !runtimePatch.markerFill) {
      merged.markerFill = merged.strokeColor;
    }

    return merged;
  }

  public resolveAnnotationStyle(
    ann: ArrowAnnotation | LineAnnotation | TextAnnotation
  ): AnnotationStyle {
    const runtimePatch = (this.nodeOverrides.get(ann.id) ??
      {}) as Partial<AnnotationStyle>;
    return {
      ...this.theme.annotation,
      ...(ann.styleOverrides ?? {}),
      ...runtimePatch,
    };
  }

  public resolveLegendStyle(legend: LegendNode): LegendStyle {
    const runtimePatch = (this.nodeOverrides.get(legend.id) ??
      {}) as Partial<LegendStyle>;
    return {
      ...this.theme.legend,
      ...(legend.styleOverrides ?? {}),
      ...runtimePatch,
    };
  }

  public resolveTableStyle(table: TableNode): TableStyle {
    const base = this.theme.table ?? DEFAULT_TABLE_STYLE;
    const runtimePatch = (this.nodeOverrides.get(table.id) ??
      {}) as Partial<TableStyle>;
    return {
      ...base,
      ...(table.styleOverrides ?? {}),
      ...runtimePatch,
    };
  }
}
