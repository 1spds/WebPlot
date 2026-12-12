import './styles.css';
import { DisplayList } from './core/coordinates';
import { DataStore } from './engines/data/DataStore';
import { StyleResolver } from './engines/property/StyleResolver';
import { compileScene } from './engines/plotting/compileScene';
import { Canvas2DRenderer } from './engines/canvas/Canvas2DRenderer';
import { downloadPngFile } from './engines/canvas/PngExporter';
import { importCsvToNewWorkbook } from './engines/data/CsvImporter';
import {
  createInitialDemoProject,
  deserializeProjectFromJson,
} from './engines/data/ProjectSerializer';
import { PointerController } from './engines/interaction/PointerController';
import { MenuBar } from './ui/MenuBar';
import { PlotBar } from './ui/PlotBar';
import { TabBar } from './ui/TabBar';
import { LeftToolbar } from './ui/LeftToolbar';
import { WorkbookGrid } from './ui/WorkbookGrid';
import { LayerSwitcher } from './ui/LayerSwitcher';
import { PropertyInspector } from './ui/PropertyInspector';
import { StatusBar } from './ui/StatusBar';
import { AnalysisDialog } from './ui/AnalysisDialog';

function bootstrap(): void {
  const app = document.getElementById('app') ?? document.body;
  app.innerHTML = '';
  app.className = 'ow-app-shell';

  // 1. Core Stores & Engines
  const dataStore = new DataStore();
  const styleResolver = new StyleResolver();
  const store = createInitialDemoProject(dataStore);

  // 2. Top Chrome Containers (MenuBar -> PlotBar -> Document TabBar)
  const menuHost = document.createElement('div');
  const plotBarHost = document.createElement('div');
  const tabBarHost = document.createElement('div');

  // 3. Main 3-Column Body (LeftToolbar | Center Workspace | PropertyInspector)
  const mainBody = document.createElement('div');
  mainBody.className = 'ow-main-body';

  const leftToolHost = document.createElement('div');

  const centerStage = document.createElement('div');
  centerStage.className = 'ow-center-stage';

  // Workbook View Host
  const workbookHost = document.createElement('div');
  workbookHost.className = 'ow-view-pane';

  // Graph View Host
  const graphViewHost = document.createElement('div');
  graphViewHost.className = 'ow-graph-stage';

  const layerSwitcherHost = document.createElement('div');
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'ow-canvas-wrap';

  const canvas = document.createElement('canvas');
  canvas.className = 'ow-graph-canvas';
  canvasWrap.appendChild(canvas);
  graphViewHost.append(layerSwitcherHost, canvasWrap);

  centerStage.append(workbookHost, graphViewHost);

  const inspectorHost = document.createElement('div');
  mainBody.append(leftToolHost, centerStage, inspectorHost);

  // 4. Bottom Status Bar Host
  const statusHost = document.createElement('div');

  app.append(menuHost, plotBarHost, tabBarHost, mainBody, statusHost);

  // 5. Renderer & Scene Compilation Loop
  const renderer = new Canvas2DRenderer(canvas);
  let lastDisplayList: DisplayList | null = null;

  function renderGraphCanvas(): void {
    const graph = store.getActiveGraph();
    if (!graph) return;

    if (canvas.width !== graph.width || canvas.height !== graph.height) {
      renderer.resize(graph.width, graph.height);
    }

    const activeRange = store.getRangeSelection(graph.id);
    lastDisplayList = compileScene(
      graph,
      dataStore,
      styleResolver,
      store.getSelectedNodeId(),
      store.getPreview(),
      activeRange
    );
    renderer.render(lastDisplayList);
  }

  function syncActiveView(): void {
    const activeTab = store.getActiveTab();
    const isGraph = activeTab?.kind === 'graph';
    workbookHost.style.display = isGraph ? 'none' : 'flex';
    graphViewHost.style.display = isGraph ? 'flex' : 'none';
    if (isGraph) {
      renderGraphCanvas();
    }
  }

  // 6. Initialize Analysis Dialog & UI Panels
  const analysisDialog = new AnalysisDialog({ store, dataStore });

  new MenuBar({
    container: menuHost,
    store,
    dataStore,
    onOpenAnalysis: (mode) => analysisDialog.open(mode),
  });

  new PlotBar({
    container: plotBarHost,
    store,
    dataStore,
    getDisplayList: () => lastDisplayList!,
    onExportPng: () => {
      if (!lastDisplayList) return;
      const name = store.getActiveGraph()?.name ?? 'WebPlot_Figure';
      void downloadPngFile(lastDisplayList, `${name}_300dpi.png`, 300);
    },
    onOpenAnalysis: (mode) => analysisDialog.open(mode),
  });

  new TabBar({
    container: tabBarHost,
    store,
  });

  new LeftToolbar({
    container: leftToolHost,
    store,
  });

  new WorkbookGrid({
    container: workbookHost,
    store,
    dataStore,
  });

  new LayerSwitcher({
    container: layerSwitcherHost,
    store,
  });

  new PropertyInspector({
    container: inspectorHost,
    store,
    dataStore,
    styleResolver,
  });

  const statusBar = new StatusBar({
    container: statusHost,
    store,
    onRescale: () => {
      const layer = store.getActiveLayer();
      if (!layer) return;
      store.mutateGraph((g) => {
        const target = g.layers.find((l) => l.id === layer.id);
        if (target) pointer.rescaleLayerAxes(target);
      });
    },
    onOpenFitDialog: () => analysisDialog.open(),
  });

  const pointer = new PointerController({
    canvas,
    store,
    dataStore,
    getDisplayList: () => lastDisplayList,
    onCursorDataMove: (info) => statusBar.setCursorReadout(info),
  });

  // 7. Subscribe to Store, Data & Style Updates
  store.subscribe(() => syncActiveView());
  dataStore.subscribe(() => {
    if (store.getActiveTab()?.kind === 'graph') {
      renderGraphCanvas();
    }
  });
  styleResolver.subscribe(() => {
    if (store.getActiveTab()?.kind === 'graph') {
      renderGraphCanvas();
    }
  });

  // 8. Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (
      document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement ||
      document.activeElement instanceof HTMLSelectElement
    ) {
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      const layer = store.getActiveLayer();
      if (layer) {
        store.mutateGraph((g) => {
          const target = g.layers.find((l) => l.id === layer.id);
          if (target) pointer.rescaleLayerAxes(target);
        });
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const selId = store.getSelectedNodeId();
      if (selId && store.getActiveTab()?.kind === 'graph') {
        e.preventDefault();
        store.deleteNode(selId);
      }
    }
  });

  // 9. Drag-and-Drop CSV / Project Import anywhere on the workbench
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        const snapshot = deserializeProjectFromJson(text);
        store.loadProjectSnapshot(snapshot);
      } else {
        importCsvToNewWorkbook({
          csvText: text,
          fileName: file.name,
          dataStore,
          store,
        });
      }
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : 'Failed to import dropped file.'
      );
    }
  });

  syncActiveView();
}

bootstrap();
