import { createContext, useContext, type ReactNode } from 'react';
import type { Locale } from './locales';
import { DEFAULT_LOCALE, formatNumber, formatLabel, LOCALE_DATA } from './locales';

interface LocaleContextType {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
  formatNumber: (value: number, digits?: number) => string;
  unitLabel: (key: 'metres' | 'centimetres' | 'millimetres' | 'feet' | 'inches' | 'sqMetres' | 'sqFeet' | 'degrees') => string;
}

export const LocaleContext = createContext<LocaleContextType>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key: string) => key,
  formatNumber: (value: number) => String(value),
  unitLabel: (key) => key,
});

export function useLocale(): LocaleContextType {
  return useContext(LocaleContext);
}

export function createLocaleContext(locale: Locale, setLocale: (locale: Locale) => void): LocaleContextType {
  return {
    locale,
    setLocale,
    t: (key: string) => key, // Placeholder for translation dictionary
    formatNumber: (value: number, digits?: number) => formatNumber(value, locale, digits),
    unitLabel: (key) => formatLabel(key, locale),
  };
}
