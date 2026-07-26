import { describe, expect, it } from 'vitest';
import {
  classifyPointInPolygon,
  pointInPolygon,
  polygonArea,
  segmentsIntersect,
  signedPolygonArea,
  validateSimpleNonzeroRing,
  validateSlabOpening,
} from './regionGeometry';

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

describe('region geometry', () => {
  it('computes deterministic signed and absolute polygon area', () => {
    expect(signedPolygonArea(square)).toBe(100);
    expect(signedPolygonArea([...square].reverse())).toBe(-100);
    expect(polygonArea([...square].reverse())).toBe(100);
  });

  it('validates bounded, simple, nonzero rings', () => {
    expect(validateSimpleNonzeroRing(square)).toEqual({ valid: true });
    expect(validateSimpleNonzeroRing([{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 }])).toMatchObject({ valid: false });
    expect(validateSimpleNonzeroRing([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toMatchObject({ valid: false });
    expect(validateSimpleNonzeroRing(Array.from({ length: 201 }, (_, index) => ({ x: index, y: index % 2 })))).toMatchObject({ valid: false });
    expect(validateSimpleNonzeroRing(square.map((point) => ({ x: point.x + 1e9, y: point.y - 1e9 })))).toEqual({ valid: true });
  });

  it('classifies points and tolerance-aware segment contact', () => {
    expect(classifyPointInPolygon({ x: 5, y: 5 }, square)).toBe('inside');
    expect(classifyPointInPolygon({ x: 10, y: 5 }, square)).toBe('boundary');
    expect(classifyPointInPolygon({ x: 11, y: 5 }, square)).toBe('outside');
    expect(pointInPolygon({ x: 10, y: 5 }, square)).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1 + 1e-11, y: 0 }, { x: 2, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 })).toBe(false);
  });

  it('requires a new opening to be strictly inside and disjoint from other openings', () => {
    const existing = [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]];
    expect(validateSlabOpening(square, existing, [{ x: 6, y: 6 }, { x: 8, y: 6 }, { x: 8, y: 8 }, { x: 6, y: 8 }])).toEqual({ valid: true });
    expect(validateSlabOpening(square, existing, [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 3 }])).toMatchObject({ valid: false, reason: expect.stringContaining('strictly inside') });
    expect(validateSlabOpening(square, existing, [{ x: 4, y: 2 }, { x: 5, y: 2 }, { x: 5, y: 3 }])).toMatchObject({ valid: false, reason: expect.stringContaining('overlap or touch') });
    expect(validateSlabOpening(square, existing, [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }, { x: 1, y: 5 }])).toMatchObject({ valid: false });
  });
});
