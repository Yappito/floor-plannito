import { describe, it, expect } from 'vitest';
import { formatNumber, formatLabel, LOCALE_DATA, DEFAULT_LOCALE } from './locales';

describe('formatNumber', () => {
  it('formats numbers in English', () => {
    const result = formatNumber(1234.567, 'en');
    expect(result).toBe('1,234.57');
  });

  it('formats with custom digits', () => {
    const result = formatNumber(3.14159, 'en', 3);
    expect(result).toBe('3.142');
  });

  it('falls back to English for unknown locales', () => {
    const result = formatNumber(42, 'unknown' as 'en');
    expect(result).toBe('42');
  });
});

describe('formatLabel', () => {
  it('returns unit labels for English', () => {
    expect(formatLabel('metres', 'en')).toBe('m');
    expect(formatLabel('sqMetres', 'en')).toBe('m²');
    expect(formatLabel('degrees', 'en')).toBe('°');
  });

  it('returns localized labels for French', () => {
    expect(formatLabel('metres', 'fr')).toBe('m');
    expect(formatLabel('feet', 'fr')).toBe('pi');
  });

  it('returns localized labels for Chinese', () => {
    expect(formatLabel('metres', 'zh')).toBe('米');
    expect(formatLabel('sqMetres', 'zh')).toBe('平方米');
  });

  it('falls back to English for unknown locales', () => {
    expect(formatLabel('metres', 'unknown' as 'en')).toBe('m');
  });
});

describe('LOCALE_DATA', () => {
  it('has data for all supported locales', () => {
    for (const locale of ['en', 'fr', 'de', 'es', 'ja', 'zh'] as const) {
      expect(LOCALE_DATA[locale]).toBeDefined();
      expect(LOCALE_DATA[locale].name).toBeTruthy();
    }
  });
});
