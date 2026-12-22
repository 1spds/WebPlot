import type { DisplayList, RenderPrimitive } from '../../core/coordinates';
import { drawSmartText } from './LatexTextRenderer';

export class Canvas2DRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private lastDisplayList: DisplayList | null = null;
  private repaintQueued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to initialize 2D canvas rendering context.');
    }
    this.ctx = context;
  }

  private scheduleRepaint = (): void => {
    if (this.repaintQueued || !this.lastDisplayList) return;
    this.repaintQueued = true;
    requestAnimationFrame(() => {
      this.repaintQueued = false;
      if (this.lastDisplayList) {
        this.render(this.lastDisplayList);
      }
    });
  };

  public resize(
    width: number,
    height: number,
    dpr = window.devicePixelRatio || 1
  ): void {
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  public render(displayList: DisplayList, dpr = window.devicePixelRatio || 1): void {
    this.lastDisplayList = displayList;
    const targetW = Math.round(displayList.pageWidth * dpr);
    const targetH = Math.round(displayList.pageHeight * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, displayList.pageWidth, displayList.pageHeight);

    for (const prim of displayList.primitives) {
      const clipRect =
        prim.clipToLayer && prim.layerId
          ? displayList.layerRects?.[prim.layerId]
          : undefined;

      if (clipRect) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
        ctx.clip();
      }

      this.drawPrimitive(ctx, prim);

      if (clipRect) {
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawPrimitive(
    ctx: CanvasRenderingContext2D,
    prim: RenderPrimitive
  ): void {
    switch (prim.kind) {
      case 'rect': {
        ctx.save();
        if (prim.lineDash) ctx.setLineDash(prim.lineDash);
        if (prim.fill && prim.fill !== 'none') {
          ctx.fillStyle = prim.fill;
          ctx.fillRect(prim.x, prim.y, prim.width, prim.height);
        }
        if (prim.stroke && prim.stroke !== 'none' && (prim.strokeWidth ?? 1) > 0) {
          ctx.strokeStyle = prim.stroke;
          ctx.lineWidth = prim.strokeWidth ?? 1;
          ctx.strokeRect(prim.x, prim.y, prim.width, prim.height);
        }
        ctx.restore();
        break;
      }

      case 'line': {
        ctx.save();
        if (prim.lineDash) ctx.setLineDash(prim.lineDash);
        ctx.strokeStyle = prim.stroke;
        ctx.lineWidth = prim.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(prim.x1, prim.y1);
        ctx.lineTo(prim.x2, prim.y2);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'arrow': {
        ctx.save();
        if (prim.lineDash) ctx.setLineDash(prim.lineDash);
        ctx.strokeStyle = prim.stroke;
        ctx.fillStyle = prim.stroke;
        ctx.lineWidth = prim.strokeWidth;

        ctx.beginPath();
        ctx.moveTo(prim.x1, prim.y1);
        ctx.lineTo(prim.x2, prim.y2);
        ctx.stroke();

        const angle = Math.atan2(prim.y2 - prim.y1, prim.x2 - prim.x1);
        const head = prim.headSize;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(prim.x2, prim.y2);
        ctx.lineTo(
          prim.x2 - head * Math.cos(angle - Math.PI / 6),
          prim.y2 - head * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
          prim.x2 - head * Math.cos(angle + Math.PI / 6),
          prim.y2 - head * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'polyline': {
        const pts = prim.points;
        if (pts.length < 4) break;
        ctx.save();
        if (prim.lineDash) ctx.setLineDash(prim.lineDash);
        ctx.strokeStyle = prim.stroke;
        ctx.lineWidth = prim.strokeWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) {
          ctx.lineTo(pts[i], pts[i + 1]);
        }
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'polygon': {
        const pts = prim.points;
        if (pts.length < 6) break;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) {
          ctx.lineTo(pts[i], pts[i + 1]);
        }
        ctx.closePath();

        if (prim.fill && prim.fill !== 'none') {
          ctx.fillStyle = prim.fill;
          ctx.fill();
        }
        if (prim.stroke && prim.stroke !== 'none' && (prim.strokeWidth ?? 1) > 0) {
          ctx.strokeStyle = prim.stroke;
          ctx.lineWidth = prim.strokeWidth ?? 1;
          ctx.stroke();
        }
        ctx.restore();
        break;
      }

      case 'circle': {
        ctx.save();
        ctx.beginPath();
        ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
        if (prim.fill && prim.fill !== 'none') {
          ctx.fillStyle = prim.fill;
          ctx.fill();
        }
        if (prim.stroke && prim.stroke !== 'none' && (prim.strokeWidth ?? 1) > 0) {
          ctx.strokeStyle = prim.stroke;
          ctx.lineWidth = prim.strokeWidth ?? 1;
          ctx.stroke();
        }
        ctx.restore();
        break;
      }

      case 'text': {
        drawSmartText(ctx, prim, this.scheduleRepaint);
        break;
      }

      case 'handle': {
        const half = prim.size / 2;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.fillRect(prim.x - half, prim.y - half, prim.size, prim.size);
        ctx.strokeRect(prim.x - half, prim.y - half, prim.size, prim.size);
        ctx.restore();
        break;
      }
    }
  }
}
