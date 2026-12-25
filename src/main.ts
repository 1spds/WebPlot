import './styles.css';
import { DisplayList } from './core/coordinates';
import { DataStore } from './engines/data/DataStore';
import { StyleResolver } from './engines/property/StyleResolver';
import { compileScene } from './engines/plotting/compileScene';
import { Canvas2DRenderer } from './engines/canvas/Canvas2DRenderer';
import { importCsvToNewWorkbook } from './engines/data/CsvImporter';
import {
  createInitialDemoProject,
  deserializeProjectFromJson,
} from './engines/data/ProjectSerializer';
import { PointerController } from './engines/interaction/PointerController';
import { MenuBar } from './ui/MenuBar';
import { TabBar } from './ui/TabBar';
import { LeftToolbar } from './ui/LeftToolbar';
import { WorkbookGrid } from './ui/WorkbookGrid';
import { LayerSwitcher } from './ui/LayerSwitcher';
import { PropertyInspector } from './ui/PropertyInspector';
import { StatusBar } from './ui/StatusBar';
import { AnalysisDialog } from './ui/AnalysisDialog';
import { WorkspaceStore } from './core/WorkspaceStore';
import { UtilityWorkspace } from './ui/UtilityWorkspace';
import { ProjectSnapshot } from './core/types';
import { ProjectPersistence } from './engines/data/ProjectPersistence';

function createBlankProjectSnapshot(): ProjectSnapshot {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const bookId = `book-${suffix}`; const sheetId = `sheet-${suffix}`;
  const colA = `col-a-${suffix}`; const colB = `col-b-${suffix}`; const rowCount = 30;
  return {
    version: 4,
    tabs: [{ id: bookId, kind: 'book', title: 'Book1' }],
    activeTabId: bookId,
    workbooks: [{ id: bookId, name: 'Book1', activeSheetId: sheetId, sheets: [{ id: sheetId, name: 'Sheet1', rowCount, columns: [
      { id: colA, shortName: 'A', role: 'X', longName: '', units: '', comments: '' },
      { id: colB, shortName: 'B', role: 'Y', longName: '', units: '', comments: '' },
    ] }] }],
    graphs: [],
    columns: { [`${bookId}:${sheetId}:${colA}`]: Array(rowCount).fill(null), [`${bookId}:${sheetId}:${colB}`]: Array(rowCount).fill(null) },
  };
}

function bootstrap(): void {
  const app = document.getElementById('app') ?? document.body;
  app.innerHTML = '';
  app.className = 'ow-app-shell';

  // 1. Core Stores & Engines
  const dataStore = new DataStore();
  const persistence = new ProjectPersistence();
  const styleResolver = new StyleResolver();
  const store = createInitialDemoProject(dataStore);
  const workspace = new WorkspaceStore();
  const projectSnapshots = new Map<string, ProjectSnapshot>();
  let activeProjectId = workspace.getActiveProjectId();
  projectSnapshots.set(activeProjectId, store.getProjectSnapshot());
  let switchingProject = false;
  let persistenceTimer: number | undefined;
  const persistenceRevisions = new Map<string, number>();
  let projectChangedBeforePersistenceRestore = false;
  let persistenceRestoreComplete = false;

  // 2. Top Chrome Containers (workbar -> document tabs)
  const menuHost = document.createElement('div');
  const tabBarHost = document.createElement('div');

  // 3. Main 3-Column Body (LeftToolbar | Center Workspace | PropertyInspector)
  const mainBody = document.createElement('div');
  mainBody.className = 'ow-main-body';

  const leftToolHost = document.createElement('div');

  const centerStage = document.createElement('div');
  centerStage.className = 'ow-center-stage';
  const utilityHost = document.createElement('div');

  // Workbook View Host
  const workbookHost = document.createElement('div');
  workbookHost.className = 'ow-view-pane';

  // Graph View Host
  const graphViewHost = document.createElement('div');
  graphViewHost.className = 'ow-graph-stage';
  const splitWorkbookHost = document.createElement('div');
  splitWorkbookHost.className = 'ow-split-workbook';
  splitWorkbookHost.style.display = 'none';

  const layerSwitcherHost = document.createElement('div');
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'ow-canvas-wrap';

  const canvas = document.createElement('canvas');
  canvas.className = 'ow-graph-canvas';
  canvasWrap.appendChild(canvas);
  graphViewHost.append(layerSwitcherHost, canvasWrap);

  centerStage.append(workbookHost, graphViewHost, splitWorkbookHost, utilityHost);

  const inspectorHost = document.createElement('div');
  mainBody.append(leftToolHost, centerStage, inspectorHost);

  // 4. Bottom Status Bar Host
  const statusHost = document.createElement('div');

  app.append(menuHost, tabBarHost, mainBody, statusHost);

  // 5. Renderer & Scene Compilation Loop
  const renderer = new Canvas2DRenderer(canvas);
  let lastDisplayList: DisplayList | null = null;
  let splitViewActive = false;
  let statusBar!: StatusBar;
  let tabBar!: TabBar;

  function fitGraphPageToWorkspace(): void {
    const graph = store.getActiveGraph();
    if (!graph || graphViewHost.clientWidth <= 0 || graphViewHost.clientHeight <= 0) return;
    const availableWidth = Math.max(1, graphViewHost.clientWidth - 28);
    const availableHeight = Math.max(1, graphViewHost.clientHeight - 28);
    const scale = Math.min(availableWidth / graph.width, availableHeight / graph.height);
    canvas.style.width = `${Math.floor(graph.width * scale)}px`;
    canvas.style.height = `${Math.floor(graph.height * scale)}px`;
  }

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
    fitGraphPageToWorkspace();
  }

  function syncActiveView(): void {
    const activeTab = store.getActiveTab();
    const utilityActive = workspace.getActiveTab()?.kind === 'utility';
    const isGraph = activeTab?.kind === 'graph';
    workbookHost.style.display = utilityActive || isGraph ? 'none' : 'flex';
    graphViewHost.style.display = utilityActive || !isGraph ? 'none' : 'flex';
    splitWorkbookHost.style.display = !utilityActive && isGraph && splitViewActive ? 'flex' : 'none';
    graphViewHost.classList.toggle('split-graph-stage', !utilityActive && isGraph && splitViewActive);
    utilityHost.style.display = utilityActive ? 'flex' : 'none';
    if (isGraph && !utilityActive) {
      renderGraphCanvas();
    }
  }

  function openProjectSnapshot(snapshot: ProjectSnapshot, title: string): void {
    const projectId = `project-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    projectSnapshots.set(projectId, snapshot);
    workspace.addProject(projectId, title);
    workspace.activateProject(projectId);
    workspace.markProjectSaved(title);
    void persistence.save({ id: projectId, title, snapshot, updatedAt: Date.now() }).catch(() => undefined);
  }

  // 6. Initialize Analysis Dialog & UI Panels
  const analysisDialog = new AnalysisDialog({ store, dataStore });
  new UtilityWorkspace(utilityHost, workspace);
  const applyWorkspacePreferences = (): void => {
    const nextProjectId = workspace.getActiveProjectId();
    if (nextProjectId !== activeProjectId) {
      projectSnapshots.set(activeProjectId, store.getProjectSnapshot());
      activeProjectId = nextProjectId;
      const snapshot = projectSnapshots.get(nextProjectId) ?? createBlankProjectSnapshot();
      projectSnapshots.set(nextProjectId, snapshot);
      switchingProject = true;
      store.loadProjectSnapshot(snapshot);
      switchingProject = false;
    }
    const preferences = workspace.getPreferences();
    inspectorHost.classList.toggle('workspace-collapsed', preferences.inspectorCollapsed);
    leftToolHost.classList.toggle('workspace-collapsed', preferences.toolbarCollapsed);
    const narrow = window.innerWidth <= 640;
    const toolWidth = preferences.toolbarCollapsed ? 0 : narrow ? 44 : 56;
    const panelWidth = preferences.inspectorCollapsed || narrow ? 0 : preferences.panelWidth;
    mainBody.style.gridTemplateColumns = `${toolWidth}px minmax(0, 1fr) ${panelWidth}px`;
    syncActiveView();
  };
  workspace.subscribe(applyWorkspacePreferences);
  store.subscribe((reason) => {
    if (reason === 'project' || reason === 'scene' || reason === 'data') {
      if (!persistenceRestoreComplete && !switchingProject) projectChangedBeforePersistenceRestore = true;
      if (!switchingProject) {
        workspace.markProjectDirty();
        const projectId = activeProjectId;
        const revision = (persistenceRevisions.get(projectId) ?? 0) + 1;
        persistenceRevisions.set(projectId, revision);
        window.clearTimeout(persistenceTimer);
        persistenceTimer = window.setTimeout(() => {
          const project = workspace.getTabs().find((item) => item.kind === 'project' && item.projectId === projectId);
          const snapshot = projectId === activeProjectId ? store.getProjectSnapshot() : projectSnapshots.get(projectId);
          if (project?.kind === 'project' && snapshot) {
            void persistence.save({ id: projectId, title: project.title, snapshot, updatedAt: Date.now() })
              .then(() => { if (revision === persistenceRevisions.get(projectId)) workspace.markProjectSavedFor(projectId); })
              .catch(() => undefined);
          }
        }, 650);
      }
    }
  });
  const initialPreferences = workspace.getPreferences();
  inspectorHost.classList.toggle('workspace-collapsed', initialPreferences.inspectorCollapsed);
  leftToolHost.classList.toggle('workspace-collapsed', initialPreferences.toolbarCollapsed);
  applyWorkspacePreferences();
  window.addEventListener('resize', applyWorkspacePreferences);

  const menuBar = new MenuBar({
    container: menuHost,
    store,
    dataStore,
    onOpenAnalysis: (mode) => analysisDialog.open(mode),
    workspace,
    onNewProject: () => {
      const projectId = `project-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const snapshot = createBlankProjectSnapshot(); projectSnapshots.set(projectId, snapshot);
      void persistence.save({ id: projectId, title: 'Untitled Project', snapshot, updatedAt: Date.now() }).catch(() => undefined);
      workspace.addProject(projectId, 'Untitled Project');
      workspace.activateProject(projectId);
    },
    onLoadProject: (snapshot, title) => openProjectSnapshot(snapshot, title),
    onCloseProject: (projectId) => { projectSnapshots.delete(projectId); void persistence.remove(projectId).catch(() => undefined); },
    getDisplayList: () => lastDisplayList,
    onStatusHint: (message) => statusBar?.showActionHint(message),
  });

  void persistence.list().then((savedProjects) => {
    for (const project of savedProjects) {
      if (project.id === 'project-main') {
        projectSnapshots.set(project.id, project.snapshot);
        if (!projectChangedBeforePersistenceRestore && activeProjectId === project.id) {
          switchingProject = true;
          store.loadProjectSnapshot(project.snapshot);
          switchingProject = false;
        }
        continue;
      }
      if (workspace.getTabs().some((tab) => tab.kind === 'project' && tab.projectId === project.id)) continue;
      projectSnapshots.set(project.id, project.snapshot);
      workspace.addProject(project.id, project.title);
    }
    if (!savedProjects.some((project) => project.id === 'project-main')) {
      const initial = projectSnapshots.get('project-main');
      if (initial) void persistence.save({ id: 'project-main', title: 'Demo Project', snapshot: initial, updatedAt: Date.now() }).catch(() => undefined);
    }
    persistenceRestoreComplete = true;
  }).catch(() => { persistenceRestoreComplete = true; });

  tabBar = new TabBar({
    container: tabBarHost,
    store,
    onActivateProject: () => workspace.focusProject(),
    getSplitViewActive: () => splitViewActive,
    onToggleSplitView: () => {
      splitViewActive = !splitViewActive;
      syncActiveView();
      tabBar.render();
    },
  });

  new LeftToolbar({
    container: leftToolHost,
    store,
    dataStore,
    onStatusHint: (message) => statusBar.showActionHint(message),
  });

  new WorkbookGrid({
    container: workbookHost,
    store,
    dataStore,
  });

  new WorkbookGrid({
    container: splitWorkbookHost,
    store,
    dataStore,
    getBookId: () => {
      const firstSeries = store.getActiveGraph()?.layers.flatMap((layer) => layer.series)[0];
      return firstSeries?.workbookId ?? store.getWorkbooks()[0]?.id;
    },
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
    onOpenAnalysis: (mode) => analysisDialog.open(mode),
  });

  statusBar = new StatusBar({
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      menuBar.openSearch();
      return;
    }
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
