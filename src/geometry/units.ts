import type { DisplayUnit } from '../domain/model';

const METRES_PER_FOOT = 0.3048;
const METRES_PER_INCH = 0.0254;

function parseFraction(value: string): number | null {
  const parts = value.trim().split(/\s+/);
  let total = 0;
  for (const part of parts) {
    if (/^\d+(?:\.\d+)?$/.test(part)) total += Number(part);
    else if (/^\d+\/\d+$/.test(part)) {
      const [numerator, denominator] = part.split('/').map(Number);
      if (denominator === 0) return null;
      total += numerator / denominator;
    } else return null;
  }
  return Number.isFinite(total) ? total : null;
}

export function parseLength(input: string, defaultUnit: DisplayUnit = 'metric'): number | null {
  const value = input.trim().toLowerCase().replace(/−/g, '-').replace(/′/g, "'").replace(/[″”]/g, '"');
  if (!value) return null;

  const metric = value.match(/^([+-]?\d+(?:\.\d+)?)\s*(m|cm|mm)$/);
  if (metric) {
    const amount = Number(metric[1]);
    return amount * (metric[2] === 'm' ? 1 : metric[2] === 'cm' ? 0.01 : 0.001);
  }

  const imperial = value.match(/^\s*([+-])?\s*(?:(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot))?\s*(?:(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(?:"|in|inch|inches))?\s*$/);
  if (imperial && (imperial[2] || imperial[3])) {
    const sign = imperial[1] === '-' ? -1 : 1;
    const feet = imperial[2] ? Number(imperial[2]) : 0;
    const inches = imperial[3] ? parseFraction(imperial[3]) : 0;
    if (inches === null) return null;
    return sign * (feet * METRES_PER_FOOT + inches * METRES_PER_INCH);
  }

  if (!/^[+-]?\d+(?:\.\d+)?$/.test(value)) return null;
  const amount = Number(value);
  return defaultUnit === 'metric' ? amount : amount * METRES_PER_FOOT;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

export type FormatPrecision = { metricDecimals: number; imperialDenominator: number };

export function formatLength(metres: number, unit: DisplayUnit, precision?: number | FormatPrecision): string {
  if (!Number.isFinite(metres)) throw new RangeError('Length must be finite');
  if (unit === 'metric') {
    const decimals = typeof precision === 'object' ? precision.metricDecimals : (precision ?? 2);
    let formatted = metres.toFixed(decimals);
    if (formatted !== '0') formatted = formatted.replace(/\.?0+$/, '');
    return `${formatted} m`;
  }

  const denom = typeof precision === 'object' ? precision.imperialDenominator : 16;
  const sign = metres < 0 ? '−' : '';
  let totalDenominatorUnits = Math.round((Math.abs(metres) / METRES_PER_INCH) * denom);
  if (!Number.isSafeInteger(totalDenominatorUnits)) throw new RangeError('Converted length exceeds the supported display precision');
  const feet = Math.floor(totalDenominatorUnits / (12 * denom));
  totalDenominatorUnits -= feet * 12 * denom;
  const inches = Math.floor(totalDenominatorUnits / denom);
  const numerator = totalDenominatorUnits % denom;
  const divisor = numerator === 0 ? 1 : gcd(numerator, denom);
  const fraction = numerator === 0 ? '' : ` ${numerator / divisor}/${denom / divisor}`;
  return `${sign}${feet}' ${inches}${fraction}"`;
}

export function formatArea(squareMetres: number, unit: DisplayUnit, precision?: number | FormatPrecision): string {
  if (!Number.isFinite(squareMetres)) throw new RangeError('Area must be finite');
  const value = unit === 'metric' ? squareMetres : squareMetres / (METRES_PER_FOOT * METRES_PER_FOOT);
  if (!Number.isFinite(value)) throw new RangeError('Converted area must be finite');
  const decimals = typeof precision === 'object' ? precision.metricDecimals : (precision ?? 2);
  const suffix = unit === 'metric' ? 'm²' : 'sq ft';
  let formatted = value.toFixed(decimals);
  if (formatted !== '0') formatted = formatted.replace(/\.?0+$/, '');
  return `${formatted} ${suffix}`;
}
