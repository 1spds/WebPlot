# Changelog

Summary of notable milestones reconstructed from [docs/layout.md](docs/layout.md) and git history.

## Unreleased

### Repository Cleanup
- Normalized all text files to UTF-8 (no BOM) and LF line endings; added `.gitattributes` and `.editorconfig`.
- Updated `.gitignore` to exclude `.obsidian/`, editor state, OS artifacts, logs, and build artifacts.
- Reorganized stray root `image/` into `docs/image/` (restoring `docs/v4_fixes.md` image links) and moved sample exports into `docs/examples/`.
- Added `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/README.md`, and GitHub CI workflow (`.github/workflows/ci.yml`).
- Aligned `package.json` version to `0.4.1`, added `typecheck` script, and updated remaining `OriginWeb` / `.owp.json` defaults while keeping legacy `.owp.json` import support.
- Fixed UTF-8 mojibake (`±1σ sensor noise`) in demo project data (`src/engines/data/ProjectSerializer.ts`).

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
