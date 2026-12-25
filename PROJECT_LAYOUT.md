# WebPlot Project Layout

This guide describes the repository structure and the main paths through the application. WebPlot is a TypeScript browser app: `main.ts` assembles the stores, rendering engines, and UI; the code under `src/` contains the application itself.

## Repository root

| Path | Purpose |
| --- | --- |
| `index.html` | HTML shell and mount point for the app. |
| `package.json` / `package-lock.json` | Project metadata, npm scripts, and locked dependencies. |
| `tsconfig.json` | TypeScript compiler settings. |
| `README.md` | Product overview, feature summary, and quick start. |
| `CHANGELOG.md` | Version and change history. |
| `CONTRIBUTING.md` | Contribution guidance and code conventions. |
| `.github/workflows/ci.yml` | Continuous integration workflow. |
| `.github/pull_request_template.md` | Pull request checklist template. |
| `.editorconfig`, `.gitattributes`, `.gitignore` | Editor defaults, Git file handling, and ignored paths. |

## Source tree

```text
src/
├── main.ts
├── styles.css
├── vite-env.d.ts
├── core/
│   ├── coordinates.ts
│   ├── PlotFactory.ts
│   ├── ProjectStore.ts
│   ├── WorkspaceStore.ts
│   └── types.ts
├── engines/
│   ├── analysis/
│   │   ├── AnalysisRunner.ts
│   │   ├── CustomFunctionEvaluator.ts
│   │   ├── LinearRegression.ts
│   │   ├── NonlinearFit.ts
│   │   ├── SignalCalculus.ts
│   │   └── Statistics.ts
│   ├── canvas/
│   │   ├── Canvas2DRenderer.ts
│   │   ├── LatexTextRenderer.ts
│   │   ├── PngExporter.ts
│   │   └── SvgExporter.ts
│   ├── data/
│   │   ├── CsvImporter.ts
│   │   ├── DataStore.ts
│   │   ├── FormulaEngine.ts
│   │   ├── ProjectPersistence.ts
│   │   └── ProjectSerializer.ts
│   ├── interaction/
│   │   └── PointerController.ts
│   ├── plotting/
│   │   └── compileScene.ts
│   └── property/
│       └── StyleResolver.ts
└── ui/
    ├── AnalysisDialog.ts
    ├── LayerSwitcher.ts
    ├── LeftToolbar.ts
    ├── MenuBar.ts
    ├── PropertyInspector.ts
    ├── StatusBar.ts
    ├── TabBar.ts
    ├── UtilityWorkspace.ts
    └── WorkbookGrid.ts
```

## Main responsibilities

### App composition

- **`src/main.ts`** creates the stores and engines, connects UI components, renders the active graph, handles project switching, and wires browser-level actions such as file drop and keyboard shortcuts.
- **`src/styles.css`** defines the workbench layout, component styling, and responsive behavior.
- **`src/vite-env.d.ts`** supplies Vite-specific TypeScript declarations.

### Core state and graph model

- **`src/core/types.ts`** defines worksheet, workbook, tool, project command, and analysis-output types.
- **`src/core/coordinates.ts`** defines graph pages, layers, axes, series, annotations, display-list primitives, and coordinate conversion helpers.
- **`src/core/ProjectStore.ts`** owns the active project’s books, sheets, graphs, selection, range, commands, and undo/redo history.
- **`src/core/WorkspaceStore.ts`** owns the project and utility tab strip plus layout preferences. It stays separate from project data and project undo history.
- **`src/core/PlotFactory.ts`** builds graph pages and layers from selected worksheet columns, including multiple-Y and box-plot presets.

### Data and persistence

- **`DataStore.ts`** stores numeric columns as typed arrays and provides column-level reads, writes, and summaries.
- **`FormulaEngine.ts`** parses and evaluates worksheet column formulas and their dependencies.
- **`CsvImporter.ts`** imports delimited text data into a workbook.
- **`ProjectSerializer.ts`** converts complete project state to and from portable JSON files.
- **`ProjectPersistence.ts`** autosaves project snapshots in browser-local IndexedDB so open projects can be restored after reload.

### Plotting and rendering

- **`compileScene.ts`** converts a graph page and its data into display-list primitives, including axes, series, box plots, annotations, and surface cells.
- **`Canvas2DRenderer.ts`** paints the display list on the graph canvas.
- **`LatexTextRenderer.ts`** renders ordinary and KaTeX text used in graph labels and annotations.
- **`PngExporter.ts`** exports the compiled graph as a high-resolution PNG. `SvgExporter.ts` remains an internal renderer utility and is not exposed in the workbar.
- **`StyleResolver.ts`** resolves default styles and per-layer or per-series overrides.

### Interaction and UI

- **`PointerController.ts`** handles graph pointer and keyboard interactions, including selection, zoom, pan, range selection, point highlighting, annotation editing, and surface rotation.
- **`MenuBar.ts`** provides the File, Plot, and Fitting workbar, project and graph export menus, and command search.
- **`TabBar.ts`** switches between the active project’s workbook and graph documents.
- **`WorkbookGrid.ts`** displays and edits worksheet values, metadata, formulas, and column roles. It handles rectangular paste, pointer cell ranges, select-all, and keyboard navigation.
- **`LeftToolbar.ts`** shows workbook actions when a book is active and graph interaction tools when a graph is active. Workbook actions include new book, add column or rows, add sheet, import, and clear sheet.
- **`LayerSwitcher.ts`** changes the active graph layer.
- **`PropertyInspector.ts`** exposes Properties, Analysis, and Data Layers panels for the active workbook or graph selection.
- **`AnalysisDialog.ts`** is the UI entry point for polynomial and curve fitting, custom expressions, signal transforms, and calculus analysis. Nonlinear models accept user starting values and fixed parameters.
- **`UtilityWorkspace.ts`** renders the Settings, Help, and Profile utility tabs.
- **`StatusBar.ts`** displays interaction guidance and graph status information.

`engines/analysis/AnalysisRunner.ts` contains request-based analysis orchestration and report-generation logic. The current menu and analysis dialog use their own UI path; this module is not currently imported by `main.ts`.

## Typical data-to-graph flow

1. A CSV import or worksheet edit updates workbook metadata through `ProjectStore` and numeric values through `DataStore`.
2. `PlotFactory` reads the selected columns and creates a graph page with one or more layers and series.
3. `compileScene` reads graph and data state and produces a display list.
4. `Canvas2DRenderer` draws the display list. Pointer actions update project state, which triggers a new render.
5. Project changes autosave to IndexedDB; portable project files use `ProjectSerializer`.

## Where to make common changes

| Change | Start here |
| --- | --- |
| Add or adjust a plot preset | `src/core/PlotFactory.ts`, `src/core/types.ts`, `src/ui/MenuBar.ts`, and `src/engines/plotting/compileScene.ts` |
| Change graph rendering or add a graph primitive | `src/engines/plotting/compileScene.ts`, `src/core/coordinates.ts`, and `src/engines/canvas/Canvas2DRenderer.ts` |
| Add an analysis method and expose it in the UI | `src/engines/analysis/`, `src/ui/AnalysisDialog.ts`, and `src/ui/MenuBar.ts` |
| Change workbook editing or column roles | `src/ui/WorkbookGrid.ts`, `src/core/types.ts`, and `src/core/ProjectStore.ts` |
| Change project or utility tab behavior | `src/core/WorkspaceStore.ts`, `src/ui/MenuBar.ts`, and `src/main.ts` |
| Change saved project format or browser autosave | `src/engines/data/ProjectSerializer.ts` and `src/engines/data/ProjectPersistence.ts` |
| Change graph tools or pointer behavior | `src/ui/LeftToolbar.ts` and `src/engines/interaction/PointerController.ts` |

## Local development

```bash
npm install
npm run dev
```

Use `npm run typecheck` for TypeScript checking and `npm run build` to type-check and create the production bundle in `dist/`.
