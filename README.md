# WebPlot

A browser-based scientific plotting, spreadsheet, and curve-fitting workbench built with **TypeScript**, **Vite**, **Canvas 2D**, and **KaTeX**.

## Features

- **Multi-workbook spreadsheets** — Manage multiple workbooks and worksheets with typed column roles (`X`, `Y`, `YErr`), metadata rows (`Long Name`, `Units`, `Comments`), and `F(x)=` column formulas (e.g. `sin(col(A))`).
- **Publication-grade plotting** — Create Line, Scatter, Line + Symbol, Double-Y, Stacked Panels, Column, and Area plots with strict per-layer clipping, error bars, minor ticks, and interactive drag/resize legends and result tables.
- **Curve fitting & signal calculus** —
  - Linear and polynomial regression (Householder QR OLS/WLS) with `R²`, standard errors, and 95% confidence bands.
  - Nonlinear Levenberg-Marquardt fitting (Gaussian, Lorentzian, Exponential, Boltzmann, plus custom user-entered equations via a safe AST evaluator).
  - Sub-domain `[x1, x2]` range cursors for targeted fitting, peak integration (Trapezoid/Simpson), FWHM, Savitzky-Golay smoothing, and derivatives.
- **LaTeX annotations & vector export** — Render `$...$` KaTeX math in graph text, titles, and labels; export lossless **SVG** and high-DPI (300 DPI) **PNG**.
- **Local persistence & import** — Drag-and-drop or import CSV/TSV files, and save/restore full workspaces as `.wp.json` (legacy `.owp.json` files are still accepted).
- **Workspace utilities** — Settings, Help, and Profile open as singleton utility tabs. Layout preferences persist locally and remain outside project undo history. Press `Ctrl/Cmd + K` to search available commands.
- **Multiple open projects** — Create, switch between, and close projects from the top bar. Each project keeps its own books, graphs, undo history, and dirty indicator in memory; Save Project writes the active project.
- **Worksheet summaries** — Column inspection includes median and quartiles; select two numeric columns and use Correlation for paired Pearson correlation.
- **Graph and data split view** — Open a graph and choose Split Data View to keep its source worksheet visible while editing values.
- **Contextual inspector** — Properties, Analysis, and Data Layers views expose axis/series settings, summary values, analysis launchers, and graph layer navigation.
- **Axis controls** — X and Y axes expose manual major tick increments and minor tick counts, plus a configurable grid color.
- **Inferential statistics** — Two selected numeric columns run Welch’s two-sample t-test; three or more run one-way ANOVA. A Jarque–Bera normality approximation is available for one selected column. Graphs can be printed or saved to PDF through the browser print dialog.
- **Normal Q-Q plots** — Create a scatter graph of sorted observations against theoretical standard-normal quantiles from a selected worksheet column.
- **Contour and surface plots** — Build contour lines or an isometric color-mapped surface from selected X, Y, and Z columns on a complete rectangular grid.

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
    ├── core/                 # Pure state, types, coordinate projection, and plot factory (no DOM)
    │   ├── coordinates.ts    # Page / Layer / Data coordinate math and DisplayList types
    │   ├── PlotFactory.ts    # Graph presets (Line, Scatter, Double-Y, Panels, Column, Area)
    │   ├── ProjectStore.ts   # Reactive state, tabs, command dispatch, and Undo/Redo stack
    │   └── types.ts          # Shared document, analysis, and tool types
    ├── engines/
    │   ├── analysis/         # Linear regression, Levenberg-Marquardt, custom AST eval, calculus
    │   ├── canvas/           # Canvas 2D renderer, KaTeX rasterizer, SVG & PNG exporters
    │   ├── data/             # Float64Array DataStore, CSV importer, formula engine, serializer
    │   ├── interaction/      # Pointer/tool controller (select, range, draw, text, data reader)
    │   ├── plotting/         # Scene compiler (GraphPage → DisplayList)
    │   └── property/         # Style resolver and defaults
    └── ui/                   # DOM workbench panels (MenuBar, PlotBar, TabBar, WorkbookGrid, etc.)
```

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — Module boundaries, coding conventions, and PR workflow
- [CHANGELOG.md](CHANGELOG.md) — Version summary
