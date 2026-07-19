import { describe, expect, it } from 'vitest';
import {
  createGuideLine,
  createGuidePoint,
  closestPointOnGuideLine,
  guideLineIntersection,
  distanceToGuideLine,
  isNearGuidePoint,
  normalizeDirection,
} from './guideUtils';

describe('guideUtils — normalizeDirection', () => {
  it('normalizes a simple direction vector', () => {
    const result = normalizeDirection(3, 4);
    expect(result.dx).toBeCloseTo(0.6, 6);
    expect(result.dy).toBeCloseTo(0.8, 6);
  });

  it('returns (1,0) for zero vector', () => {
    const result = normalizeDirection(0, 0);
    expect(result.dx).toBe(1);
    expect(result.dy).toBe(0);
  });

  it('normalizes negative direction', () => {
    const result = normalizeDirection(-3, 0);
    expect(result.dx).toBe(-1);
    expect(result.dy).toBe(0);
  });

  it('normalizes unit vector to itself', () => {
    const result = normalizeDirection(1, 0);
    expect(result.dx).toBe(1);
    expect(result.dy).toBe(0);
  });
});

describe('guideUtils — createGuideLine', () => {
  it('creates a guide line with normalized direction', () => {
    const layerId = 'layer-1';
    const gl = createGuideLine(layerId, 10, 20, 3, 4);

    expect(gl.id).toBeDefined();
    expect(gl.layerId).toBe(layerId);
    expect(gl.x).toBe(10);
    expect(gl.y).toBe(20);
    expect(gl.dx).toBeCloseTo(0.6, 6);
    expect(gl.dy).toBeCloseTo(0.8, 6);
    expect(gl.locked).toBe(false);
  });

  it('defaults locked to false', () => {
    const gl = createGuideLine('l1', 0, 0, 1, 0);
    expect(gl.locked).toBe(false);
  });

  it('accepts locked=true', () => {
    const gl = createGuideLine('l1', 0, 0, 1, 0, true);
    expect(gl.locked).toBe(true);
  });

  it('normalizes zero direction to (1,0)', () => {
    const gl = createGuideLine('l1', 5, 5, 0, 0);
    expect(gl.dx).toBe(1);
    expect(gl.dy).toBe(0);
  });
});

describe('guideUtils — createGuidePoint', () => {
  it('creates a guide point with the given coordinates', () => {
    const gp = createGuidePoint('layer-1', 15, 25);

    expect(gp.id).toBeDefined();
    expect(gp.layerId).toBe('layer-1');
    expect(gp.x).toBe(15);
    expect(gp.y).toBe(25);
    expect(gp.locked).toBe(false);
  });

  it('defaults locked to false', () => {
    const gp = createGuidePoint('l1', 0, 0);
    expect(gp.locked).toBe(false);
  });

  it('accepts locked=true', () => {
    const gp = createGuidePoint('l1', 0, 0, true);
    expect(gp.locked).toBe(true);
  });
});

describe('guideUtils — closestPointOnGuideLine', () => {
  it('projects a point onto a horizontal guide line', () => {
    // Horizontal guide line through (0, 5) with direction (1, 0)
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 5, dx: 1, dy: 0, locked: false };
    const point = { x: 10, y: 20 };

    const closest = closestPointOnGuideLine(guide, point);
    expect(closest.x).toBeCloseTo(10, 6);
    expect(closest.y).toBeCloseTo(5, 6);
  });

  it('projects a point onto a vertical guide line', () => {
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 5, y: 0, dx: 0, dy: 1, locked: false };
    const point = { x: 20, y: 10 };

    const closest = closestPointOnGuideLine(guide, point);
    expect(closest.x).toBeCloseTo(5, 6);
    expect(closest.y).toBeCloseTo(10, 6);
  });

  it('projects a point onto a diagonal guide line', () => {
    // Line through (0,0) with direction (1,1)
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 0.707106781, dy: 0.707106781, locked: false };
    const point = { x: 4, y: 0 };

    const closest = closestPointOnGuideLine(guide, point);
    // Closest on line y=x to (4,0) is (2,2)
    expect(closest.x).toBeCloseTo(2, 5);
    expect(closest.y).toBeCloseTo(2, 5);
  });
});

describe('guideUtils — guideLineIntersection', () => {
  it('computes intersection of two non-parallel guide lines', () => {
    // Horizontal through (0, 5): direction (1,0)
    const g1: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 5, dx: 1, dy: 0, locked: false };
    // Vertical through (3, 0): direction (0,1)
    const g2: ReturnType<typeof createGuideLine> = { id: 'g2', layerId: 'l1', x: 3, y: 0, dx: 0, dy: 1, locked: false };

    const intersection = guideLineIntersection(g1, g2);
    expect(intersection).not.toBeNull();
    expect(intersection!.x).toBeCloseTo(3, 6);
    expect(intersection!.y).toBeCloseTo(5, 6);
  });

  it('returns null for parallel guide lines', () => {
    const g1: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 1, dy: 0, locked: false };
    const g2: ReturnType<typeof createGuideLine> = { id: 'g2', layerId: 'l1', x: 0, y: 5, dx: 1, dy: 0, locked: false };

    expect(guideLineIntersection(g1, g2)).toBeNull();
  });

  it('returns null for coincident parallel lines', () => {
    const g1: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 1, dy: 0, locked: false };
    const g2: ReturnType<typeof createGuideLine> = { id: 'g2', layerId: 'l1', x: 2, y: 0, dx: 2, dy: 0, locked: false };

    expect(guideLineIntersection(g1, g2)).toBeNull();
  });

  it('computes intersection of diagonal and horizontal', () => {
    // Diagonal through (0,0): direction (1,1)
    const diag: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 0.707106781, dy: 0.707106781, locked: false };
    // Horizontal through (0, 4): direction (1,0)
    const horiz: ReturnType<typeof createGuideLine> = { id: 'g2', layerId: 'l1', x: 0, y: 4, dx: 1, dy: 0, locked: false };

    const intersection = guideLineIntersection(diag, horiz);
    expect(intersection).not.toBeNull();
    expect(intersection!.x).toBeCloseTo(4, 5);
    expect(intersection!.y).toBeCloseTo(4, 5);
  });
});

describe('guideUtils — distanceToGuideLine', () => {
  it('returns zero for a point on the line', () => {
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 1, dy: 0, locked: false };
    const dist = distanceToGuideLine(guide, { x: 5, y: 0 });
    expect(dist).toBeCloseTo(0, 6);
  });

  it('returns the perpendicular distance', () => {
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 1, dy: 0, locked: false };
    const dist = distanceToGuideLine(guide, { x: 5, y: 3 });
    expect(dist).toBeCloseTo(3, 6);
  });

  it('returns correct distance for diagonal line', () => {
    // Line y=x
    const guide: ReturnType<typeof createGuideLine> = { id: 'g1', layerId: 'l1', x: 0, y: 0, dx: 0.707106781, dy: 0.707106781, locked: false };
    // Distance from (4, 0) to line y=x is 4/√2 ≈ 2.828
    const dist = distanceToGuideLine(guide, { x: 4, y: 0 });
    expect(dist).toBeCloseTo(2.828, 2);
  });
});

describe('guideUtils — isNearGuidePoint', () => {
  const guidePoint = { id: 'gp1', layerId: 'l1', x: 10, y: 20, locked: false };

  it('returns true when point is within tolerance', () => {
    expect(isNearGuidePoint(guidePoint, { x: 10.005, y: 20.005 }, 0.01)).toBe(true);
  });

  it('returns true when exactly at the point', () => {
    expect(isNearGuidePoint(guidePoint, { x: 10, y: 20 }, 0.01)).toBe(true);
  });

  it('returns false when point is outside tolerance', () => {
    expect(isNearGuidePoint(guidePoint, { x: 10.02, y: 20, }, 0.01)).toBe(false);
  });

  it('returns false for far away point', () => {
    expect(isNearGuidePoint(guidePoint, { x: 100, y: 200 }, 0.5)).toBe(false);
  });
});
