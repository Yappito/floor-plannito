import { describe, expect, it } from 'vitest';
import { formatLength, formatArea } from './geometry/units';
import { snapPoint } from './editor2d/snapping';

describe('debug', () => {
  it('debug imperial denominator', () => {
    const r1 = formatLength(0.5, 'imperial', { metricDecimals: 2, imperialDenominator: 8 });
    console.log('DEBUG denom=8:', JSON.stringify(r1));
    const r2 = formatLength(0.5, 'imperial');
    console.log('DEBUG default:', JSON.stringify(r2));
  });
  it('debug metric zero', () => {
    const r1 = formatLength(0, 'metric', { metricDecimals: 0, imperialDenominator: 8 });
    console.log('DEBUG zero:', JSON.stringify(r1));
  });
  it('debug area zero', () => {
    const r1 = formatArea(0, 'metric', { metricDecimals: 0, imperialDenominator: 8 });
    console.log('DEBUG area zero:', JSON.stringify(r1));
  });
  it('debug snap point outside tolerance', () => {
    const r = snapPoint({
      point: { x: 5, y: 5 },
      gridSpacing: 1,
      tolerance: 0.1,
      vertices: [],
      grid: true,
      snapWalls: false,
      gridRotation: Math.PI / 4,
      gridOriginX: 0,
      gridOriginY: 0,
    });
    console.log('DEBUG snap:', JSON.stringify(r));
  });
});
