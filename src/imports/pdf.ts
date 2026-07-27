import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Background } from '../domain/model';
import { MAX_DECODED_PIXELS, assertPdfPageLimit, assertPixelLimit } from './fileValidation';

export interface RenderedPdfPage {
  blob: Blob;
  width: number;
  height: number;
  pageNumber: number;
}

/**
 * Count imported PDF-page backgrounds that are not yet calibrated.
 *
 * Used by the persistent "N uncalibrated" indicator in the editor status bar so
 * that deferring calibration after a multi-page import is visible rather than
 * silent. Image backgrounds are excluded (they are not multi-page PDF pages and
 * have their own calibration path). A background with `calibrated` undefined
 * (legacy data) counts as uncalibrated, which is correct — it *is* uncalibrated.
 */
export function countUncalibratedPdfPages(backgrounds: ReadonlyArray<Pick<Background, 'kind' | 'calibrated'>>): number {
  return backgrounds.filter((background) => background.kind === 'pdf-page' && !background.calibrated).length;
}

export const MAX_PDF_TOTAL_RENDER_PIXELS = 200_000_000;
export const MAX_PDF_ENCODED_BYTES = 128 * 1024 * 1024;
export const PDF_CANVAS_MAX_AREA_BYTES = 64 * 1024 * 1024;
export const PDF_DOCUMENT_OPTIONS = {
  stopAtErrors: true,
  maxImageSize: MAX_DECODED_PIXELS,
  canvasMaxAreaInBytes: PDF_CANVAS_MAX_AREA_BYTES,
  enableXfa: false,
  useWorkerFetch: false,
} as const;

export function addPdfPageToPixelBudget(currentPixels: number, width: number, height: number): number {
  assertPixelLimit(width, height);
  if (!Number.isSafeInteger(currentPixels) || currentPixels < 0 || width > Math.floor((MAX_PDF_TOTAL_RENDER_PIXELS - currentPixels) / height)) {
    throw new Error('The PDF exceeds the 200 megapixel aggregate render limit.');
  }
  return currentPixels + width * height;
}

export function addPdfOutputToByteBudget(currentBytes: number, pageBytes: number): number {
  if (!Number.isSafeInteger(currentBytes) || currentBytes < 0 || !Number.isSafeInteger(pageBytes) || pageBytes < 0 || pageBytes > MAX_PDF_ENCODED_BYTES - currentBytes) {
    throw new Error('Rendered PDF pages exceed the 128 MiB encoded output limit.');
  }
  return currentBytes + pageBytes;
}

const canvasBlob = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not encode a PDF page.')), 'image/png');
});

export async function renderLocalPdf(
  file: File,
  onPage: (page: RenderedPdfPage, pageCount: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const task = pdfjs.getDocument({ ...PDF_DOCUMENT_OPTIONS, data: bytes });
  let cancelRender: (() => void) | null = null;
  const abort = () => { cancelRender?.(); void task.destroy(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const pdf = await task.promise;
    assertPdfPageLimit(pdf.numPages);
    const pageSizes: { width: number; height: number }[] = [];
    let totalPixels = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 150 / 72 });
        const width = Math.ceil(viewport.width);
        const height = Math.ceil(viewport.height);
        totalPixels = addPdfPageToPixelBudget(totalPixels, width, height);
        pageSizes.push({ width, height });
      } finally {
        page.cleanup();
      }
    }
    let totalOutputBytes = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 150 / 72 });
      const { width, height } = pageSizes[pageNumber - 1];
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      try {
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('2D PDF processing is unavailable in this browser.');
        const renderTask = page.render({ canvas, canvasContext: context, viewport, annotationMode: pdfjs.AnnotationMode.DISABLE });
        cancelRender = () => renderTask.cancel();
        await renderTask.promise;
        cancelRender = null;
        const blob = await canvasBlob(canvas);
        totalOutputBytes = addPdfOutputToByteBudget(totalOutputBytes, blob.size);
        await onPage({ blob, width, height, pageNumber }, pdf.numPages);
      } finally {
        cancelRender = null;
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
    if (error instanceof Error && (error.name === 'PasswordException' || /password/i.test(error.message))) {
      throw new Error('Password-protected PDFs are not supported. The password was not stored.');
    }
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    await task.destroy();
  }
}
