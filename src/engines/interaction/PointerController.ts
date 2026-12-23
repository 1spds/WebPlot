import {
  AnchorPoint,
  AnnotationNode,
  DisplayList,
  forwardScale,
  GraphLayer,
  HandleKind,
  HandlePrimitive,
  inverseScale,
  pageToAnchorSpace,
  RenderPrimitive,
  resolveAnchorToPage,
} from '../../core/coordinates';
import { ProjectStore } from '../../core/ProjectStore';
import { DataStore } from '../data/DataStore';

export interface PointerControllerOptions {
  canvas: HTMLCanvasElement;
  store: ProjectStore;
  dataStore: DataStore;
  getDisplayList: () => DisplayList | null;
  onCursorDataMove?: (info: {
    layerId: string;
    dataX: number;
    dataY: number;
    snappedSeries?: string;
  } | null) => void;
}

type DragSession =
  | {
      mode: 'pan';
      layerId: string;
      startPageX: number;
      startPageY: number;
      origXMin: number;
      origXMax: number;
      origYMin: number;
      origYMax: number;
    }
  | {
      mode: 'zoom-rect';
      layerId: string;
      startPageX: number;
      startPageY: number;
    }
  | {
      mode: 'range';
      graphId: string;
      layerId: string;
      anchorX: number;
    }
  | {
      mode: 'draw-connector';
      kind: 'arrow' | 'line';
      layerId: string;
      startAnchor: AnchorPoint;
    }
  | {
      mode: 'move-box';
      layerId: string;
      nodeId: string;
      offsetPageX: number;
      offsetPageY: number;
    }
  | {
      mode: 'handle';
      layerId: string;
      nodeId: string;
      handleKind: HandleKind;
      origWidth: number;
      origHeight: number;
      startPageX: number;
      startPageY: number;
    }
  | {
      mode: 'surface-rotate'; layerId: string; seriesId: string;
      startPageX: number; startPageY: number; startAzimuth: number; startElevation: number;
    };

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { distSq: number; t: number; projX: number; projY: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    const ex = px - ax;
    const ey = py - ay;
    return { distSq: ex * ex + ey * ey, t: 0, projX: ax, projY: ay };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return { distSq: ex * ex + ey * ey, t, projX, projY };
}

export class PointerController {
  private canvas: HTMLCanvasElement;
  private store: ProjectStore;
  private dataStore: DataStore;
  private getDisplayList: () => DisplayList | null;
  private onCursorDataMove?: PointerControllerOptions['onCursorDataMove'];

  private drag: DragSession | null = null;
  private spacePressed = false;
  private zoomBoxEl: HTMLDivElement;
  private inlineEditor: HTMLInputElement | null = null;
  private unsubscribeStore: () => void;

  constructor(options: PointerControllerOptions) {
    this.canvas = options.canvas;
    this.store = options.store;
    this.dataStore = options.dataStore;
    this.getDisplayList = options.getDisplayList;
    this.onCursorDataMove = options.onCursorDataMove;

    this.zoomBoxEl = document.createElement('div');
    this.zoomBoxEl.className = 'ow-zoom-marquee';
    this.zoomBoxEl.style.display = 'none';
    const parent = this.canvas.parentElement ?? document.body;
    if (getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }
    parent.appendChild(this.zoomBoxEl);

    this.bindEvents();
    this.unsubscribeStore = this.store.subscribe((reason) => {
      if (reason === 'tool') {
        this.drag = null;
        this.hideZoomMarquee();
        this.updateCursor();
      }
    });
  }

  public destroy(): void {
    this.unsubscribeStore();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.zoomBoxEl.remove();
    this.closeInlineEditor(false);
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private updateCursor(): void {
    if (this.spacePressed) {
      this.canvas.style.cursor = this.drag ? 'grabbing' : 'grab';
      return;
    }
    const tool = this.store.getActiveTool();
    switch (tool) {
      case 'data-reader':
      case 'data-highlight':
      case 'draw-arrow':
      case 'draw-line':
        this.canvas.style.cursor = 'crosshair';
        break;
      case 'range-select':
      case 'scale-in':
        this.canvas.style.cursor = 'col-resize';
        break;
      case 'scale-out': this.canvas.style.cursor = 'zoom-out'; break;
      case 'surface-rotate': this.canvas.style.cursor = 'grab'; break;
      case 'add-text':
      case 'add-equation':
        this.canvas.style.cursor = 'text';
        break;
      default:
        this.canvas.style.cursor = this.drag?.mode === 'pan' ? 'grabbing' : 'default';
    }
  }

  private clientToPage(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const graph = this.store.getActiveGraph();
    const gW = graph?.width ?? 900;
    const gH = graph?.height ?? 580;
    const scaleX = rect.width > 0 ? gW / rect.width : 1;
    const scaleY = rect.height > 0 ? gH / rect.height : 1;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  private findLayerAt(pt: { x: number; y: number }): GraphLayer | undefined {
    const graph = this.store.getActiveGraph();
    if (!graph) return undefined;
    for (let i = graph.layers.length - 1; i >= 0; i--) {
      const l = graph.layers[i];
      if (
        pt.x >= l.rect.x &&
        pt.x <= l.rect.x + l.rect.width &&
        pt.y >= l.rect.y &&
        pt.y <= l.rect.y + l.rect.height
      ) {
        return l;
      }
    }
    return undefined;
  }

  private pageToData(
    layer: GraphLayer,
    pageX: number,
    pageY: number
  ): { x: number; y: number } {
    const u = (pageX - layer.rect.x) / Math.max(1, layer.rect.width);
    const v = 1 - (pageY - layer.rect.y) / Math.max(1, layer.rect.height);
    return {
      x: inverseScale(u, layer.xAxis),
      y: inverseScale(v, layer.yAxis),
    };
  }

  private hitTestHandle(pt: { x: number; y: number }): HandlePrimitive | null {
    const dl = this.getDisplayList();
    if (!dl) return null;
    for (let i = dl.primitives.length - 1; i >= 0; i--) {
      const prim = dl.primitives[i];
      if (prim.kind !== 'handle') continue;
      const tol = Math.max(7, prim.size * 0.95);
      if (Math.abs(pt.x - prim.x) <= tol && Math.abs(pt.y - prim.y) <= tol) {
        return prim;
      }
    }
    return null;
  }

  private hitTestPrimitive(pt: { x: number; y: number }): RenderPrimitive | null {
    const dl = this.getDisplayList();
    if (!dl) return null;

    // 1. Annotations (legends, tables, text, lines, arrows) top-down
    for (let i = dl.primitives.length - 1; i >= 0; i--) {
      const prim = dl.primitives[i];
      if (prim.role !== 'annotation') continue;

      if (prim.kind === 'rect') {
        if (
          pt.x >= prim.x &&
          pt.x <= prim.x + prim.width &&
          pt.y >= prim.y &&
          pt.y <= prim.y + prim.height
        ) {
          return prim;
        }
      } else if (prim.kind === 'text') {
        const approxW = Math.max(36, prim.text.length * 7.5);
        if (
          pt.x >= prim.x - 4 &&
          pt.x <= prim.x + approxW + 4 &&
          Math.abs(pt.y - prim.y) <= 13
        ) {
          return prim;
        }
      } else if (prim.kind === 'line' || prim.kind === 'arrow') {
        const res = pointToSegmentDistSq(
          pt.x,
          pt.y,
          prim.x1,
          prim.y1,
          prim.x2,
          prim.y2
        );
        if (res.distSq <= 49) return prim;
      }
    }

    // 2. Data series curves & markers
    for (let i = dl.primitives.length - 1; i >= 0; i--) {
      const prim = dl.primitives[i];
      if (prim.role !== 'data') continue;

      if (prim.kind === 'circle') {
        const dx = pt.x - prim.cx;
        const dy = pt.y - prim.cy;
        const r = prim.radius + 5;
        if (dx * dx + dy * dy <= r * r) return prim;
      } else if (prim.kind === 'polyline') {
        const pts = prim.points;
        for (let k = 0; k < pts.length - 2; k += 2) {
          const res = pointToSegmentDistSq(
            pt.x,
            pt.y,
            pts[k],
            pts[k + 1],
            pts[k + 2],
            pts[k + 3]
          );
          if (res.distSq <= 36) return prim;
        }
      } else if (prim.kind === 'rect') {
        if (
          pt.x >= prim.x &&
          pt.x <= prim.x + prim.width &&
          pt.y >= prim.y &&
          pt.y <= prim.y + prim.height
        ) {
          return prim;
        }
      }
    }

    return null;
  }

  private hitTestRangeEdge(
    pt: { x: number; y: number },
    graphId: string,
    layer: GraphLayer
  ): 'x1' | 'x2' | null {
    const range = this.store.getRangeSelection(graphId, layer.id);
    if (!range) return null;
    if (pt.y < layer.rect.y || pt.y > layer.rect.y + layer.rect.height) {
      return null;
    }
    const px1 =
      layer.rect.x + forwardScale(range.x1, layer.xAxis) * layer.rect.width;
    const px2 =
      layer.rect.x + forwardScale(range.x2, layer.xAxis) * layer.rect.width;
    if (Math.abs(pt.x - px1) <= 6) return 'x1';
    if (Math.abs(pt.x - px2) <= 6) return 'x2';
    return null;
  }

  private projectOntoNearestCurve(
    layer: GraphLayer,
    pt: { x: number; y: number }
  ): {
    pageX: number;
    pageY: number;
    dataX: number;
    dataY: number;
    seriesName: string;
  } {
    let bestDistSq = Infinity;
    let bestResult: {
      pageX: number;
      pageY: number;
      dataX: number;
      dataY: number;
      seriesName: string;
    } | null = null;

    for (const series of layer.series) {
      const xArr = this.dataStore.getColumn(series.xCol);
      const yArr = this.dataStore.getColumn(series.yCol);
      if (!xArr || !yArr) continue;

      const count = Math.min(xArr.length, yArr.length);
      let prevPx = NaN;
      let prevPy = NaN;
      let prevXv = NaN;
      let prevYv = NaN;

      for (let i = 0; i < count; i++) {
        const xv = xArr[i];
        const yv = yArr[i];
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
          prevPx = NaN;
          continue;
        }

        const u = forwardScale(xv, layer.xAxis);
        const v = forwardScale(yv, layer.yAxis);
        const px = layer.rect.x + u * layer.rect.width;
        const py = layer.rect.y + (1 - v) * layer.rect.height;

        const dx = pt.x - px;
        const dy = pt.y - py;
        const vDistSq = dx * dx + dy * dy;
        if (vDistSq < bestDistSq) {
          bestDistSq = vDistSq;
          bestResult = {
            pageX: px,
            pageY: py,
            dataX: xv,
            dataY: yv,
            seriesName: series.name,
          };
        }

        if (
          series.plotType !== 'scatter' &&
          series.plotType !== 'column' &&
          Number.isFinite(prevPx)
        ) {
          const seg = pointToSegmentDistSq(pt.x, pt.y, prevPx, prevPy, px, py);
          if (seg.distSq < bestDistSq) {
            bestDistSq = seg.distSq;
            const interpX = prevXv + seg.t * (xv - prevXv);
            const interpY = prevYv + seg.t * (yv - prevYv);
            bestResult = {
              pageX: seg.projX,
              pageY: seg.projY,
              dataX: interpX,
              dataY: interpY,
              seriesName: series.name,
            };
          }
        }

        prevPx = px;
        prevPy = py;
        prevXv = xv;
        prevYv = yv;
      }
    }

    if (bestResult) return bestResult;

    const fallback = this.pageToData(layer, pt.x, pt.y);
    return {
      pageX: pt.x,
      pageY: pt.y,
      dataX: fallback.x,
      dataY: fallback.y,
      seriesName: layer.name ?? 'Layer',
    };
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 1) return;
    this.closeInlineEditor(true);

    const graph = this.store.getActiveGraph();
    if (!graph) return;

    const pt = this.clientToPage(e.clientX, e.clientY);
    const hoveredLayer = this.findLayerAt(pt);
    if (hoveredLayer && graph.activeLayerId !== hoveredLayer.id) {
      this.store.setActiveLayer(hoveredLayer.id);
    }

    const activeLayer = hoveredLayer ?? this.store.getActiveLayer();
    const tool = this.store.getActiveTool();

    if (tool === 'data-highlight') {
      if (!activeLayer) return;
      const nearest = this.nearestDataPoint(activeLayer, pt);
      if (nearest) {
        this.store.togglePointHighlight(nearest.seriesId, nearest.index);
        this.store.setSelectedNode(nearest.seriesId);
      }
      return;
    }
    if (tool === 'surface-rotate') {
      const surface = activeLayer?.series.find((series) => series.plotType === 'surface');
      if (!activeLayer || !surface) return;
      this.store.beginTransaction();
      this.drag = { mode: 'surface-rotate', layerId: activeLayer.id, seriesId: surface.id, startPageX: pt.x, startPageY: pt.y, startAzimuth: surface.surfaceAzimuth ?? -0.7, startElevation: surface.surfaceElevation ?? 0.65 };
      this.updateCursor(); return;
    }

    if (tool === 'scale-out') {
      if (activeLayer) this.store.zoomOut(activeLayer.id);
      return;
    }
    if (tool === 'scale-in') {
      if (!activeLayer) return;
      this.drag = { mode: 'zoom-rect', layerId: activeLayer.id, startPageX: pt.x, startPageY: pt.y };
      this.showZoomMarquee(pt.x, pt.y, 0, 0);
      return;
    }

    // Middle-click, Spacebar-drag, or Shift+drag marquee zoom
    if (e.button === 1 || this.spacePressed) {
      if (!activeLayer) return;
      this.store.beginTransaction();
      this.drag = {
        mode: 'pan',
        layerId: activeLayer.id,
        startPageX: pt.x,
        startPageY: pt.y,
        origXMin: activeLayer.xAxis.min,
        origXMax: activeLayer.xAxis.max,
        origYMin: activeLayer.yAxis.min,
        origYMax: activeLayer.yAxis.max,
      };
      this.updateCursor();
      return;
    }

    if (tool === 'select') {
      // 1. Check selection handles
      const handle = this.hitTestHandle(pt);
      if (handle && handle.layerId) {
        const layer =
          graph.layers.find((l) => l.id === handle.layerId) ?? activeLayer;
        if (layer) {
          const ann = layer.annotations.find((a) => a.id === handle.nodeId);
          const origWidth =
            ann && (ann.type === 'legend' || ann.type === 'table')
              ? (ann.width ?? 160)
              : 160;
          const origHeight =
            ann && (ann.type === 'legend' || ann.type === 'table')
              ? (ann.height ?? 72)
              : 72;

          this.store.beginTransaction();
          this.drag = {
            mode: 'handle',
            layerId: layer.id,
            nodeId: handle.nodeId,
            handleKind: handle.handleKind,
            origWidth,
            origHeight,
            startPageX: pt.x,
            startPageY: pt.y,
          };
          return;
        }
      }

      // 2. Check [x1, x2] range cursor edges
      if (hoveredLayer) {
        const edge = this.hitTestRangeEdge(pt, graph.id, hoveredLayer);
        if (edge) {
          const range = this.store.getRangeSelection(graph.id, hoveredLayer.id)!;
          this.drag = {
            mode: 'range',
            graphId: graph.id,
            layerId: hoveredLayer.id,
            anchorX: edge === 'x1' ? range.x2 : range.x1,
          };
          return;
        }
      }

      // 3. Check scene primitives (annotations or series)
      const hit = this.hitTestPrimitive(pt);
      if (hit) {
        if (hit.layerId && graph.activeLayerId !== hit.layerId) {
          this.store.setActiveLayer(hit.layerId);
        }
        this.store.setSelectedNode(hit.nodeId);

        if (hit.role === 'annotation' && hit.layerId) {
          const layer = graph.layers.find((l) => l.id === hit.layerId);
          const ann = layer?.annotations.find((a) => a.id === hit.nodeId);
          if (
            layer &&
            ann &&
            (ann.type === 'text' || ann.type === 'legend' || ann.type === 'table')
          ) {
            const origin = resolveAnchorToPage(ann.anchor, layer);
            this.store.beginTransaction();
            this.drag = {
              mode: 'move-box',
              layerId: layer.id,
              nodeId: ann.id,
              offsetPageX: pt.x - origin.x,
              offsetPageY: pt.y - origin.y,
            };
          }
        }
        return;
      }

      // 4. Empty layer click: clear selection; Shift+drag zooms, plain drag pans
      this.store.setSelectedNode(null);
      if (hoveredLayer) {
        if (e.shiftKey) {
          this.drag = {
            mode: 'zoom-rect',
            layerId: hoveredLayer.id,
            startPageX: pt.x,
            startPageY: pt.y,
          };
          this.showZoomMarquee(pt.x, pt.y, 0, 0);
        } else {
          this.store.beginTransaction();
          this.drag = {
            mode: 'pan',
            layerId: hoveredLayer.id,
            startPageX: pt.x,
            startPageY: pt.y,
            origXMin: hoveredLayer.xAxis.min,
            origXMax: hoveredLayer.xAxis.max,
            origYMin: hoveredLayer.yAxis.min,
            origYMax: hoveredLayer.yAxis.max,
          };
          this.updateCursor();
        }
      }
      return;
    }

    if (tool === 'range-select') {
      if (!activeLayer) return;
      const u = Math.max(
        0,
        Math.min(
          1,
          (pt.x - activeLayer.rect.x) / Math.max(1, activeLayer.rect.width)
        )
      );
      const startX = inverseScale(u, activeLayer.xAxis);
      this.drag = {
        mode: 'range',
        graphId: graph.id,
        layerId: activeLayer.id,
        anchorX: startX,
      };
      this.store.setRangeSelection({
        graphId: graph.id,
        layerId: activeLayer.id,
        x1: startX,
        x2: startX,
      });
      return;
    }

    if (tool === 'data-reader') {
      if (!activeLayer) return;
      const snap = this.projectOntoNearestCurve(activeLayer, pt);
      this.store.setPreview({
        kind: 'crosshair',
        layerId: activeLayer.id,
        pageX: snap.pageX,
        pageY: snap.pageY,
        dataX: snap.dataX,
        dataY: snap.dataY,
        seriesName: snap.seriesName,
      });
      this.onCursorDataMove?.({
        layerId: activeLayer.id,
        dataX: snap.dataX,
        dataY: snap.dataY,
        snappedSeries: snap.seriesName,
      });
      return;
    }

    if (tool === 'add-text' || tool === 'add-equation') {
      if (!activeLayer) return;
      const anchor = pageToAnchorSpace(pt, 'layer', activeLayer);
      const newTextNode: AnnotationNode = {
        id: `ann-text-${Date.now()}`,
        type: 'text',
        anchor,
        text: tool === 'add-equation' ? '$f(x)$' : 'Label',
      };
      this.store.addAnnotation(activeLayer.id, newTextNode, true);
      this.openInlineTextEditor(pt.x, pt.y, newTextNode.text, (nextText) => {
        if (nextText.trim()) {
          this.store.mutateGraph((g) => {
            const l = g.layers.find((item) => item.id === activeLayer.id);
            const t = l?.annotations.find((a) => a.id === newTextNode.id);
            if (t && t.type === 'text') t.text = nextText.trim();
          });
        } else {
          this.store.deleteNode(newTextNode.id);
        }
      });
      this.store.setActiveTool('select');
      return;
    }

    if (tool === 'draw-arrow' || tool === 'draw-line') {
      if (!activeLayer) return;
      const startAnchor = pageToAnchorSpace(pt, 'layer', activeLayer);
      this.drag = {
        mode: 'draw-connector',
        kind: tool === 'draw-arrow' ? 'arrow' : 'line',
        layerId: activeLayer.id,
        startAnchor,
      };
    }
  };

  private nearestDataPoint(layer: GraphLayer, pt: { x: number; y: number }): { seriesId: string; index: number } | null {
    let best = 14 * 14; let result: { seriesId: string; index: number } | null = null;
    for (const series of layer.series) {
      const xs = this.dataStore.getColumn(series.xCol); const ys = this.dataStore.getColumn(series.yCol);
      if (!xs || !ys) continue;
      for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
        if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) continue;
        const x = layer.rect.x + forwardScale(xs[i], layer.xAxis) * layer.rect.width;
        const y = layer.rect.y + (1 - forwardScale(ys[i], layer.yAxis)) * layer.rect.height;
        const dist = (pt.x - x) ** 2 + (pt.y - y) ** 2;
        if (dist < best) { best = dist; result = { seriesId: series.id, index: i }; }
      }
    }
    return result;
  }

  private onPointerMove = (e: PointerEvent): void => {
    const graph = this.store.getActiveGraph();
    if (!graph) return;
    const pt = this.clientToPage(e.clientX, e.clientY);

    if (!this.drag) {
      const hoveredLayer = this.findLayerAt(pt);
      if (hoveredLayer) {
        if (this.store.getActiveTool() === 'data-reader') {
          const snap = this.projectOntoNearestCurve(hoveredLayer, pt);
          this.store.setPreview({
            kind: 'crosshair',
            layerId: hoveredLayer.id,
            pageX: snap.pageX,
            pageY: snap.pageY,
            dataX: snap.dataX,
            dataY: snap.dataY,
            seriesName: snap.seriesName,
          });
          this.onCursorDataMove?.({
            layerId: hoveredLayer.id,
            dataX: snap.dataX,
            dataY: snap.dataY,
            snappedSeries: snap.seriesName,
          });
        } else {
          const dataPt = this.pageToData(hoveredLayer, pt.x, pt.y);
          this.onCursorDataMove?.({
            layerId: hoveredLayer.id,
            dataX: dataPt.x,
            dataY: dataPt.y,
          });

          if (this.store.getActiveTool() === 'select') {
            const handle = this.hitTestHandle(pt);
            if (handle) {
              if (handle.handleKind === 'resize-e') {
                this.canvas.style.cursor = 'ew-resize';
              } else if (handle.handleKind === 'resize-s') {
                this.canvas.style.cursor = 'ns-resize';
              } else if (handle.handleKind === 'resize-se') {
                this.canvas.style.cursor = 'nwse-resize';
              } else {
                this.canvas.style.cursor = 'move';
              }
            } else if (this.hitTestRangeEdge(pt, graph.id, hoveredLayer)) {
              this.canvas.style.cursor = 'col-resize';
            } else {
              this.updateCursor();
            }
          }
        }
      } else {
        this.onCursorDataMove?.(null);
      }
      return;
    }

    const drag = this.drag;

    if (drag.mode === 'pan') {
      this.store.updateLive((g) => {
        const layer = g.layers.find((l) => l.id === drag.layerId);
        if (!layer) return;
        const du = -(pt.x - drag.startPageX) / Math.max(1, layer.rect.width);
        const dv = (pt.y - drag.startPageY) / Math.max(1, layer.rect.height);

        const tempX = { ...layer.xAxis, min: drag.origXMin, max: drag.origXMax };
        const tempY = { ...layer.yAxis, min: drag.origYMin, max: drag.origYMax };

        layer.xAxis.min = inverseScale(du, tempX);
        layer.xAxis.max = inverseScale(1 + du, tempX);
        layer.yAxis.min = inverseScale(dv, tempY);
        layer.yAxis.max = inverseScale(1 + dv, tempY);
      });
      return;
    }

    if (drag.mode === 'zoom-rect') {
      const x = Math.min(drag.startPageX, pt.x);
      const y = Math.min(drag.startPageY, pt.y);
      const w = Math.abs(pt.x - drag.startPageX);
      const h = Math.abs(pt.y - drag.startPageY);
      this.showZoomMarquee(x, y, w, h);
      return;
    }

    if (drag.mode === 'range') {
      const layer = graph.layers.find((l) => l.id === drag.layerId);
      if (!layer) return;
      const u = Math.max(
        0,
        Math.min(1, (pt.x - layer.rect.x) / Math.max(1, layer.rect.width))
      );
      const curX = inverseScale(u, layer.xAxis);
      this.store.setRangeSelection({
        graphId: drag.graphId,
        layerId: drag.layerId,
        x1: Math.min(drag.anchorX, curX),
        x2: Math.max(drag.anchorX, curX),
      });
      return;
    }

    if (drag.mode === 'draw-connector') {
      const layer = graph.layers.find((l) => l.id === drag.layerId);
      if (!layer) return;
      const endAnchor = pageToAnchorSpace(pt, 'layer', layer);
      this.store.setPreview({
        kind: drag.kind,
        layerId: layer.id,
        start: drag.startAnchor,
        end: endAnchor,
      });
      return;
    }

    if (drag.mode === 'move-box') {
      this.store.updateLive((g) => {
        const layer = g.layers.find((l) => l.id === drag.layerId);
        const ann = layer?.annotations.find((a) => a.id === drag.nodeId);
        if (
          layer &&
          ann &&
          (ann.type === 'text' || ann.type === 'legend' || ann.type === 'table')
        ) {
          const nextOrigin = {
            x: pt.x - drag.offsetPageX,
            y: pt.y - drag.offsetPageY,
          };
          ann.anchor = pageToAnchorSpace(nextOrigin, ann.anchor.space, layer);
        }
      });
      return;
    }

    if (drag.mode === 'handle') {
      this.store.updateLive((g) => {
        const layer = g.layers.find((l) => l.id === drag.layerId);
        const ann = layer?.annotations.find((a) => a.id === drag.nodeId);
        if (!layer || !ann) return;

        const dx = pt.x - drag.startPageX;
        const dy = pt.y - drag.startPageY;

        if (ann.type === 'legend' || ann.type === 'table') {
          const minW = ann.type === 'table' ? 120 : 96;
          const minH = ann.type === 'table' ? 44 : 36;

          if (drag.handleKind === 'anchor') {
            ann.anchor = pageToAnchorSpace(pt, ann.anchor.space, layer);
          } else if (drag.handleKind === 'resize-e') {
            ann.width = Math.max(minW, Math.round(drag.origWidth + dx));
          } else if (drag.handleKind === 'resize-s') {
            ann.height = Math.max(minH, Math.round(drag.origHeight + dy));
          } else if (drag.handleKind === 'resize-se') {
            ann.width = Math.max(minW, Math.round(drag.origWidth + dx));
            ann.height = Math.max(minH, Math.round(drag.origHeight + dy));
          }
          return;
        }

        if (ann.type === 'text' && drag.handleKind === 'anchor') {
          ann.anchor = pageToAnchorSpace(pt, ann.anchor.space, layer);
          return;
        }

        if (ann.type === 'line' || ann.type === 'arrow') {
          if (drag.handleKind === 'start') {
            ann.start = pageToAnchorSpace(pt, ann.start.space, layer);
          } else if (drag.handleKind === 'end') {
            ann.end = pageToAnchorSpace(pt, ann.end.space, layer);
          }
        }
      });
      return;
    }

    if (drag.mode === 'surface-rotate') {
      this.store.updateLive((g) => {
        const surface = g.layers.find((layer) => layer.id === drag.layerId)?.series.find((series) => series.id === drag.seriesId);
        if (!surface) return;
        surface.surfaceAzimuth = drag.startAzimuth + (pt.x - drag.startPageX) / 180;
        surface.surfaceElevation = Math.max(-1.35, Math.min(1.35, drag.startElevation + (pt.y - drag.startPageY) / 180));
      });
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.drag) return;
    const pt = this.clientToPage(e.clientX, e.clientY);
    const session = this.drag;
    this.drag = null;
    this.hideZoomMarquee();
    this.updateCursor();

    if (
      session.mode === 'pan' ||
      session.mode === 'move-box' ||
      session.mode === 'handle' ||
      session.mode === 'surface-rotate'
    ) {
      this.store.commitTransaction();
      return;
    }

    if (session.mode === 'zoom-rect') {
      const x1 = Math.min(session.startPageX, pt.x);
      const x2 = Math.max(session.startPageX, pt.x);
      const y1 = Math.min(session.startPageY, pt.y);
      const y2 = Math.max(session.startPageY, pt.y);

      if (x2 - x1 > 8 && y2 - y1 > 8) {
        const zoomLayer = this.store.getActiveGraph()?.layers.find((layer) => layer.id === session.layerId);
        if (zoomLayer) this.store.pushZoomHistory(zoomLayer);
        this.store.mutateGraph((g) => {
          const layer = g.layers.find((l) => l.id === session.layerId);
          if (!layer) return;
          const uMin = Math.max(
            0,
            (x1 - layer.rect.x) / Math.max(1, layer.rect.width)
          );
          const uMax = Math.min(
            1,
            (x2 - layer.rect.x) / Math.max(1, layer.rect.width)
          );
          const vMin = Math.max(
            0,
            1 - (y2 - layer.rect.y) / Math.max(1, layer.rect.height)
          );
          const vMax = Math.min(
            1,
            1 - (y1 - layer.rect.y) / Math.max(1, layer.rect.height)
          );

          if (uMax > uMin + 1e-4 && vMax > vMin + 1e-4) {
            layer.xAxis.min = inverseScale(uMin, layer.xAxis);
            layer.xAxis.max = inverseScale(uMax, layer.xAxis);
            layer.yAxis.min = inverseScale(vMin, layer.yAxis);
            layer.yAxis.max = inverseScale(vMax, layer.yAxis);
          }
        });
      }
      return;
    }

    if (session.mode === 'draw-connector') {
      this.store.setPreview(null);
      const graph = this.store.getActiveGraph();
      const layer = graph?.layers.find((l) => l.id === session.layerId);
      if (layer) {
        const startPt = resolveAnchorToPage(session.startAnchor, layer);
        if (Math.hypot(pt.x - startPt.x, pt.y - startPt.y) > 6) {
          const endAnchor = pageToAnchorSpace(pt, 'layer', layer);
          const newAnn: AnnotationNode = {
            id: `ann-${session.kind}-${Date.now()}`,
            type: session.kind,
            start: session.startAnchor,
            end: endAnchor,
          };
          this.store.addAnnotation(layer.id, newAnn, true);
        }
      }
      this.store.setActiveTool('select');
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const graph = this.store.getActiveGraph();
    if (!graph) return;
    const pt = this.clientToPage(e.clientX, e.clientY);
    const hit = this.hitTestPrimitive(pt);

    if (hit && hit.role === 'annotation' && hit.layerId) {
      const layer = graph.layers.find((l) => l.id === hit.layerId);
      const ann = layer?.annotations.find((a) => a.id === hit.nodeId);
      if (layer && ann && ann.type === 'text') {
        const pos = resolveAnchorToPage(ann.anchor, layer);
        this.openInlineTextEditor(pos.x, pos.y, ann.text, (nextText) => {
          if (nextText.trim()) {
            this.store.mutateGraph((g) => {
              const l = g.layers.find((item) => item.id === layer.id);
              const t = l?.annotations.find((a) => a.id === ann.id);
              if (t && t.type === 'text') t.text = nextText.trim();
            });
          }
        });
        return;
      }
    }

    const layer = this.findLayerAt(pt);
    if (layer) {
      this.store.mutateGraph((g) => {
        const target = g.layers.find((l) => l.id === layer.id);
        if (target) this.rescaleLayerAxes(target);
      });
    }
  };

  private onWheel = (e: WheelEvent): void => {
    const graph = this.store.getActiveGraph();
    if (!graph) return;
    const pt = this.clientToPage(e.clientX, e.clientY);
    const layer = this.findLayerAt(pt) ?? this.store.getActiveLayer();
    if (!layer) return;

    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const uCursor = Math.max(
      0,
      Math.min(1, (pt.x - layer.rect.x) / Math.max(1, layer.rect.width))
    );
    const vCursor = Math.max(
      0,
      Math.min(1, 1 - (pt.y - layer.rect.y) / Math.max(1, layer.rect.height))
    );

    this.store.mutateGraph((g) => {
      const target = g.layers.find((l) => l.id === layer.id);
      if (!target) return;

      if (!e.altKey) {
        const u0 = uCursor * (1 - factor);
        const u1 = uCursor + (1 - uCursor) * factor;
        const nextXMin = inverseScale(u0, target.xAxis);
        const nextXMax = inverseScale(u1, target.xAxis);
        if (
          Number.isFinite(nextXMin) &&
          Number.isFinite(nextXMax) &&
          nextXMax > nextXMin
        ) {
          target.xAxis.min = nextXMin;
          target.xAxis.max = nextXMax;
        }
      }

      if (!e.shiftKey) {
        const v0 = vCursor * (1 - factor);
        const v1 = vCursor + (1 - vCursor) * factor;
        const nextYMin = inverseScale(v0, target.yAxis);
        const nextYMax = inverseScale(v1, target.yAxis);
        if (
          Number.isFinite(nextYMin) &&
          Number.isFinite(nextYMax) &&
          nextYMax > nextYMin
        ) {
          target.yAxis.min = nextYMin;
          target.yAxis.max = nextYMax;
        }
      }
    });
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (
      document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement ||
      document.activeElement instanceof HTMLSelectElement
    ) {
      return;
    }

    if (e.code === 'Space' && !this.spacePressed) {
      this.spacePressed = true;
      this.updateCursor();
    }

    if (e.key === 'Escape') {
      this.drag = null;
      this.hideZoomMarquee();
      this.store.setPreview(null);
      this.store.setActiveTool('select');
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spacePressed = false;
      this.updateCursor();
    }
  };

  public rescaleLayerAxes(layer: GraphLayer): void {
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;

    for (const s of layer.series) {
      const xArr = this.dataStore.getColumn(s.xCol);
      const yArr = this.dataStore.getColumn(s.yCol);
      if (!xArr || !yArr) continue;
      const len = Math.min(xArr.length, yArr.length);
      for (let i = 0; i < len; i++) {
        const xv = xArr[i];
        const yv = yArr[i];
        if (Number.isFinite(xv)) {
          if (layer.xAxis.scale !== 'log10' || xv > 0) {
            if (xv < xMin) xMin = xv;
            if (xv > xMax) xMax = xv;
          }
        }
        if (Number.isFinite(yv)) {
          if (layer.yAxis.scale !== 'log10' || yv > 0) {
            if (yv < yMin) yMin = yv;
            if (yv > yMax) yMax = yv;
          }
        }
      }
    }

    if (Number.isFinite(xMin) && Number.isFinite(xMax) && xMax > xMin) {
      if (layer.xAxis.scale === 'log10') {
        layer.xAxis.min = xMin * 0.8;
        layer.xAxis.max = xMax * 1.25;
      } else {
        const pad = (xMax - xMin) * 0.05;
        layer.xAxis.min = xMin - pad;
        layer.xAxis.max = xMax + pad;
      }
    }

    if (Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin) {
      if (layer.yAxis.scale === 'log10') {
        layer.yAxis.min = yMin * 0.8;
        layer.yAxis.max = yMax * 1.25;
      } else {
        const pad = (yMax - yMin) * 0.08;
        layer.yAxis.min = yMin - pad;
        layer.yAxis.max = yMax + pad;
      }
    }
  }

  private showZoomMarquee(x: number, y: number, w: number, h: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const graph = this.store.getActiveGraph();
    const gW = graph?.width ?? 900;
    const gH = graph?.height ?? 580;
    const sx = rect.width / Math.max(1, gW);
    const sy = rect.height / Math.max(1, gH);

    this.zoomBoxEl.style.display = 'block';
    this.zoomBoxEl.style.left = `${this.canvas.offsetLeft + x * sx}px`;
    this.zoomBoxEl.style.top = `${this.canvas.offsetTop + y * sy}px`;
    this.zoomBoxEl.style.width = `${w * sx}px`;
    this.zoomBoxEl.style.height = `${h * sy}px`;
  }

  private hideZoomMarquee(): void {
    this.zoomBoxEl.style.display = 'none';
  }

  private openInlineTextEditor(
    pageX: number,
    pageY: number,
    initialValue: string,
    onCommit: (val: string) => void
  ): void {
    this.closeInlineEditor(false);
    const parent = this.canvas.parentElement ?? document.body;
    const rect = this.canvas.getBoundingClientRect();
    const graph = this.store.getActiveGraph();
    const gW = graph?.width ?? 900;
    const gH = graph?.height ?? 580;
    const sx = rect.width / Math.max(1, gW);
    const sy = rect.height / Math.max(1, gH);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = initialValue;
    input.placeholder = 'Text or $\\LaTeX$...';
    input.className = 'ow-inline-text-editor';
    input.style.left = `${this.canvas.offsetLeft + pageX * sx}px`;
    input.style.top = `${this.canvas.offsetTop + pageY * sy - 14}px`;

    let committed = false;
    const finish = (save: boolean) => {
      if (committed) return;
      committed = true;
      input.remove();
      this.inlineEditor = null;
      if (save) onCommit(input.value);
    };

    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));

    parent.appendChild(input);
    this.inlineEditor = input;
    input.focus();
    input.select();
  }

  private closeInlineEditor(save: boolean): void {
    if (!this.inlineEditor) return;
    if (save) {
      this.inlineEditor.blur();
    } else {
      this.inlineEditor.remove();
      this.inlineEditor = null;
    }
  }
}
