import { GraphLayer, SeriesNode, TableNode } from '../../core/coordinates';
import {
  makeColumnDataKey,
  parseColumnDataKey,
  ProjectStore,
} from '../../core/ProjectStore';
import { AnalysisColumnSpec, AnalysisSheetSpec } from '../../core/types';
import { DataStore } from '../data/DataStore';
import {
  LinearRegressionOptions,
  RegressionParameter,
  runLinearRegression,
} from './LinearRegression';
import {
  NonlinearFitOptions,
  runNonlinearFit,
} from './NonlinearFit';
import {
  differentiateSignal,
  integrateSignal,
  smoothSavitzkyGolay,
} from './SignalCalculus';

export type AnalysisRequest =
  | {
      kind: 'linear';
      seriesId?: string;
      options: LinearRegressionOptions;
      showConfidenceBand: boolean;
      plotFitCurve: boolean;
      showSummaryTable: boolean;
      activateReportSheet: boolean;
    }
  | {
      kind: 'nonlinear';
      seriesId?: string;
      options: NonlinearFitOptions;
      showConfidenceBand: boolean;
      plotFitCurve: boolean;
      showSummaryTable: boolean;
      activateReportSheet: boolean;
    }
  | {
      kind: 'integrate';
      seriesId?: string;
      plotCumulative: boolean;
      showSummaryTable: boolean;
      activateReportSheet: boolean;
    }
  | {
      kind: 'smooth-sg';
      seriesId?: string;
      windowPoints: number;
      polyOrder: number;
      plotOutput: boolean;
      activateReportSheet: boolean;
    }
  | {
      kind: 'derivative';
      seriesId?: string;
      order: 1 | 2;
      plotOutput: boolean;
      activateReportSheet: boolean;
    };

interface ResolvedTargetData {
  bookId: string;
  sheetId: string;
  seriesName: string;
  graphId?: string;
  layer?: GraphLayer;
  x: Float64Array;
  y: Float64Array;
  yErr?: Float64Array;
  domainBounds?: [number, number];
}

function fmtNum(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e5 || abs < 1e-3) return val.toExponential(4);
  return Number(val.toPrecision(5)).toString();
}

function sliceToRange(
  x: Float64Array,
  y: Float64Array,
  yErr: Float64Array | undefined,
  range?: [number, number]
): { x: Float64Array; y: Float64Array; yErr?: Float64Array } {
  if (!range) return { x, y, yErr };
  const lo = Math.min(range[0], range[1]);
  const hi = Math.max(range[0], range[1]);

  const xs: number[] = [];
  const ys: number[] = [];
  const errs: number[] = [];
  const count = Math.min(x.length, y.length);

  for (let i = 0; i < count; i++) {
    const xv = x[i];
    if (Number.isFinite(xv) && xv >= lo && xv <= hi) {
      xs.push(xv);
      ys.push(y[i]);
      if (yErr) errs.push(yErr[i]);
    }
  }

  return {
    x: Float64Array.from(xs),
    y: Float64Array.from(ys),
    yErr: yErr ? Float64Array.from(errs) : undefined,
  };
}

function resolveTargetData(
  store: ProjectStore,
  dataStore: DataStore,
  seriesId?: string
): ResolvedTargetData {
  const graph = store.getActiveGraph();
  const layer = store.getActiveLayer();

  // Case 1: Active Graph tab -> resolve target SeriesNode
  if (graph && layer) {
    const targetSeries =
      (seriesId ? layer.series.find((s) => s.id === seriesId) : undefined) ??
      layer.series.find((s) => !s.id.startsWith('fit-')) ??
      layer.series[0];

    if (!targetSeries) {
      throw new Error('No data series found on the active graph layer.');
    }

    const rawX = dataStore.getColumn(targetSeries.xCol);
    const rawY = dataStore.getColumn(targetSeries.yCol);
    if (!rawX || !rawY) {
      throw new Error('Target series data columns could not be resolved.');
    }

    const rawYErr = targetSeries.yErrCol
      ? dataStore.getColumn(targetSeries.yErrCol)
      : undefined;

    const parsedKey = parseColumnDataKey(targetSeries.yCol);
    const bookId =
      targetSeries.workbookId ??
      parsedKey?.bookId ??
      store.getWorkbooks()[0]?.id;
    const sheetId =
      targetSeries.sheetId ??
      parsedKey?.sheetId ??
      store.getWorkbooks()[0]?.sheets[0]?.id;

    if (!bookId || !sheetId) {
      throw new Error('Could not locate parent workbook for target series.');
    }

    const activeRange = store.getRangeSelection(graph.id, layer.id);
    const domainBounds: [number, number] | undefined = activeRange
      ? [Math.min(activeRange.x1, activeRange.x2), Math.max(activeRange.x1, activeRange.x2)]
      : undefined;

    const sliced = sliceToRange(rawX, rawY, rawYErr, domainBounds);
    return {
      bookId,
      sheetId,
      seriesName: targetSeries.name,
      graphId: graph.id,
      layer,
      x: sliced.x,
      y: sliced.y,
      yErr: sliced.yErr,
      domainBounds,
    };
  }

  // Case 2: Active Workbook tab -> resolve selected X, Y, and optional YErr columns
  const activeSheet = store.getActiveSheet();
  if (!activeSheet) {
    throw new Error('Open a workbook or graph before running analysis.');
  }

  const { book, sheet } = activeSheet;
  const selectedIds = store.getSelectedColumnIds();
  const selectedCols = sheet.columns.filter((c) => selectedIds.includes(c.id));
  const pool = selectedCols.length >= 2 ? selectedCols : sheet.columns;

  const xCol = pool.find((c) => c.role === 'X') ?? pool[0];
  const yCol =
    pool.find((c) => c.role === 'Y' && c.id !== xCol?.id) ??
    pool.find((c) => c.id !== xCol?.id);
  const yErrCol = pool.find((c) => c.role === 'YErr');

  if (!xCol || !yCol) {
    throw new Error('Select at least one X column and one Y column.');
  }

  const rawX = dataStore.getColumn(makeColumnDataKey(book.id, sheet.id, xCol.id));
  const rawY = dataStore.getColumn(makeColumnDataKey(book.id, sheet.id, yCol.id));
  const rawYErr = yErrCol
    ? dataStore.getColumn(makeColumnDataKey(book.id, sheet.id, yErrCol.id))
    : undefined;

  if (!rawX || !rawY) {
    throw new Error('Selected worksheet columns contain no data.');
  }

  return {
    bookId: book.id,
    sheetId: sheet.id,
    seriesName: yCol.longName || yCol.shortName,
    x: rawX,
    y: rawY,
    yErr: rawYErr,
  };
}

function buildRegressionReportSheet(options: {
  sheetName: string;
  modelName: string;
  equationLabel: string;
  sourceName: string;
  parameters: RegressionParameter[];
  stats: { label: string; value: number }[];
}): AnalysisSheetSpec {
  const { sheetName, modelName, equationLabel, sourceName, parameters, stats } =
    options;

  const rowCount = Math.max(parameters.length + 1, stats.length + 1);
  const paramNameCells: Record<number, string> = {};
  const paramSymbolCells: Record<number, string> = {};
  const paramValData = new Float64Array(rowCount).fill(NaN);
  const paramErrData = new Float64Array(rowCount).fill(NaN);
  const statLabelCells: Record<number, string> = {};
  const statValData = new Float64Array(rowCount).fill(NaN);

  parameters.forEach((p, idx) => {
    paramNameCells[idx] = p.fixed ? `${p.name} [Fixed]` : p.name;
    paramSymbolCells[idx] = p.symbol;
    paramValData[idx] = p.value;
    paramErrData[idx] = p.stdError;
  });

  stats.forEach((st, idx) => {
    statLabelCells[idx] = st.label;
    statValData[idx] = st.value;
  });

  const columns: AnalysisColumnSpec[] = [
    {
      shortName: 'A',
      role: 'None',
      longName: 'Parameter',
      units: '',
      comments: `${modelName} (${sourceName})`,
      textCells: paramNameCells,
    },
    {
      shortName: 'B',
      role: 'None',
      longName: 'Symbol',
      units: '',
      comments: equationLabel,
      textCells: paramSymbolCells,
    },
    {
      shortName: 'C',
      role: 'Y',
      longName: 'Value',
      units: '',
      comments: 'Best-fit estimate',
      numericData: paramValData,
    },
    {
      shortName: 'D',
      role: 'YErr',
      longName: 'Std. Error',
      units: '',
      comments: '±1σ uncertainty',
      numericData: paramErrData,
    },
    {
      shortName: 'E',
      role: 'None',
      longName: 'Statistic',
      units: '',
      comments: 'Goodness of fit',
      textCells: statLabelCells,
    },
    {
      shortName: 'F',
      role: 'None',
      longName: 'Stat Value',
      units: '',
      comments: '',
      numericData: statValData,
    },
  ];

  return {
    sheetName,
    rowCount,
    columns,
  };
}

function attachFittedSeriesFromCurveSheet(options: {
  store: ProjectStore;
  bookId: string;
  curveSheetName: string;
  graphId?: string;
  layerId?: string;
  seriesId: string;
  seriesName: string;
  strokeColor: string;
  includeCiBand: boolean;
}): void {
  const {
    store,
    bookId,
    curveSheetName,
    graphId,
    layerId,
    seriesId,
    seriesName,
    strokeColor,
    includeCiBand,
  } = options;

  if (!graphId || !layerId) return;

  const book = store.getWorkbooks().find((b) => b.id === bookId);
  const curveSheet = book?.sheets.find((s) => s.name === curveSheetName);
  if (!book || !curveSheet || curveSheet.columns.length < 2) return;

  const xColKey = makeColumnDataKey(
    book.id,
    curveSheet.id,
    curveSheet.columns[0].id
  );
  const yColKey = makeColumnDataKey(
    book.id,
    curveSheet.id,
    curveSheet.columns[1].id
  );
  const ciLowerKey =
    includeCiBand && curveSheet.columns[2]
      ? makeColumnDataKey(book.id, curveSheet.id, curveSheet.columns[2].id)
      : undefined;
  const ciUpperKey =
    includeCiBand && curveSheet.columns[3]
      ? makeColumnDataKey(book.id, curveSheet.id, curveSheet.columns[3].id)
      : undefined;

  const fittedSeries: SeriesNode = {
    id: seriesId,
    type: 'series',
    name: seriesName,
    workbookId: book.id,
    sheetId: curveSheet.id,
    xCol: xColKey,
    yCol: yColKey,
    ciLowerCol: ciLowerKey,
    ciUpperCol: ciUpperKey,
    plotType: 'line',
    styleOverrides: {
      strokeColor,
      strokeWidth: 2.25,
      showMarkers: false,
      ciBandOpacity: 0.18,
    },
  };

  store.updateLive((graph) => {
    const layer = graph.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const existingIdx = layer.series.findIndex((s) => s.id === seriesId);
    if (existingIdx >= 0) {
      layer.series[existingIdx] = fittedSeries;
    } else {
      layer.series.push(fittedSeries);
    }
  });
}

export function executeAnalysisRequest(
  store: ProjectStore,
  dataStore: DataStore,
  request: AnalysisRequest
): void {
  const target = resolveTargetData(store, dataStore, request.seriesId);

  if (request.kind === 'linear') {
    const res = runLinearRegression(target.x, target.y, target.yErr, {
      ...request.options,
      evalDomain: target.domainBounds,
    });

    const modelTitle =
      res.degree === 1 ? 'Linear Fit' : `Polynomial Fit (Deg ${res.degree})`;

    const reportSheet = buildRegressionReportSheet({
      sheetName: 'FitLinear1',
      modelName: modelTitle,
      equationLabel: res.equationLabel,
      sourceName: target.seriesName,
      parameters: res.parameters,
      stats: [
        { label: 'Points (N)', value: res.nPoints },
        { label: 'Degrees of Freedom', value: res.dof },
        { label: 'R-Square (COD)', value: res.rSquared },
        { label: 'Adj. R-Square', value: res.adjRSquared },
        { label: 'Reduced Chi-Sqr', value: res.reducedChiSqr },
        { label: 'Residual SD', value: res.residualStdDev },
      ],
    });

    const curveSheet: AnalysisSheetSpec = {
      sheetName: 'FitLinearCurve1',
      rowCount: res.curveX.length,
      columns: [
        {
          shortName: 'A',
          role: 'X',
          longName: 'X Fit',
          units: '',
          comments: modelTitle,
          numericData: res.curveX,
        },
        {
          shortName: 'B',
          role: 'Y',
          longName: `${target.seriesName} (${modelTitle})`,
          units: '',
          comments: res.equationLabel,
          numericData: res.curveY,
        },
        {
          shortName: 'C',
          role: 'None',
          longName: '95% LCL',
          units: '',
          comments: 'Lower 95% confidence limit',
          numericData: res.ciLower,
        },
        {
          shortName: 'D',
          role: 'None',
          longName: '95% UCL',
          units: '',
          comments: 'Upper 95% confidence limit',
          numericData: res.ciUpper,
        },
      ],
    };

    const tableRows: string[][] = [
      ['Model', modelTitle],
      ['Equation', res.equationLabel],
      ...res.parameters.map((p) => [
        p.symbol,
        p.fixed ? `${fmtNum(p.value)} (fixed)` : `${fmtNum(p.value)} ± ${fmtNum(p.stdError)}`,
      ]),
      ['Adj. R²', fmtNum(res.adjRSquared)],
      ['Red. Chi²', fmtNum(res.reducedChiSqr)],
    ];

    const summaryTable: TableNode | undefined =
      request.showSummaryTable && target.layer
        ? {
            id: 'fit-table-linear-1',
            type: 'table',
            anchor: { space: 'layer', x: 0.04, y: 0.95 },
            title: `${modelTitle}: ${target.seriesName}`,
            rows: tableRows,
            showBorder: true,
          }
        : undefined;

    store.dispatch({
      type: 'UPSERT_ANALYSIS_OUTPUT',
      payload: {
        bookId: target.bookId,
        reportSheet,
        curveSheet,
        graphId: target.graphId,
        layerId: target.layer?.id,
        summaryTable,
        activateReportSheet: request.activateReportSheet,
      },
    });

    if (request.plotFitCurve) {
      attachFittedSeriesFromCurveSheet({
        store,
        bookId: target.bookId,
        curveSheetName: curveSheet.sheetName,
        graphId: target.graphId,
        layerId: target.layer?.id,
        seriesId: 'fit-series-linear-1',
        seriesName: `${modelTitle} (${target.seriesName})`,
        strokeColor: '#dc2626',
        includeCiBand: request.showConfidenceBand,
      });
    }
    return;
  }

  if (request.kind === 'nonlinear') {
    const res = runNonlinearFit(target.x, target.y, target.yErr, {
      ...request.options,
      evalDomain: target.domainBounds,
    });

    const reportSheet = buildRegressionReportSheet({
      sheetName: 'FitNL1',
      modelName: res.modelName,
      equationLabel: res.equationLabel,
      sourceName: target.seriesName,
      parameters: res.parameters,
      stats: [
        { label: 'Converged (1=Yes)', value: res.converged ? 1 : 0 },
        { label: 'Iterations', value: res.iterations },
        { label: 'Points (N)', value: res.nPoints },
        { label: 'Degrees of Freedom', value: res.dof },
        { label: 'R-Square (COD)', value: res.rSquared },
        { label: 'Adj. R-Square', value: res.adjRSquared },
        { label: 'Reduced Chi-Sqr', value: res.reducedChiSqr },
      ],
    });

    const curveSheet: AnalysisSheetSpec = {
      sheetName: 'FitNLCurve1',
      rowCount: res.curveX.length,
      columns: [
        {
          shortName: 'A',
          role: 'X',
          longName: 'X Fit',
          units: '',
          comments: res.modelName,
          numericData: res.curveX,
        },
        {
          shortName: 'B',
          role: 'Y',
          longName: `${target.seriesName} (${res.modelName})`,
          units: '',
          comments: res.equationLabel,
          numericData: res.curveY,
        },
        {
          shortName: 'C',
          role: 'None',
          longName: '95% LCL',
          units: '',
          comments: 'Lower 95% confidence limit',
          numericData: res.ciLower,
        },
        {
          shortName: 'D',
          role: 'None',
          longName: '95% UCL',
          units: '',
          comments: 'Upper 95% confidence limit',
          numericData: res.ciUpper,
        },
      ],
    };

    const tableRows: string[][] = [
      ['Model', res.modelName],
      ...res.parameters.map((p) => [
        p.symbol,
        p.fixed ? `${fmtNum(p.value)} (fixed)` : `${fmtNum(p.value)} ± ${fmtNum(p.stdError)}`,
      ]),
      ['Adj. R²', fmtNum(res.adjRSquared)],
      ['Red. Chi²', fmtNum(res.reducedChiSqr)],
    ];

    const summaryTable: TableNode | undefined =
      request.showSummaryTable && target.layer
        ? {
            id: 'fit-table-nl-1',
            type: 'table',
            anchor: { space: 'layer', x: 0.04, y: 0.95 },
            title: `${res.modelName}: ${target.seriesName}`,
            rows: tableRows,
            showBorder: true,
          }
        : undefined;

    store.dispatch({
      type: 'UPSERT_ANALYSIS_OUTPUT',
      payload: {
        bookId: target.bookId,
        reportSheet,
        curveSheet,
        graphId: target.graphId,
        layerId: target.layer?.id,
        summaryTable,
        activateReportSheet: request.activateReportSheet,
      },
    });

    if (request.plotFitCurve) {
      attachFittedSeriesFromCurveSheet({
        store,
        bookId: target.bookId,
        curveSheetName: curveSheet.sheetName,
        graphId: target.graphId,
        layerId: target.layer?.id,
        seriesId: 'fit-series-nl-1',
        seriesName: `${res.modelName} (${target.seriesName})`,
        strokeColor: '#7c3aed',
        includeCiBand: request.showConfidenceBand,
      });
    }
    return;
  }

  if (request.kind === 'integrate') {
    const res = integrateSignal(target.x, target.y);

    const metricLabels: Record<number, string> = {
      0: 'X Start',
      1: 'X End',
      2: 'Raw Area (Trapezoid)',
      3: 'Baseline Area',
      4: 'Net Peak Area',
      5: 'Peak Center (X)',
      6: 'Peak Height (Net)',
      7: 'FWHM',
    };
    const metricVals = Float64Array.from([
      res.xStart,
      res.xEnd,
      res.rawArea,
      res.baselineArea,
      res.netPeakArea,
      res.peakX,
      res.peakHeight,
      res.fwhm,
    ]);

    const reportSheet: AnalysisSheetSpec = {
      sheetName: 'Integrate1',
      rowCount: metricVals.length,
      columns: [
        {
          shortName: 'A',
          role: 'None',
          longName: 'Metric',
          units: '',
          comments: `Peak Integration (${target.seriesName})`,
          textCells: metricLabels,
        },
        {
          shortName: 'B',
          role: 'None',
          longName: 'Value',
          units: '',
          comments: '',
          numericData: metricVals,
        },
      ],
    };

    const curveSheet: AnalysisSheetSpec = {
      sheetName: 'IntegralCurve1',
      rowCount: res.xSorted.length,
      columns: [
        {
          shortName: 'A',
          role: 'X',
          longName: 'X',
          units: '',
          comments: '',
          numericData: res.xSorted,
        },
        {
          shortName: 'B',
          role: 'Y',
          longName: `Cumulative Integral (${target.seriesName})`,
          units: '',
          comments: '',
          numericData: res.cumulativeArea,
        },
        {
          shortName: 'C',
          role: 'None',
          longName: 'Linear Baseline',
          units: '',
          comments: '',
          numericData: res.baselineY,
        },
      ],
    };

    const summaryTable: TableNode | undefined =
      request.showSummaryTable && target.layer
        ? {
            id: 'calculus-table-int-1',
            type: 'table',
            anchor: { space: 'layer', x: 0.04, y: 0.95 },
            title: `Integration: ${target.seriesName}`,
            rows: [
              ['Domain', `[${fmtNum(res.xStart)}, ${fmtNum(res.xEnd)}]`],
              ['Raw Area', fmtNum(res.rawArea)],
              ['Net Area', fmtNum(res.netPeakArea)],
              ['Peak X', fmtNum(res.peakX)],
              ['FWHM', fmtNum(res.fwhm)],
            ],
            showBorder: true,
          }
        : undefined;

    store.dispatch({
      type: 'UPSERT_ANALYSIS_OUTPUT',
      payload: {
        bookId: target.bookId,
        reportSheet,
        curveSheet,
        graphId: target.graphId,
        layerId: target.layer?.id,
        summaryTable,
        activateReportSheet: request.activateReportSheet,
      },
    });

    if (request.plotCumulative) {
      attachFittedSeriesFromCurveSheet({
        store,
        bookId: target.bookId,
        curveSheetName: curveSheet.sheetName,
        graphId: target.graphId,
        layerId: target.layer?.id,
        seriesId: 'calculus-series-int-1',
        seriesName: `∫ ${target.seriesName} dx`,
        strokeColor: '#059669',
        includeCiBand: false,
      });
    }
    return;
  }

  if (request.kind === 'smooth-sg' || request.kind === 'derivative') {
    const res =
      request.kind === 'smooth-sg'
        ? smoothSavitzkyGolay(
            target.x,
            target.y,
            request.windowPoints,
            request.polyOrder
          )
        : differentiateSignal(target.x, target.y, request.order);

    const sheetName =
      request.kind === 'smooth-sg'
        ? 'Smooth1'
        : request.order === 1
        ? 'Deriv1'
        : 'Deriv2';

    const curveSheet: AnalysisSheetSpec = {
      sheetName,
      rowCount: res.x.length,
      columns: [
        {
          shortName: 'A',
          role: 'X',
          longName: 'X',
          units: '',
          comments: '',
          numericData: res.x,
        },
        {
          shortName: 'B',
          role: 'Y',
          longName: `${target.seriesName} — ${res.label}`,
          units: '',
          comments: res.label,
          numericData: res.yOutput,
        },
      ],
    };

    store.dispatch({
      type: 'UPSERT_ANALYSIS_OUTPUT',
      payload: {
        bookId: target.bookId,
        curveSheet,
        graphId: target.graphId,
        layerId: target.layer?.id,
        activateReportSheet: request.activateReportSheet,
      },
    });

    if (request.plotOutput) {
      attachFittedSeriesFromCurveSheet({
        store,
        bookId: target.bookId,
        curveSheetName: curveSheet.sheetName,
        graphId: target.graphId,
        layerId: target.layer?.id,
        seriesId: `calculus-series-${sheetName.toLowerCase()}`,
        seriesName: `${target.seriesName} (${res.label})`,
        strokeColor: request.kind === 'smooth-sg' ? '#0284c7' : '#d97706',
        includeCiBand: false,
      });
    }
  }
}
