import { describe, expect, it } from 'vitest';
import { createId } from '../domain/defaults';
import type { Background, Opening, Vertex, Wall } from '../domain/model';
import { calibrationScale, planToSource, sourceToPlan } from './transforms';
import { formatArea, formatLength, parseLength } from './units';
import { add, closestPointOnSegment, distance, dot, normalize, perpendicular } from './vector';
import { deriveWallSolidBlocks, planToWallLocal, validateOpeningIntervals, wallFrame, wallLocalToPlan } from './walls';

describe('vector and segment geometry', () => {
  it('performs vector math and clamps closest points to a segment', () => {
    expect(add({ x: 1, y: 2 }, { x: 3, y: -1 })).toEqual({ x: 4, y: 1 });
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(dot(normalize({ x: 3, y: 0 }), perpendicular({ x: 2, y: 0 }))).toBe(0);
    expect(closestPointOnSegment({ x: 4, y: 2 }, { x: 0, y: 0 }, { x: 3, y: 0 })).toEqual({
      point: { x: 3, y: 0 }, t: 1, distance: Math.sqrt(5),
    });
  });
});

describe('source calibration and transforms', () => {
  const background = {
    metresPerPixel: 0.01,
    transform: { x: 2, y: -1, rotation: Math.PI / 2, scaleX: 2, scaleY: 1 },
  } as Pick<Background, 'metresPerPixel' | 'transform'>;

  it('round-trips source pixels and plan metres', () => {
    const plan = sourceToPlan({ x: 100, y: 50 }, background);
    expect(plan.x).toBeCloseTo(1.5);
    expect(plan.y).toBeCloseTo(1);
    expect(planToSource(plan, background)).toEqual(expect.objectContaining({ x: expect.closeTo(100), y: expect.closeTo(50) }));
  });

  it('derives metres per pixel from a known measurement', () => {
    expect(calibrationScale({ x: 10, y: 10 }, { x: 210, y: 10 }, 5)).toBe(0.025);
    expect(() => calibrationScale({ x: 1, y: 1 }, { x: 1, y: 1 }, 2)).toThrow(RangeError);
  });
});

describe('wall geometry', () => {
  const layerId = createId();
  const start: Vertex = { id: createId(), layerId, x: 2, y: 3 };
  const end: Vertex = { id: createId(), layerId, x: 7, y: 3 };
  const wall: Wall = { id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: 0.2, height: 3 };
  const opening = (changes: Partial<Opening>): Opening => ({
    id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 1, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', ...changes,
  } as Opening);

  it('maps plan and local coordinates using wall length', () => {
    const frame = wallFrame(wall, start, end);
    expect(frame.length).toBe(5);
    expect(planToWallLocal({ x: 4, y: 4 }, frame)).toEqual({ x: 2, y: 1 });
    expect(wallLocalToPlan({ x: 2, y: 1 }, frame)).toEqual({ x: 4, y: 4 });
  });

  it('validates intervals and derives side, sill, and lintel blocks', () => {
    const door = opening({});
    const window = opening({ kind: 'window', offset: 3, width: 1, sillHeight: 0.8, height: 1.2 });
    expect(validateOpeningIntervals([door, window], 5, 3)).toEqual({ valid: true, errors: [] });
    const blocks = deriveWallSolidBlocks(wall, 5, [door, window]);
    expect(blocks.filter((block) => block.role === 'wall')).toHaveLength(3);
    expect(blocks.filter((block) => block.role === 'sill')).toHaveLength(1);
    expect(blocks.filter((block) => block.role === 'lintel')).toHaveLength(2);
    expect(validateOpeningIntervals([door, opening({ offset: 1.5 })], 5, 3).valid).toBe(false);
  });
});

describe('units', () => {
  it('parses metric and common imperial notation', () => {
    expect(parseLength('250 cm')).toBe(2.5);
    expect(parseLength('5\' 6 1/2"')).toBeCloseTo(1.6891);
    expect(parseLength('6 ft 3 in')).toBeCloseTo(1.905);
    expect(parseLength('10', 'imperial')).toBeCloseTo(3.048);
    expect(parseLength('nonsense')).toBeNull();
  });

  it('formats metric and imperial values', () => {
    expect(formatLength(2.5, 'metric')).toBe('2.5 m');
    expect(formatLength(1.6891, 'imperial')).toBe('5\' 6 1/2"');
    expect(() => formatLength(1e306, 'imperial')).toThrow('supported display precision');
    expect(formatArea(12.5, 'metric')).toBe('12.5 m²');
    expect(formatArea(0.9290304, 'imperial')).toBe('10 sq ft');
    expect(() => formatArea(Number.MAX_VALUE, 'imperial')).toThrow('Converted area must be finite');
  });
});
