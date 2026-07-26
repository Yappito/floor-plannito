import { describe, expect, it } from 'vitest';
import { formatArea, formatLength, parseLength } from './units';

describe('parseLength', () => {
  it('round-trips signed imperial display values and accepts a whole-measure sign', () => {
    expect(parseLength(formatLength(-0.6096, 'imperial'), 'imperial')).toBeCloseTo(-0.6096);
    expect(parseLength('-2 ft 3 in', 'imperial')).toBeCloseTo(-0.6858);
  });
});

describe('formatLength', () => {
  it('formats metric with default decimal precision', () => {
    expect(formatLength(3.456, 'metric')).toBe('3.46 m');
  });

  it('formats metric with numeric precision (backward compat)', () => {
    expect(formatLength(3.456, 'metric', 0)).toBe('3 m');
    expect(formatLength(3.456, 'metric', 1)).toBe('3.5 m');
    expect(formatLength(3.456, 'metric', 4)).toBe('3.456 m');
  });

  it('formats metric with precision object', () => {
    expect(formatLength(3.45678, 'metric', { metricDecimals: 3, imperialDenominator: 16 })).toBe('3.457 m');
    expect(formatLength(3.45678, 'metric', { metricDecimals: 6, imperialDenominator: 32 })).toBe('3.45678 m');
    expect(formatLength(0, 'metric', { metricDecimals: 0, imperialDenominator: 8 })).toBe('0 m');
  });

  it('formats imperial with default denominator (1/16)', () => {
    // 0.5 m ≈ 19.685" = 1' 7 11/16"
    const result = formatLength(0.5, 'imperial');
    expect(result).toMatch(/^1' 7 /);
    expect(result).toMatch(/"/);
  });

  it('formats imperial with precision object choosing different denominator', () => {
    // 0.5 m with eighths: 19.685 * 8 ≈ 157 → 1' 7 5/8"
    expect(formatLength(0.5, 'imperial', { metricDecimals: 2, imperialDenominator: 8 })).toBe("1' 7 5/8\"");
    // 0.49 m differs between 1/8 and 1/32 resolution
    expect(formatLength(0.49, 'imperial', { metricDecimals: 2, imperialDenominator: 8 })).toBe("1' 7 1/4\"");
    expect(formatLength(0.49, 'imperial', { metricDecimals: 2, imperialDenominator: 32 })).toBe("1' 7 9/32\"");
  });

  it('formats imperial with numeric precision (backward compat uses denominator 16)', () => {
    // numeric precision is ignored for imperial, defaults to denom 16
    const result = formatLength(1, 'imperial', 0);
    expect(result).toMatch(/^3' 3 \d+\/\d+"/);
  });

  it('rejects non-finite values', () => {
    expect(() => formatLength(NaN, 'metric')).toThrow(RangeError);
    expect(() => formatLength(Infinity, 'imperial')).toThrow(RangeError);
    expect(() => formatLength(-Infinity, 'metric')).toThrow(RangeError);
  });

  it('rejects values that overflow safe integer in imperial conversion', () => {
    expect(() => formatLength(1e20, 'imperial')).toThrow(RangeError);
  });
});

describe('formatArea', () => {
  it('formats metric area with default decimal precision', () => {
    expect(formatArea(12.3456, 'metric')).toBe('12.35 m²');
  });

  it('formats metric area with numeric precision (backward compat)', () => {
    expect(formatArea(12.3456, 'metric', 0)).toBe('12 m²');
    expect(formatArea(12.3456, 'metric', 1)).toBe('12.3 m²');
    expect(formatArea(12.3456, 'metric', 4)).toBe('12.3456 m²');
  });

  it('formats metric area with precision object', () => {
    expect(formatArea(12.3456, 'metric', { metricDecimals: 3, imperialDenominator: 32 })).toBe('12.346 m²');
    expect(formatArea(12.3456, 'metric', { metricDecimals: 6, imperialDenominator: 16 })).toBe('12.3456 m²');
    expect(formatArea(0, 'metric', { metricDecimals: 0, imperialDenominator: 8 })).toBe('0 m²');
  });

  it('formats imperial area with default decimal precision', () => {
    // 100 m² ÷ 0.3048² ≈ 1076.39 sq ft
    expect(formatArea(100, 'imperial')).toBe('1076.39 sq ft');
  });

  it('formats imperial area with numeric precision (backward compat)', () => {
    expect(formatArea(100, 'imperial', 0)).toBe('1076 sq ft');
    expect(formatArea(100, 'imperial', 1)).toBe('1076.4 sq ft');
  });

  it('formats imperial area with precision object', () => {
    expect(formatArea(100, 'imperial', { metricDecimals: 3, imperialDenominator: 32 })).toBe('1076.391 sq ft');
  });

  it('rejects non-finite area values', () => {
    expect(() => formatArea(NaN, 'metric')).toThrow(RangeError);
    expect(() => formatArea(Infinity, 'metric')).toThrow(RangeError);
  });

  it('rejects area values that produce non-finite converted result', () => {
    expect(() => formatArea(Number.MAX_VALUE, 'imperial')).toThrow('Converted area must be finite');
  });
});
