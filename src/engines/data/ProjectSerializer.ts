import { GraphPage } from '../../core/coordinates';
import { makeColumnDataKey, ProjectStore } from '../../core/ProjectStore';
import { ProjectSnapshot, WorkbookDoc } from '../../core/types';
import { DataStore } from './DataStore';

export function serializeProjectToJson(store: ProjectStore): string {
  const snapshot = store.getProjectSnapshot();
  return JSON.stringify(snapshot, null, 2);
}

export function deserializeProjectFromJson(rawJson: string): ProjectSnapshot {
  const parsed = JSON.parse(rawJson) as Partial<ProjectSnapshot>;
  if (
    !parsed ||
    !Array.isArray(parsed.tabs) ||
    !Array.isArray(parsed.workbooks) ||
    !Array.isArray(parsed.graphs) ||
    typeof parsed.columns !== 'object' ||
    parsed.columns === null
  ) {
    throw new Error('Invalid WebPlot project file (.wp.json).');
  }

  const normalizedBooks: WorkbookDoc[] = parsed.workbooks.map((book) => ({
    ...book,
    activeSheetId: book.activeSheetId || book.sheets[0]?.id || '',
  }));

  return {
    version: parsed.version ?? 4,
    tabs: parsed.tabs,
    activeTabId: parsed.activeTabId ?? parsed.tabs[0]?.id ?? '',
    workbooks: normalizedBooks,
    graphs: parsed.graphs,
    columns: parsed.columns,
  };
}

export function createInitialDemoProject(dataStore: DataStore): ProjectStore {
  const store = new ProjectStore(dataStore);

  const bookId = 'book-1';
  const sheetId = 'sheet-1';
  const colAId = 'col-a';
  const colBId = 'col-b';
  const colCId = 'col-c';
  const rowCount = 45;

  const xData = new Float64Array(rowCount);
  const yData = new Float64Array(rowCount);
  const errData = new Float64Array(rowCount);

  for (let i = 0; i < rowCount; i++) {
    const t = i * 0.25;
    xData[i] = t;
    yData[i] = Number(
      (2.4 * Math.exp(-0.22 * t) * Math.cos(1.6 * t) + 0.35).toFixed(5)
    );
    errData[i] = Number((0.08 + 0.04 * Math.abs(Math.sin(t))).toFixed(5));
  }

  dataStore.setColumn(makeColumnDataKey(bookId, sheetId, colAId), xData);
  dataStore.setColumn(makeColumnDataKey(bookId, sheetId, colBId), yData);
  dataStore.setColumn(makeColumnDataKey(bookId, sheetId, colCId), errData);

  const demoGraph: GraphPage = {
    id: 'graph-1',
    name: 'Graph1',
    width: 900,
    height: 580,
    activeLayerId: 'layer-1',
    layers: [
      {
        id: 'layer-1',
        name: 'Layer 1',
        rect: { x: 110, y: 55, width: 690, height: 430 },
        xAxis: {
          min: 0,
          max: 11.5,
          scale: 'linear',
          label: 'Time (s)',
          position: 'bottom',
          tickDirection: 'in',
          minorTicks: 4,
        },
        yAxis: {
          min: -1.6,
          max: 3.1,
          scale: 'linear',
          label: 'Amplitude (V)',
          position: 'left',
          tickDirection: 'in',
          minorTicks: 4,
        },
        series: [
          {
            id: 'series-1',
            type: 'series',
            name: 'Damped Oscillation',
            xCol: makeColumnDataKey(bookId, sheetId, colAId),
            yCol: makeColumnDataKey(bookId, sheetId, colBId),
            yErrCol: makeColumnDataKey(bookId, sheetId, colCId),
            plotType: 'line-symbol',
          },
        ],
        annotations: [
          {
            id: 'legend-1',
            type: 'legend',
            anchor: { space: 'layer', x: 0.64, y: 0.94 },
            showBorder: true,
          },
        ],
      },
    ],
  };

  store.loadProjectSnapshot({
    version: 4,
    tabs: [
      { id: bookId, kind: 'book', title: 'Book1' },
      { id: demoGraph.id, kind: 'graph', title: 'Graph1' },
    ],
    activeTabId: bookId,
    workbooks: [
      {
        id: bookId,
        name: 'Book1',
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
                longName: 'Time',
                units: 's',
                comments: 'Sampling step 0.25s',
              },
              {
                id: colBId,
                shortName: 'B',
                role: 'Y',
                longName: 'Amplitude',
                units: 'V',
                comments: 'Underdamped response',
                formula: '2.4 * exp(-0.22 * col(A)) * cos(1.6 * col(A)) + 0.35',
              },
              {
                id: colCId,
                shortName: 'C',
                role: 'YErr',
                longName: 'Uncertainty',
                units: 'V',
                comments: 'Â±1Ïƒ sensor noise',
              },
            ],
          },
        ],
      },
    ],
    graphs: [demoGraph],
    columns: {
      [makeColumnDataKey(bookId, sheetId, colAId)]: Array.from(xData),
      [makeColumnDataKey(bookId, sheetId, colBId)]: Array.from(yData),
      [makeColumnDataKey(bookId, sheetId, colCId)]: Array.from(errData),
    },
  });

  return store;
}
