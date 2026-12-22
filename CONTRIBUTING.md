# Contributing to WebPlot

Thanks for contributing! Keeping the codebase clean and easy to navigate matters as WebPlot grows.

## Architecture Boundaries

Please respect the existing separation of concerns:

- **`src/core/`** — Pure TypeScript only. **No DOM imports** (`document`, `window`, `HTMLElement`, etc.). Contains types, three-space coordinate projection math, reactive state (`ProjectStore`), and plot preset factories.
- **`src/engines/analysis/` & `src/engines/data/`** — Pure numerical, regression, formula, CSV, and serialization logic. Keep DOM access out of these modules so they stay straightforward to test.
- **`src/engines/plotting/` & `src/engines/property/`** — Compiles document state into a renderer-agnostic `DisplayList` and resolves styling defaults.
- **`src/engines/canvas/` & `src/engines/interaction/`** — Rendering (Canvas 2D, SVG, PNG, KaTeX) and canvas pointer state machine.
- **`src/ui/`** — Lightweight DOM panels bound to `ProjectStore`.

## Development Workflow

1. Create a focused branch for your change.
2. Keep line endings as **LF** and encoding as **UTF-8 (no BOM)** — `.gitattributes` and `.editorconfig` enforce this automatically.
3. Run verification before opening a PR:
   ```bash
   npm run typecheck
   npm run build
   ```
4. Verify affected Workbook, Graph, Analysis, and Export flows in the browser.

## Project File Compatibility

- Current save format: `.wp.json`
- Legacy import format: `.owp.json` (please keep accepting it when loading projects)

## Pull Requests

Use the PR checklist in [.github/pull_request_template.md](.github/pull_request_template.md) and include screenshots or sample exports for visual changes.
