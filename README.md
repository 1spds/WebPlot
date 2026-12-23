# WebPlot

A browser-based scientific plotting and analysis workbench built with **TypeScript**, **Vite**, **Canvas 2D**, and **KaTeX**.

## Features

- **Workbooks and formulas** — Manage multiple workbooks and worksheets, assign `X`, `Y`, error, and `Z` column roles, edit column metadata, and calculate column values with formulas such as `sin(col(A))`.
- **Graphing** — Create line, scatter, line-symbol, error-bar, double-Y, stacked-panel, column, area, contour, and surface plots. Graphs support annotations, legends, result tables, and point highlighting.
- **Curve fitting** — Fit linear and polynomial curves, exponential decay, Gaussian and Lorentzian peaks, Boltzmann sigmoids, and damped sine models. Compare supported models using AICc. Fit and signal analysis can use the selected X range.
- **Signal analysis** — Calculate numerical integrals and derivative summaries; create Savitzky–Golay, moving-average, and FFT low-pass smoothing curves, plus first- and second-derivative curves.
- **Statistics** — View descriptive summaries and quartiles, calculate Pearson correlation, run Welch’s two-sample t-test or one-way ANOVA, and create normal Q-Q plots. The normality command uses a Jarque–Bera approximation; it is not Shapiro–Wilk.
- **Contour and surface plots** — Create contour lines or a rotatable, isometric color-mapped surface from X, Y, and Z data on a complete rectangular grid.
- **Project workspaces** — Keep multiple projects open with separate workbook, graph, and data state. Project contents autosave in browser-local IndexedDB and return after reload. Export or restore a portable `.wp.json` project file; legacy `.owp.json` files are also accepted.
- **Import and export** — Import CSV, TSV, or text data by file picker or drag and drop. Export graphs as SVG or high-resolution PNG, or print/save to PDF through the browser.
- **Workspace utilities** — Settings, Help, and Profile open as singleton utility tabs. Layout preferences persist locally. Press `Ctrl/Cmd + K` to search commands.
- **Split view and inspection** — View a graph alongside its worksheet. The Properties, Analysis, and Data Layers inspector provides axis and series controls, summaries, analysis actions, and layer navigation.

## Getting Started

### Prerequisites

- **Node.js** 20+ (22 LTS recommended)
- **npm**

### Install & Run

```bash
npm install
npm run dev
```

Vite will print the local URL (typically `http://localhost:5173`).

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Vite development server |
| `npm run typecheck` | Run strict TypeScript checking (`tsc --noEmit`) |
| `npm run build` | Type-check and build production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |

## Keyboard Shortcuts & Controls

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo |
| `Ctrl/Cmd + R` | Rescale active layer axes |
| `Ctrl/Cmd + K` | Search available commands and workspace utilities |
| `Delete` / `Backspace` | Delete selected graph node |
| `Esc` | Return to Select tool (in Graph view) |
| Graph toolbar **Scale In** | Drag a region to zoom into its bounds |
| Graph toolbar **Scale Out** | Click to restore previous axis bounds |
| Graph toolbar **Equation** | Click to place an editable LaTeX equation |
| Graph toolbar **Highlight** | Click a data point to toggle a persistent marker; edit its color in the series inspector |
| Graph toolbar **Highlight** | Click a data point to toggle a persistent highlight marker |
| Drag & drop | Drop a `.csv`/`.tsv`/`.txt` file to import data, or a `.json` project file to load a workspace |

## Project Structure

```text
.
├── .github/                  # CI workflow and PR template
├── index.html                # App entry HTML
├── package.json              # Scripts and dependencies (KaTeX, Vite, TypeScript)
├── tsconfig.json             # Strict TypeScript compiler configuration
└── src/
    ├── main.ts               # Bootstraps stores, engines, UI panels, shortcuts, and drag-and-drop
    ├── styles.css            # Workbench layout and theme styles
    ├── core/                 # Project/workspace state, types, coordinates, and plot factory
    │   ├── coordinates.ts    # Page / Layer / Data coordinate math and DisplayList types
    │   ├── PlotFactory.ts    # Graph presets (Line, Scatter, Double-Y, Panels, Column, Area)
    │   ├── ProjectStore.ts   # Reactive project state, commands, and Undo/Redo stack
    │   ├── WorkspaceStore.ts # Project/utility tabs and persisted layout preferences
    │   └── types.ts          # Shared document, analysis, and tool types
    ├── engines/
    │   ├── analysis/         # Fitting, signal processing, and statistical calculations
    │   ├── canvas/           # Canvas 2D renderer, KaTeX rasterizer, SVG & PNG exporters
    │   ├── data/             # DataStore, CSV importer, formula engine, project serializer/persistence
    │   ├── interaction/      # Pointer/tool controller (select, range, draw, text, data reader)
    │   ├── plotting/         # Scene compiler (GraphPage → DisplayList)
    │   └── property/         # Style resolver and defaults
    └── ui/                   # DOM workbench panels (MenuBar, PlotBar, TabBar, WorkbookGrid, etc.)
```

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — Module boundaries, coding conventions, and PR workflow
- [CHANGELOG.md](CHANGELOG.md) — Version summary
