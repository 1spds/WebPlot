import { DataStore } from '../engines/data/DataStore';
import { makeColumnDataKey } from './ProjectStore';
import {
  GraphLayer,
  GraphPage,
  PlotPreset,
  SeriesNode,
  WorksheetColumn,
  WorksheetDoc,
} from './types';

function formatAxisTitle(col?: WorksheetColumn, fallback = 'Value'): string {
  if (!col) return fallback;
  const base = col.longName.trim() || col.shortName;
  const units = col.units.trim();
  return units ? `${base} (${units})` : base;
}

function fitLayerBounds(layer: GraphLayer, dataStore: DataStore): void {
  if (layer.series.length === 0) return;

  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;

  for (const s of layer.series) {
    const [sxMin, sxMax] = dataStore.getColumnDomain(s.xCol, {
      positiveOnly: layer.xAxis.scale === 'log10',
      paddingRatio: 0.04,
    });
    const [syMin, syMax] = dataStore.getColumnDomain(s.yCol, {
      positiveOnly: layer.yAxis.scale === 'log10',
      paddingRatio: 0.08,
    });

    if (sxMin < xMin) xMin = sxMin;
    if (sxMax > xMax) xMax = sxMax;
    if (syMin < yMin) yMin = syMin;
    if (syMax > yMax) yMax = syMax;
  }

  if (Number.isFinite(xMin) && Number.isFinite(xMax) && xMax > xMin) {
    layer.xAxis.min = xMin;
    layer.xAxis.max = xMax;
  }
  if (Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin) {
    layer.yAxis.min = yMin;
    layer.yAxis.max = yMax;
  }
}

interface PairedSeriesSpec {
  xCol: WorksheetColumn;
  yCol: WorksheetColumn;
  yErrCol?: WorksheetColumn;
}

function pairSelectedColumns(
  sheet: WorksheetDoc,
  selectedColIds: string[]
): PairedSeriesSpec[] {
  const chosen =
    selectedColIds.length > 0
      ? sheet.columns.filter((c) => selectedColIds.includes(c.id))
      : sheet.columns;

  if (chosen.length === 0) return [];

  // Resolve primary X column (explicit X role in selection, or first X in sheet, or first column)
  const explicitX =
    chosen.find((c) => c.role === 'X') ??
    sheet.columns.find((c) => c.role === 'X') ??
    chosen[0];

  const pairs: PairedSeriesSpec[] = [];

  for (let i = 0; i < chosen.length; i++) {
    const col = chosen[i];
    if (col.id === explicitX.id || col.role === 'X' || col.role === 'YErr' || col.role === 'XErr') {
      continue;
    }

    // Check if the immediately following selected column is a YErr column
    const nextCol = chosen[i + 1];
    const yErrCol = nextCol && nextCol.role === 'YErr' ? nextCol : undefined;

    pairs.push({
      xCol: explicitX,
      yCol: col,
      yErrCol,
    });
  }

  return pairs;
}

/**
 * Builds a complete multi-layer GraphPage from selected columns in a Worksheet.
 */
export function createGraphFromSelection(options: {
  preset: PlotPreset;
  graphName: string;
  bookId: string;
  sheet: WorksheetDoc;
  selectedColIds: string[];
  dataStore: DataStore;
}): GraphPage {
  const { preset, graphName, bookId, sheet, selectedColIds, dataStore } = options;
  if (preset === 'contour' || preset === 'surface') {
    const selected = sheet.columns.filter((col) => selectedColIds.includes(col.id));
    const x = selected.find((col) => col.role === 'X');
    const y = selected.find((col) => col.role === 'Y');
    const z = selected.find((col) => col.role === 'Z');
    if (!x || !y || !z) throw new Error('Contour plots require selected X, Y, and Z columns. Mark the measurement column as Z.');
    const graph = createGraphFromSelection({ ...options, preset: 'scatter', selectedColIds: [x.id, y.id] });
    graph.name = graphName;
    const series = graph.layers[0]?.series[0];
    if (!series) throw new Error('Could not create a contour series from the selected columns.');
    series.plotType = preset; series.zCol = makeColumnDataKey(bookId, sheet.id, z.id);
    series.name = z.longName.trim() || z.shortName;
    return graph;
  }
  let pairs = pairSelectedColumns(sheet, selectedColIds);
  if (preset === 'multi-y' || preset === 'box') {
    pairs = pairs.filter((pair) => pair.yCol.role === 'Y');
  }
  if (preset === 'multi-y' && pairs.length < 2) throw new Error('Multiple Y requires at least two selected Y columns and an X column.');
  if (preset === 'box' && pairs.length < 1) throw new Error('Box Plot requires at least one selected Y column.');

  const pageId = `graph-${Date.now().toString(36)}`;
  const pageWidth = 900;
  const pageHeight = 580;

  const mapPresetToSeriesStyle = (
    p: PlotPreset
  ): {
    plotType: SeriesNode['plotType'];
    showMarkers: boolean;
    fillArea: boolean;
  } => {
    switch (p) {
      case 'scatter':
        return { plotType: 'scatter', showMarkers: true, fillArea: false };
      case 'error-bar':
        return { plotType: 'line-symbol', showMarkers: true, fillArea: false };
      case 'line-symbol':
        return { plotType: 'line-symbol', showMarkers: true, fillArea: false };
      case 'column':
        return { plotType: 'column', showMarkers: false, fillArea: true };
      case 'box':
        return { plotType: 'box', showMarkers: false, fillArea: false };
      case 'area':
        return { plotType: 'area', showMarkers: false, fillArea: true };
      case 'line':
      case 'double-y':
      case 'multi-y':
      case 'stacked-panels':
      default:
        return { plotType: 'line', showMarkers: false, fillArea: false };
    }
  };

  const seriesStyleSpec = mapPresetToSeriesStyle(preset);

  const buildSeriesNode = (pair: PairedSeriesSpec, idx: number): SeriesNode => ({
    id: `series-${Date.now().toString(36)}-${idx}`,
    type: 'series',
    name: pair.yCol.longName.trim() || pair.yCol.shortName,
    workbookId: bookId,
    sheetId: sheet.id,
    xCol: makeColumnDataKey(bookId, sheet.id, pair.xCol.id),
    yCol: makeColumnDataKey(bookId, sheet.id, pair.yCol.id),
    yErrCol: pair.yErrCol
      ? makeColumnDataKey(bookId, sheet.id, pair.yErrCol.id)
      : undefined,
    plotType: seriesStyleSpec.plotType,
    styleOverrides: {
      showMarkers: seriesStyleSpec.showMarkers,
      fillArea: seriesStyleSpec.fillArea,
    },
  });

  // Preset A: Double-Y (2 overlapping linked layers; Layer 2 Y-axis on right spine)
  if (preset === 'double-y' && pairs.length >= 2) {
    const sharedRect = { x: 95, y: 50, width: 710, height: 445 };
    const s1 = buildSeriesNode(pairs[0], 0);
    const s2 = buildSeriesNode(pairs[1], 1);

    const layer1: GraphLayer = {
      id: 'layer-1',
      name: 'Layer 1 (Left Y)',
      rect: { ...sharedRect },
      xAxis: {
        scale: 'linear',
        min: 0,
        max: 10,
        label: formatAxisTitle(pairs[0].xCol, 'X'),
        position: 'bottom',
        tickDirection: 'in',
        minorTicks: 4,
      },
      yAxis: {
        scale: 'linear',
        min: 0,
        max: 10,
        label: formatAxisTitle(pairs[0].yCol, 'Y1'),
        position: 'left',
        tickDirection: 'in',
        minorTicks: 4,
      },
      series: [s1],
      annotations: [
        {
          id: `legend-${Date.now().toString(36)}`,
          type: 'legend',
          anchor: { space: 'layer', x: 0.72, y: 0.92 },
          showBorder: true,
        },
      ],
    };

    const layer2: GraphLayer = {
      id: 'layer-2',
      name: 'Layer 2 (Right Y)',
      rect: { ...sharedRect },
      linkTo: {
        targetLayerId: 'layer-1',
        linkGeometry: true,
        linkXAxis: 'straight',
        linkYAxis: 'none',
      },
      xAxis: {
        scale: 'linear',
        min: 0,
        max: 10,
        label: '',
        position: 'top',
        tickDirection: 'in',
        minorTicks: 4,
      },
      yAxis: {
        scale: 'linear',
        min: 0,
        max: 10,
        label: formatAxisTitle(pairs[1].yCol, 'Y2'),
        position: 'right',
        tickDirection: 'in',
        minorTicks: 4,
      },
      series: [s2],
      annotations: [],
    };

    fitLayerBounds(layer1, dataStore);
    fitLayerBounds(layer2, dataStore);
    layer2.xAxis.min = layer1.xAxis.min;
    layer2.xAxis.max = layer1.xAxis.max;

    return {
      id: pageId,
      name: graphName,
      width: pageWidth,
      height: pageHeight,
      activeLayerId: 'layer-1',
      layers: [layer1, layer2],
    };
  }

  // Preset B: Stacked Panels (vertical sub-layers sharing X-axis domain)
  if (preset === 'stacked-panels' && pairs.length >= 2) {
    const panelCount = Math.min(pairs.length, 4);
    const totalHeight = 450;
    const gap = 16;
    const panelHeight = (totalHeight - gap * (panelCount - 1)) / panelCount;
    const layers: GraphLayer[] = [];

    for (let i = 0; i < panelCount; i++) {
      const isBottom = i === panelCount - 1;
      const layerId = `layer-${i + 1}`;
      const series = buildSeriesNode(pairs[i], i);

      const layer: GraphLayer = {
        id: layerId,
        name: `Panel ${i + 1}`,
        rect: {
          x: 95,
          y: 45 + i * (panelHeight + gap),
          width: 740,
          height: panelHeight,
        },
        linkTo:
          i === 0
            ? undefined
            : {
                targetLayerId: 'layer-1',
                linkGeometry: false,
                linkXAxis: 'straight',
                linkYAxis: 'none',
              },
        xAxis: {
          scale: 'linear',
          min: 0,
          max: 10,
          label: isBottom ? formatAxisTitle(pairs[i].xCol, 'X') : '',
          position: 'bottom',
          tickDirection: 'in',
          minorTicks: 4,
        },
        yAxis: {
          scale: 'linear',
          min: 0,
          max: 10,
          label: formatAxisTitle(pairs[i].yCol, `Y${i + 1}`),
          position: 'left',
          tickDirection: 'in',
          minorTicks: 4,
        },
        series: [series],
        annotations: [
          {
            id: `legend-${Date.now().toString(36)}-${i}`,
            type: 'legend',
            anchor: { space: 'layer', x: 0.76, y: 0.88 },
            showBorder: true,
          },
        ],
      };

      fitLayerBounds(layer, dataStore);
      layers.push(layer);
    }

    return {
      id: pageId,
      name: graphName,
      width: pageWidth,
      height: pageHeight,
      activeLayerId: 'layer-1',
      layers,
    };
  }

  // Preset C: Single-Layer Standard Graph (Line, Scatter, Line+Symbol, Column, Area)
  const seriesList = pairs.map((p, idx) => ({ ...buildSeriesNode(p, idx), ...(preset === 'box' ? { boxCategory: idx + 1, boxCount: pairs.length } : {}) }));
  const primaryX = pairs[0]?.xCol;
  const primaryY = pairs.length === 1 ? pairs[0].yCol : undefined;

  const singleLayer: GraphLayer = {
    id: 'layer-1',
    name: 'Layer 1',
    rect: { x: 64, y: 38, width: 802, height: 477 },
    xAxis: {
      scale: 'linear',
      min: 0,
      max: 10,
      label: formatAxisTitle(primaryX, 'X'),
      position: 'bottom',
      tickDirection: 'in',
      minorTicks: 4,
    },
    yAxis: {
      scale: 'linear',
      min: 0,
      max: 10,
      label: formatAxisTitle(primaryY, 'Amplitude'),
      position: 'left',
      tickDirection: 'in',
      minorTicks: 4,
    },
    series: seriesList,
    annotations: [
      {
        id: `legend-${Date.now().toString(36)}`,
        type: 'legend',
        anchor: { space: 'layer', x: 0.73, y: 0.92 },
        showBorder: true,
      },
    ],
  };

  fitLayerBounds(singleLayer, dataStore);
  if (preset === 'box') {
    singleLayer.xAxis.min = 0.5;
    singleLayer.xAxis.max = pairs.length + 0.5;
    singleLayer.xAxis.label = 'Series';
  }

  return {
    id: pageId,
    name: graphName,
    width: pageWidth,
    height: pageHeight,
    activeLayerId: 'layer-1',
    layers: [singleLayer],
  };
}
