import type {
  DisplayList,
  RenderPrimitive,
  TextAlignMode,
  TextBaselineMode,
} from '../../core/coordinates';
import { formatLatexForSvgText } from './LatexTextRenderer';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mapTextAnchor(align?: TextAlignMode): string {
  switch (align) {
    case 'center':
      return 'middle';
    case 'right':
    case 'end':
      return 'end';
    default:
      return 'start';
  }
}

function mapDominantBaseline(baseline?: TextBaselineMode): string {
  switch (baseline) {
    case 'top':
    case 'hanging':
      return 'text-before-edge';
    case 'middle':
      return 'central';
    case 'bottom':
    case 'ideographic':
      return 'text-after-edge';
    default:
      return 'alphabetic';
  }
}

function dashAttr(dash?: number[]): string {
  return dash && dash.length > 0 ? ` stroke-dasharray="${dash.join(',')}"` : '';
}

function clipAttr(prim: RenderPrimitive, displayList: DisplayList): string {
  if (
    prim.clipToLayer &&
    prim.layerId &&
    displayList.layerRects?.[prim.layerId]
  ) {
    return ` clip-path="url(#clip-${escapeXml(prim.layerId)})"`;
  }
  return '';
}

function primitiveToSvg(
  prim: RenderPrimitive,
  displayList: DisplayList
): string {
  if (prim.role === 'handle' || prim.role === 'preview') {
    return '';
  }

  const clip = clipAttr(prim, displayList);

  switch (prim.kind) {
    case 'rect': {
      const fill = prim.fill ?? 'none';
      const stroke = prim.stroke ?? 'none';
      const sw = prim.strokeWidth ?? 1;
      return `<rect x="${prim.x.toFixed(2)}" y="${prim.y.toFixed(2)}" width="${prim.width.toFixed(2)}" height="${prim.height.toFixed(2)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${dashAttr(prim.lineDash)}${clip} />`;
    }

    case 'line': {
      return `<line x1="${prim.x1.toFixed(2)}" y1="${prim.y1.toFixed(2)}" x2="${prim.x2.toFixed(2)}" y2="${prim.y2.toFixed(2)}" stroke="${escapeXml(prim.stroke)}" stroke-width="${prim.strokeWidth}"${dashAttr(prim.lineDash)}${clip} />`;
    }

    case 'arrow': {
      const angle = Math.atan2(prim.y2 - prim.y1, prim.x2 - prim.x1);
      const head = prim.headSize;
      const p1x = prim.x2 - head * Math.cos(angle - Math.PI / 6);
      const p1y = prim.y2 - head * Math.sin(angle - Math.PI / 6);
      const p2x = prim.x2 - head * Math.cos(angle + Math.PI / 6);
      const p2y = prim.y2 - head * Math.sin(angle + Math.PI / 6);
      return [
        `<g${clip}>`,
        `  <line x1="${prim.x1.toFixed(2)}" y1="${prim.y1.toFixed(2)}" x2="${prim.x2.toFixed(2)}" y2="${prim.y2.toFixed(2)}" stroke="${escapeXml(prim.stroke)}" stroke-width="${prim.strokeWidth}"${dashAttr(prim.lineDash)} />`,
        `  <polygon points="${prim.x2.toFixed(2)},${prim.y2.toFixed(2)} ${p1x.toFixed(2)},${p1y.toFixed(2)} ${p2x.toFixed(2)},${p2y.toFixed(2)}" fill="${escapeXml(prim.stroke)}" />`,
        `</g>`,
      ].join('\n');
    }

    case 'polyline': {
      const pts: string[] = [];
      for (let i = 0; i < prim.points.length; i += 2) {
        pts.push(`${prim.points[i].toFixed(2)},${prim.points[i + 1].toFixed(2)}`);
      }
      if (pts.length < 2) return '';
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${escapeXml(prim.stroke)}" stroke-width="${prim.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"${dashAttr(prim.lineDash)}${clip} />`;
    }

    case 'polygon': {
      const pts: string[] = [];
      for (let i = 0; i < prim.points.length; i += 2) {
        pts.push(`${prim.points[i].toFixed(2)},${prim.points[i + 1].toFixed(2)}`);
      }
      if (pts.length < 3) return '';
      const fill = prim.fill ?? 'none';
      const stroke = prim.stroke ?? 'none';
      const sw = prim.strokeWidth ?? 0;
      return `<polygon points="${pts.join(' ')}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${clip} />`;
    }

    case 'circle': {
      const fill = prim.fill ?? 'none';
      const stroke = prim.stroke ?? 'none';
      const sw = prim.strokeWidth ?? 1;
      return `<circle cx="${prim.cx.toFixed(2)}" cy="${prim.cy.toFixed(2)}" r="${prim.radius.toFixed(2)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${clip} />`;
    }

    case 'text': {
      const anchor = mapTextAnchor(prim.align);
      const baseline = mapDominantBaseline(prim.baseline);
      const deg = prim.rotationRad ? (prim.rotationRad * 180) / Math.PI : 0;
      const transform =
        deg !== 0
          ? ` transform="translate(${prim.x.toFixed(2)},${prim.y.toFixed(2)}) rotate(${deg.toFixed(2)})"`
          : '';
      const xAttr = deg !== 0 ? '0' : prim.x.toFixed(2);
      const yAttr = deg !== 0 ? '0' : prim.y.toFixed(2);
      const cleanText = formatLatexForSvgText(prim.text);
      return `<text x="${xAttr}" y="${yAttr}" font="${escapeXml(prim.font)}" style="font:${escapeXml(prim.font)}" fill="${escapeXml(prim.fill)}" text-anchor="${anchor}" dominant-baseline="${baseline}"${transform}${clip}>${escapeXml(cleanText)}</text>`;
    }

    default:
      return '';
  }
}

export function exportDisplayListToSvg(displayList: DisplayList): string {
  const clipDefs: string[] = [];
  if (displayList.layerRects) {
    for (const [layerId, rect] of Object.entries(displayList.layerRects)) {
      clipDefs.push(
        `    <clipPath id="clip-${escapeXml(layerId)}"><rect x="${rect.x.toFixed(2)}" y="${rect.y.toFixed(2)}" width="${rect.width.toFixed(2)}" height="${rect.height.toFixed(2)}" /></clipPath>`
      );
    }
  }

  const body = displayList.primitives
    .map((p) => primitiveToSvg(p, displayList))
    .filter(Boolean)
    .map((line) => `  ${line}`)
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${displayList.pageWidth}" height="${displayList.pageHeight}" viewBox="0 0 ${displayList.pageWidth} ${displayList.pageHeight}">`,
    clipDefs.length > 0 ? `  <defs>\n${clipDefs.join('\n')}\n  </defs>` : '',
    body,
    `</svg>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const exportToSvg = exportDisplayListToSvg;

export function downloadSvg(
  displayList: DisplayList,
  filename = 'OriginWeb_Graph.svg'
): void {
  const svgStr = exportDisplayListToSvg(displayList);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const downloadSvgFile = downloadSvg;