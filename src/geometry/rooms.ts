import type { ProjectDocument } from '../domain/model';
import { extractRooms } from './faceExtraction';
import type { Vec2 } from './vector';

export interface DerivedRoom {
  layerId: string;
  wallIds: string[];
  points: Vec2[];
  /** Stable identifier for matching against persisted Room entities (nullable for auto-derived-only). */
  roomId?: string;
}

/**
 * Derive the closed rooms on a layer. Delegates to deterministic planar face
 * extraction (`extractRooms`) which supports shared, branched, intersecting,
 * and nested wall networks via a DCEL subdivision. Simple isolated closed
 * loops continue to produce exactly one room each, preserving parity with the
 * earlier degree-two walk for the P0.2 corpus and existing callers.
 */
export function deriveClosedRooms(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerId: string): DerivedRoom[] {
  const result = extractRooms(document, layerId);
  if (result.kind === 'too-complex') return [];
  return result.rooms;
}

export function pointInPolygon(point: Vec2, polygon: readonly Vec2[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index];
    const b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function segmentIntersectionParameter(from: Vec2, to: Vec2, a: Vec2, b: Vec2): number | null {
  const ray = { x: to.x - from.x, y: to.y - from.y };
  const edge = { x: b.x - a.x, y: b.y - a.y };
  const denominator = ray.x * edge.y - ray.y * edge.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const offset = { x: a.x - from.x, y: a.y - from.y };
  const t = (offset.x * edge.y - offset.y * edge.x) / denominator;
  const u = (offset.x * ray.y - offset.y * ray.x) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function cameraSideHiddenWallIds(rooms: readonly DerivedRoom[], camera: Vec2, target: Vec2): string[] {
  const room = rooms.find((entry) => pointInPolygon(target, entry.points));
  if (!room) return [];
  const hits = room.points.flatMap((point, index) => {
    const t = segmentIntersectionParameter(camera, target, point, room.points[(index + 1) % room.points.length]);
    return t === null ? [] : [{ wallId: room.wallIds[index], t }];
  });
  if (!hits.length) return [];
  const closest = Math.min(...hits.map((hit) => hit.t));
  return [...new Set(hits.filter((hit) => Math.abs(hit.t - closest) < 1e-7).map((hit) => hit.wallId))];
}
