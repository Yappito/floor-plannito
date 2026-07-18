import { describe, expect, it } from 'vitest';
import { deriveRectangleRoom, MAX_RECTANGLE_ROOM_SIDE_METRES, MIN_RECTANGLE_ROOM_SIDE_METRES } from './rectangleRoom';

describe('rectangle room geometry', () => {
  it.each([
    [{ x: 1, y: 2 }, { x: 5, y: 8 }],
    [{ x: 5, y: 8 }, { x: 1, y: 2 }],
    [{ x: 5, y: 2 }, { x: 1, y: 8 }],
    [{ x: 1, y: 8 }, { x: 5, y: 2 }],
  ])('derives the same canonical cyclic corners in every drag quadrant', (first, opposite) => {
    expect(deriveRectangleRoom(first, opposite).corners).toEqual([
      { x: 1, y: 2 },
      { x: 5, y: 2 },
      { x: 5, y: 8 },
      { x: 1, y: 8 },
    ]);
  });

  it('returns wall-centerline dimensions and area', () => {
    expect(deriveRectangleRoom({ x: -1, y: 5 }, { x: 3, y: -1 })).toMatchObject({ width: 4, height: 6, area: 24 });
  });

  it('accepts the exact minimum side length and rejects smaller or same-axis rectangles', () => {
    expect(deriveRectangleRoom({ x: 0, y: 0 }, { x: MIN_RECTANGLE_ROOM_SIDE_METRES, y: MIN_RECTANGLE_ROOM_SIDE_METRES })).toMatchObject({
      width: MIN_RECTANGLE_ROOM_SIDE_METRES,
      height: MIN_RECTANGLE_ROOM_SIDE_METRES,
      area: MIN_RECTANGLE_ROOM_SIDE_METRES ** 2,
    });
    const translatedMinimum = deriveRectangleRoom({ x: 2, y: 3 }, { x: 2.01, y: 3.01 });
    expect(translatedMinimum.width).toBeCloseTo(0.01);
    expect(translatedMinimum.height).toBeCloseTo(0.01);
    expect(() => deriveRectangleRoom({ x: 0, y: 0 }, { x: MIN_RECTANGLE_ROOM_SIDE_METRES - 0.001, y: 1 })).toThrow('at least 0.01 m wide and 0.01 m high');
    expect(() => deriveRectangleRoom({ x: 0, y: 0 }, { x: 2, y: 0 })).toThrow('at least 0.01 m wide and 0.01 m high');
  });

  it.each([
    [{ x: Number.NaN, y: 0 }, { x: 1, y: 1 }],
    [{ x: 0, y: Number.POSITIVE_INFINITY }, { x: 1, y: 1 }],
    [{ x: 0, y: 0 }, { x: Number.NEGATIVE_INFINITY, y: 1 }],
  ])('rejects non-finite points', (first, opposite) => {
    expect(() => deriveRectangleRoom(first, opposite)).toThrow('finite coordinates');
  });

  it('rejects sub-minimum sides at large coordinate offsets', () => {
    expect(() => deriveRectangleRoom({ x: 1e13, y: 1e13 }, { x: 1e13 + 0.005, y: 1e13 + 1 })).toThrow('at least 0.01 m');
    expect(() => deriveRectangleRoom({ x: 1e20, y: 1e20 }, { x: 1e20, y: 1e20 + 1 })).toThrow('at least 0.01 m');
  });

  it('rejects finite endpoints whose derived dimensions or area overflow', () => {
    expect(() => deriveRectangleRoom(
      { x: -Number.MAX_VALUE, y: 0 },
      { x: Number.MAX_VALUE, y: 1 },
    )).toThrow('dimensions and area must remain finite');
    expect(() => deriveRectangleRoom(
      { x: 0, y: 0 },
      { x: Number.MAX_VALUE, y: Number.MAX_VALUE },
    )).toThrow('dimensions and area must remain finite');
  });

  it('bounds side lengths to a formatter-safe drawing extent', () => {
    expect(deriveRectangleRoom(
      { x: 0, y: 0 },
      { x: MAX_RECTANGLE_ROOM_SIDE_METRES, y: 1 },
    ).width).toBe(MAX_RECTANGLE_ROOM_SIDE_METRES);
    expect(() => deriveRectangleRoom(
      { x: 0, y: 0 },
      { x: MAX_RECTANGLE_ROOM_SIDE_METRES + 1, y: 1 },
    )).toThrow('may not exceed 1,000,000 m');
    expect(deriveRectangleRoom(
      { x: 0, y: 0 },
      { x: MAX_RECTANGLE_ROOM_SIDE_METRES + Number.EPSILON * MAX_RECTANGLE_ROOM_SIDE_METRES, y: 1 },
    ).width).toBeGreaterThan(MAX_RECTANGLE_ROOM_SIDE_METRES);
  });
});
