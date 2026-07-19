import type { Wall } from '../domain/model';
import { distance, type Vec2 } from './vector';

export const ARC_ANGLE_TOLERANCE = 1e-10;

/**
 * Arc curve data stored on a wall. The wall's start and end vertices define the
 * arc endpoints; `center` and `sweep` define the arc shape. The radius is
 * derived as `distance(center, start)`.
 */
export interface ArcCurve {
  type: 'arc';
  centerX: number;
  centerY: number;
  sweep: 1 | -1; // 1 = counterclockwise, -1 = clockwise
}

/** Type guard: true if the wall has a curve (is an arc). */
export function isCurvedWall(wall: Wall): wall is Wall & { curve: ArcCurve } {
  return wall.curve !== undefined;
}

/** Derive the arc center position as a Vec2. */
export function arcCenterVec(curve: ArcCurve): Vec2 {
  return { x: curve.centerX, y: curve.centerY };
}

/** Derive the radius from the center to start/end. Returns 0 if start === center. */
export function arcRadius(curve: ArcCurve, start: Vec2, end: Vec2): number {
  // Both start and end should be at the same distance from center; use the mean.
  const r1 = distance(start, arcCenterVec(curve));
  const r2 = distance(end, arcCenterVec(curve));
  return Math.abs(r1) < ARC_ANGLE_TOLERANCE ? r2 : (r1 + r2) / 2;
}

/**
 * Compute the signed arc length (positive for the sweep direction).
 * Sweep is 1 for CCW (positive angle), -1 for CW (negative angle).
 */
export function arcLength(
  radius: number, startAngle: number, endAngle: number, sweep: 1 | -1,
): number {
  let delta = endAngle - startAngle;
  // Normalize delta to the shortest arc in the sweep direction.
  if (sweep === 1) {
    // CCW: ensure delta is positive (0 to 2π)
    if (delta < 0) delta += Math.PI * 2;
  } else {
    // CW: ensure delta is negative (-2π to 0)
    if (delta > 0) delta -= Math.PI * 2;
  }
  return Math.abs(delta * radius);
}

/** Arc angles from center to start and end. */
export function arcAngles(curve: ArcCurve, start: Vec2, end: Vec2): { startAngle: number; endAngle: number } {
  const center = arcCenterVec(curve);
  return {
    startAngle: Math.atan2(start.y - center.y, start.x - center.x),
    endAngle: Math.atan2(end.y - center.y, end.x - center.x),
  };
}

/** Compute an angle at a given parametric t [0,1] along the arc from start to end. */
export function arcAngleAtT(curve: ArcCurve, start: Vec2, end: Vec2, t: number): number {
  const { startAngle, endAngle } = arcAngles(curve, start, end);
  let delta = endAngle - startAngle;
  if (curve.sweep === 1) {
    if (delta < 0) delta += Math.PI * 2;
  } else {
    if (delta > 0) delta -= Math.PI * 2;
  }
  return startAngle + delta * t;
}

/** Compute a point at a given parametric t [0,1] along the arc. */
export function pointAtArcT(curve: ArcCurve, start: Vec2, end: Vec2, t: number): Vec2 {
  const center = arcCenterVec(curve);
  const radius = arcRadius(curve, start, end);
  const angle = arcAngleAtT(curve, start, end, t);
  return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
}

/**
 * Point at a distance along the arc from the start.
 * Offset is in world units (metres). Returns start at offset=0, end at offset=arcLength.
 */
export function pointAtArcOffset(
  curve: ArcCurve, start: Vec2, end: Vec2, offset: number,
): Vec2 {
  const totalLength = signedArcLength(curve, start, end);
  if (totalLength <= ARC_ANGLE_TOLERANCE) return { x: start.x, y: start.y };
  const t = Math.max(0, Math.min(1, offset / totalLength));
  return pointAtArcT(curve, start, end, t);
}

/** Get the signed arc length (always positive). */
export function signedArcLength(curve: ArcCurve, start: Vec2, end: Vec2): number {
  const radius = arcRadius(curve, start, end);
  const { startAngle, endAngle } = arcAngles(curve, start, end);
  return arcLength(radius, startAngle, endAngle, curve.sweep);
}

/** Tangent direction at a given t along the arc. */
export function arcTangentAtT(curve: ArcCurve, start: Vec2, end: Vec2, t: number): Vec2 {
  const angle = arcAngleAtT(curve, start, end, t);
  const sign = curve.sweep;
  return { x: -sign * Math.sin(angle), y: sign * Math.cos(angle) };
}

/** Normal direction at a given t (outward-pointing). */
export function arcNormalAtT(curve: ArcCurve, start: Vec2, end: Vec2, t: number): Vec2 {
  const angle = arcAngleAtT(curve, start, end, t);
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/**
 * Closest point on a circular arc.
 * Projects the point onto the arc's circle, then clamps to the arc's angular range.
 */
export function closestPointOnArc(
  point: Vec2, curve: ArcCurve, start: Vec2, end: Vec2,
): { point: Vec2; t: number; distance: number } {
  const center = arcCenterVec(curve);
  const radius = arcRadius(curve, start, end);
  const { startAngle, endAngle } = arcAngles(curve, start, end);

  // Project point onto the circle (closest on the full circle).
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const dist = Math.hypot(dx, dy);
  if (dist < ARC_ANGLE_TOLERANCE) {
    // Point at center: find the nearest arc endpoint.
    const dStart = distance(point, start);
    const dEnd = distance(point, end);
    return dStart <= dEnd
      ? { point: { x: start.x, y: start.y }, t: 0, distance: dStart }
      : { point: { x: end.x, y: end.y }, t: 1, distance: dEnd };
  }

  const projectedAngle = Math.atan2(dy, dx);

  // Check if the projected angle lies within the arc's angular range.
  const clampedAngle = clampAngleToArc(projectedAngle, startAngle, endAngle, curve.sweep);

  const pointOnArc: Vec2 = {
    x: center.x + radius * Math.cos(clampedAngle),
    y: center.y + radius * Math.sin(clampedAngle),
  };

  // Compute parametric t from the clamped angle.
  let delta = endAngle - startAngle;
  if (curve.sweep === 1 && delta < 0) delta += Math.PI * 2;
  else if (curve.sweep === -1 && delta > 0) delta -= Math.PI * 2;

  let angleOffset = clampedAngle - startAngle;
  if (curve.sweep === 1 && angleOffset < 0) angleOffset += Math.PI * 2;
  else if (curve.sweep === -1 && angleOffset > 0) angleOffset -= Math.PI * 2;

  const t = Math.abs(delta) > ARC_ANGLE_TOLERANCE ? Math.max(0, Math.min(1, angleOffset / delta)) : 0;

  return { point: pointOnArc, t, distance: distance(point, pointOnArc) };
}

/** Clamp an angle to the arc's angular span, respecting sweep direction. */
function clampAngleToArc(angle: number, startAngle: number, endAngle: number, sweep: 1 | -1): number {
  if (sweep === 1) {
    // CCW: angles go from startAngle up to (possibly) startAngle + 2π
    let a = angle;
    if (a < startAngle) a += Math.PI * 2;
    const end = endAngle < startAngle ? endAngle + Math.PI * 2 : endAngle;
    if (a < startAngle) return startAngle;
    if (a > end) return end;
    return a;
  } else {
    // CW: angles go from startAngle down to (possibly) startAngle - 2π
    let a = angle;
    if (a > startAngle) a -= Math.PI * 2;
    const end = endAngle > startAngle ? endAngle - Math.PI * 2 : endAngle;
    if (a > startAngle) return startAngle;
    if (a < end) return end;
    return a;
  }
}

/** Bounding box of an arc. Includes endpoints and extremal points on the circle. */
export function arcBounds(curve: ArcCurve, start: Vec2, end: Vec2): { minX: number; minY: number; maxX: number; maxY: number } {
  const center = arcCenterVec(curve);
  const radius = arcRadius(curve, start, end);
  const { startAngle, endAngle } = arcAngles(curve, start, end);

  // Always include endpoints.
  let minX = Math.min(start.x, end.x);
  let minY = Math.min(start.y, end.y);
  let maxX = Math.max(start.x, end.x);
  let maxY = Math.max(start.y, end.y);

  // Check quadrant extremal angles (0, π/2, π, 3π/2).
  for (let q = 0; q < 4; q += 1) {
    const qAngle = (q * Math.PI) / 2;
    const clamped = clampAngleToArc(qAngle, startAngle, endAngle, curve.sweep);
    if (Math.abs(clamped - qAngle) < ARC_ANGLE_TOLERANCE) {
      const px = center.x + radius * Math.cos(qAngle);
      const py = center.y + radius * Math.sin(qAngle);
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Tessellate an arc into straight-line segments for rendering or hit-testing.
 * Returns an array of `{ start, end }` segments that approximate the arc.
 * `segments` controls the number of segments (default 16 for rendering, fewer for coarse).
 */
export function tessellateArc(
  curve: ArcCurve, start: Vec2, end: Vec2, segments = 16,
): { start: Vec2; end: Vec2 }[] {
  const result: { start: Vec2; end: Vec2 }[] = [];
  for (let i = 0; i < segments; i += 1) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const p0 = pointAtArcT(curve, start, end, t0);
    const p1 = pointAtArcT(curve, start, end, t1);
    result.push({ start: p0, end: p1 });
  }
  return result;
}

/** SVG arc path command for a given arc curve between start and end. */
export function svgArcPath(curve: ArcCurve, start: Vec2, end: Vec2): string {
  const radius = arcRadius(curve, start, end);
  const { startAngle, endAngle } = arcAngles(curve, start, end);

  // Determine the large-arc flag (is the arc more than 180 degrees?)
  let delta = endAngle - startAngle;
  if (curve.sweep === 1 && delta < 0) delta += Math.PI * 2;
  else if (curve.sweep === -1 && delta > 0) delta -= Math.PI * 2;
  const largeArc = Math.abs(delta) > Math.PI ? 1 : 0;

  // SVG sweep flag: 0 = CW, 1 = CCW. Our sweep: 1 = CCW, -1 = CW. So map: sweep===1 → 1, sweep===-1 → 0.
  const svgSweep = curve.sweep === 1 ? 1 : 0;

  return `A ${radius} ${radius} 0 ${largeArc} ${svgSweep} ${end.x} ${end.y}`;
}

/** Determine if a wall with a curve is valid (center not at endpoints, arc has positive length). */
export function isValidArcWall(curve: ArcCurve, start: Vec2, end: Vec2): boolean {
  const center = arcCenterVec(curve);
  if (!Number.isFinite(curve.centerX) || !Number.isFinite(curve.centerY)) return false;
  // Center must not coincide with start or end.
  if (distance(center, start) < ARC_ANGLE_TOLERANCE) return false;
  if (distance(center, end) < ARC_ANGLE_TOLERANCE) return false;
  // Start and end must not be the same point.
  if (distance(start, end) < ARC_ANGLE_TOLERANCE) return false;
  // Arc must have positive length.
  if (signedArcLength(curve, start, end) < ARC_ANGLE_TOLERANCE) return false;
  return true;
}
