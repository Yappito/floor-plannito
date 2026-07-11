import type { Opening, Vertex, Wall } from '../domain/model';
import { add, scale, subtract, normalize, type Vec2 } from '../geometry/vector';

export interface WallPlanSegment { start: Vec2; end: Vec2 }

export function wallPlanSegments(wall: Wall, start: Vertex, end: Vertex, openings: readonly Opening[]): WallPlanSegment[] {
  const direction = normalize(subtract(end, start));
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const segments: WallPlanSegment[] = [];
  let cursor = 0;
  for (const opening of [...openings].sort((a, b) => a.offset - b.offset)) {
    if (opening.offset > cursor) segments.push({ start: add(start, scale(direction, cursor)), end: add(start, scale(direction, opening.offset)) });
    cursor = Math.max(cursor, opening.offset + opening.width);
  }
  if (cursor < length) segments.push({ start: add(start, scale(direction, cursor)), end });
  return segments;
}

export function pointAtWallOffset(start: Vertex, end: Vertex, offset: number): Vec2 {
  return add(start, scale(normalize(subtract(end, start)), offset));
}
