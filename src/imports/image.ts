import { MAX_IMPORT_BYTES, assertPixelLimit, parseRasterDimensions, readBlob } from './fileValidation';

export interface NormalizedImage {
  blob: Blob;
  width: number;
  height: number;
  fileName: string;
}

function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not encode the image.')), type));
}

async function decodeWithImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function normalizeLocalImage(file: File, signal?: AbortSignal): Promise<NormalizedImage> {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
  if (file.size === 0) throw new Error('The selected file is empty.');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Files larger than 100 MiB are not supported.');
  const preflight = parseRasterDimensions(new Uint8Array(await readBlob(file)));
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const decoded = await decodeWithImage(file);
  try {
    assertPixelLimit(decoded.width, decoded.height);
    const dimensionsMatch = decoded.width === preflight.width && decoded.height === preflight.height;
    const orientedDimensionsMatch = preflight.kind === 'jpeg' && preflight.orientationSwapsAxes && decoded.width === preflight.height && decoded.height === preflight.width;
    if (!dimensionsMatch && !orientedDimensionsMatch) throw new Error('The decoded image dimensions do not match its intrinsic header dimensions.');
    if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
    const canvas = document.createElement('canvas');
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    try {
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('2D image processing is unavailable in this browser.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decoded.source, 0, 0);
      const blob = await canvasBlob(canvas);
      if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
      return { blob, width: decoded.width, height: decoded.height, fileName: file.name.replace(/\.[^.]*$/, '') + '.png' };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    decoded.release();
  }
}
