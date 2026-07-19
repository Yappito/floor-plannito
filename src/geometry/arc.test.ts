import { describe, it, expect } from 'vitest';
import {
  isCurvedWall, signedArcLength, pointAtArcT, closestPointOnArc,
  arcBounds, tessellateArc, arcTangentAtT, arcNormalAtT,
  arcAngles, arcRadius, svgArcPath, isValidArcWall,
  pointAtArcOffset, type ArcCurve,
} from './arc';
import { distance } from './vector';

// Helper: make a simple 90° CCW arc from (1, 0) to (0, 1) centered at (0,0).
const ccwArc: ArcCurve = { type: 'arc', centerX: 0, centerY: 0, sweep: 1 };
const ccwStart = { x: 1, y: 0 };
const ccwEnd = { x: 0, y: 1 };

const cwArc: ArcCurve = { type: 'arc', centerX: 0, centerY: 0, sweep: -1 };
const cwStart = { x: 0, y: 1 };
const cwEnd = { x: 1, y: 0 };

const halfCircleCCW: ArcCurve = { type: 'arc', centerX: 0, centerY: 0, sweep: 1 };
const halfStart = { x: 1, y: 0 };
const halfEnd = { x: -1, y: 0 };

function makeWall(curve?: ArcCurve) {
  return { id: 'test-wall', layerId: 'l1', startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7, curve };
}

describe('isCurvedWall', () => {
  it('returns false for a wall without a curve', () => {
    expect(isCurvedWall(makeWall())).toBe(false);
  });
  it('returns true for a wall with a curve', () => {
    expect(isCurvedWall(makeWall(ccwArc))).toBe(true);
  });
});

describe('arcRadius', () => {
  it('computes radius from center to endpoint', () => {
    expect(arcRadius(ccwArc, ccwStart, ccwEnd)).toBeCloseTo(1, 6);
  });
});

describe('arcAngles', () => {
  it('returns correct start/end angles for CCW arc', () => {
    const { startAngle, endAngle } = arcAngles(ccwArc, ccwStart, ccwEnd);
    expect(startAngle).toBeCloseTo(0, 6);
    expect(endAngle).toBeCloseTo(Math.PI / 2, 6);
  });
  it('returns correct start/end angles for CW arc', () => {
    const { startAngle, endAngle } = arcAngles(cwArc, cwStart, cwEnd);
    expect(startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(endAngle).toBeCloseTo(0, 6);
  });
});

describe('signedArcLength', () => {
  it('computes quarter-circle length', () => {
    const len = signedArcLength(ccwArc, ccwStart, ccwEnd);
    expect(len).toBeCloseTo(Math.PI / 2, 6);
  });
  it('computes half-circle length', () => {
    const len = signedArcLength(halfCircleCCW, halfStart, halfEnd);
    expect(len).toBeCloseTo(Math.PI, 6);
  });
  it('computes CW quarter-circle length', () => {
    const len = signedArcLength(cwArc, cwStart, cwEnd);
    expect(len).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('pointAtArcT', () => {
  it('returns start point at t=0', () => {
    const p = pointAtArcT(ccwArc, ccwStart, ccwEnd, 0);
    expect(p.x).toBeCloseTo(1, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });
  it('returns end point at t=1', () => {
    const p = pointAtArcT(ccwArc, ccwStart, ccwEnd, 1);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(1, 6);
  });
  it('returns mid-point at t=0.5', () => {
    const p = pointAtArcT(ccwArc, ccwStart, ccwEnd, 0.5);
    expect(p.x).toBeCloseTo(Math.cos(Math.PI / 4), 6);
    expect(p.y).toBeCloseTo(Math.sin(Math.PI / 4), 6);
  });
});

describe('pointAtArcOffset', () => {
  it('returns start at offset 0', () => {
    const p = pointAtArcOffset(ccwArc, ccwStart, ccwEnd, 0);
    expect(p.x).toBeCloseTo(1, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });
  it('returns correct point at quarter offset', () => {
    const quarter = Math.PI / 4;
    const p = pointAtArcOffset(ccwArc, ccwStart, ccwEnd, quarter);
    expect(p.x).toBeCloseTo(Math.cos(quarter), 4);
    expect(p.y).toBeCloseTo(Math.sin(quarter), 4);
  });
  it('returns end at total length', () => {
    const len = signedArcLength(ccwArc, ccwStart, ccwEnd);
    const p = pointAtArcOffset(ccwArc, ccwStart, ccwEnd, len);
    expect(p.x).toBeCloseTo(0, 4);
    expect(p.y).toBeCloseTo(1, 4);
  });
});

describe('closestPointOnArc', () => {
  it('returns start for point near start', () => {
    const result = closestPointOnArc({ x: 1.1, y: 0 }, ccwArc, ccwStart, ccwEnd);
    expect(result.t).toBeCloseTo(0, 4);
  });
  it('returns end for point near end', () => {
    const result = closestPointOnArc({ x: 0, y: 1.1 }, ccwArc, ccwStart, ccwEnd);
    expect(result.t).toBeCloseTo(1, 4);
  });
  it('returns correct point for point inside arc', () => {
    // Point at angle 30° from center (0,0) at radius ~1.2 → projects to arc at angle 30°
    const angle = Math.PI / 6;
    const testPoint = { x: 1.2 * Math.cos(angle), y: 1.2 * Math.sin(angle) };
    const result = closestPointOnArc(testPoint, ccwArc, ccwStart, ccwEnd);
    expect(result.point.x).toBeCloseTo(Math.cos(angle), 4);
    expect(result.point.y).toBeCloseTo(Math.sin(angle), 4);
    expect(result.distance).toBeCloseTo(0.2, 4);
  });
  it('clamps to arc endpoints for point outside arc span', () => {
    // Point at angle 120° (beyond the 90° arc) → should clamp to end
    const testPoint = { x: -0.5, y: 0.866 };
    const result = closestPointOnArc(testPoint, ccwArc, ccwStart, ccwEnd);
    expect(result.t).toBeCloseTo(1, 4);
  });
});

describe('arcBounds', () => {
  it('includes both endpoints', () => {
    const bounds = arcBounds(ccwArc, ccwStart, ccwEnd);
    expect(bounds.minX).toBeLessThanOrEqual(0);
    expect(bounds.maxX).toBeGreaterThanOrEqual(1);
    expect(bounds.minY).toBeLessThanOrEqual(0);
    expect(bounds.maxY).toBeGreaterThanOrEqual(1);
  });
  it('includes extremal point for half-circle arc', () => {
    const bounds = arcBounds(halfCircleCCW, halfStart, halfEnd);
    // Half-circle from (1,0) to (-1,0) CCW passes through (0,1)
    expect(bounds.maxY).toBeGreaterThanOrEqual(1);
    expect(bounds.minX).toBeLessThanOrEqual(-1);
    expect(bounds.maxX).toBeGreaterThanOrEqual(1);
  });
});

describe('arcTangentAtT', () => {
  it('returns vertical up at start of CCW quarter-circle', () => {
    const tangent = arcTangentAtT(ccwArc, ccwStart, ccwEnd, 0);
    // At (1,0) on CCW circle: tangent points up (0, 1)
    expect(tangent.x).toBeCloseTo(0, 5);
    expect(tangent.y).toBeGreaterThan(0);
  });
  it('returns horizontal left at end of CCW quarter-circle', () => {
    const tangent = arcTangentAtT(ccwArc, ccwStart, ccwEnd, 1);
    // At (0,1) on CCW circle: tangent points left (-1, 0)
    expect(tangent.x).toBeLessThan(0);
    expect(tangent.y).toBeCloseTo(0, 5);
  });
});

describe('arcNormalAtT', () => {
  it('points outward from center', () => {
    const normal = arcNormalAtT(ccwArc, ccwStart, ccwEnd, 0);
    // At (1,0): normal points right (+1, 0)
    expect(normal.x).toBeCloseTo(1, 5);
    expect(normal.y).toBeCloseTo(0, 5);
  });
});

describe('tessellateArc', () => {
  it('produces the correct number of segments', () => {
    const segments = tessellateArc(ccwArc, ccwStart, ccwEnd, 8);
    expect(segments).toHaveLength(8);
  });
  it('first segment starts at start point', () => {
    const segments = tessellateArc(ccwArc, ccwStart, ccwEnd, 4);
    expect(segments[0].start.x).toBeCloseTo(1, 5);
    expect(segments[0].start.y).toBeCloseTo(0, 5);
  });
  it('last segment ends at end point', () => {
    const segments = tessellateArc(ccwArc, ccwStart, ccwEnd, 4);
    expect(segments[3].end.x).toBeCloseTo(0, 5);
    expect(segments[3].end.y).toBeCloseTo(1, 5);
  });
});

describe('isValidArcWall', () => {
  it('validates a valid arc', () => {
    expect(isValidArcWall(ccwArc, ccwStart, ccwEnd)).toBe(true);
  });
  it('rejects arc with center at start point', () => {
    const badArc: ArcCurve = { type: 'arc', centerX: 1, centerY: 0, sweep: 1 };
    expect(isValidArcWall(badArc, ccwStart, ccwEnd)).toBe(false);
  });
  it('rejects arc with coincident start and end', () => {
    expect(isValidArcWall(ccwArc, ccwStart, ccwStart)).toBe(false);
  });
});

describe('svgArcPath', () => {
  it('produces a valid SVG arc command', () => {
    const path = svgArcPath(ccwArc, ccwStart, ccwEnd);
    expect(path).toContain('A');
    expect(path).toContain('1');
    expect(path).toContain('0');
  });
});

describe('integration: distance along arc matches geometry', () => {
  it('arc length is consistent', () => {
    const len = signedArcLength(ccwArc, ccwStart, ccwEnd);
    // Quarter circle of radius 1: length = π/2
    expect(len).toBeCloseTo(Math.PI / 2, 6);
    // Distance from start to end (chord) should be sqrt(2)
    expect(distance(ccwStart, ccwEnd)).toBeCloseTo(Math.sqrt(2), 6);
    // Arc is longer than chord
    expect(len).toBeGreaterThan(distance(ccwStart, ccwEnd));
  });
});

describe('wall length for various arcs', () => {
  it('nearly full-circle CCW arc', () => {
    // Point at angle -10 degrees (~5.934 rad), arc length going CCW from 0 rad:
    // delta = 5.934 - 0, but that's already positive, so len = 5.934 rad
    const bigArc: ArcCurve = { type: 'arc', centerX: 0, centerY: 0, sweep: 1 };
    const bigStart = { x: 1, y: 0 };
    const endAngle = -Math.PI * 10 / 180; // -10 degrees
    const bigEnd = { x: Math.cos(endAngle), y: Math.sin(endAngle) };
    const len = signedArcLength(bigArc, bigStart, bigEnd);
    // CCW from angle 0 to -10°: we go the long way (350° sweep)
    expect(len).toBeCloseTo((Math.PI * 2 + endAngle), 4);
  });
  it('nearly full-circle CW arc', () => {
    const cwBig: ArcCurve = { type: 'arc', centerX: 0, centerY: 0, sweep: -1 };
    const cwStart = { x: 1, y: 0 };
    const endAngle = Math.PI * 10 / 180; // +10 degrees
    const cwEnd = { x: Math.cos(endAngle), y: Math.sin(endAngle) };
    const len = signedArcLength(cwBig, cwStart, cwEnd);
    // CW from angle 0 to +10°: we go the long way (350° sweep)
    expect(len).toBeCloseTo((Math.PI * 2 - endAngle), 4);
  });
});
