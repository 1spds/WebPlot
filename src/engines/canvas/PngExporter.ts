import type { DisplayList } from '../../core/coordinates';
import { Canvas2DRenderer } from './Canvas2DRenderer';
import { preloadLatexPrimitives } from './LatexTextRenderer';

export async function exportDisplayListToPngBlob(
  displayList: DisplayList,
  dpi = 300
): Promise<Blob> {
  await preloadLatexPrimitives(displayList);

  // Strip interactive selection handles and transient previews for clean publication export
  const cleanDisplayList: DisplayList = {
    ...displayList,
    primitives: displayList.primitives.filter(
      (p) => p.role !== 'handle' && p.role !== 'preview'
    ),
  };

  const scale = dpi / 96;
  const offscreen = document.createElement('canvas');
  const renderer = new Canvas2DRenderer(offscreen);
  renderer.render(cleanDisplayList, scale);

  return new Promise<Blob>((resolve, reject) => {
    offscreen.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode high-DPI PNG image.'));
    }, 'image/png');
  });
}

export const exportToPng = exportDisplayListToPngBlob;

export async function downloadPng(
  displayList: DisplayList,
  filename = 'OriginWeb_Graph_300dpi.png',
  dpi = 300
): Promise<void> {
  const blob = await exportDisplayListToPngBlob(displayList, dpi);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const downloadPngFile = downloadPng;