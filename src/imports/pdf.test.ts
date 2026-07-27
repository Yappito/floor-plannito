import { describe, expect, it } from 'vitest';
import { MAX_DECODED_PIXELS } from './fileValidation';
import {
  MAX_PDF_ENCODED_BYTES,
  MAX_PDF_TOTAL_RENDER_PIXELS,
  PDF_CANVAS_MAX_AREA_BYTES,
  PDF_DOCUMENT_OPTIONS,
  addPdfOutputToByteBudget,
  addPdfPageToPixelBudget,
  countUncalibratedPdfPages,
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

describe('countUncalibratedPdfPages', () => {
  it('returns zero when there are no backgrounds', () => {
    expect(countUncalibratedPdfPages([])).toBe(0);
  });

  it('counts only uncalibrated pdf-page backgrounds', () => {
    const backgrounds = [
      { kind: 'pdf-page' as const, calibrated: false },
      { kind: 'pdf-page' as const, calibrated: true },
      { kind: 'pdf-page' as const, calibrated: false },
    ];
    expect(countUncalibratedPdfPages(backgrounds)).toBe(2);
  });

  it('excludes image backgrounds even when uncalibrated', () => {
    const backgrounds = [
      { kind: 'image' as const, calibrated: false },
      { kind: 'image' as const, calibrated: undefined },
    ];
    expect(countUncalibratedPdfPages(backgrounds)).toBe(0);
  });

  it('treats undefined calibrated (legacy data) as uncalibrated for pdf-page kinds', () => {
    const backgrounds = [
      { kind: 'pdf-page' as const, calibrated: undefined },
      { kind: 'pdf-page' as const, calibrated: true },
    ];
    expect(countUncalibratedPdfPages(backgrounds)).toBe(1);
  });

  it('returns zero when all pdf-page backgrounds are calibrated', () => {
    const backgrounds = [
      { kind: 'pdf-page' as const, calibrated: true },
      { kind: 'pdf-page' as const, calibrated: true },
    ];
    expect(countUncalibratedPdfPages(backgrounds)).toBe(0);
  });
});
