import { describe, expect, it } from 'vitest';
import { MAX_DECODED_PIXELS } from './fileValidation';
import {
  MAX_PDF_ENCODED_BYTES,
  MAX_PDF_TOTAL_RENDER_PIXELS,
  PDF_CANVAS_MAX_AREA_BYTES,
  PDF_DOCUMENT_OPTIONS,
  addPdfOutputToByteBudget,
  addPdfPageToPixelBudget,
} from './pdf';

describe('PDF resource budgets', () => {
  it('configures PDF.js embedded-image and parser limits', () => {
    expect(PDF_DOCUMENT_OPTIONS).toEqual({
      stopAtErrors: true,
      maxImageSize: MAX_DECODED_PIXELS,
      canvasMaxAreaInBytes: PDF_CANVAS_MAX_AREA_BYTES,
      enableXfa: false,
      useWorkerFetch: false,
    });
    expect(PDF_CANVAS_MAX_AREA_BYTES).toBe(64 * 1024 * 1024);
  });

  it('accumulates page pixels without allowing the aggregate limit to be exceeded', () => {
    expect(addPdfPageToPixelBudget(150_000_000, 10_000, 5_000)).toBe(MAX_PDF_TOTAL_RENDER_PIXELS);
    expect(() => addPdfPageToPixelBudget(150_000_001, 10_000, 5_000)).toThrow('aggregate');
  });

  it('rejects an encoded page before it exceeds the cumulative output budget', () => {
    expect(addPdfOutputToByteBudget(MAX_PDF_ENCODED_BYTES - 10, 10)).toBe(MAX_PDF_ENCODED_BYTES);
    expect(() => addPdfOutputToByteBudget(MAX_PDF_ENCODED_BYTES - 10, 11)).toThrow('encoded output');
  });
});
