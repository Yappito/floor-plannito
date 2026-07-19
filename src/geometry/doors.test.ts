import { describe, expect, it } from 'vitest';
import type { DoorOpening } from '../domain/model';
import { doorGeometryBoundsPoints, doorLocalGeometry, doorPlanGeometry, doorSubtypeGeometry, doorSwingClearance, doorWalkwayClearance, windowSubtypeGeometry } from './doors';
import type { Vec2 } from './vector';

type Orientation = Pick<DoorOpening, 'hingeSide' | 'swingSide'>;

const states: Array<Orientation & {
  hinge: Vec2;
  closedLeafEnd: Vec2;
  openLeafEnd: Vec2;
  normalSign: 1 | -1;
  arcSweepFlag: 0 | 1;
}> = [
  { hingeSide: 'start', swingSide: 'positive', hinge: { x: 1, y: 0 }, closedLeafEnd: { x: 1.9, y: 0 }, openLeafEnd: { x: 1, y: .9 }, normalSign: 1, arcSweepFlag: 1 },
  { hingeSide: 'start', swingSide: 'negative', hinge: { x: 1, y: 0 }, closedLeafEnd: { x: 1.9, y: 0 }, openLeafEnd: { x: 1, y: -.9 }, normalSign: -1, arcSweepFlag: 0 },
  { hingeSide: 'end', swingSide: 'positive', hinge: { x: 1.9, y: 0 }, closedLeafEnd: { x: 1, y: 0 }, openLeafEnd: { x: 1.9, y: .9 }, normalSign: 1, arcSweepFlag: 0 },
  { hingeSide: 'end', swingSide: 'negative', hinge: { x: 1.9, y: 0 }, closedLeafEnd: { x: 1, y: 0 }, openLeafEnd: { x: 1.9, y: -.9 }, normalSign: -1, arcSweepFlag: 1 },
];

const door = (orientation: Orientation) => ({ offset: 1, width: .9, ...orientation });
const expectPoint = (actual: Vec2, expected: Vec2) => {
  expect(actual.x).toBeCloseTo(expected.x);
  expect(actual.y).toBeCloseTo(expected.y);
};
const svgCircularArcCenter = (start: Vec2, end: Vec2, radius: number, sweepFlag: 0 | 1): Vec2 => {
  const x = (start.x - end.x) / 2; const y = (start.y - end.y) / 2;
  const centreScale = (sweepFlag === 1 ? 1 : -1) * Math.sqrt((radius ** 2 - x ** 2 - y ** 2) / (x ** 2 + y ** 2));
  return { x: (start.x + end.x) / 2 + centreScale * y, y: (start.y + end.y) / 2 - centreScale * x };
};

describe('door geometry', () => {
  it.each(states)('returns canonical local $hingeSide/$swingSide geometry', (state) => {
    expect(doorLocalGeometry(door(state))).toEqual({
      hinge: state.hinge,
      closedLeafEnd: state.closedLeafEnd,
      openLeafEnd: state.openLeafEnd,
      normalSign: state.normalSign,
      arcSweepFlag: state.arcSweepFlag,
    });
  });

  it.each(states)('projects $hingeSide/$swingSide geometry onto horizontal walls', (state) => {
    expect(doorPlanGeometry(door(state), { x: 0, y: 0 }, { x: 4, y: 0 })).toEqual({
      hinge: state.hinge,
      closedLeafEnd: state.closedLeafEnd,
      openLeafEnd: state.openLeafEnd,
      normalSign: state.normalSign,
      arcSweepFlag: state.arcSweepFlag,
    });
  });

  it.each(states)('projects $hingeSide/$swingSide geometry onto a rotated, reversed wall', (state) => {
    const geometry = doorPlanGeometry(door(state), { x: 3, y: 4 }, { x: 3, y: 0 });
    expectPoint(geometry.hinge, { x: 3 + state.hinge.y, y: 4 - state.hinge.x });
    expectPoint(geometry.closedLeafEnd, { x: 3 + state.closedLeafEnd.y, y: 4 - state.closedLeafEnd.x });
    expectPoint(geometry.openLeafEnd, { x: 3 + state.openLeafEnd.y, y: 4 - state.openLeafEnd.x });
    expect(geometry.normalSign).toBe(state.normalSign);
    expect(geometry.arcSweepFlag).toBe(state.arcSweepFlag);
  });

  it.each(states)('selects the $hingeSide/$swingSide SVG arc centered on the hinge', (state) => {
    const geometry = doorLocalGeometry(door(state));
    expectPoint(svgCircularArcCenter(geometry.closedLeafEnd, geometry.openLeafEnd, .9, geometry.arcSweepFlag), geometry.hinge);
  });

  it.each([
    ['start', 'positive', { x: Math.SQRT1_2, y: Math.SQRT1_2 + .9 }],
    ['start', 'negative', { x: Math.SQRT1_2 + .9, y: Math.SQRT1_2 }],
    ['end', 'positive', { x: Math.SQRT1_2 * 1.9 - .9, y: Math.SQRT1_2 * 1.9 }],
    ['end', 'negative', { x: Math.SQRT1_2 * 1.9, y: Math.SQRT1_2 * 1.9 - .9 }],
  ] as const)('includes the interior arc extremum for rotated %s/%s geometry', (hingeSide, swingSide, extremum) => {
    const geometry = doorPlanGeometry(door({ hingeSide, swingSide }), { x: 0, y: 0 }, { x: Math.sqrt(8), y: Math.sqrt(8) });
    const points = doorGeometryBoundsPoints(geometry, .9);
    expect(points).toHaveLength(4);
    expectPoint(points[3], extremum);
  });

  it('handles a wrapped sweep on a rotated, reversed wall', () => {
    const geometry = doorPlanGeometry(door({ hingeSide: 'start', swingSide: 'positive' }), { x: Math.sqrt(2), y: Math.sqrt(2) }, { x: 0, y: 0 });
    const points = doorGeometryBoundsPoints(geometry, .9);
    expect(points).toHaveLength(4);
    expectPoint(points[3], { x: Math.SQRT1_2, y: Math.SQRT1_2 - .9 });
  });

  it('keeps the existing start/positive leaf coordinates as the default', () => {
    expect(doorPlanGeometry(door({ hingeSide: 'start', swingSide: 'positive' }), { x: 0, y: 0 }, { x: 4, y: 0 })).toEqual({
      hinge: { x: 1, y: 0 },
      closedLeafEnd: { x: 1.9, y: 0 },
      openLeafEnd: { x: 1, y: .9 },
      normalSign: 1,
      arcSweepFlag: 1,
    });
  });

  describe('door subtypes', () => {
    const doorWithSubtype = (subtype: string) => ({ offset: 1, width: .9, hingeSide: 'start' as const, swingSide: 'positive' as const, subtype: subtype as 'hinged' | 'sliding' | 'pocket' | 'double' | 'folding' | 'cased' });
    const wallStart = { x: 0, y: 0 };
    const wallEnd = { x: 4, y: 0 };

    it('returns a single leaf for hinged doors', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('hinged'), wallStart, wallEnd);
      expect(result.leafs).toHaveLength(1);
      expect(result.leafs![0].hinge.x).toBeCloseTo(1);
      expect(result.leafs![0].leafEnd.x).toBeCloseTo(1);
      expect(result.leafs![0].leafEnd.y).toBeCloseTo(0.9);
      expect(result.normalSign).toBe(1);
    });

    it('returns a panel for sliding doors', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('sliding'), wallStart, wallEnd, { thickness: 0.2 });
      expect(result.panels).toHaveLength(1);
      expect(result.panels![0].sideOffset).toBeGreaterThan(0);
      expect(result.leafs).toBeUndefined();
    });

    it('returns a dashed slot and panel for pocket doors', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('pocket'), wallStart, wallEnd, { thickness: 0.2 });
      expect(result.dashedSlot).toBeDefined();
      expect(result.panels).toHaveLength(1);
      expect(result.leafs).toBeUndefined();
    });

    it('returns two leaves for double doors', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('double'), wallStart, wallEnd);
      expect(result.leafs).toHaveLength(2);
      // Left leaf swings from start jamb.
      expectPoint(result.leafs![0].hinge, { x: 1, y: 0 });
      // Right leaf swings from end jamb.
      expectPoint(result.leafs![1].hinge, { x: 1.9, y: 0 });
    });

    it('returns fold points for folding doors', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('folding'), wallStart, wallEnd, { thickness: 0.2 });
      expect(result.foldPoints).toBeDefined();
      expect(result.foldPoints!.length).toBeGreaterThanOrEqual(2);
      expect(result.panels).toHaveLength(1);
    });

    it('returns no leafs or panels for cased openings', () => {
      const result = doorSubtypeGeometry(doorWithSubtype('cased'), wallStart, wallEnd);
      expect(result.leafs).toBeUndefined();
      expect(result.panels).toBeUndefined();
    });
  });

  describe('window subtypes', () => {
    it('returns no leafs for a fixed window', () => {
      const result = windowSubtypeGeometry({ offset: 1, width: 1.2, subtype: 'fixed' }, { x: 0, y: 0 }, { x: 4, y: 0 });
      expect(result.leafs).toBeUndefined();
      expect(result.normalSign).toBe(1);
    });

    it('returns a leaf for a casement window', () => {
      const result = windowSubtypeGeometry({ offset: 1, width: 1.2, subtype: 'casement' }, { x: 0, y: 0 }, { x: 4, y: 0 });
      expect(result.leafs).toHaveLength(1);
      expect(result.leafs![0].hinge.x).toBeCloseTo(1);
      expect(result.leafs![0].leafEnd.y).toBeCloseTo(0.6);
    });

    it('returns no leafs for a sliding window', () => {
      const result = windowSubtypeGeometry({ offset: 1, width: 1.2, subtype: 'sliding' }, { x: 0, y: 0 }, { x: 4, y: 0 });
      expect(result.leafs).toBeUndefined();
    });
  });

  describe('door clearance', () => {
    it('computes swing clearance points for a hinged door', () => {
      const points = doorSwingClearance({ offset: 1, width: .9, hingeSide: 'start', swingSide: 'positive' }, { x: 0, y: 0 }, { x: 4, y: 0 });
      expect(points.length).toBeGreaterThan(3);
      expectPoint(points[0], { x: 1, y: 0 }); // First point is hinge.
    });

    it('computes walkway clearance for a door', () => {
      const points = doorWalkwayClearance({ offset: 1, width: .9 }, { x: 0, y: 0 }, { x: 4, y: 0 });
      expect(points).toHaveLength(4);
      // Walkway is perpendicular to the wall (positive y direction).
      expect(points[0].y).toBeCloseTo(1.2);
      expect(points[2].y).toBeCloseTo(0);
    });
  });
});
