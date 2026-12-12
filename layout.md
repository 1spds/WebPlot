## V0.2

x_wl/
├── GEMINI.md                             [NEW] Workspace architecture rules for Gemini CLI
├── index.html                            [UPDATED] Three-pane app mount containers
├── package.json
├── tsconfig.json
└── src/
    ├── main.ts                           [UPDATED] Bootstraps stores, engines, and UI panels
    ├── styles.css                        [NEW] Dark desktop layout (toolbar, canvas, inspector)
    │
    ├── core/                             (Zero DOM imports — pure types, math & state)
    │   ├── types.ts                      [UPDATED] Add ToolMode, lineDash, and preview types
    │   ├── coordinates.ts                (Unchanged from v0.1)
    │   └── SceneStore.ts                 [NEW] Central reactive state + Undo/Redo stack
    │
    ├── engines/
    │   ├── data/
    │   │   ├── DataStore.ts              (Unchanged from v0.1)
    │   │   └── CsvImporter.ts            [NEW] Parses CSV/TSV into Float64Array columns
    │   │
    │   ├── property/
    │   │   └── StyleResolver.ts          [UPDATED] Add dash styles, getters & theme presets
    │   │
    │   ├── plotting/
    │   │   └── compileScene.ts           [UPDATED] Compile transient drawing previews & dashes
    │   │
    │   ├── canvas/
    │   │   ├── Canvas2DRenderer.ts       [UPDATED] Support dashed strokes & selection outlines
    │   │   └── SvgExporter.ts            [NEW] Serializes DisplayList to lossless SVG string
    │   │
    │   └── interaction/
    │       └── PointerController.ts      [UPDATED] Tool FSM (Arrow, Line, Text, Reader, Delete)
    │
    └── ui/                               [NEW] Lightweight DOM panels bound to SceneStore
        ├── Toolbar.ts                    [NEW] Top tool strip, Undo/Redo, CSV & SVG buttons
        ├── PropertyInspector.ts          [NEW] Right sidebar for Series, Annotations & Axes
        └── StatusBar.ts                  [NEW] Bottom coordinate & Data Reader readout

## V0.3

x_wl/
├── GEMINI.md                             [NEW] Architectural rules & module boundaries for Gemini CLI
├── index.html                            [UPDATED] 5-zone OriginPro workbench mount containers
├── package.json
├── tsconfig.json
└── src/
    ├── main.ts                           [UPDATED] Bootstraps ProjectStore, engines, and workbench panes
    ├── styles.css                        [UPDATED] Multi-pane dark workbench layout, grid & dual bottom bars
    ├── vite-env.d.ts
    │
    ├── core/                             (Zero DOM imports — pure relational state, math & factories)
    │   ├── types.ts                      [UPDATED] Add WorkbookDoc, WorksheetColumn, LayerLink, LegendNode, YErr
    │   ├── coordinates.ts                (Unchanged — Three-Space Page/Layer/Data projection math)
    │   ├── ProjectStore.ts               [NEW] Replaces SceneStore; manages Books, Graphs, Command Bus & Undo/Redo
    │   └── PlotFactory.ts                [NEW] Generates GraphPage presets (Line, Scatter, Double-Y, Panels) from Books
    │
    ├── engines/
    │   ├── data/
    │   │   ├── DataStore.ts              [UPDATED] Versioned immutable Float64Array column buffer registry
    │   │   ├── FormulaEngine.ts          [NEW] Evaluates F(x) column expressions & dependency DAG
    │   │   ├── CsvImporter.ts            [UPDATED] Imports CSV/TSV into WorksheetColumns with Long Name & Units
    │   │   └── ProjectSerializer.ts      [NEW] Serializes/restores versioned .owp.json project files
    │   │
    │   ├── property/
    │   │   └── StyleResolver.ts          [UPDATED] Add error-bar cap, legend frame, minor tick & tick-direction styles
    │   │
    │   ├── plotting/
    │   │   └── compileScene.ts           [UPDATED] Multi-layer linking, LegendNode, YErr bars & inward/minor ticks
    │   │
    │   ├── canvas/
    │   │   ├── Canvas2DRenderer.ts       [UPDATED] Renders error-bar caps, legend swatches & layer clipping
    │   │   ├── SvgExporter.ts            [UPDATED] Lossless SVG export for legends, error bars & multi-layer clips
    │   │   └── PngExporter.ts            [NEW] High-DPI (300/600 DPI) raster export from DisplayList
    │   │
    │   └── interaction/
    │       └── PointerController.ts      [UPDATED] Active-tab graph targeting, Legend dragging & layer switching
    │
    └── ui/                               (Context-aware DOM panels bound to ProjectStore)
        ├── MenuBar.ts                    [NEW] Slim top utility bar (File, Edit, Plot, Undo/Redo, Save/Load)
        ├── LeftToolbar.ts                [NEW] Vertical toolbar (swaps Data tools vs. Graph tools by active tab)
        ├── WorkbookGrid.ts               [NEW] Virtualized spreadsheet with pinned Long Name/Units/F(x) rows
        ├── LayerSwitcher.ts              [NEW] Floating [1] [2] layer badges in top-left of active Graph canvas
        ├── PropertyInspector.ts          [UPDATED] Adapts to Column/Sheet properties vs. Layer/Series/Legend/Annotation
        ├── PlotBar.ts                    [NEW] Primary bottom bar (Line, Scatter, Line+Symbol, Double-Y, Panels)
        ├── TabBar.ts                     [NEW] Secondary bottom bar (Book1, Graph1, + New Book, rename/close)
        └── StatusBar.ts                  [UPDATED] Bottom telemetry (cursor coordinates, selection stats, tool hints)

## v0.4

x_wl/
├── index.html                                  [UNCHANGED]
├── package.json                                [UNCHANGED]
├── tsconfig.json                               [UNCHANGED]
├── vite.config.ts                              [UNCHANGED]
└── src/
    ├── main.ts                                 [UPDATED]   Wire AnalysisDialog, multi-sheet routing & solver actions
    ├── styles.css                              [UPDATED]   Add sheet-tab strip, range-cursor badge & modal dialog styles
    ├── core/
    │   ├── coordinates.ts                      [UPDATED]   Add TableNode, PolygonPrimitive (95% CI bands) & RangeCursor types
    │   ├── types.ts                            [UPDATED]   Add activeSheetId, rangeSelection [x1, x2] & analysis commands
    │   ├── ProjectStore.ts                     [UPDATED]   Handle multi-sheet switching & atomic UPSERT_ANALYSIS_OUTPUT
    │   └── PlotFactory.ts                      [UPDATED]   Support spawning fitted curves & confidence band series
    ├── engines/
    │   ├── analysis/                           [NEW DIR]   Pure TypeScript numerical & regression solvers
    │   │   ├── LinearRegression.ts             [NEW]       Householder QR OLS/WLS, polynomial fit, R², SE & 95% CI bands
    │   │   ├── NonlinearFit.ts                 [NEW]       Levenberg-Marquardt solver (Gaussian, Lorentzian, Exp, Boltzmann)
    │   │   ├── SignalCalculus.ts               [NEW]       Peak integration (Trapezoid/Simpson), Savitzky-Golay & dy/dx
    │   │   └── AnalysisRunner.ts               [NEW]       Slices data to [x1, x2], runs solver & writes report sheets/curves
    │   ├── canvas/
    │   │   ├── Canvas2DRenderer.ts             [UPDATED]   Render filled polygon primitives for confidence bands
    │   │   ├── SvgExporter.ts                  [UPDATED]   Serialize polygon confidence bands into vector <polygon></polygon> tags
    │   │   └── PngExporter.ts                  [UNCHANGED]
    │   ├── data/
    │   │   ├── DataStore.ts                    [UNCHANGED]
    │   │   ├── FormulaEvaluator.ts             [UNCHANGED]
    │   │   ├── CsvImporter.ts                  [UNCHANGED]
    │   │   └── ProjectSerializer.ts            [UPDATED]   Serialize multi-sheet books, range state & TableNode objects
    │   ├── interaction/
    │   │   └── PointerController.ts            [UPDATED]   Add range-select vertical cursors [x1, x2] & TableNode dragging
    │   ├── plotting/
    │   │   └── compileScene.ts                 [UPDATED]   Compile TableNode boxes, CI band polygons & range cursor lines
    │   └── property/
    │       └── StyleResolver.ts                [UPDATED]   Add TableStyle defaults and per-table style overrides
    └── ui/
        ├── MenuBar.ts                          [UPDATED]   Add Analysis menu trigger (Linear Fit, Nonlinear Fit, Calculus)
        ├── LeftToolbar.ts                      [UPDATED]   Add Range [x1, x2] cursor tool in Graph mode
        ├── WorkbookGrid.ts                     [UPDATED]   Add bottom worksheet tab strip (Sheet1, FitLinear1, +)
        ├── PlotBar.ts                          [UPDATED]   Add quick Fit / Integrate buttons when viewing a Graph tab
        ├── PropertyInspector.ts                [UPDATED]   Add TableNode styling controls & [x1, x2] domain inputs
        ├── AnalysisDialog.ts                   [NEW]       Modal parameter dialog for model selection, constraints & outputs
        ├── LayerSwitcher.ts                    [UNCHANGED]
        ├── TabBar.ts                           [UNCHANGED]
        └── StatusBar.ts                        [UPDATED]   Show active [x1, x2] range bounds & Range tool telemetry


## v0.4.1

x_wl/
├── index.html
├── package.json                                  # [MODIFIED] Add katex & @types/katex
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.ts                                   # [MODIFIED] ResizeObserver for full-bleed #graph-stage
    ├── styles.css                                # [MODIFIED] Zero-padding stage + bordered tabs & close buttons
    │
    ├── core/
    │   ├── coordinates.ts                        # [MODIFIED] width/height on LegendNode & TableNode, resize handles, layerRects
    │   ├── PlotFactory.ts
    │   ├── ProjectStore.ts
    │   └── types.ts
    │
    ├── engines/
    │   ├── analysis/
    │   │   ├── AnalysisRunner.ts
    │   │   ├── CustomFunctionEvaluator.ts        # [NEW] Safe AST parser, parameter extractor & closure compiler
    │   │   ├── LinearFit.ts
    │   │   ├── NonlinearFit.ts                   # [MODIFIED] 'custom' equation support in Levenberg-Marquardt
    │   │   └── SignalCalculus.ts
    │   │
    │   ├── canvas/
    │   │   ├── Canvas2DRenderer.ts               # [MODIFIED] Strict ctx.clip() per layerRect + KaTeX rendering
    │   │   ├── LatexTextRenderer.ts              # [NEW] KaTeX HTML-to-SVG rasterizer & image cache
    │   │   ├── PngExporter.ts                    # [MODIFIED] Render cached KaTeX formulas at 300 DPI
    │   │   └── SvgExporter.ts                    # [MODIFIED] <clipPath></clippath> definitions for zoomed data layers
    │   │
    │   ├── data/
    │   │   ├── CsvImporter.ts
    │   │   ├── DataStore.ts
    │   │   ├── FormulaEvaluator.ts
    │   │   └── ProjectSerializer.ts
    │   │
    │   ├── interaction/
    │   │   └── PointerController.ts              # [MODIFIED] Continuous curve projection + Legend/Table resize drag
    │   │
    │   ├── plotting/
    │   │   └── compileScene.ts                   # [MODIFIED] Bar clipping, resizable boxes/handles, Data Reader HUD
    │   │
    │   └── property/
    │       └── StyleResolver.ts
    │
    └── ui/
        ├── AnalysisDialog.ts                     # [MODIFIED] Custom equation input + dynamic parameter table
        ├── LayerSwitcher.ts
        ├── LeftToolbar.ts
        ├── MenuBar.ts
        ├── PlotBar.ts
        ├── PropertyInspector.ts
        ├── StatusBar.ts                          # [MODIFIED] Live continuous (X, Y) readout in Data Reader mode
        ├── TabBar.ts
        └── WorkbookGrid.ts
