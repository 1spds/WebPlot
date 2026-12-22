import katex from 'katex';
import 'katex/dist/katex.min.css';
import type {
  DisplayList,
  TextAlignMode,
  TextBaselineMode,
} from '../../core/coordinates';

interface CachedFormula {
  status: 'loading' | 'ready' | 'error';
  img?: HTMLImageElement;
  width: number;
  height: number;
}

const formulaCache = new Map<string, CachedFormula>();
let cachedKatexCss: string | null = null;

function getInlineKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;

  const rules: string[] = [];
  try {
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      let cssRules: CSSRuleList | undefined;
      try {
        cssRules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!cssRules) continue;
      for (let j = 0; j < cssRules.length; j++) {
        const text = cssRules[j].cssText;
        if (text.includes('.katex')) {
          rules.push(text);
        }
      }
    }
  } catch {
    // Ignore cross-origin stylesheet restrictions
  }

  cachedKatexCss = rules.join('\n');
  return cachedKatexCss;
}

export function isMathText(text: string): boolean {
  if (!text) return false;
  if (/\$[^$]+\$/.test(text)) return true;
  if (/\\[a-zA-Z]+/.test(text)) return true;
  if (/[\^_]\{[^}]+\}/.test(text)) return true;
  return false;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildKatexHtml(text: string): string {
  if (text.includes('$')) {
    const parts = text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/g);
    return parts
      .map((part) => {
        if (!part) return '';
        if (part.startsWith('$$') && part.endsWith('$$')) {
          const tex = part.slice(2, -2);
          return katex.renderToString(tex, {
            displayMode: true,
            throwOnError: false,
            output: 'html',
          });
        }
        if (part.startsWith('$') && part.endsWith('$')) {
          const tex = part.slice(1, -1);
          return katex.renderToString(tex, {
            displayMode: false,
            throwOnError: false,
            output: 'html',
          });
        }
        return `<span>${escapeHtml(part)}</span>`;
      })
      .join('');
  }

  return katex.renderToString(text, {
    displayMode: false,
    throwOnError: false,
    output: 'html',
  });
}

function parseFontSpec(font: string): {
  fontSizePx: number;
  fontFamily: string;
  fontWeight: string;
} {
  const sizeMatch = font.match(/(\d+(?:\.\d+)?)px/);
  const fontSizePx = sizeMatch ? Number(sizeMatch[1]) : 12;
  const fontWeight = /\bbold\b|\b[6-9]00\b/.test(font) ? '600' : '400';
  const afterPx = font.split(/px\s+/)[1];
  const fontFamily = afterPx || 'Inter, system-ui, sans-serif';
  return { fontSizePx, fontFamily, fontWeight };
}

function getOrRasterizeFormula(
  text: string,
  font: string,
  color: string,
  onReady?: () => void
): CachedFormula {
  const key = `${font}::${color}::${text}`;
  const existing = formulaCache.get(key);
  if (existing) return existing;

  const { fontSizePx, fontFamily, fontWeight } = parseFontSpec(font);

  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.left = '-9999px';
  probe.style.top = '-9999px';
  probe.style.visibility = 'hidden';
  probe.style.display = 'inline-block';
  probe.style.whiteSpace = 'nowrap';
  probe.style.fontSize = `${fontSizePx}px`;
  probe.style.fontFamily = fontFamily;
  probe.style.fontWeight = fontWeight;
  probe.style.color = color;
  probe.style.lineHeight = '1.2';
  probe.innerHTML = buildKatexHtml(text);
  document.body.appendChild(probe);

  const rect = probe.getBoundingClientRect();
  const width = Math.max(8, Math.ceil(rect.width + 6));
  const height = Math.max(
    Math.ceil(fontSizePx * 1.3),
    Math.ceil(rect.height + 4)
  );
  const htmlMarkup = probe.innerHTML;
  document.body.removeChild(probe);

  const entry: CachedFormula = {
    status: 'loading',
    width,
    height,
  };
  formulaCache.set(key, entry);

  const katexCss = getInlineKatexCss();
  const svgMarkup = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>
        <style type="text/css"><![CDATA[
          ${katexCss}
          .ow-katex-wrap {
            display: inline-flex;
            align-items: center;
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 0 2px;
            color: ${color};
            font-size: ${fontSizePx}px;
            font-family: ${fontFamily};
            font-weight: ${fontWeight};
            white-space: nowrap;
            line-height: 1.2;
          }
        ]]></style>
      </defs>
      <foreignObject x="0" y="0" width="${width}" height="${height}">
        <div xmlns="http://www.w3.org/1999/xhtml" class="ow-katex-wrap">${htmlMarkup}</div>
      </foreignObject>
    </svg>
  `.trim();

  const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  const img = new Image();
  img.onload = () => {
    entry.status = 'ready';
    entry.img = img;
    onReady?.();
  };
  img.onerror = () => {
    entry.status = 'error';
  };
  img.src = encoded;

  return entry;
}

export function measureSmartText(
  text: string,
  font: string
): { width: number; height: number } {
  const { fontSizePx } = parseFontSpec(font);
  if (!isMathText(text)) {
    const clean = text.replace(/\$/g, '');
    return {
      width: Math.max(8, clean.length * fontSizePx * 0.58),
      height: Math.ceil(fontSizePx * 1.25),
    };
  }

  const cached = getOrRasterizeFormula(text, font, '#111827');
  return { width: cached.width, height: cached.height };
}

export function drawSmartText(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    text: string;
    font: string;
    fill: string;
    align?: TextAlignMode;
    baseline?: TextBaselineMode;
    rotationRad?: number;
  },
  onReady?: () => void
): void {
  const align = opts.align ?? 'left';
  const baseline = opts.baseline ?? 'alphabetic';

  if (!isMathText(opts.text)) {
    ctx.save();
    ctx.translate(opts.x, opts.y);
    if (opts.rotationRad) {
      ctx.rotate(opts.rotationRad);
    }
    ctx.font = opts.font;
    ctx.fillStyle = opts.fill;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(opts.text, 0, 0);
    ctx.restore();
    return;
  }

  const cached = getOrRasterizeFormula(opts.text, opts.font, opts.fill, onReady);

  let offsetX = 0;
  if (align === 'center') offsetX = -cached.width / 2;
  else if (align === 'right' || align === 'end') offsetX = -cached.width;

  let offsetY = -cached.height * 0.72;
  if (baseline === 'top' || baseline === 'hanging') offsetY = 0;
  else if (baseline === 'middle') offsetY = -cached.height / 2;
  else if (baseline === 'bottom' || baseline === 'ideographic') {
    offsetY = -cached.height;
  }

  ctx.save();
  ctx.translate(opts.x, opts.y);
  if (opts.rotationRad) {
    ctx.rotate(opts.rotationRad);
  }

  if (cached.status === 'ready' && cached.img) {
    ctx.drawImage(cached.img, offsetX, offsetY, cached.width, cached.height);
  } else {
    ctx.font = opts.font;
    ctx.fillStyle = opts.fill;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(opts.text.replace(/\$/g, ''), 0, 0);
  }

  ctx.restore();
}

export async function preloadLatexPrimitives(
  displayList: DisplayList
): Promise<void> {
  const pending: Promise<void>[] = [];

  for (const prim of displayList.primitives) {
    if (prim.kind !== 'text' || !isMathText(prim.text)) continue;

    const existing = getOrRasterizeFormula(prim.text, prim.font, prim.fill);
    if (existing.status === 'loading') {
      pending.push(
        new Promise<void>((resolve) => {
          const started = performance.now();
          const poll = () => {
            if (
              existing.status !== 'loading' ||
              performance.now() - started > 600
            ) {
              resolve();
            } else {
              requestAnimationFrame(poll);
            }
          };
          poll();
        })
      );
    }
  }

  if (pending.length > 0) {
    await Promise.all(pending);
  }
}

export function formatLatexForSvgText(text: string): string {
  return text
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\theta/g, 'θ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\pi/g, 'π')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\tau/g, 'τ')
    .replace(/\\omega/g, 'ω')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\pm/g, '±')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\infty/g, '∞')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/[{}]/g, '');
}
