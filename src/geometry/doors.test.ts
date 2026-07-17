import { describe, expect, it } from 'vitest';
import type { DoorOpening } from '../domain/model';
import { doorGeometryBoundsPoints, doorLocalGeometry, doorPlanGeometry } from './doors';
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
});
