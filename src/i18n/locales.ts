/**
 * Static locale data for i18n.
 * CSP-safe: embedded in code, no dynamic imports or network fetches.
 * Keeps persisted identifiers and interchange format locale-neutral.
 */
export type Locale = 'en' | 'fr' | 'de' | 'es' | 'ja' | 'zh';

export interface LocaleData {
  name: string;
  numberFormat: Intl.NumberFormatOptions;
  unitLabels: {
    metres: string;
    centimetres: string;
    millimetres: string;
    feet: string;
    inches: string;
    sqMetres: string;
    sqFeet: string;
    degrees: string;
  };
}

export const LOCALE_DATA: Record<Locale, LocaleData> = {
  en: {
    name: 'English',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: 'm',
      centimetres: 'cm',
      millimetres: 'mm',
      feet: 'ft',
      inches: 'in',
      sqMetres: 'm²',
      sqFeet: 'sq ft',
      degrees: '°',
    },
  },
  fr: {
    name: 'Français',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: 'm',
      centimetres: 'cm',
      millimetres: 'mm',
      feet: 'pi',
      inches: 'po',
      sqMetres: 'm²',
      sqFeet: 'pi²',
      degrees: '°',
    },
  },
  de: {
    name: 'Deutsch',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: 'm',
      centimetres: 'cm',
      millimetres: 'mm',
      feet: 'ft',
      inches: 'in',
      sqMetres: 'm²',
      sqFeet: 'ft²',
      degrees: '°',
    },
  },
  es: {
    name: 'Español',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: 'm',
      centimetres: 'cm',
      millimetres: 'mm',
      feet: 'ft',
      inches: 'in',
      sqMetres: 'm²',
      sqFeet: 'ft²',
      degrees: '°',
    },
  },
  ja: {
    name: '日本語',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: 'm',
      centimetres: 'cm',
      millimetres: 'mm',
      feet: 'ft',
      inches: 'in',
      sqMetres: 'm²',
      sqFeet: 'ft²',
      degrees: '°',
    },
  },
  zh: {
    name: '中文',
    numberFormat: { style: 'decimal', maximumFractionDigits: 2 },
    unitLabels: {
      metres: '米',
      centimetres: '厘米',
      millimetres: '毫米',
      feet: '英尺',
      inches: '英寸',
      sqMetres: '平方米',
      sqFeet: '平方英尺',
      degrees: '°',
    },
  },
};

export const DEFAULT_LOCALE: Locale = 'en';

export function formatNumber(value: number, locale: Locale, digits?: number): string {
  const data = LOCALE_DATA[locale] ?? LOCALE_DATA[DEFAULT_LOCALE];
  const options: Intl.NumberFormatOptions = { ...data.numberFormat };
  if (digits !== undefined) options.maximumFractionDigits = digits;
  try {
    return new Intl.NumberFormat(locale.replace('_', '-'), options).format(value);
  } catch {
    return value.toFixed(digits ?? 2);
  }
}

export function formatLabel(key: keyof LocaleData['unitLabels'], locale: Locale): string {
  const data = LOCALE_DATA[locale] ?? LOCALE_DATA[DEFAULT_LOCALE];
  return data.unitLabels[key];
}
