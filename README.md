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
| `Delete` / `Backspace` | Delete selected graph node |
| `Esc` | Return to Select tool (in Graph view) |
| Drag & drop | Drop a `.csv`/`.tsv`/`.txt` file to import data, or a `.json` project file to load a workspace |

## Project Structure

```text
.
├── .github/                  # CI workflow and PR template
├── docs/                     # Architecture history, fix notes, UI sketches, and sample exports
│   ├── examples/             # Sample PNG/SVG exports and legacy .owp.json project
│   └── image/v4_fixes/       # Screenshots referenced by docs/v4_fixes.md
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

- [docs/README.md](docs/README.md) — Index of design docs, fix notes, and example outputs
- [docs/layout.md](docs/layout.md) — Architectural evolution from v0.2 to v0.4.1
- [docs/v4_fixes.md](docs/v4_fixes.md) — Issue notes tracked for v0.4.1
- [docs/ui_plan.md](docs/ui_plan.md) — Draft v0.5 UI & top bar design notes (Excalidraw/Obsidian)
- [CONTRIBUTING.md](CONTRIBUTING.md) — Module boundaries, coding conventions, and PR workflow
- [CHANGELOG.md](CHANGELOG.md) — Version summary
