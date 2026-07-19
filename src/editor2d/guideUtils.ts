import type { GuideLine, GuidePoint } from '../domain/model';
import { createId } from '../domain/defaults';
import { distance, type Vec2 } from '../geometry/vector';

/** Direction (dx, dy) normalized. If dx,dy is zero, defaults to (1, 0). */
export function normalizeDirection(dx: number, dy: number): { dx: number; dy: number } {
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return { dx: 1, dy: 0 };
  return { dx: dx / len, dy: dy / len };
}

export function createGuideLine(layerId: string, x: number, y: number, dx: number, dy: number, locked = false): GuideLine {
  const { dx: ndx, dy: ndy } = normalizeDirection(dx, dy);
  return { id: createId(), layerId, x, y, dx: ndx, dy: ndy, locked };
}

export function createGuidePoint(layerId: string, x: number, y: number, locked = false): GuidePoint {
  return { id: createId(), layerId, x, y, locked };
}

/**
 * Find the closest point on an infinite guide line to a given point.
 */
export function closestPointOnGuideLine(guide: GuideLine, point: Vec2): Vec2 {
  const dx = point.x - guide.x;
  const dy = point.y - guide.y;
  const dot = dx * guide.dx + dy * guide.dy;
  return { x: guide.x + dot * guide.dx, y: guide.y + dot * guide.dy };
}

/**
 * Compute the intersection point of two infinite guide lines, or null if parallel.
 */
export function guideLineIntersection(g1: GuideLine, g2: GuideLine): Vec2 | null {
  const det = g1.dx * g2.dy - g1.dy * g2.dx;
  if (Math.abs(det) < 1e-12) return null;
  const dx = g2.x - g1.x;
  const dy = g2.y - g1.y;
  const t1 = (dx * g2.dy - dy * g2.dx) / det;
  return { x: g1.x + t1 * g1.dx, y: g1.y + t1 * g1.dy };
}

/**
 * Distance from a point to an infinite guide line.
 */
export function distanceToGuideLine(guide: GuideLine, point: Vec2): number {
  return distance(point, closestPointOnGuideLine(guide, point));
}

/**
 * Test if a point is within tolerance of a guide point.
 */
export function isNearGuidePoint(guide: GuidePoint, point: Vec2, tolerance: number): boolean {
  return distance(guide, point) <= tolerance;
}
