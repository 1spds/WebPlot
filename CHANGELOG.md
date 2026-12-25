# Changelog

Summary of stages of the application, reconstructed from git history and release notes.

## Unreleased

## v1.1.1

### Added and changed

- Reorganized the workbar to File, Plot, and Fitting; removed the separate plot bar and SVG export command.
- Moved workbook actions to an icon-only left toolbar and added status-bar action hints.
- Added spreadsheet cell range selection, rectangular multi-cell paste, Ctrl/Cmd+A selection, Enter-to-move-down, and arrow-key navigation.
- Added project and graph export menus, including named PNG export with DPI selection and browser PDF printing.
- Added multiple-Y and box-plot presets and removed Area, Contour, and Stacked Panels from the plot controls.
- Added custom polynomial degree fitting and custom curve expressions with editable starting values and fixed-parameter controls.
- Removed model comparison from the fitting UI and updated the project documentation.

### Import note

- CSV, TSV, and text imports are supported. Legacy `.xls` parsing remains unavailable in this build because the maintained spreadsheet package could not be installed from the approved package source.

### Repository Cleanup

- Normalized all text files to UTF-8 (no BOM) and LF line endings; added `.gitattributes` and `.editorconfig`.
- Updated `.gitignore` to exclude `.obsidian/`, editor state, OS artifacts, logs, and build artifacts.
- Added `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and GitHub CI workflow (`.github/workflows/ci.yml`).
- Moved local working notes and design drafts (`docs/`) out of version control.
- Aligned `package.json` version to `0.4.1`, added `typecheck` script, and updated remaining `OriginWeb` / `.owp.json` defaults while keeping legacy `.owp.json` import support.
- Fixed UTF-8 mojibake (`±1σ sensor noise`) in demo project data (`src/engines/data/ProjectSerializer.ts`).

## v1.1

### Added

- Multi-project workspaces with separate project content, browser-local IndexedDB autosave, and restore-on-reload. Portable `.wp.json` save/open remains available, with legacy `.owp.json` import support.
- Singleton Settings, Help, and Profile utility tabs, persistent layout preferences, and a `Ctrl/Cmd + K` command search.
- Contour plots and rotatable isometric surface plots for complete rectangular X/Y/Z grids.
- Savitzky–Golay, moving-average, and FFT low-pass smoothing; first- and second-derivative output curves.
- Lorentzian peak and Boltzmann sigmoid fitting, plus AICc comparison across supported fit models.
- Worksheet summaries with quartiles, Pearson correlation, Welch’s t-test, one-way ANOVA, Jarque–Bera normality approximation, and normal Q-Q plots.
- Graph/data split view, point highlighting, explicit scale-in/scale-out controls with zoom history, and expanded series/axis inspection.
- `PROJECT_LAYOUT.md`, documenting source responsibilities and the data-to-graph flow.

### Notes

- The normality command is a Jarque–Bera approximation; Shapiro–Wilk is not implemented.
- Surface plots use a rotatable isometric Canvas 2D projection.

## v0.4.1

- Full-bleed responsive graph stage via `ResizeObserver`.
- Continuous curve projection and live `(X, Y)` Data Reader readout.
- Strict per-layer clipping in Canvas 2D renderer and SVG `<clipPath>` export.
- KaTeX math rendering (`LatexTextRenderer`) including 300 DPI PNG export support.
- Custom equation input and safe AST parameter compiler (`CustomFunctionEvaluator`) for Levenberg-Marquardt fitting.
- Resizable legend and analysis result table boxes.
- Renamed branding from OriginWeb to WebPlot.

## v0.4

- Pure TypeScript analysis engine: Householder QR linear/polynomial regression with 95% confidence bands, Levenberg-Marquardt nonlinear fitting, and signal calculus (integration, Savitzky-Golay smoothing, derivatives).
- Sub-domain `[x1, x2]` range cursor tool, multi-sheet workbooks, `AnalysisDialog`, and `TableNode` report boxes.

## v0.3

- Multi-pane workbench (`MenuBar`, `LeftToolbar`, `WorkbookGrid`, `LayerSwitcher`, `PropertyInspector`, `PlotBar`, `TabBar`, `StatusBar`).
- `ProjectStore`, `PlotFactory` presets, `FormulaEngine`, `ProjectSerializer`, and 300 DPI `PngExporter`.

## v0.2

- Initial interactive plotting architecture: `DataStore`, `CsvImporter`, `StyleResolver`, `compileScene`, `Canvas2DRenderer`, `SvgExporter`, and `PointerController`.
