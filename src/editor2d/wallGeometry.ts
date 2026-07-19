import type { Opening, Vertex, Wall } from '../domain/model';
import { add, scale, normalize, subtract, type Vec2 } from '../geometry/vector';
import { isCurvedWall, pointAtArcT, pointAtArcOffset, signedArcLength } from '../geometry/arc';

/** A straight segment approximating a wall section (used for straight walls and tessellated arcs). */
export interface WallPlanSegment { start: Vec2; end: Vec2 }

/**
 * Produce the visible plan segments for a wall, excluding opening intervals.
 * For straight walls, this returns straight segments (unchanged from before).
 * For curved walls, each segment is a straight-line approximation of an arc section.
 * Uses 32 segments for smooth rendering of the full arc.
 */
export function wallPlanSegments(wall: Wall, start: Vertex, end: Vertex, openings: readonly Opening[]): WallPlanSegment[] {
  if (isCurvedWall(wall)) {
    return curvedWallPlanSegments(wall, start, end, openings);
  }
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

/**
 * For curved walls, break the arc into tessellated segments, then cut out
 * opening intervals along the arc. Uses arc-length parameterization so
 * openings align correctly along the curve.
 */
function curvedWallPlanSegments(wall: Wall & { curve: import('../geometry/arc').ArcCurve }, start: Vertex, end: Vertex, openings: readonly Opening[]): WallPlanSegment[] {
  const totalLength = signedArcLength(wall.curve, start, end);
  if (totalLength <= 0) return [];

  // Build opening intervals (offset, offset+width) as cut points along the arc.
  const cutPoints: number[] = [0];
  for (const opening of openings) {
    cutPoints.push(opening.offset);
    cutPoints.push(opening.offset + opening.width);
  }
  cutPoints.push(totalLength);
  cutPoints.sort((a, b) => a - b);

  // Merge intervals: produce [0, cut1], [cut1+width1, cut2], [cut2+width2, cut3], ...
  const merged: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const opening of [...openings].sort((a, b) => a.offset - b.offset)) {
    if (opening.offset > cursor) merged.push({ start: cursor, end: opening.offset });
    cursor = Math.max(cursor, opening.offset + opening.width);
  }
  if (cursor < totalLength) merged.push({ start: cursor, end: totalLength });

  // Tessellate each interval.
  const result: WallPlanSegment[] = [];
  for (const interval of merged) {
    const segStart = interval.start;
    const segEnd = interval.end;
    const segLength = segEnd - segStart;
    if (segLength <= 1e-9) continue;
    // Use adaptive tessellation based on segment length vs total length.
    const ratio = segLength / totalLength;
    const segmentCount = Math.max(1, Math.round(ratio * 32));
    for (let i = 0; i < segmentCount; i += 1) {
      const t0 = (segStart + (segLength * i) / segmentCount) / totalLength;
      const t1 = (segStart + (segLength * (i + 1)) / segmentCount) / totalLength;
      const p0 = pointAtArcT(wall.curve, start, end, t0);
      const p1 = pointAtArcT(wall.curve, start, end, t1);
      result.push({ start: p0, end: p1 });
    }
  }
  return result;
}

/**
 * Get a world-space point at a given offset along the wall from its start.
 * For straight walls: linear interpolation.
 * For curved walls: arc-parameterized position.
 */
export function pointAtWallOffset(start: Vertex, end: Vertex, offset: number, wall?: Wall): Vec2 {
  if (wall && isCurvedWall(wall)) {
    return pointAtArcOffset(wall.curve, start, end, offset);
  }
  return add(start, scale(normalize(subtract(end, start)), offset));
}
