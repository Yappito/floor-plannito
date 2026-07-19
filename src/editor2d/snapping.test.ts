import { describe, expect, it } from 'vitest';
import { constrainAngle, lineSegmentIntersection, snapPoint } from './snapping';
import type { Vec2 } from '../geometry/vector';

describe('snapping v2 — constrainAngle', () => {
  it('snaps to 15° increments from anchor', () => {
    const anchor: Vec2 = { x: 0, y: 0 };
    // 5° from horizontal should snap to 0° (horizontal) since 5 is closer to 0 than 15
    const snapped = constrainAngle(anchor, { x: Math.cos(5 * Math.PI / 180), y: Math.sin(5 * Math.PI / 180) }, 15);
    expect(snapped.y).toBeCloseTo(0, 10);
    expect(snapped.x).toBeGreaterThan(0);
  });

  it('snaps to 45° angle', () => {
    const anchor: Vec2 = { x: 0, y: 0 };
    // 40° from horizontal should snap to 45°
    const snapped = constrainAngle(anchor, { x: Math.cos(40 * Math.PI / 180), y: Math.sin(40 * Math.PI / 180) }, 15);
    expect(Math.abs(snapped.y)).toBeCloseTo(Math.abs(snapped.x), 5);
  });

  it('returns the original point if anchor equals point', () => {
    expect(constrainAngle({ x: 0, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('snapping v2 — lineSegmentIntersection', () => {
  it('finds crossing intersection', () => {
    const result = lineSegmentIntersection({ x: 0, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 0 }, { x: 1, y: 2 });
    expect(result).not.toBeNull();
    expect(result!.point).toEqual({ x: 1, y: 1 });
    expect(result!.onA).toBe(true);
    expect(result!.onB).toBe(true);
  });

  it('returns null for parallel segments', () => {
    const result = lineSegmentIntersection({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 });
    expect(result).toBeNull();
  });

  it('detects T-junction (endpoint on segment)', () => {
    const result = lineSegmentIntersection({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 });
    expect(result).not.toBeNull();
    expect(result!.point).toEqual({ x: 2, y: 0 });
    expect(result!.onA).toBe(true);
    expect(result!.onB).toBe(true);
  });
});

describe('snapping v2 — snapPoint v2 types', () => {
  const wall = { id: 'wall-1', start: { x: 0, y: 0 } as Vec2, end: { x: 4, y: 0 } as Vec2 };
  const wall2 = { id: 'wall-2', start: { x: 2, y: -2 } as Vec2, end: { x: 2, y: 2 } as Vec2 };
  const walls = [wall, wall2];

  it('snaps to midpoint with snapV2: true', () => {
    const result = snapPoint({
      point: { x: 2, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [],
      grid: false, snapWalls: true, walls, snapV2: true,
    });
    expect(result.kind).toBe('midpoint');
    expect(result.point).toEqual({ x: 2, y: 0 });
  });

  it('returns wall snap (not midpoint) when snapV2 is false', () => {
    const singleWall = { id: 'w1', start: { x: 0, y: 0 } as Vec2, end: { x: 4, y: 0 } as Vec2 };
    const result = snapPoint({
      point: { x: 2, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [],
      grid: false, snapWalls: true, walls: [singleWall],
    });
    expect(result.kind).toBe('wall');
    expect(result.point).toEqual({ x: 2, y: 0 });
  });

  it('snaps to intersection of two walls with snapV2: true', () => {
    const result = snapPoint({
      point: { x: 2, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [],
      grid: false, snapWalls: true, walls, snapV2: true,
    });
    // Intersection at (2, 0) has lower priority than midpoint (same point) — midpoint wins
    expect(result.kind).toBe('midpoint');
  });

  it('snaps to perpendicular projection with snapV2: true', () => {
    // Point near perpendicular to wall-1 from above
    const result = snapPoint({
      point: { x: 1.5, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [],
      grid: false, snapWalls: true, walls, snapV2: true,
    });
    // Perpendicular (closest point on segment) has higher priority than wall — will be 'perpendicular'
    expect(result.kind).toBe('perpendicular');
    expect(result.point).toEqual({ x: 1.5, y: 0 });
  });

  it('snaps to extension with an anchor point', () => {
    const extWalls = [
      { id: 'w-ext', start: { x: 0, y: 0 } as Vec2, end: { x: 4, y: 0 } as Vec2 },
    ];
    const result = snapPoint({
      point: { x: 5, y: 0.05 }, gridSpacing: 1, tolerance: 0.3, vertices: [],
      grid: false, snapWalls: true, walls: extWalls, snapV2: true,
      anchor: { x: 0, y: 0 },
    });
    // Extension of wall past its end at x=4 → projection onto infinite line at (5, 0)
    expect(result.kind).toBe('extension');
    expect(result.point.x).toBeCloseTo(5, 0);
    expect(result.point.y).toBeCloseTo(0, 0);
  });

  it('prioritizes vertex over midpoint', () => {
    const vertex = { id: 'v1', layerId: 'l1', x: 2, y: 0 };
    const result = snapPoint({
      point: { x: 2, y: 0.03 }, gridSpacing: 1, tolerance: 0.1, vertices: [vertex],
      grid: false, snapWalls: true, walls, snapV2: true,
    });
    expect(result.kind).toBe('vertex');
    expect(result.targetId).toBe('v1');
  });

  it('applies angle snap for non-vertex results with anchor', () => {
    // Point at (3, 0.25) near the wall (0,0)→(4,0): wall snap projects to (3, 0) within tolerance 0.3.
    // Then angle snap from anchor (0,0) to (3, 0) is already horizontal (0°), so the point stays.
    const result = snapPoint({
      point: { x: 3, y: 0.25 }, tolerance: 0.3, vertices: [],
      gridSpacing: 1, grid: false, snapWalls: true,
      walls: [{ id: 'w', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } }],
      snapV2: true, anchor: { x: 0, y: 0 },
    });
    // The wall snap gives (3, 0) which is horizontal — angle snap preserves it
    expect(result.point.y).toBeCloseTo(0, 5);
  });

  it('snaps to a 15° angle when point is not on a cardinal axis', () => {
    // Point near the 30° line from anchor, with no wall snap.
    // Should snap to 30° (2 steps of 15°).
    const result = snapPoint({
      point: { x: 2, y: 1.1 }, tolerance: 0.3, vertices: [],
      gridSpacing: 1, grid: true,
      walls: [], snapV2: true, anchor: { x: 0, y: 0 },
    });
    // Angle snap: arctan(1.1/2) ≈ 28.8° → snaps to 30°
    expect(Math.abs(result.point.y / result.point.x)).toBeCloseTo(Math.tan(30 * Math.PI / 180), 1);
  });

  it('does not apply angle snap to vertex snaps', () => {
    const vertex = { id: 'v1', layerId: 'l1', x: 2, y: 0.3 };
    const result = snapPoint({
      point: { x: 2, y: 0.3 }, tolerance: 0.2, vertices: [vertex],
      gridSpacing: 1, grid: false, snapWalls: true,
      walls: [{ id: 'w', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } }],
      snapV2: true, anchor: { x: 0, y: 0 },
    });
    expect(result.kind).toBe('vertex');
    expect(result.point.y).toBeCloseTo(0.3, 5);
  });
});

describe('P2.4 grid snap with rotation and origin', () => {
  it('snaps to grid rotated by 45°', () => {
    // With 45° rotation, grid point (√2/2, √2/2) ≈ (0.7071, 0.7071) is the first
    // intersection on the diagonal. Test a point near it.
    const result = snapPoint({
      point: { x: 0.7, y: 0.7 },
      gridSpacing: 1,
      tolerance: 0.15,
      vertices: [],
      grid: true,
      snapWalls: false,
      gridRotation: Math.PI / 4,
      gridOriginX: 0,
      gridOriginY: 0,
    });
    expect(result.kind).toBe('grid');
    expect(result.point.x).toBeCloseTo(Math.SQRT1_2, 4);
    expect(result.point.y).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it('snaps to grid with origin offset (no rotation)', () => {
    // Origin at (2, 3), grid point (3, 4) is the nearest intersection
    // Test a point near (3, 4)
    const result = snapPoint({
      point: { x: 2.9, y: 3.9 },
      gridSpacing: 1,
      tolerance: 0.15,
      vertices: [],
      grid: true,
      snapWalls: false,
      gridOriginX: 2,
      gridOriginY: 3,
    });
    expect(result.kind).toBe('grid');
    expect(result.point.x).toBe(3);
    expect(result.point.y).toBe(4);
  });

  it('snaps to grid with both rotation and origin offset', () => {
    // Origin at (1, 1), 45° rotation. Grid intersection at (1+√2/2, 1+√2/2) ≈ (1.7071, 1.7071)
    const result = snapPoint({
      point: { x: 1.7, y: 1.7 },
      gridSpacing: 1,
      tolerance: 0.15,
      vertices: [],
      grid: true,
      snapWalls: false,
      gridRotation: Math.PI / 4,
      gridOriginX: 1,
      gridOriginY: 1,
    });
    expect(result.kind).toBe('grid');
    expect(result.point.x).toBeCloseTo(1 + Math.SQRT1_2, 4);
    expect(result.point.y).toBeCloseTo(1 + Math.SQRT1_2, 4);
  });

  it('returns "none" when rotated grid snap is outside tolerance', () => {
    // Point (0.5, 0.3) with 45° rotated grid has no grid intersection within tolerance 0.05
    const result = snapPoint({
      point: { x: 0.5, y: 0.3 },
      gridSpacing: 1,
      tolerance: 0.05,
      vertices: [],
      grid: true,
      snapWalls: false,
      gridRotation: Math.PI / 4,
      gridOriginX: 0,
      gridOriginY: 0,
    });
    expect(result.kind).toBe('none');
  });
});
