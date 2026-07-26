import type { Vec2 } from './vector';

export const REGION_GEOMETRY_TOLERANCE = 1e-9;

export type PointInPolygonLocation = 'inside' | 'outside' | 'boundary';
export type RegionValidationResult = { valid: true } | { valid: false; reason: string };

function ringTolerance(rings: readonly (readonly Vec2[])[], tolerance: number): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const point of ring) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  const extent = Math.max(1, maxX - minX, maxY - minY);
  return Math.abs(tolerance) * extent;
}

function cross(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointOnSegment(point: Vec2, start: Vec2, end: Vec2, tolerance: number): boolean {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length <= tolerance) return Math.hypot(point.x - start.x, point.y - start.y) <= tolerance;
  if (Math.abs(cross(start, end, point)) > tolerance * length) return false;
  return point.x >= Math.min(start.x, end.x) - tolerance
    && point.x <= Math.max(start.x, end.x) + tolerance
    && point.y >= Math.min(start.y, end.y) - tolerance
    && point.y <= Math.max(start.y, end.y) + tolerance;
}

export function signedPolygonArea(ring: readonly Vec2[]): number {
  if (ring.length < 3) return 0;
  let twiceArea = 0;
  const origin = ring[0];
  for (let index = 1; index < ring.length - 1; index += 1) {
    twiceArea += cross(origin, ring[index], ring[index + 1]);
  }
  return twiceArea / 2;
}

export function polygonArea(ring: readonly Vec2[]): number {
  return Math.abs(signedPolygonArea(ring));
}

export function segmentsIntersect(
  firstStart: Vec2,
  firstEnd: Vec2,
  secondStart: Vec2,
  secondEnd: Vec2,
  tolerance = REGION_GEOMETRY_TOLERANCE,
): boolean {
  const scaledTolerance = ringTolerance([[firstStart, firstEnd, secondStart, secondEnd]], tolerance);
  const firstLength = Math.hypot(firstEnd.x - firstStart.x, firstEnd.y - firstStart.y);
  const secondLength = Math.hypot(secondEnd.x - secondStart.x, secondEnd.y - secondStart.y);
  const crossTolerance = scaledTolerance * Math.max(1, firstLength, secondLength);
  const c1 = cross(firstStart, firstEnd, secondStart);
  const c2 = cross(firstStart, firstEnd, secondEnd);
  const c3 = cross(secondStart, secondEnd, firstStart);
  const c4 = cross(secondStart, secondEnd, firstEnd);

  if (((c1 > crossTolerance && c2 < -crossTolerance) || (c1 < -crossTolerance && c2 > crossTolerance))
    && ((c3 > crossTolerance && c4 < -crossTolerance) || (c3 < -crossTolerance && c4 > crossTolerance))) return true;

  return (Math.abs(c1) <= crossTolerance && pointOnSegment(secondStart, firstStart, firstEnd, scaledTolerance))
    || (Math.abs(c2) <= crossTolerance && pointOnSegment(secondEnd, firstStart, firstEnd, scaledTolerance))
    || (Math.abs(c3) <= crossTolerance && pointOnSegment(firstStart, secondStart, secondEnd, scaledTolerance))
    || (Math.abs(c4) <= crossTolerance && pointOnSegment(firstEnd, secondStart, secondEnd, scaledTolerance));
}

export function classifyPointInPolygon(
  point: Vec2,
  ring: readonly Vec2[],
  tolerance = REGION_GEOMETRY_TOLERANCE,
): PointInPolygonLocation {
  if (ring.length < 3) return 'outside';
  const scaledTolerance = ringTolerance([ring, [point]], tolerance);
  let inside = false;
  for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index];
    const end = ring[(index + 1) % ring.length];
    if (pointOnSegment(point, start, end, scaledTolerance)) return 'boundary';
    const crossesRay = (start.y > point.y) !== (end.y > point.y);
    if (crossesRay) {
      const xAtPointY = start.x + (point.y - start.y) * (end.x - start.x) / (end.y - start.y);
      if (xAtPointY > point.x) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

export function pointInPolygon(point: Vec2, ring: readonly Vec2[], tolerance = REGION_GEOMETRY_TOLERANCE): boolean {
  return classifyPointInPolygon(point, ring, tolerance) !== 'outside';
}

export function validateSimpleNonzeroRing(
  ring: readonly Vec2[],
  tolerance = REGION_GEOMETRY_TOLERANCE,
): RegionValidationResult {
  if (ring.length < 3 || ring.length > 200) return { valid: false, reason: 'A polygon ring must have between 3 and 200 points.' };
  if (ring.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return { valid: false, reason: 'Polygon points must be finite.' };
  const scaledTolerance = ringTolerance([ring], tolerance);
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    if (Math.hypot(next.x - ring[index].x, next.y - ring[index].y) <= scaledTolerance) {
      return { valid: false, reason: 'A polygon ring cannot contain duplicate adjacent points.' };
    }
  }
  const minX = Math.min(...ring.map((point) => point.x));
  const maxX = Math.max(...ring.map((point) => point.x));
  const minY = Math.min(...ring.map((point) => point.y));
  const maxY = Math.max(...ring.map((point) => point.y));
  const extent = Math.max(1, maxX - minX, maxY - minY);
  if (polygonArea(ring) <= Math.abs(tolerance) * extent * extent) {
    return { valid: false, reason: 'A polygon ring must have nonzero area.' };
  }
  for (let first = 0; first < ring.length; first += 1) {
    const firstNext = (first + 1) % ring.length;
    for (let second = first + 1; second < ring.length; second += 1) {
      const secondNext = (second + 1) % ring.length;
      if (first === second || firstNext === second || secondNext === first) continue;
      if (segmentsIntersect(ring[first], ring[firstNext], ring[second], ring[secondNext], tolerance)) {
        return { valid: false, reason: 'A polygon ring cannot cross or touch itself.' };
      }
    }
  }
  return { valid: true };
}

function ringsIntersect(first: readonly Vec2[], second: readonly Vec2[], tolerance: number): boolean {
  for (let firstIndex = 0; firstIndex < first.length; firstIndex += 1) {
    for (let secondIndex = 0; secondIndex < second.length; secondIndex += 1) {
      if (segmentsIntersect(
        first[firstIndex], first[(firstIndex + 1) % first.length],
        second[secondIndex], second[(secondIndex + 1) % second.length],
        tolerance,
      )) return true;
    }
  }
  return false;
}

export function validateSlabOpening(
  outerRing: readonly Vec2[],
  existingOpenings: readonly (readonly Vec2[])[],
  opening: readonly Vec2[],
  tolerance = REGION_GEOMETRY_TOLERANCE,
): RegionValidationResult {
  const simple = validateSimpleNonzeroRing(opening, tolerance);
  if (!simple.valid) return simple;
  if (opening.some((point) => classifyPointInPolygon(point, outerRing, tolerance) !== 'inside')
    || ringsIntersect(opening, outerRing, tolerance)) {
    return { valid: false, reason: 'A slab opening must be strictly inside the slab boundary.' };
  }
  for (const existing of existingOpenings) {
    if (ringsIntersect(opening, existing, tolerance)
      || opening.some((point) => pointInPolygon(point, existing, tolerance))
      || existing.some((point) => pointInPolygon(point, opening, tolerance))) {
      return { valid: false, reason: 'A slab opening cannot overlap or touch another opening.' };
    }
  }
  return { valid: true };
}
