import { describe, expect, it } from 'vitest';
import { deriveRectangleRoom, MAX_RECTANGLE_ROOM_SIDE_METRES } from '../geometry/rectangleRoom';
import {
  MAX_DRAWING_INPUT_LENGTH,
  MAX_TYPED_WALL_LENGTH_METRES,
  drawingLengthTolerance,
  parseDrawingLength,
  resolveDrawingEndpoint,
  toggleDrawingAngleLock,
  type DrawingLengthStatus,
} from './drawingInput';

const valid = (metres: number): DrawingLengthStatus => ({ status: 'valid', metres });

describe('numeric drawing length parsing', () => {
  it('uses the displayed unit for bare values and lets explicit metric or imperial notation override it', () => {
    expect(parseDrawingLength('2.5', 'metric', 10)).toEqual({ status: 'valid', metres: 2.5 });
    expect(parseDrawingLength('2.5', 'imperial', 10)).toEqual({ status: 'valid', metres: expect.closeTo(0.762) });
    expect(parseDrawingLength('250 cm', 'imperial', 10)).toEqual({ status: 'valid', metres: 2.5 });
    expect(parseDrawingLength('5\' 6 1/2"', 'metric', 10)).toEqual({ status: 'valid', metres: expect.closeTo(1.6891) });
    expect(parseDrawingLength('6 ft 3 in', 'metric', 10)).toEqual({ status: 'valid', metres: expect.closeTo(1.905) });
  });

  it.each(['1e3', '1,000', '@2,3', '5<45', 'distance<angle', 'Infinity', '-2', '0'])(`rejects unsupported, non-positive, or non-finite input %s`, (text) => {
    expect(parseDrawingLength(text, 'metric', MAX_TYPED_WALL_LENGTH_METRES).status).toBe('invalid');
  });

  it('distinguishes empty input and enforces length and range limits', () => {
    expect(parseDrawingLength('  ', 'metric', 10)).toEqual({ status: 'empty' });
    expect(parseDrawingLength('0.009 m', 'metric', 10)).toMatchObject({ status: 'invalid' });
    expect(parseDrawingLength('10.001 m', 'metric', 10)).toMatchObject({ status: 'invalid' });
    expect(parseDrawingLength('1'.repeat(MAX_DRAWING_INPUT_LENGTH + 1), 'metric', 10)).toMatchObject({ status: 'invalid', message: expect.stringContaining('64') });
    const rectangleMaximum = Math.SQRT2 * MAX_RECTANGLE_ROOM_SIDE_METRES;
    expect(parseDrawingLength(`${rectangleMaximum} m`, 'metric', rectangleMaximum)).toMatchObject({ status: 'valid' });
    expect(parseDrawingLength(`${rectangleMaximum + 1} m`, 'metric', rectangleMaximum)).toMatchObject({ status: 'invalid' });
  });
});

describe('numeric drawing endpoint resolution', () => {
  it.each([
    [{ x: 4, y: 0 }, { x: 2, y: 0 }],
    [{ x: -4, y: 0 }, { x: -2, y: 0 }],
    [{ x: 0, y: 4 }, { x: 0, y: 2 }],
    [{ x: 0, y: -4 }, { x: 0, y: -2 }],
    [{ x: 3, y: 3 }, { x: Math.SQRT2, y: Math.SQRT2 }],
    [{ x: -3, y: 3 }, { x: -Math.SQRT2, y: Math.SQRT2 }],
    [{ x: -3, y: -3 }, { x: -Math.SQRT2, y: -Math.SQRT2 }],
    [{ x: 3, y: -3 }, { x: Math.SQRT2, y: -Math.SQRT2 }],
  ])('resolves an exact typed length in every direction', (candidatePoint, expectedPoint) => {
    const result = resolveDrawingEndpoint({ x: 0, y: 0 }, { point: candidatePoint, kind: 'none' }, valid(2), null, 10);
    expect(result.error).toBeNull();
    expect(result.actualLength).toBeCloseTo(2, 12);
    expect(result.point.x).toBeCloseTo(expectedPoint.x, 12);
    expect(result.point.y).toBeCloseTo(expectedPoint.y, 12);
  });

  it('locks the resolved bearing while pointer movement or a typed length changes distance', () => {
    const lock = toggleDrawingAngleLock({ x: 0, y: 0 }, { x: 3, y: 4 }, null);
    expect(lock.error).toBeNull();
    const pointerResolved = resolveDrawingEndpoint({ x: 0, y: 0 }, { point: { x: -6, y: 8 }, kind: 'grid' }, { status: 'empty' }, lock.lockedAngle, 20);
    expect(pointerResolved.point.x).toBeCloseTo(6);
    expect(pointerResolved.point.y).toBeCloseTo(8);
    const typedResolved = resolveDrawingEndpoint({ x: 0, y: 0 }, { point: { x: -6, y: 8 }, kind: 'grid' }, valid(5), lock.lockedAngle, 20);
    expect(typedResolved.point.x).toBeCloseTo(3);
    expect(typedResolved.point.y).toBeCloseTo(4);
    expect(toggleDrawingAngleLock({ x: 0, y: 0 }, typedResolved.point, lock.lockedAngle)).toEqual({ lockedAngle: null, error: null });
  });

  it('preserves exact snap identity only when constraints leave the candidate point unchanged', () => {
    const vertex = { point: { x: 3, y: 4 }, kind: 'vertex' as const, targetId: 'vertex-1' };
    expect(resolveDrawingEndpoint({ x: 0, y: 0 }, vertex, { status: 'empty' }, null, 10).snap).toBe(vertex);
    expect(resolveDrawingEndpoint({ x: 0, y: 0 }, vertex, valid(5), null, 10).snap).toBe(vertex);
    expect(resolveDrawingEndpoint({ x: 0, y: 0 }, vertex, valid(4), null, 10).snap).toEqual({ point: { x: 2.4000000000000004, y: 3.1999999999999997 }, kind: 'none' });
    expect(resolveDrawingEndpoint({ x: 0, y: 0 }, { ...vertex, kind: 'orthogonal' }, { status: 'empty' }, null, 10).snap).toEqual({ point: vertex.point, kind: 'orthogonal' });
  });

  it('reports zero direction and lengths that cannot be represented at huge anchors', () => {
    const zeroDirection = resolveDrawingEndpoint({ x: 2, y: 3 }, { point: { x: 2, y: 3 }, kind: 'none' }, valid(4), null, 10);
    expect(zeroDirection.error).toContain('direction');
    expect(toggleDrawingAngleLock({ x: 2, y: 3 }, { x: 2, y: 3 }, null).error).toContain('away from the anchor');

    const huge = 1e20;
    const unrepresentable = resolveDrawingEndpoint({ x: huge, y: huge }, { point: { x: huge + 1_000_000, y: huge }, kind: 'none' }, valid(1), null, 10);
    expect(unrepresentable.error).toContain('cannot be represented');

    const representable = resolveDrawingEndpoint({ x: 1e6, y: 1e6 }, { point: { x: 1e6 + 1, y: 1e6 + 1 }, kind: 'none' }, valid(0.01), null, 10);
    expect(representable.error).toBeNull();
    expect(representable.actualLength).toBeCloseTo(0.01, 8);
    expect(representable.actualLength + drawingLengthTolerance(0.01)).toBeGreaterThanOrEqual(0.01);
  });

  it('keeps the exact maximum square diagonal inside the rectangle side tolerance', () => {
    const maximumDiagonal = Math.SQRT2 * MAX_RECTANGLE_ROOM_SIDE_METRES;
    const resolution = resolveDrawingEndpoint(
      { x: 0, y: 0 },
      { point: { x: 1, y: 1 }, kind: 'none' },
      valid(maximumDiagonal),
      null,
      maximumDiagonal,
    );
    expect(resolution.error).toBeNull();
    expect(() => deriveRectangleRoom({ x: 0, y: 0 }, resolution.point)).not.toThrow();
  });

  it('rejects invalid status and out-of-range status defensively without discarding the candidate preview', () => {
    const candidate = { point: { x: 2, y: 1 }, kind: 'wall' as const, targetId: 'wall-1' };
    const invalid = resolveDrawingEndpoint({ x: 0, y: 0 }, candidate, { status: 'invalid', message: 'Bad length.' }, null, 10);
    expect(invalid).toMatchObject({ point: candidate.point, error: 'Bad length.' });
    expect(resolveDrawingEndpoint({ x: 0, y: 0 }, candidate, valid(11), null, 10).error).toContain('between');
  });
});
