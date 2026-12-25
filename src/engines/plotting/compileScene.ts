import {
  AnnotationNode,
  AnnotationStyle,
  DisplayList,
  forwardScale,
  GraphLayer,
  GraphPage,
  LayerRect,
  LayerStyle,
  LegendNode,
  LegendStyle,
  RenderPrimitive,
  resolveAnchorToPage,
  resolveLineDashArray,
  SeriesNode,
  SeriesStyle,
  TableNode,
  TableStyle,
  ThemeStyle,
  TransientPreview,
} from '../../core/coordinates';
import { DataStore } from '../data/DataStore';
import { StyleResolver } from '../property/StyleResolver';
import { measureSmartText } from '../canvas/LatexTextRenderer';

const DEFAULT_THEME: ThemeStyle = {
  pageBackground: '#ffffff',
  colorCycle: [
    '#1f2937',
    '#dc2626',
    '#2563eb',
    '#16a34a',
    '#d97706',
    '#7c3aed',
    '#0891b2',
  ],
  layer: {
    backgroundColor: '#ffffff',
    borderColor: '#111827',
    borderWidth: 1.25,
    gridColor: '#e5e7eb',
    showGrid: true,
    tickLength: 6,
    minorTickLength: 3,
    axisFontSize: 11,
    fontFamily: 'Inter, system-ui, sans-serif',
  },
  series: {
    strokeColor: '#1f2937',
    strokeWidth: 1.75,
    lineDash: 'solid',
    showMarkers: false,
    markerRadius: 3.5,
    markerFill: '#1f2937',
    errorBarCapWidth: 6,
    errorBarWidth: 1.1,
  },
  annotation: {
    strokeColor: '#111827',
    strokeWidth: 1.5,
    lineDash: 'solid',
    fontSize: 12,
    fontFamily: 'Inter, system-ui, sans-serif',
    textColor: '#111827',
    arrowHeadSize: 9,
  },
  legend: {
    backgroundColor: '#ffffff',
    borderColor: '#111827',
    borderWidth: 1,
    fontSize: 11.5,
    fontFamily: 'Inter, system-ui, sans-serif',
    textColor: '#111827',
    padding: 8,
  },
  table: {
    backgroundColor: '#ffffff',
    borderColor: '#111827',
    headerBackground: '#f3f4f6',
    gridColor: '#d1d5db',
    borderWidth: 1,
    fontSize: 10.5,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    textColor: '#111827',
    paddingX: 7,
    paddingY: 4,
  },
};

function resolveSeriesStyle(
  series: SeriesNode,
  index: number,
  resolver: StyleResolver
): SeriesStyle {
  return resolver.resolveSeriesStyle(series, index);
}

function resolveLayerStyle(theme: ThemeStyle): LayerStyle {
  return { ...theme.layer };
}

function resolveAnnotationStyle(
  ann: { styleOverrides?: Partial<AnnotationStyle> },
  theme: ThemeStyle
): AnnotationStyle {
  return {
    ...theme.annotation,
    ...ann.styleOverrides,
  };
}

function resolveLegendStyle(
  node: LegendNode,
  theme: ThemeStyle
): LegendStyle {
  return {
    ...theme.legend,
    ...node.styleOverrides,
  };
}

function resolveTableStyle(node: TableNode, theme: ThemeStyle): TableStyle {
  const base: TableStyle = theme.table ?? {
    backgroundColor: '#ffffff',
    borderColor: '#111827',
    headerBackground: '#f3f4f6',
    gridColor: '#d1d5db',
    borderWidth: 1,
    fontSize: 10.5,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    textColor: '#111827',
    paddingX: 7,
    paddingY: 4,
  };
  return {
    ...base,
    ...node.styleOverrides,
  };
}

function generateTicks(min: number, max: number, count = 6, requestedStep?: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [min];
  }
  const rawStep = requestedStep && requestedStep > 0 ? requestedStep : (max - min) / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceNorm = 1;
  if (norm > 5) niceNorm = 10;
  else if (norm > 2.5) niceNorm = 5;
  else if (norm > 2) niceNorm = 2.5;
  else if (norm > 1) niceNorm = 2;

  const step = requestedStep && requestedStep > 0
    ? Math.max(requestedStep, (max - min) / 5000)
    : niceNorm * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return ticks.length > 0 ? ticks : [min, max];
}

function formatTickValue(val: number): string {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    return val.toExponential(2);
  }
  return Number(val.toPrecision(5)).toString();
}

function formatReadoutNumber(val: number): string {
  if (!Number.isFinite(val)) return 'NaN';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    return val.toExponential(4);
  }
  return Number(val.toPrecision(6)).toString();
}

function findColumnData(
  colId: string | undefined,
  dataStore: DataStore
): Float64Array | undefined {
  if (!colId) return undefined;
  const col = dataStore.getColumn(colId);
  if (!col) return undefined;
  if (col instanceof Float64Array) return col;
  const record = col as { data?: Float64Array; values?: Float64Array };
  return record.data ?? record.values;
}

function compileContour(series: SeriesNode, layer: GraphLayer, xData: Float64Array, yData: Float64Array, zData: Float64Array, out: RenderPrimitive[]): void {
  const count = Math.min(xData.length, yData.length, zData.length);
  const xs = new Set<number>(); const ys = new Set<number>();
  const points = new Map<string, { sum: number; count: number }>();
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(xData[i]) || !Number.isFinite(yData[i]) || !Number.isFinite(zData[i])) continue;
    xs.add(xData[i]); ys.add(yData[i]); const key = `${xData[i]}|${yData[i]}`;
    const current = points.get(key) ?? { sum: 0, count: 0 }; current.sum += zData[i]; current.count++; points.set(key, current);
  }
  const xVals = [...xs].sort((a, b) => a - b); const yVals = [...ys].sort((a, b) => a - b);
  if (xVals.length < 2 || yVals.length < 2 || xVals.length * yVals.length > 40000) return;
  const grid = (x: number, y: number): number => { const value = points.get(`${x}|${y}`); return value ? value.sum / value.count : NaN; };
  let zMin = Infinity; let zMax = -Infinity;
  for (const value of points.values()) { const z = value.sum / value.count; zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); }
  if (!Number.isFinite(zMin) || zMax <= zMin) return;
  const levels = Array.from({ length: 8 }, (_, index) => zMin + (zMax - zMin) * (index + 1) / 9);
  const color = (index: number): string => {
    const t = index / Math.max(1, levels.length - 1); const red = Math.round(45 + 205 * t); const blue = Math.round(220 - 165 * t); const green = Math.round(105 + 55 * (1 - Math.abs(t - 0.5) * 2));
    return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  };
  for (let yi = 0; yi < yVals.length - 1; yi++) for (let xi = 0; xi < xVals.length - 1; xi++) {
    const x0 = xVals[xi]; const x1 = xVals[xi + 1]; const y0 = yVals[yi]; const y1 = yVals[yi + 1];
    const values = [grid(x0, y0), grid(x1, y0), grid(x1, y1), grid(x0, y1)];
    if (values.some((value) => !Number.isFinite(value))) continue;
    const coords: Array<[number, number]> = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (let li = 0; li < levels.length; li++) {
      const level = levels[li]; const crossings: Array<[number, number]> = [];
      for (let edge = 0; edge < 4; edge++) {
        const next = (edge + 1) % 4; const va = values[edge]; const vb = values[next];
        if ((va < level) === (vb < level)) continue;
        const t = (level - va) / (vb - va); crossings.push([coords[edge][0] + t * (coords[next][0] - coords[edge][0]), coords[edge][1] + t * (coords[next][1] - coords[edge][1])]);
      }
      for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
        const p1 = crossings[pair]; const p2 = crossings[pair + 1];
        const x1p = layer.rect.x + forwardScale(p1[0], layer.xAxis) * layer.rect.width;
        const y1p = layer.rect.y + (1 - forwardScale(p1[1], layer.yAxis)) * layer.rect.height;
        const x2p = layer.rect.x + forwardScale(p2[0], layer.xAxis) * layer.rect.width;
        const y2p = layer.rect.y + (1 - forwardScale(p2[1], layer.yAxis)) * layer.rect.height;
        out.push({ kind: 'line', nodeId: series.id, layerId: layer.id, role: 'data', x1: x1p, y1: y1p, x2: x2p, y2: y2p, stroke: color(li), strokeWidth: 1.5, clipToLayer: true });
      }
    }
  }
}

function compileSurface(series: SeriesNode, layer: GraphLayer, xData: Float64Array, yData: Float64Array, zData: Float64Array, out: RenderPrimitive[]): void {
  const count = Math.min(xData.length, yData.length, zData.length); const xs = new Set<number>(); const ys = new Set<number>();
  const values = new Map<string, { sum: number; count: number }>();
  for (let i = 0; i < count; i++) {
    if (![xData[i], yData[i], zData[i]].every(Number.isFinite)) continue;
    xs.add(xData[i]); ys.add(yData[i]); const key = `${xData[i]}|${yData[i]}`; const cell = values.get(key) ?? { sum: 0, count: 0 }; cell.sum += zData[i]; cell.count++; values.set(key, cell);
  }
  const xv = [...xs].sort((a, b) => a - b); const yv = [...ys].sort((a, b) => a - b);
  if (xv.length < 2 || yv.length < 2 || xv.length * yv.length > 40000) return;
  const get = (x: number, y: number): number => { const cell = values.get(`${x}|${y}`); return cell ? cell.sum / cell.count : NaN; };
  const all = [...values.values()].map((cell) => cell.sum / cell.count); const zMin = Math.min(...all); const zMax = Math.max(...all);
  if (!Number.isFinite(zMin) || zMax <= zMin) return;
  const azimuth = series.surfaceAzimuth ?? -0.7; const elevation = series.surfaceElevation ?? 0.65;
  const project = (x: number, y: number, z: number): [number, number] => {
    const nx = (x - xv[0]) / (xv[xv.length - 1] - xv[0]) - 0.5; const ny = (y - yv[0]) / (yv[yv.length - 1] - yv[0]) - 0.5; const nz = (z - zMin) / (zMax - zMin) - 0.5;
    const horizontal = Math.cos(azimuth) * nx - Math.sin(azimuth) * ny;
    const depth = Math.sin(azimuth) * nx + Math.cos(azimuth) * ny;
    const vertical = Math.sin(elevation) * depth - Math.cos(elevation) * nz;
    return [layer.rect.x + layer.rect.width * (0.5 + horizontal * 0.62), layer.rect.y + layer.rect.height * (0.5 - vertical * 0.62)];
  };
  const cells: Array<{ depth: number; points: Float64Array; fill: string }> = [];
  for (let yi = 0; yi < yv.length - 1; yi++) for (let xi = 0; xi < xv.length - 1; xi++) {
    const x0 = xv[xi]; const x1 = xv[xi + 1]; const y0 = yv[yi]; const y1 = yv[yi + 1];
    const z = [get(x0, y0), get(x1, y0), get(x1, y1), get(x0, y1)]; if (z.some((value) => !Number.isFinite(value))) continue;
    const normalized = Math.max(0, Math.min(1, (z.reduce((sum, value) => sum + value, 0) / 4 - zMin) / (zMax - zMin)));
    const red = Math.round(35 + 215 * normalized); const blue = Math.round(220 - 180 * normalized); const green = Math.round(130 - 45 * Math.abs(normalized - 0.5) * 2);
    const pts = [project(x0, y0, z[0]), project(x1, y0, z[1]), project(x1, y1, z[2]), project(x0, y1, z[3])];
    const nx = ((x0 + x1) * 0.5 - xv[0]) / (xv[xv.length - 1] - xv[0]) - 0.5;
    const ny = ((y0 + y1) * 0.5 - yv[0]) / (yv[yv.length - 1] - yv[0]) - 0.5;
    cells.push({ depth: Math.sin(azimuth) * nx + Math.cos(azimuth) * ny, points: Float64Array.from(pts.flat()), fill: `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}` });
  }
  cells.sort((a, b) => a.depth - b.depth);
  for (const cell of cells) out.push({ kind: 'polygon', nodeId: series.id, layerId: layer.id, role: 'data', points: cell.points, fill: cell.fill, stroke: '#334155', strokeWidth: 0.35, clipToLayer: true });
}

function quantile(sorted: number[], p: number): number {
  const position = (sorted.length - 1) * p; const lo = Math.floor(position); const hi = Math.ceil(position);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (position - lo);
}

function compileBoxPlot(series: SeriesNode, seriesIndex: number, layer: GraphLayer, values: Float64Array, style: SeriesStyle, out: RenderPrimitive[]): void {
  const sorted = Array.from(values).filter((value) => Number.isFinite(value) && (layer.yAxis.scale !== 'log10' || value > 0)).sort((a, b) => a - b);
  if (sorted.length < 2) return;
  const q1 = quantile(sorted, 0.25); const median = quantile(sorted, 0.5); const q3 = quantile(sorted, 0.75); const iqr = q3 - q1;
  const lowFence = q1 - 1.5 * iqr; const highFence = q3 + 1.5 * iqr;
  const low = sorted.find((value) => value >= lowFence) ?? sorted[0];
  const high = [...sorted].reverse().find((value) => value <= highFence) ?? sorted[sorted.length - 1];
  const category = series.boxCategory ?? seriesIndex + 1;
  const x = layer.rect.x + forwardScale(category, layer.xAxis) * layer.rect.width;
  const half = Math.max(6, Math.min(26, layer.rect.width / (Math.max(1, series.boxCount ?? 1) + 1) * 0.28));
  const y = (value: number): number => layer.rect.y + (1 - forwardScale(value, layer.yAxis)) * layer.rect.height;
  const emitLine = (x1: number, y1: number, x2: number, y2: number): void => { out.push({ kind: 'line', nodeId: series.id, layerId: layer.id, role: 'data', x1, y1, x2, y2, stroke: style.strokeColor, strokeWidth: Math.max(1, style.strokeWidth), clipToLayer: true }); };
  out.push({ kind: 'polygon', nodeId: series.id, layerId: layer.id, role: 'data', points: Float64Array.from([x-half,y(q3),x+half,y(q3),x+half,y(q1),x-half,y(q1)]), fill: style.markerFill || style.strokeColor, stroke: style.strokeColor, strokeWidth: Math.max(1, style.strokeWidth), clipToLayer: true });
  emitLine(x, y(high), x, y(q3)); emitLine(x, y(q1), x, y(low));
  emitLine(x-half*0.55, y(high), x+half*0.55, y(high)); emitLine(x-half*0.55, y(low), x+half*0.55, y(low));
  emitLine(x-half, y(median), x+half, y(median));
  for (const value of sorted) if (value < low || value > high) out.push({ kind: 'circle', nodeId: series.id, layerId: layer.id, role: 'data', cx: x, cy: y(value), radius: 2.5, fill: style.markerFill || style.strokeColor, stroke: style.strokeColor, strokeWidth: 0.8, clipToLayer: true });
}

function compileSeries(
  series: SeriesNode,
  seriesIndex: number,
  layer: GraphLayer,
  dataStore: DataStore,
  styleResolver: StyleResolver,
  isSelected: boolean,
  out: RenderPrimitive[]
): void {
  const xData = findColumnData(series.xCol, dataStore);
  const yData = findColumnData(series.yCol, dataStore);
  if (!xData || !yData) return;

  const yErrData = findColumnData(series.yErrCol, dataStore);
  const xErrData = findColumnData(series.xErrCol, dataStore);
  const ciLowData = findColumnData(series.ciLowerCol, dataStore);
  const ciHighData = findColumnData(series.ciUpperCol, dataStore);

  const style = resolveSeriesStyle(series, seriesIndex, styleResolver);
  const dash = resolveLineDashArray(style.lineDash);
  const plotType = series.plotType ?? 'line-symbol';
  const count = Math.min(xData.length, yData.length);

  if (plotType === 'contour' || plotType === 'surface') {
    const zData = series.zCol ? findColumnData(series.zCol, dataStore) : undefined;
    if (zData && plotType === 'contour') compileContour(series, layer, xData, yData, zData, out);
    if (zData && plotType === 'surface') compileSurface(series, layer, xData, yData, zData, out);
    return;
  }
  if (plotType === 'box') { compileBoxPlot(series, seriesIndex, layer, yData, style, out); return; }

  // 1. Confidence Interval Band (shaded polygon clipped to layer)
  if (ciLowData && ciHighData) {
    const upperPts: number[] = [];
    const lowerPts: number[] = [];
    const bandCount = Math.min(count, ciLowData.length, ciHighData.length);

    for (let i = 0; i < bandCount; i++) {
      const xv = xData[i];
      const lo = ciLowData[i];
      const hi = ciHighData[i];
      if (!Number.isFinite(xv) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
        continue;
      }
      const px = layer.rect.x + forwardScale(xv, layer.xAxis) * layer.rect.width;
      const pyHi =
        layer.rect.y + (1 - forwardScale(hi, layer.yAxis)) * layer.rect.height;
      const pyLo =
        layer.rect.y + (1 - forwardScale(lo, layer.yAxis)) * layer.rect.height;
      upperPts.push(px, pyHi);
      lowerPts.unshift(px, pyLo);
    }

    if (upperPts.length >= 4 && lowerPts.length >= 4) {
      const poly = new Float64Array(upperPts.length + lowerPts.length);
      poly.set(upperPts, 0);
      poly.set(lowerPts, upperPts.length);
      out.push({
        kind: 'polygon',
        nodeId: series.id,
        layerId: layer.id,
        role: 'data',
        points: poly,
        fill: `${style.strokeColor}26`,
        clipToLayer: true,
      });
    }
  }

  // Build valid screen-space points
  const screenCoords: number[] = [];
  const rawIndices: number[] = [];
  for (let i = 0; i < count; i++) {
    const xv = xData[i];
    const yv = yData[i];
    if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
    const px = layer.rect.x + forwardScale(xv, layer.xAxis) * layer.rect.width;
    const py =
      layer.rect.y + (1 - forwardScale(yv, layer.yAxis)) * layer.rect.height;
    screenCoords.push(px, py);
    rawIndices.push(i);
  }

  // 2. Column Bars (strictly clipped to layer border)
  if (plotType === 'column') {
    const baselineY =
      layer.rect.y +
      (1 -
        forwardScale(
          Math.max(layer.yAxis.min, Math.min(layer.yAxis.max, 0)),
          layer.yAxis
        )) *
        layer.rect.height;
    const barW = Math.max(
      4,
      Math.min(28, (layer.rect.width / Math.max(2, rawIndices.length)) * 0.62)
    );

    for (let k = 0; k < rawIndices.length; k++) {
      const px = screenCoords[k * 2];
      const py = screenCoords[k * 2 + 1];
      const topY = Math.min(py, baselineY);
      const h = Math.max(1, Math.abs(baselineY - py));
      out.push({
        kind: 'rect',
        nodeId: series.id,
        layerId: layer.id,
        role: 'data',
        x: px - barW / 2,
        y: topY,
        width: barW,
        height: h,
        fill: style.strokeColor,
        stroke: '#111827',
        strokeWidth: 0.75,
        clipToLayer: true,
      });
    }
    return;
  }

  // 3. Area Fill under Curve
  if ((plotType === 'area' || style.fillArea) && screenCoords.length >= 4) {
    const baseY =
      layer.rect.y +
      (1 -
        forwardScale(
          Math.max(layer.yAxis.min, Math.min(layer.yAxis.max, 0)),
          layer.yAxis
        )) *
        layer.rect.height;
    const areaPts = new Float64Array(screenCoords.length + 4);
    areaPts.set(screenCoords, 0);
    areaPts[screenCoords.length] = screenCoords[screenCoords.length - 2];
    areaPts[screenCoords.length + 1] = baseY;
    areaPts[screenCoords.length + 2] = screenCoords[0];
    areaPts[screenCoords.length + 3] = baseY;

    out.push({
      kind: 'polygon',
      nodeId: series.id,
      layerId: layer.id,
      role: 'data',
      points: areaPts,
      fill: `${style.strokeColor}33`,
      clipToLayer: true,
    });
  }

  // 4. Error Bars (Y and X)
  const capW = style.errorBarCapWidth ?? 6;
  const errStroke = style.errorBarColor ?? style.strokeColor;
  const errWidth = style.errorBarWidth ?? 1.1;

  for (let k = 0; k < rawIndices.length; k++) {
    const idx = rawIndices[k];
    const px = screenCoords[k * 2];
    const py = screenCoords[k * 2 + 1];

    if (yErrData && idx < yErrData.length) {
      const err = Math.abs(yErrData[idx]);
      if (Number.isFinite(err) && err > 0) {
        const yTop =
          layer.rect.y +
          (1 - forwardScale(yData[idx] + err, layer.yAxis)) * layer.rect.height;
        const yBot =
          layer.rect.y +
          (1 - forwardScale(yData[idx] - err, layer.yAxis)) * layer.rect.height;

        out.push(
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: px,
            y1: yTop,
            x2: px,
            y2: yBot,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: px - capW / 2,
            y1: yTop,
            x2: px + capW / 2,
            y2: yTop,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: px - capW / 2,
            y1: yBot,
            x2: px + capW / 2,
            y2: yBot,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          }
        );
      }
    }

    if (xErrData && idx < xErrData.length) {
      const err = Math.abs(xErrData[idx]);
      if (Number.isFinite(err) && err > 0) {
        const xLeft =
          layer.rect.x +
          forwardScale(xData[idx] - err, layer.xAxis) * layer.rect.width;
        const xRight =
          layer.rect.x +
          forwardScale(xData[idx] + err, layer.xAxis) * layer.rect.width;

        out.push(
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: xLeft,
            y1: py,
            x2: xRight,
            y2: py,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: xLeft,
            y1: py - capW / 2,
            x2: xLeft,
            y2: py + capW / 2,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: series.id,
            layerId: layer.id,
            role: 'data',
            x1: xRight,
            y1: py - capW / 2,
            x2: xRight,
            y2: py + capW / 2,
            stroke: errStroke,
            strokeWidth: errWidth,
            clipToLayer: true,
          }
        );
      }
    }
  }

  // 5. Polyline Curve
  if (plotType !== 'scatter' && screenCoords.length >= 4) {
    out.push({
      kind: 'polyline',
      nodeId: series.id,
      layerId: layer.id,
      role: 'data',
      points: Float64Array.from(screenCoords),
      stroke: style.strokeColor,
      strokeWidth: isSelected ? style.strokeWidth + 1 : style.strokeWidth,
      lineDash: dash,
      clipToLayer: true,
    });
  }

  // 6. Scatter Markers
  if (
    plotType === 'scatter' ||
    plotType === 'line-symbol' ||
    style.showMarkers
  ) {
    const r = isSelected ? style.markerRadius + 1 : style.markerRadius;
    for (let k = 0; k < rawIndices.length; k++) {
      out.push({
        kind: 'circle',
        nodeId: series.id,
        layerId: layer.id,
        role: 'data',
        cx: screenCoords[k * 2],
        cy: screenCoords[k * 2 + 1],
        radius: r,
        fill: style.markerFill,
        stroke: style.strokeColor,
        strokeWidth: 1.25,
        clipToLayer: true,
      });
    }
  }

  if (series.highlightedIndices?.length) {
    const highlights = new Set(series.highlightedIndices);
    for (let k = 0; k < rawIndices.length; k++) {
      if (!highlights.has(rawIndices[k])) continue;
      out.push({
        kind: 'circle', nodeId: series.id, layerId: layer.id, role: 'data',
        cx: screenCoords[k * 2], cy: screenCoords[k * 2 + 1], radius: Math.max(6, style.markerRadius + 3),
        fill: series.highlightColor ?? '#f43f5e', stroke: '#ffffff', strokeWidth: 1.5, clipToLayer: true,
      });
    }
  }
}

function compileLegendNode(
  node: LegendNode,
  layer: GraphLayer,
  styleResolver: StyleResolver,
  isSelected: boolean,
  out: RenderPrimitive[]
): void {
  const style = resolveLegendStyle(node, DEFAULT_THEME);
  const origin = resolveAnchorToPage(node.anchor, layer);
  const font = `${style.fontSize}px ${style.fontFamily}`;

  const items =
    layer.series.length > 0
      ? layer.series
      : [{ id: 'empty', type: 'series' as const, name: 'No Series', xCol: '', yCol: '' }];

  let maxLabelW = 64;
  for (const s of items) {
    const measured = measureSmartText(s.name, font);
    if (measured.width > maxLabelW) maxLabelW = measured.width;
  }

  const swatchW = 24;
  const gap = 8;
  const autoRowH = Math.max(18, style.fontSize + 7);
  const autoW = Math.ceil(style.padding * 2 + swatchW + gap + maxLabelW + 8);
  const autoH = Math.ceil(style.padding * 2 + items.length * autoRowH);

  const boxW = Math.max(96, node.width ?? autoW);
  const boxH = Math.max(36, node.height ?? autoH);
  const rowH = (boxH - style.padding * 2) / Math.max(1, items.length);

  out.push({
    kind: 'rect',
    nodeId: node.id,
    layerId: layer.id,
    role: 'annotation',
    x: origin.x,
    y: origin.y,
    width: boxW,
    height: boxH,
    fill: style.backgroundColor,
    stroke: isSelected
      ? '#2563eb'
      : node.showBorder
        ? style.borderColor
        : 'none',
    strokeWidth: isSelected ? 1.75 : style.borderWidth,
  });

  items.forEach((series, idx) => {
    const sStyle = resolveSeriesStyle(series, idx, styleResolver);
    const cy = origin.y + style.padding + rowH * (idx + 0.5);
    const sx1 = origin.x + style.padding;
    const sx2 = sx1 + swatchW;

    out.push({
      kind: 'line',
      nodeId: node.id,
      layerId: layer.id,
      role: 'annotation',
      x1: sx1,
      y1: cy,
      x2: sx2,
      y2: cy,
      stroke: sStyle.strokeColor,
      strokeWidth: sStyle.strokeWidth,
      lineDash: resolveLineDashArray(sStyle.lineDash),
    });

    if (series.plotType !== 'line') {
      out.push({
        kind: 'circle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'annotation',
        cx: (sx1 + sx2) / 2,
        cy,
        radius: Math.min(4, sStyle.markerRadius),
        fill: sStyle.markerFill,
        stroke: sStyle.strokeColor,
        strokeWidth: 1.2,
      });
    }

    out.push({
      kind: 'text',
      nodeId: node.id,
      layerId: layer.id,
      role: 'annotation',
      x: sx2 + gap,
      y: cy,
      text: series.name,
      font,
      fill: style.textColor,
      align: 'left',
      baseline: 'middle',
    });
  });

  if (isSelected) {
    out.push(
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'anchor',
        x: origin.x,
        y: origin.y,
        size: 8,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-e',
        x: origin.x + boxW,
        y: origin.y + boxH / 2,
        size: 7,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-s',
        x: origin.x + boxW / 2,
        y: origin.y + boxH,
        size: 7,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-se',
        x: origin.x + boxW,
        y: origin.y + boxH,
        size: 8,
      }
    );
  }
}

function compileTableNode(
  node: TableNode,
  layer: GraphLayer,
  isSelected: boolean,
  out: RenderPrimitive[]
): void {
  const style = resolveTableStyle(node, DEFAULT_THEME);
  const origin = resolveAnchorToPage(node.anchor, layer);
  const font = `${style.fontSize}px ${style.fontFamily}`;
  const boldFont = `600 ${style.fontSize}px ${style.fontFamily}`;

  const rows = node.rows.length > 0 ? node.rows : [['No Results']];
  const colCount = Math.max(...rows.map((r) => r.length), 1);

  const naturalColWidths = new Array<number>(colCount).fill(48);
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < colCount; c++) {
      const cell = rows[r][c] ?? '';
      const measured = measureSmartText(cell, r === 0 ? boldFont : font);
      naturalColWidths[c] = Math.max(
        naturalColWidths[c],
        Math.ceil(measured.width + style.paddingX * 2)
      );
    }
  }

  const autoW = naturalColWidths.reduce((acc, w) => acc + w, 0);
  const titleH = node.title ? Math.ceil(style.fontSize + style.paddingY * 2 + 2) : 0;
  const autoRowH = Math.ceil(style.fontSize + style.paddingY * 2);
  const autoH = titleH + rows.length * autoRowH;

  const boxW = Math.max(120, node.width ?? autoW);
  const boxH = Math.max(44, node.height ?? autoH);

  // Proportionally scale column widths to match boxW
  const scaleX = boxW / Math.max(1, autoW);
  const colWidths = naturalColWidths.map((w) => w * scaleX);
  const rowH = Math.max(16, (boxH - titleH) / Math.max(1, rows.length));

  // Outer background & border
  out.push({
    kind: 'rect',
    nodeId: node.id,
    layerId: layer.id,
    role: 'annotation',
    x: origin.x,
    y: origin.y,
    width: boxW,
    height: boxH,
    fill: style.backgroundColor,
    stroke: isSelected
      ? '#2563eb'
      : node.showBorder
        ? style.borderColor
        : 'none',
    strokeWidth: isSelected ? 1.75 : style.borderWidth,
  });

  let curY = origin.y;
  if (node.title && titleH > 0) {
    out.push(
      {
        kind: 'rect',
        nodeId: node.id,
        layerId: layer.id,
        role: 'annotation',
        x: origin.x,
        y: curY,
        width: boxW,
        height: titleH,
        fill: style.headerBackground,
      },
      {
        kind: 'text',
        nodeId: node.id,
        layerId: layer.id,
        role: 'annotation',
        x: origin.x + style.paddingX,
        y: curY + titleH / 2,
        text: node.title,
        font: boldFont,
        fill: style.textColor,
        align: 'left',
        baseline: 'middle',
      }
    );
    curY += titleH;
  }

  for (let r = 0; r < rows.length; r++) {
    if (r === 0) {
      out.push({
        kind: 'rect',
        nodeId: node.id,
        layerId: layer.id,
        role: 'annotation',
        x: origin.x,
        y: curY,
        width: boxW,
        height: rowH,
        fill: style.headerBackground,
      });
    }

    out.push({
      kind: 'line',
      nodeId: node.id,
      layerId: layer.id,
      role: 'annotation',
      x1: origin.x,
      y1: curY,
      x2: origin.x + boxW,
      y2: curY,
      stroke: style.gridColor,
      strokeWidth: 0.75,
    });

    let curX = origin.x;
    for (let c = 0; c < colCount; c++) {
      if (c > 0) {
        out.push({
          kind: 'line',
          nodeId: node.id,
          layerId: layer.id,
          role: 'annotation',
          x1: curX,
          y1: curY,
          x2: curX,
          y2: curY + rowH,
          stroke: style.gridColor,
          strokeWidth: 0.75,
        });
      }

      const cellText = rows[r][c] ?? '';
      if (cellText) {
        out.push({
          kind: 'text',
          nodeId: node.id,
          layerId: layer.id,
          role: 'annotation',
          x: curX + style.paddingX,
          y: curY + rowH / 2,
          text: cellText,
          font: r === 0 ? boldFont : font,
          fill: style.textColor,
          align: 'left',
          baseline: 'middle',
        });
      }
      curX += colWidths[c];
    }

    curY += rowH;
  }

  if (isSelected) {
    out.push(
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'anchor',
        x: origin.x,
        y: origin.y,
        size: 8,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-e',
        x: origin.x + boxW,
        y: origin.y + boxH / 2,
        size: 7,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-s',
        x: origin.x + boxW / 2,
        y: origin.y + boxH,
        size: 7,
      },
      {
        kind: 'handle',
        nodeId: node.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'resize-se',
        x: origin.x + boxW,
        y: origin.y + boxH,
        size: 8,
      }
    );
  }
}

function compileAnnotation(
  ann: AnnotationNode,
  layer: GraphLayer,
  styleResolver: StyleResolver,
  isSelected: boolean,
  out: RenderPrimitive[]
): void {
  if (ann.type === 'legend') {
    compileLegendNode(ann, layer, styleResolver, isSelected, out);
    return;
  }

  if (ann.type === 'table') {
    compileTableNode(ann, layer, isSelected, out);
    return;
  }

  const style = resolveAnnotationStyle(ann, DEFAULT_THEME);
  const dash = resolveLineDashArray(style.lineDash);

  if (ann.type === 'text') {
    const pt = resolveAnchorToPage(ann.anchor, layer);
    out.push({
      kind: 'text',
      nodeId: ann.id,
      layerId: layer.id,
      role: 'annotation',
      x: pt.x,
      y: pt.y,
      text: ann.text,
      font: `${style.fontSize}px ${style.fontFamily}`,
      fill: style.textColor,
      align: 'left',
      baseline: 'middle',
    });

    if (isSelected) {
      out.push({
        kind: 'handle',
        nodeId: ann.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'anchor',
        x: pt.x - 5,
        y: pt.y,
        size: 8,
      });
    }
    return;
  }

  const p1 = resolveAnchorToPage(ann.start, layer);
  const p2 = resolveAnchorToPage(ann.end, layer);

  if (ann.type === 'arrow') {
    out.push({
      kind: 'arrow',
      nodeId: ann.id,
      layerId: layer.id,
      role: 'annotation',
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      stroke: isSelected ? '#2563eb' : style.strokeColor,
      strokeWidth: isSelected ? style.strokeWidth + 0.75 : style.strokeWidth,
      lineDash: dash,
      headSize: style.arrowHeadSize,
    });
  } else {
    out.push({
      kind: 'line',
      nodeId: ann.id,
      layerId: layer.id,
      role: 'annotation',
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      stroke: isSelected ? '#2563eb' : style.strokeColor,
      strokeWidth: isSelected ? style.strokeWidth + 0.75 : style.strokeWidth,
      lineDash: dash,
    });
  }

  if (isSelected) {
    out.push(
      {
        kind: 'handle',
        nodeId: ann.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'start',
        x: p1.x,
        y: p1.y,
        size: 8,
      },
      {
        kind: 'handle',
        nodeId: ann.id,
        layerId: layer.id,
        role: 'handle',
        handleKind: 'end',
        x: p2.x,
        y: p2.y,
        size: 8,
      }
    );
  }
}

function compileTransientPreview(
  preview: TransientPreview,
  page: GraphPage,
  out: RenderPrimitive[]
): void {
  const layer =
    page.layers.find((l) => l.id === preview.layerId) ?? page.layers[0];
  if (!layer) return;

  if (preview.kind === 'arrow' || preview.kind === 'line') {
    const p1 = resolveAnchorToPage(preview.start, layer);
    const p2 = resolveAnchorToPage(preview.end, layer);
    if (preview.kind === 'arrow') {
      out.push({
        kind: 'arrow',
        nodeId: 'preview-arrow',
        layerId: layer.id,
        role: 'preview',
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: '#2563eb',
        strokeWidth: 1.75,
        lineDash: [5, 3],
        headSize: 10,
      });
    } else {
      out.push({
        kind: 'line',
        nodeId: 'preview-line',
        layerId: layer.id,
        role: 'preview',
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: '#2563eb',
        strokeWidth: 1.75,
        lineDash: [5, 3],
      });
    }
    return;
  }

  if (preview.kind === 'crosshair') {
    const { pageX, pageY, dataX, dataY, seriesName } = preview;

    out.push(
      {
        kind: 'line',
        nodeId: 'reader-crosshair-v',
        layerId: layer.id,
        role: 'preview',
        x1: pageX,
        y1: layer.rect.y,
        x2: pageX,
        y2: layer.rect.y + layer.rect.height,
        stroke: '#dc2626',
        strokeWidth: 1,
        lineDash: [4, 3],
        clipToLayer: true,
      },
      {
        kind: 'line',
        nodeId: 'reader-crosshair-h',
        layerId: layer.id,
        role: 'preview',
        x1: layer.rect.x,
        y1: pageY,
        x2: layer.rect.x + layer.rect.width,
        y2: pageY,
        stroke: '#dc2626',
        strokeWidth: 1,
        lineDash: [4, 3],
        clipToLayer: true,
      },
      {
        kind: 'circle',
        nodeId: 'reader-dot',
        layerId: layer.id,
        role: 'preview',
        cx: pageX,
        cy: pageY,
        radius: 4.5,
        fill: '#dc2626',
        stroke: '#ffffff',
        strokeWidth: 1.5,
        clipToLayer: true,
      }
    );

    const line1 = seriesName || 'Curve';
    const line2 = `X = ${formatReadoutNumber(dataX)}`;
    const line3 = `Y = ${formatReadoutNumber(dataY)}`;
    const hudFont = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const hudW = Math.max(
      118,
      Math.max(line1.length, line2.length, line3.length) * 7 + 16
    );
    const hudH = 48;

    let hudX = pageX + 12;
    let hudY = pageY - hudH - 10;
    if (hudX + hudW > layer.rect.x + layer.rect.width - 4) {
      hudX = pageX - hudW - 12;
    }
    if (hudY < layer.rect.y + 4) {
      hudY = pageY + 12;
    }

    out.push(
      {
        kind: 'rect',
        nodeId: 'reader-hud-bg',
        layerId: layer.id,
        role: 'preview',
        x: hudX,
        y: hudY,
        width: hudW,
        height: hudH,
        fill: 'rgba(15, 23, 42, 0.92)',
        stroke: '#3b82f6',
        strokeWidth: 1.25,
      },
      {
        kind: 'text',
        nodeId: 'reader-hud-series',
        layerId: layer.id,
        role: 'preview',
        x: hudX + 8,
        y: hudY + 11,
        text: line1,
        font: '600 10.5px Inter, system-ui, sans-serif',
        fill: '#93c5fd',
        align: 'left',
        baseline: 'middle',
      },
      {
        kind: 'text',
        nodeId: 'reader-hud-x',
        layerId: layer.id,
        role: 'preview',
        x: hudX + 8,
        y: hudY + 25,
        text: line2,
        font: hudFont,
        fill: '#f8fafc',
        align: 'left',
        baseline: 'middle',
      },
      {
        kind: 'text',
        nodeId: 'reader-hud-y',
        layerId: layer.id,
        role: 'preview',
        x: hudX + 8,
        y: hudY + 39,
        text: line3,
        font: hudFont,
        fill: '#f8fafc',
        align: 'left',
        baseline: 'middle',
      }
    );
  }
}

export function compileScene(
  page: GraphPage,
  dataStore: DataStore,
  styleResolver: StyleResolver,
  selectedNodeId: string | null = null,
  preview: TransientPreview | null = null,
  activeRange: { layerId: string; x1: number; x2: number } | null = null
): DisplayList {
  const activeLayerId = page.activeLayerId ?? page.layers[0]?.id ?? '';
  const theme = DEFAULT_THEME;
  const primitives: RenderPrimitive[] = [];
  const layerRects: Record<string, LayerRect> = {};

  // 1. Page Background
  primitives.push({
    kind: 'rect',
    nodeId: page.id,
    role: 'background',
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
    fill: theme.pageBackground,
  });

  for (const layer of page.layers) {
    layerRects[layer.id] = { ...layer.rect };
    const lStyle = styleResolver.resolveLayerStyle(layer.id);
    const isActiveLayer = activeLayerId === layer.id;

    // 2. Layer Plot Area Fill
    primitives.push({
      kind: 'rect',
      nodeId: layer.id,
      layerId: layer.id,
      role: 'background',
      x: layer.rect.x,
      y: layer.rect.y,
      width: layer.rect.width,
      height: layer.rect.height,
      fill: lStyle.backgroundColor,
    });

    // 3. Gridlines
    const xTicks = generateTicks(layer.xAxis.min, layer.xAxis.max, 6, layer.xAxis.majorStep);
    const yTicks = generateTicks(layer.yAxis.min, layer.yAxis.max, 6, layer.yAxis.majorStep);

    if (lStyle.showGrid) {
      for (const tx of xTicks) {
        const px =
          layer.rect.x + forwardScale(tx, layer.xAxis) * layer.rect.width;
        if (px <= layer.rect.x || px >= layer.rect.x + layer.rect.width) continue;
        primitives.push({
          kind: 'line',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'grid',
          x1: px,
          y1: layer.rect.y,
          x2: px,
          y2: layer.rect.y + layer.rect.height,
          stroke: lStyle.gridColor,
          strokeWidth: 0.75,
          lineDash: [3, 3],
        });
      }

      for (const ty of yTicks) {
        const py =
          layer.rect.y +
          (1 - forwardScale(ty, layer.yAxis)) * layer.rect.height;
        if (py <= layer.rect.y || py >= layer.rect.y + layer.rect.height) continue;
        primitives.push({
          kind: 'line',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'grid',
          x1: layer.rect.x,
          y1: py,
          x2: layer.rect.x + layer.rect.width,
          y2: py,
          stroke: lStyle.gridColor,
          strokeWidth: 0.75,
          lineDash: [3, 3],
        });
      }
    }

    // 4. Active Range Selector Overlay ([x1, x2])
    if (activeRange && activeRange.layerId === layer.id) {
      const rx1 =
        layer.rect.x +
        forwardScale(activeRange.x1, layer.xAxis) * layer.rect.width;
      const rx2 =
        layer.rect.x +
        forwardScale(activeRange.x2, layer.xAxis) * layer.rect.width;
      const leftX = Math.max(layer.rect.x, Math.min(rx1, rx2));
      const rightX = Math.min(
        layer.rect.x + layer.rect.width,
        Math.max(rx1, rx2)
      );

      if (rightX > leftX) {
        primitives.push(
          {
            kind: 'rect',
            nodeId: 'range-selector-box',
            layerId: layer.id,
            role: 'preview',
            x: leftX,
            y: layer.rect.y,
            width: rightX - leftX,
            height: layer.rect.height,
            fill: 'rgba(37, 99, 235, 0.08)',
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: 'range-selector-start',
            layerId: layer.id,
            role: 'preview',
            x1: leftX,
            y1: layer.rect.y,
            x2: leftX,
            y2: layer.rect.y + layer.rect.height,
            stroke: '#2563eb',
            strokeWidth: 1.5,
            lineDash: [5, 3],
            clipToLayer: true,
          },
          {
            kind: 'line',
            nodeId: 'range-selector-end',
            layerId: layer.id,
            role: 'preview',
            x1: rightX,
            y1: layer.rect.y,
            x2: rightX,
            y2: layer.rect.y + layer.rect.height,
            stroke: '#2563eb',
            strokeWidth: 1.5,
            lineDash: [5, 3],
            clipToLayer: true,
          }
        );
      }
    }

    // 5. Data Series (all clipped to layer.rect)
    layer.series.forEach((s, idx) => {
      compileSeries(
        s,
        idx,
        layer,
        dataStore,
        styleResolver,
        selectedNodeId === s.id,
        primitives
      );
    });

    // 6. Layer Frame Border
    primitives.push({
      kind: 'rect',
      nodeId: layer.id,
      layerId: layer.id,
      role: 'axis',
      x: layer.rect.x,
      y: layer.rect.y,
      width: layer.rect.width,
      height: layer.rect.height,
      stroke: isActiveLayer ? '#1e40af' : lStyle.borderColor,
      strokeWidth: lStyle.borderWidth,
    });

    // 7. X Axis Ticks & Labels
    const xPos = layer.xAxis.position ?? 'bottom';
    const xBaseY = xPos === 'top' ? layer.rect.y : layer.rect.y + layer.rect.height;
    const xTickDir = xPos === 'top' ? -1 : 1;
    const axisFont = `${lStyle.axisFontSize}px ${lStyle.fontFamily}`;
    const titleFont = `600 ${lStyle.axisFontSize + 2}px ${lStyle.fontFamily}`;

    for (const tx of xTicks) {
      const px = layer.rect.x + forwardScale(tx, layer.xAxis) * layer.rect.width;
      if (px < layer.rect.x - 1 || px > layer.rect.x + layer.rect.width + 1) {
        continue;
      }
      primitives.push(
        {
          kind: 'line',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'axis',
          x1: px,
          y1: xBaseY,
          x2: px,
          y2: xBaseY + xTickDir * lStyle.tickLength,
          stroke: lStyle.borderColor,
          strokeWidth: 1,
        },
        {
          kind: 'text',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'axis',
          x: px,
          y: xBaseY + xTickDir * (lStyle.tickLength + 4),
          text: formatTickValue(tx),
          font: axisFont,
          fill: '#111827',
          align: 'center',
          baseline: xPos === 'top' ? 'bottom' : 'top',
        }
      );
    }

    if (layer.xAxis.label) {
      primitives.push({
        kind: 'text',
        nodeId: layer.id,
        layerId: layer.id,
        role: 'axis',
        x: layer.rect.x + layer.rect.width / 2,
        y:
          xPos === 'top'
            ? layer.rect.y - 28
            : layer.rect.y + layer.rect.height + 36,
        text: layer.xAxis.label,
        font: titleFont,
        fill: '#111827',
        align: 'center',
        baseline: 'middle',
      });
    }

    // 8. Y Axis Ticks & Labels
    const yPos = layer.yAxis.position ?? 'left';
    const yBaseX =
      yPos === 'right' ? layer.rect.x + layer.rect.width : layer.rect.x;
    const yTickDir = yPos === 'right' ? 1 : -1;

    for (const ty of yTicks) {
      const py =
        layer.rect.y +
        (1 - forwardScale(ty, layer.yAxis)) * layer.rect.height;
      if (py < layer.rect.y - 1 || py > layer.rect.y + layer.rect.height + 1) {
        continue;
      }
      primitives.push(
        {
          kind: 'line',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'axis',
          x1: yBaseX,
          y1: py,
          x2: yBaseX + yTickDir * lStyle.tickLength,
          y2: py,
          stroke: lStyle.borderColor,
          strokeWidth: 1,
        },
        {
          kind: 'text',
          nodeId: layer.id,
          layerId: layer.id,
          role: 'axis',
          x: yBaseX + yTickDir * (lStyle.tickLength + 5),
          y: py,
          text: formatTickValue(ty),
          font: axisFont,
          fill: '#111827',
          align: yPos === 'right' ? 'left' : 'right',
          baseline: 'middle',
        }
      );
    }

    if (layer.yAxis.label) {
      primitives.push({
        kind: 'text',
        nodeId: layer.id,
        layerId: layer.id,
        role: 'axis',
        x:
          yPos === 'right'
            ? layer.rect.x + layer.rect.width + 52
            : Math.max(18, layer.rect.x - 54),
        y: layer.rect.y + layer.rect.height / 2,
        text: layer.yAxis.label,
        font: titleFont,
        fill: '#111827',
        align: 'center',
        baseline: 'middle',
        rotationRad: yPos === 'right' ? Math.PI / 2 : -Math.PI / 2,
      });
    }

    // 9. Annotations, Legends & Result Tables
    for (const ann of layer.annotations) {
      compileAnnotation(
        ann,
        layer,
        styleResolver,
        selectedNodeId === ann.id,
        primitives
      );
    }
  }

  // 10. Transient Interactive Overlays (Data Reader HUD, Arrow/Line drag preview)
  if (preview) {
    compileTransientPreview(preview, page, primitives);
  }

  return {
    pageWidth: page.width,
    pageHeight: page.height,
    layerRects,
    primitives,
  };
}
