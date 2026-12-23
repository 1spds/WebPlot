import {
  AnchorPoint,
  AnnotationNode,
  ColumnRole,
  CoordSpace,
  GraphLayer,
  LegendNode,
  LineDashPattern,
  SeriesNode,
  TableNode,
  TickDirection,
  WorkbookDoc,
  WorksheetDoc,
  pageToAnchorSpace,
  resolveAnchorToPage,
} from '../core/coordinates';
import { makeColumnDataKey, ProjectStore } from '../core/ProjectStore';
import { DataStore } from '../engines/data/DataStore';
import { StyleResolver } from '../engines/property/StyleResolver';

const DASH_OPTIONS: { value: LineDashPattern; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
  { value: 'dash-dot', label: 'Dash-Dot' },
];

const SPACE_OPTIONS: { value: CoordSpace; label: string }[] = [
  { value: 'data', label: 'Data Space (x, y)' },
  { value: 'layer', label: 'Layer Space (0–1)' },
  { value: 'page', label: 'Page Space (px)' },
];

const ROLE_OPTIONS: { value: ColumnRole; label: string }[] = [
  { value: 'X', label: 'X (Independent)' },
  { value: 'Y', label: 'Y (Dependent)' },
  { value: 'YErr', label: 'yEr± (Y Error)' },
  { value: 'XErr', label: 'xEr± (X Error)' },
  { value: 'Z', label: 'Z' },
  { value: 'None', label: 'None (Disregard)' },
];

const TICK_DIR_OPTIONS: { value: TickDirection; label: string }[] = [
  { value: 'in', label: 'Inward' },
  { value: 'out', label: 'Outward' },
  { value: 'both', label: 'In & Out' },
  { value: 'none', label: 'None' },
];

function toHexColor(raw: string, fallback = '#ffffff'): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return (
      '#' +
      trimmed[1] +
      trimmed[1] +
      trimmed[2] +
      trimmed[2] +
      trimmed[3] +
      trimmed[3]
    );
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const hex = [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((n) =>
        Math.max(0, Math.min(255, Number(n)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
    return `#${hex}`;
  }
  return fallback;
}

export class PropertyInspector {
  private container: HTMLElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private styleResolver: StyleResolver;
  private activePanel: 'properties' | 'analysis' | 'layers' = 'properties';
  private onOpenAnalysis: (mode: 'linear' | 'nonlinear' | 'calculus') => void;

  constructor(options: {
    container: HTMLElement;
    store: ProjectStore;
    dataStore: DataStore;
    styleResolver: StyleResolver;
    onOpenAnalysis?: (mode: 'linear' | 'nonlinear' | 'calculus') => void;
  }) {
    this.container = options.container;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.styleResolver = options.styleResolver;
    this.onOpenAnalysis = options.onOpenAnalysis ?? (() => undefined);

    this.rebuild();

    this.store.subscribe((reason) => {
      if (reason === 'preview') return;
      if (reason === 'project' || reason === 'selection') {
        this.rebuild();
        return;
      }
      const activeEl = document.activeElement;
      const isEditingInspector =
        activeEl instanceof HTMLElement && this.container.contains(activeEl);
      if (!isEditingInspector) {
        this.rebuild();
      }
    });

    this.styleResolver.subscribe(() => {
      const activeEl = document.activeElement;
      const isEditingInspector =
        activeEl instanceof HTMLElement && this.container.contains(activeEl);
      if (!isEditingInspector) {
        this.rebuild();
      }
    });
  }

  public rebuild(): void {
    this.container.innerHTML = '';
    this.container.className = 'property-inspector';

    const panelTabs = document.createElement('div'); panelTabs.className = 'inspector-tabs';
    for (const [id, label] of [['properties', 'Properties'], ['analysis', 'Analysis'], ['layers', 'Data Layers']] as const) {
      const tab = document.createElement('button'); tab.type = 'button'; tab.textContent = label;
      if (this.activePanel === id) tab.classList.add('active');
      tab.onclick = () => { this.activePanel = id; this.rebuild(); };
      panelTabs.append(tab);
    }
    this.container.append(panelTabs);

    if (this.activePanel === 'analysis') { this.renderAnalysisPanel(); return; }
    if (this.activePanel === 'layers') { this.renderDataLayersPanel(); return; }

    const activeTab = this.store.getActiveTab();
    if (!activeTab) return;

    if (activeTab.kind === 'book') {
      const activeSheet = this.store.getActiveSheet();
      if (!activeSheet) return;
      this.renderWorkbookInspector(activeSheet.book, activeSheet.sheet);
      return;
    }

    const selected = this.store.getSelectedNode();
    if (!selected) {
      const layer = this.store.getActiveLayer();
      if (layer) {
        this.renderLayerInspector(layer);
      }
      return;
    }

    if (selected.node.type === 'series') {
      this.renderSeriesInspector(selected.layer, selected.node);
    } else if (selected.node.type === 'legend') {
      this.renderLegendInspector(selected.layer, selected.node);
    } else if (selected.node.type === 'table') {
      this.renderTableInspector(selected.layer, selected.node);
    } else {
      this.renderAnnotationInspector(selected.layer, selected.node);
    }
  }

  private renderAnalysisPanel(): void {
    const graph = this.store.getActiveGraph();
    if (!graph) {
      const active = this.store.getActiveSheet();
      this.appendHeader('Analysis', active ? `${active.book.name} · ${active.sheet.name}` : 'No active data');
      this.appendSectionTitle('Column summaries');
      for (const col of active?.sheet.columns ?? []) {
        const key = makeColumnDataKey(active!.book.id, active!.sheet.id, col.id);
        const stats = this.dataStore.getColumnStats(key);
        this.appendReadonlyRow(`${col.shortName} Mean`, Number.isFinite(stats.mean) ? stats.mean.toPrecision(5) : '—');
        this.appendReadonlyRow(`${col.shortName} SD`, Number.isFinite(stats.sd) ? stats.sd.toPrecision(5) : '—');
      }
      return;
    }
    this.appendHeader('Analysis', graph.name);
    const layer = this.store.getActiveLayer();
    const series = layer?.series.find((item) => item.id === this.store.getSelectedNodeId()) ?? layer?.series[0];
    if (series) {
      const values = this.dataStore.getColumn(series.yCol);
      const stats = this.dataStore.getColumnStats(series.yCol);
      this.appendSectionTitle(series.name);
      this.appendReadonlyRow('Valid points', String(stats.count));
      this.appendReadonlyRow('Mean', Number.isFinite(stats.mean) ? stats.mean.toPrecision(5) : '—');
      this.appendReadonlyRow('Std Dev', Number.isFinite(stats.sd) ? stats.sd.toPrecision(5) : '—');
      this.appendReadonlyRow('Median', Number.isFinite(stats.median) ? stats.median.toPrecision(5) : '—');
      if (!values?.length) this.appendReadonlyRow('Data', 'Series data unavailable');
    } else this.appendReadonlyRow('Series', 'No series in active layer');
    this.appendSectionTitle('Run analysis');
    for (const [label, mode] of [['Linear Fit', 'linear'], ['Nonlinear Fit', 'nonlinear'], ['Integrate / Signal', 'calculus']] as const) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'wb-btn'; button.textContent = label;
      button.onclick = () => this.onOpenAnalysis(mode); this.container.append(button);
    }
  }

  private renderDataLayersPanel(): void {
    const graph = this.store.getActiveGraph();
    this.appendHeader('Data Layers', graph?.name ?? 'No active graph');
    if (!graph) { this.appendReadonlyRow('Layers', 'Open a graph to inspect its layers.'); return; }
    for (const layer of graph.layers) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'layer-inspector-card';
      button.classList.toggle('active', layer.id === graph.activeLayerId);
      const title = document.createElement('strong'); title.textContent = layer.name || layer.id;
      const detail = document.createElement('span'); detail.textContent = `${layer.series.length} series · ${layer.annotations.length} annotations`;
      button.append(title, detail); button.onclick = () => { this.store.setActiveLayer(layer.id); this.store.setSelectedNode(null); };
      this.container.append(button);
      for (const series of layer.series) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'layer-series-row'; row.textContent = `↳ ${series.name}`;
        row.onclick = () => { this.store.setActiveLayer(layer.id); this.store.setSelectedNode(series.id); this.activePanel = 'properties'; this.rebuild(); };
        this.container.append(row);
      }
    }
  }

  // =========================================================================
  // MODE A: WORKBOOK COLUMN & DESCRIPTIVE STATISTICS INSPECTOR
  // =========================================================================

  private renderWorkbookInspector(book: WorkbookDoc, sheet: WorksheetDoc): void {
    const selectedColIds = this.store.getSelectedColumnIds();
    const primaryCol = sheet.columns.find((c) => c.id === selectedColIds[0]);

    if (!primaryCol) {
      this.appendHeader(
        `${book.name} [${sheet.name}]`,
        `${sheet.rowCount} rows × ${sheet.columns.length} columns`
      );
      this.appendSectionTitle('Worksheet Actions');
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'insp-input';
      addBtn.style.width = '100%';
      addBtn.style.cursor = 'pointer';
      addBtn.textContent = '+ Add New Column';
      addBtn.addEventListener('click', () => {
        this.store.dispatch({
          type: 'ADD_COLUMN',
          bookId: book.id,
          sheetId: sheet.id,
          role: 'Y',
        });
      });
      this.container.appendChild(addBtn);
      return;
    }

    this.appendHeader(
      `Column ${primaryCol.shortName}(${primaryCol.role})`,
      `${book.name} • ${sheet.name}`
    );

    this.appendSectionTitle('Designation & Labels');
    this.appendSelectRow('Plot Role', primaryCol.role, ROLE_OPTIONS, (val) => {
      this.store.dispatch({
        type: 'SET_COLUMN_META',
        bookId: book.id,
        sheetId: sheet.id,
        colId: primaryCol.id,
        patch: { role: val as ColumnRole },
      });
    });

    this.appendTextRow('Long Name', primaryCol.longName, (val) => {
      this.store.dispatch({
        type: 'SET_COLUMN_META',
        bookId: book.id,
        sheetId: sheet.id,
        colId: primaryCol.id,
        patch: { longName: val },
      });
    });

    this.appendTextRow('Units', primaryCol.units, (val) => {
      this.store.dispatch({
        type: 'SET_COLUMN_META',
        bookId: book.id,
        sheetId: sheet.id,
        colId: primaryCol.id,
        patch: { units: val },
      });
    });

    this.appendTextRow('Comments', primaryCol.comments, (val) => {
      this.store.dispatch({
        type: 'SET_COLUMN_META',
        bookId: book.id,
        sheetId: sheet.id,
        colId: primaryCol.id,
        patch: { comments: val },
      });
    });

    this.appendSectionTitle('Set Column Values F(x)');
    this.appendTextRow('F(x)=', primaryCol.formula ?? '', (val) => {
      try {
        this.store.dispatch({
          type: 'SET_COLUMN_META',
          bookId: book.id,
          sheetId: sheet.id,
          colId: primaryCol.id,
          patch: { formula: val },
        });
      } catch (err) {
        window.alert(
          err instanceof Error ? err.message : 'Invalid formula expression.'
        );
        this.rebuild();
      }
    });

    const hint = document.createElement('div');
    hint.className = 'inspector-coord-chip';
    hint.textContent = 'Syntax: col(A), sin(), cos(), exp(), ln(), log10(), sqrt(), i';
    this.container.appendChild(hint);

    this.appendSectionTitle('Column Statistics');
    const dataKey = makeColumnDataKey(book.id, sheet.id, primaryCol.id);
    const stats = this.dataStore.getColumnStats(dataKey);

    const fmtStat = (n: number) =>
      Number.isFinite(n) ? n.toPrecision(5) : '—';

    this.appendReadonlyRow('Valid Rows (N)', String(stats.count));
    this.appendReadonlyRow('Mean', fmtStat(stats.mean));
    this.appendReadonlyRow('Std Dev (SD)', fmtStat(stats.sd));
    this.appendReadonlyRow('Median', fmtStat(stats.median));
    this.appendReadonlyRow('Q1', fmtStat(stats.q1));
    this.appendReadonlyRow('Q3', fmtStat(stats.q3));
    this.appendReadonlyRow('Minimum', fmtStat(stats.min));
    this.appendReadonlyRow('Maximum', fmtStat(stats.max));

    if (sheet.columns.length > 1) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'insp-delete-btn';
      delBtn.textContent = `Delete Column ${primaryCol.shortName}`;
      delBtn.addEventListener('click', () => {
        this.store.dispatch({
          type: 'DELETE_COLUMN',
          bookId: book.id,
          sheetId: sheet.id,
          colId: primaryCol.id,
        });
      });
      this.container.appendChild(delBtn);
    }
  }

  // =========================================================================
  // MODE B: GRAPH LAYER, RANGE CURSORS, SERIES, LEGEND, TABLE & ANNOTATIONS
  // =========================================================================

  private renderLayerInspector(layer: GraphLayer): void {
    const style = this.styleResolver.resolveLayerStyle(layer.id);
    const graph = this.store.getActiveGraph();
    const range = graph ? this.store.getRangeSelection(graph.id, layer.id) : null;

    this.appendHeader(
      layer.name ? `${layer.name} Properties` : 'Layer & Axes Properties',
      'Click any curve, table, or callout to inspect'
    );

    if (graph && range) {
      this.appendSectionTitle('Analysis Sub-Domain [x1, x2]');
      this.appendNumberRow('Cursor x1', range.x1, 'any', (val) => {
        if (Number.isFinite(val)) {
          this.store.setRangeSelection({ ...range, x1: val });
        }
      });
      this.appendNumberRow('Cursor x2', range.x2, 'any', (val) => {
        if (Number.isFinite(val)) {
          this.store.setRangeSelection({ ...range, x2: val });
        }
      });

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'insp-input';
      clearBtn.style.width = '100%';
      clearBtn.style.cursor = 'pointer';
      clearBtn.textContent = 'Clear Range Cursors';
      clearBtn.addEventListener('click', () => {
        this.store.setRangeSelection(null);
      });
      this.container.appendChild(clearBtn);
    }

    // X-Axis section
    this.appendSectionTitle('Horizontal Axis');
    this.appendTextRow('Title', layer.xAxis.label, (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l) l.xAxis.label = val;
      });
    });
    this.appendNumberRow('From (Min)', layer.xAxis.min, 'any', (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l && Number.isFinite(val)) l.xAxis.min = val;
      });
    });
    this.appendNumberRow('To (Max)', layer.xAxis.max, 'any', (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l && Number.isFinite(val)) l.xAxis.max = val;
      });
    });
    this.appendSelectRow(
      'Scale',
      layer.xAxis.scale,
      [
        { value: 'linear', label: 'Linear' },
        { value: 'log10', label: 'Log10' },
      ],
      (val) => {
        this.store.mutateGraph((g) => {
          const l = g.layers.find((item) => item.id === layer.id);
          if (l && (val === 'linear' || val === 'log10')) {
            if (val === 'log10') {
              l.xAxis.min = Math.max(l.xAxis.min, 1e-3);
              l.xAxis.max = Math.max(l.xAxis.max, l.xAxis.min * 10);
            }
            l.xAxis.scale = val;
          }
        });
      }
    );
    this.appendSelectRow(
      'Ticks',
      layer.xAxis.tickDirection ?? 'in',
      TICK_DIR_OPTIONS,
      (val) => {
        this.store.mutateGraph((g) => {
          const l = g.layers.find((item) => item.id === layer.id);
          if (l) l.xAxis.tickDirection = val as TickDirection;
        });
      }
    );
    this.appendNumberRow('Major Increment', layer.xAxis.majorStep ?? 0, 'any', (value) => this.store.mutateGraph((g) => {
      const target = g.layers.find((item) => item.id === layer.id);
      if (target) target.xAxis.majorStep = value > 0 ? value : undefined;
    }));
    this.appendNumberRow('Minor Tick Count', layer.xAxis.minorTicks ?? 4, 1, (value) => this.store.mutateGraph((g) => {
      const target = g.layers.find((item) => item.id === layer.id);
      if (target) target.xAxis.minorTicks = Math.max(0, Math.min(20, Math.floor(value)));
    }));

    // Y-Axis section
    this.appendSectionTitle('Vertical Axis');
    this.appendTextRow('Title', layer.yAxis.label, (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l) l.yAxis.label = val;
      });
    });
    this.appendNumberRow('From (Min)', layer.yAxis.min, 'any', (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l && Number.isFinite(val)) l.yAxis.min = val;
      });
    });
    this.appendNumberRow('To (Max)', layer.yAxis.max, 'any', (val) => {
      this.store.mutateGraph((g) => {
        const l = g.layers.find((item) => item.id === layer.id);
        if (l && Number.isFinite(val)) l.yAxis.max = val;
      });
    });
    this.appendSelectRow(
      'Scale',
      layer.yAxis.scale,
      [
        { value: 'linear', label: 'Linear' },
        { value: 'log10', label: 'Log10' },
      ],
      (val) => {
        this.store.mutateGraph((g) => {
          const l = g.layers.find((item) => item.id === layer.id);
          if (l && (val === 'linear' || val === 'log10')) {
            if (val === 'log10') {
              l.yAxis.min = Math.max(l.yAxis.min, 1e-3);
              l.yAxis.max = Math.max(l.yAxis.max, l.yAxis.min * 10);
            }
            l.yAxis.scale = val;
          }
        });
      }
    );
    this.appendNumberRow('Major Increment', layer.yAxis.majorStep ?? 0, 'any', (value) => this.store.mutateGraph((g) => {
      const target = g.layers.find((item) => item.id === layer.id);
      if (target) target.yAxis.majorStep = value > 0 ? value : undefined;
    }));
    this.appendNumberRow('Minor Tick Count', layer.yAxis.minorTicks ?? 4, 1, (value) => this.store.mutateGraph((g) => {
      const target = g.layers.find((item) => item.id === layer.id);
      if (target) target.yAxis.minorTicks = Math.max(0, Math.min(20, Math.floor(value)));
    }));

    // Frame & Grid
    this.appendSectionTitle('Frame & Grid');
    this.appendCheckboxRow('Show Major Grid', style.showGrid, (checked) => {
      this.styleResolver.setLayerOverride(layer.id, { showGrid: checked });
    });
    this.appendColorRow('Grid Color', style.gridColor, (color) => this.styleResolver.setLayerOverride(layer.id, { gridColor: color }));
    this.appendColorRow(
      'Background',
      toHexColor(style.backgroundColor, '#ffffff'),
      (color) => {
        this.styleResolver.setLayerOverride(layer.id, { backgroundColor: color });
      }
    );
    this.appendNumberRow('Border Width', style.borderWidth, 0.5, (val) => {
      if (val >= 0.5) {
        this.styleResolver.setLayerOverride(layer.id, { borderWidth: val });
      }
    });
  }

  private renderSeriesInspector(layer: GraphLayer, series: SeriesNode): void {
    const graph = this.store.getActiveGraph();
    let globalIdx = 0;
    if (graph) {
      let counter = 0;
      for (const l of graph.layers) {
        for (const s of l.series) {
          if (s.id === series.id) globalIdx = counter;
          counter++;
        }
      }
    }

    const style = this.styleResolver.resolveSeriesStyle(series, globalIdx);
    const colOptions = this.buildReadableColumnOptions();

    this.appendHeader('Data Series', series.id);

    this.appendSectionTitle('Plot & Data Binding');
    this.appendTextRow('Legend Label', series.name, (val) => {
      this.store.mutateGraph((g) => {
        const s = g.layers
          .find((l) => l.id === layer.id)
          ?.series.find((item) => item.id === series.id);
        if (s) s.name = val;
      });
    });

    this.appendSelectRow(
      'Plot Type',
      series.plotType ?? 'line',
      [
        { value: 'line', label: 'Line' },
        { value: 'scatter', label: 'Scatter' },
        { value: 'line-symbol', label: 'Line + Symbol' },
        { value: 'column', label: 'Column / Bar' },
        { value: 'area', label: 'Area' },
        { value: 'contour', label: 'Contour' },
        { value: 'surface', label: '3D Surface' },
      ],
      (val) => {
        this.store.mutateGraph((g) => {
          const s = g.layers
            .find((l) => l.id === layer.id)
            ?.series.find((item) => item.id === series.id);
          if (!s) return;
          s.plotType = val as SeriesNode['plotType'];
          if (val === 'scatter' || val === 'line-symbol') {
            this.styleResolver.setNodeOverride(series.id, { showMarkers: true });
          } else if (val === 'line') {
            this.styleResolver.setNodeOverride(series.id, { showMarkers: false });
          }
        });
      }
    );

    if (colOptions.length > 0) {
      this.appendSelectRow('X Column', series.xCol, colOptions, (val) => {
        this.store.mutateGraph((g) => {
          const s = g.layers
            .find((l) => l.id === layer.id)
            ?.series.find((item) => item.id === series.id);
          if (s) s.xCol = val;
        });
      });
      this.appendSelectRow('Y Column', series.yCol, colOptions, (val) => {
        this.store.mutateGraph((g) => {
          const s = g.layers
            .find((l) => l.id === layer.id)
            ?.series.find((item) => item.id === series.id);
          if (s) s.yCol = val;
        });
      });
      this.appendSelectRow(
        'Y Error Col',
        series.yErrCol ?? '',
        [{ value: '', label: 'None' }, ...colOptions],
        (val) => {
          this.store.mutateGraph((g) => {
            const s = g.layers
              .find((l) => l.id === layer.id)
              ?.series.find((item) => item.id === series.id);
            if (s) s.yErrCol = val || undefined;
          });
        }
      );
      this.appendSelectRow('Z Column', series.zCol ?? '', [{ value: '', label: 'None' }, ...colOptions], (value) => {
        this.store.mutateGraph((g) => {
          const target = g.layers.find((item) => item.id === layer.id)?.series.find((item) => item.id === series.id);
          if (target) target.zCol = value || undefined;
        });
      });
    }

    this.appendSectionTitle('Line, Symbol & Error Bars');
    this.appendColorRow(
      'Color',
      toHexColor(style.strokeColor, '#1f77b4'),
      (color) => {
        this.styleResolver.setNodeOverride(series.id, { strokeColor: color });
      }
    );
    this.appendNumberRow('Line Width', style.strokeWidth, 0.5, (val) => {
      if (val >= 0.5) {
        this.styleResolver.setNodeOverride(series.id, { strokeWidth: val });
      }
    });
    this.appendSelectRow(
      'Dash Pattern',
      style.lineDash ?? 'solid',
      DASH_OPTIONS,
      (val) => {
        this.styleResolver.setNodeOverride(series.id, {
          lineDash: val as LineDashPattern,
        });
      }
    );
    this.appendCheckboxRow('Show Markers', style.showMarkers, (checked) => {
      this.styleResolver.setNodeOverride(series.id, { showMarkers: checked });
    });
    this.appendNumberRow('Marker Radius', style.markerRadius, 0.5, (val) => {
      if (val >= 1) {
        this.styleResolver.setNodeOverride(series.id, { markerRadius: val });
      }
    });

    this.appendSectionTitle('Data Highlights');
    this.appendReadonlyRow('Highlighted points', String(series.highlightedIndices?.length ?? 0));
    this.appendColorRow('Highlight Color', series.highlightColor ?? '#f43f5e', (color) => {
      this.store.mutateGraph((g) => {
        const target = g.layers.find((item) => item.id === layer.id)?.series.find((item) => item.id === series.id);
        if (target) target.highlightColor = color;
      });
    });
    const clearHighlights = document.createElement('button'); clearHighlights.type = 'button'; clearHighlights.className = 'wb-btn'; clearHighlights.textContent = 'Clear Point Highlights';
    clearHighlights.disabled = !series.highlightedIndices?.length;
    clearHighlights.onclick = () => this.store.mutateGraph((g) => {
      const target = g.layers.find((item) => item.id === layer.id)?.series.find((item) => item.id === series.id);
      if (target) target.highlightedIndices = [];
    });
    this.container.append(clearHighlights);

    this.appendDeleteButton(series.id, 'Remove Series');
  }

  private renderLegendInspector(layer: GraphLayer, legend: LegendNode): void {
    const style = this.styleResolver.resolveLegendStyle(legend);

    this.appendHeader('Graph Legend', 'Drag legend box on canvas to reposition');

    this.appendSectionTitle('Frame & Anchoring');
    this.appendCheckboxRow('Show Box Border', legend.showBorder, (checked) => {
      this.store.mutateGraph((g) => {
        const target = g.layers
          .find((l) => l.id === layer.id)
          ?.annotations.find((a) => a.id === legend.id);
        if (target && target.type === 'legend') {
          target.showBorder = checked;
        }
      });
    });

    this.renderAnchorControls('Position', legend.anchor, layer, (nextAnchor) => {
      this.store.mutateGraph((g) => {
        const target = g.layers
          .find((l) => l.id === layer.id)
          ?.annotations.find((a) => a.id === legend.id);
        if (target && target.type === 'legend') {
          target.anchor = nextAnchor;
        }
      });
    });

    this.appendSectionTitle('Legend Style');
    this.appendColorRow(
      'Background',
      toHexColor(style.backgroundColor, '#ffffff'),
      (color) => {
        this.styleResolver.setNodeOverride(legend.id, { backgroundColor: color });
      }
    );
    this.appendColorRow(
      'Border Color',
      toHexColor(style.borderColor, '#111827'),
      (color) => {
        this.styleResolver.setNodeOverride(legend.id, { borderColor: color });
      }
    );
    this.appendColorRow(
      'Text Color',
      toHexColor(style.textColor, '#111827'),
      (color) => {
        this.styleResolver.setNodeOverride(legend.id, { textColor: color });
      }
    );
    this.appendNumberRow('Font Size', style.fontSize, 1, (val) => {
      if (val >= 8) {
        this.styleResolver.setNodeOverride(legend.id, { fontSize: val });
      }
    });

    this.appendDeleteButton(legend.id, 'Delete Legend');
  }

  private renderTableInspector(layer: GraphLayer, table: TableNode): void {
    const style = this.styleResolver.resolveTableStyle(table);

    this.appendHeader(
      'Analysis Results Table',
      'Drag table box on canvas to reposition'
    );

    this.appendSectionTitle('Title & Frame');
    this.appendTextRow('Header Title', table.title ?? '', (val) => {
      this.store.mutateGraph((g) => {
        const target = g.layers
          .find((l) => l.id === layer.id)
          ?.annotations.find((a) => a.id === table.id);
        if (target && target.type === 'table') {
          target.title = val.trim() ? val : undefined;
        }
      });
    });

    this.appendCheckboxRow('Show Outer Border', table.showBorder, (checked) => {
      this.store.mutateGraph((g) => {
        const target = g.layers
          .find((l) => l.id === layer.id)
          ?.annotations.find((a) => a.id === table.id);
        if (target && target.type === 'table') {
          target.showBorder = checked;
        }
      });
    });

    this.renderAnchorControls('Position', table.anchor, layer, (nextAnchor) => {
      this.store.mutateGraph((g) => {
        const target = g.layers
          .find((l) => l.id === layer.id)
          ?.annotations.find((a) => a.id === table.id);
        if (target && target.type === 'table') {
          target.anchor = nextAnchor;
        }
      });
    });

    this.appendSectionTitle('Table Appearance');
    this.appendColorRow(
      'Background',
      toHexColor(style.backgroundColor, '#ffffff'),
      (color) => {
        this.styleResolver.setNodeOverride(table.id, { backgroundColor: color });
      }
    );
    this.appendColorRow(
      'Header Fill',
      toHexColor(style.headerBackground, '#f3f4f6'),
      (color) => {
        this.styleResolver.setNodeOverride(table.id, { headerBackground: color });
      }
    );
    this.appendColorRow(
      'Text Color',
      toHexColor(style.textColor, '#111827'),
      (color) => {
        this.styleResolver.setNodeOverride(table.id, { textColor: color });
      }
    );
    this.appendNumberRow('Font Size', style.fontSize, 1, (val) => {
      if (val >= 8) {
        this.styleResolver.setNodeOverride(table.id, { fontSize: val });
      }
    });

    this.appendDeleteButton(table.id, 'Delete Results Table');
  }

  private renderAnnotationInspector(
    layer: GraphLayer,
    ann: Exclude<AnnotationNode, LegendNode | TableNode>
  ): void {
    const style = this.styleResolver.resolveAnnotationStyle(ann);
    const title =
      ann.type === 'arrow'
        ? 'Arrow Callout'
        : ann.type === 'line'
        ? 'Reference Line'
        : 'Text Annotation';

    this.appendHeader(title, ann.id);

    if (ann.type === 'text') {
      this.appendSectionTitle('Content');
      this.appendTextRow('Text', ann.text, (val) => {
        this.store.mutateGraph((g) => {
          const target = g.layers
            .find((l) => l.id === layer.id)
            ?.annotations.find((a) => a.id === ann.id);
          if (target && target.type === 'text') target.text = val;
        });
      });
    } else if (ann.type === 'arrow') {
      this.appendSectionTitle('Callout Label');
      this.appendTextRow('Label', ann.label ?? '', (val) => {
        this.store.mutateGraph((g) => {
          const target = g.layers
            .find((l) => l.id === layer.id)
            ?.annotations.find((a) => a.id === ann.id);
          if (target && target.type === 'arrow') {
            target.label = val.trim() ? val : undefined;
          }
        });
      });
    }

    this.appendSectionTitle('Coordinate Anchoring');
    if (ann.type === 'arrow' || ann.type === 'line') {
      this.renderAnchorControls('Start (Tail)', ann.start, layer, (nextAnchor) => {
        this.store.mutateGraph((g) => {
          const target = g.layers
            .find((l) => l.id === layer.id)
            ?.annotations.find((a) => a.id === ann.id);
          if (target && (target.type === 'arrow' || target.type === 'line')) {
            target.start = nextAnchor;
          }
        });
      });

      this.renderAnchorControls('End (Head)', ann.end, layer, (nextAnchor) => {
        this.store.mutateGraph((g) => {
          const target = g.layers
            .find((l) => l.id === layer.id)
            ?.annotations.find((a) => a.id === ann.id);
          if (target && (target.type === 'arrow' || target.type === 'line')) {
            target.end = nextAnchor;
          }
        });
      });
    } else if (ann.type === 'text') {
      this.renderAnchorControls('Anchor', ann.anchor, layer, (nextAnchor) => {
        this.store.mutateGraph((g) => {
          const target = g.layers
            .find((l) => l.id === layer.id)
            ?.annotations.find((a) => a.id === ann.id);
          if (target && target.type === 'text') {
            target.anchor = nextAnchor;
          }
        });
      });
    }

    this.appendSectionTitle('Appearance');
    if (ann.type === 'arrow' || ann.type === 'line') {
      this.appendColorRow(
        'Stroke Color',
        toHexColor(style.strokeColor, '#dc2626'),
        (color) => {
          this.styleResolver.setNodeOverride(ann.id, { strokeColor: color });
        }
      );
      this.appendNumberRow('Stroke Width', style.strokeWidth, 0.25, (val) => {
        if (val >= 0.5) {
          this.styleResolver.setNodeOverride(ann.id, { strokeWidth: val });
        }
      });
      this.appendSelectRow(
        'Line Style',
        style.lineDash ?? 'solid',
        DASH_OPTIONS,
        (val) => {
          this.styleResolver.setNodeOverride(ann.id, {
            lineDash: val as LineDashPattern,
          });
        }
      );
      if (ann.type === 'arrow') {
        this.appendNumberRow('Head Size', style.arrowHeadSize, 1, (val) => {
          if (val >= 4) {
            this.styleResolver.setNodeOverride(ann.id, { arrowHeadSize: val });
          }
        });
      }
    }

    if (ann.type === 'text' || ann.type === 'arrow') {
      this.appendColorRow(
        'Text Color',
        toHexColor(style.textColor, '#111827'),
        (color) => {
          this.styleResolver.setNodeOverride(ann.id, { textColor: color });
        }
      );
      this.appendNumberRow('Font Size', style.fontSize, 1, (val) => {
        if (val >= 8) {
          this.styleResolver.setNodeOverride(ann.id, { fontSize: val });
        }
      });
    }

    this.appendDeleteButton(ann.id, 'Delete Annotation');
  }

  private buildReadableColumnOptions(): { value: string; label: string }[] {
    const options: { value: string; label: string }[] = [];
    for (const book of this.store.getWorkbooks()) {
      for (const sheet of book.sheets) {
        for (const col of sheet.columns) {
          const key = makeColumnDataKey(book.id, sheet.id, col.id);
          const friendly = col.longName
            ? `${col.shortName}: ${col.longName}`
            : col.shortName;
          options.push({
            value: key,
            label: `${book.name}!${sheet.name}!${friendly}`,
          });
        }
      }
    }
    return options;
  }

  private renderAnchorControls(
    label: string,
    anchor: AnchorPoint,
    layer: GraphLayer,
    onChange: (next: AnchorPoint) => void
  ): void {
    this.appendSelectRow(`${label} Space`, anchor.space, SPACE_OPTIONS, (nextSpace) => {
      const targetSpace = nextSpace as CoordSpace;
      const pagePt = resolveAnchorToPage(anchor, layer);
      const converted = pageToAnchorSpace(pagePt, targetSpace, layer);
      onChange(converted);
    });

    const coordInfo = document.createElement('div');
    coordInfo.className = 'inspector-coord-chip';
    coordInfo.textContent = `X: ${anchor.x.toPrecision(4)}   Y: ${anchor.y.toPrecision(4)}`;
    this.container.appendChild(coordInfo);
  }

  private appendHeader(title: string, subtitle: string): void {
    const header = document.createElement('div');
    header.className = 'inspector-header';
    header.innerHTML = `<div class="inspector-title">${title}</div><div class="inspector-sub">${subtitle}</div>`;
    this.container.appendChild(header);
  }

  private appendSectionTitle(text: string): void {
    const el = document.createElement('div');
    el.className = 'inspector-section';
    el.textContent = text;
    this.container.appendChild(el);
  }

  private appendReadonlyRow(label: string, value: string): void {
    const row = this.createRow(label);
    const valSpan = document.createElement('span');
    valSpan.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    valSpan.style.color = '#f4f4f5';
    valSpan.textContent = value;
    row.appendChild(valSpan);
    this.container.appendChild(row);
  }

  private appendTextRow(
    label: string,
    value: string,
    onCommit: (val: string) => void
  ): void {
    const row = this.createRow(label);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'insp-input';
    input.value = value;
    input.addEventListener('change', () => onCommit(input.value));
    row.appendChild(input);
    this.container.appendChild(row);
  }

  private appendNumberRow(
    label: string,
    value: number,
    step: number | 'any',
    onCommit: (val: number) => void
  ): void {
    const row = this.createRow(label);
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'insp-input';
    input.step = String(step);
    input.value = Number.isInteger(value) ? String(value) : value.toFixed(4);
    input.addEventListener('change', () => onCommit(Number(input.value)));
    row.appendChild(input);
    this.container.appendChild(row);
  }

  private appendColorRow(
    label: string,
    value: string,
    onChange: (hex: string) => void
  ): void {
    const row = this.createRow(label);
    const input = document.createElement('input');
    input.type = 'color';
    input.className = 'insp-color';
    input.value = value;
    input.addEventListener('change', () => onChange(input.value));
    row.appendChild(input);
    this.container.appendChild(row);
  }

  private appendCheckboxRow(
    label: string,
    checked: boolean,
    onChange: (checked: boolean) => void
  ): void {
    const row = this.createRow(label);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    row.appendChild(input);
    this.container.appendChild(row);
  }

  private appendSelectRow(
    label: string,
    currentValue: string,
    options: { value: string; label: string }[],
    onChange: (value: string) => void
  ): void {
    const row = this.createRow(label);
    const select = document.createElement('select');
    select.className = 'insp-select';

    for (const opt of options) {
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.label;
      el.selected = opt.value === currentValue;
      select.appendChild(el);
    }

    select.addEventListener('change', () => onChange(select.value));
    row.appendChild(select);
    this.container.appendChild(row);
  }

  private appendDeleteButton(nodeId: string, label: string): void {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'insp-delete-btn';
    btn.textContent = label;
    btn.addEventListener('click', () => this.store.deleteNode(nodeId));
    this.container.appendChild(btn);
  }

  private createRow(labelText: string): HTMLElement {
    const row = document.createElement('label');
    row.className = 'inspector-row';
    const span = document.createElement('span');
    span.className = 'inspector-label';
    span.textContent = labelText;
    row.appendChild(span);
    return row;
  }
}
