import type { Opening, Vertex, Wall } from '../domain/model';
import { add, distance, dot, normalize, perpendicular, scale, subtract, type Vec2 } from './vector';
import { arcTangentAtT, isCurvedWall, signedArcLength } from './arc';

export interface WallFrame {
  origin: Vec2;
  tangent: Vec2;
  normal: Vec2;
  length: number;
}

export function wallFrame(wall: Wall, start: Vertex, end: Vertex): WallFrame {
  if (wall.startVertexId !== start.id || wall.endVertexId !== end.id) {
    throw new Error('Vertices do not match wall endpoint references');
  }
  if (isCurvedWall(wall)) {
    // For curved walls, use the tangent at the start point.
    const tangent = arcTangentAtT(wall.curve, start, end, 0);
    return {
      origin: start,
      tangent: normalize(tangent),
      normal: perpendicular(normalize(tangent)),
      length: signedArcLength(wall.curve, start, end),
    };
  }
  const direction = subtract(end, start);
  return { origin: start, tangent: normalize(direction), normal: perpendicular(normalize(direction)), length: distance(start, end) };
}

/** Compute the wall length, accounting for arcs. */
export function wallLength(wall: Wall, start: Vertex, end: Vertex): number {
  if (isCurvedWall(wall)) {
    return signedArcLength(wall.curve, start, end);
  }
  return distance(start, end);
}

export function planToWallLocal(point: Vec2, frame: WallFrame): Vec2 {
  const offset = subtract(point, frame.origin);
  return { x: dot(offset, frame.tangent), y: dot(offset, frame.normal) };
}

export function wallLocalToPlan(point: Vec2, frame: WallFrame): Vec2 {
  return add(frame.origin, add(scale(frame.tangent, point.x), scale(frame.normal, point.y)));
}

/** Tangent direction at a given wall-relative offset along a wall. */
export function wallTangentAtOffset(wall: Wall, start: Vertex, end: Vertex, offset: number): Vec2 {
  if (isCurvedWall(wall)) {
    const totalLength = signedArcLength(wall.curve, start, end);
    const t = totalLength > 0 ? Math.max(0, Math.min(1, offset / totalLength)) : 0;
    return normalize(arcTangentAtT(wall.curve, start, end, t));
  }
  return normalize(subtract(end, start));
}

export interface OpeningValidation {
  valid: boolean;
  errors: string[];
}

export function validateOpeningIntervals(openings: readonly Opening[], wallLength: number, wallHeight: number): OpeningValidation {
  const errors: string[] = [];
  const sorted = [...openings].sort((a, b) => a.offset - b.offset);
  for (const opening of sorted) {
    if (opening.offset < 0 || opening.offset + opening.width > wallLength) errors.push(`Opening ${opening.id} extends beyond the wall`);
    if (opening.sillHeight + opening.height > wallHeight) errors.push(`Opening ${opening.id} extends above the wall`);
    if (opening.kind === 'door' && opening.sillHeight !== 0) errors.push(`Door ${opening.id} must start at floor level`);
  }
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (current.offset < previous.offset + previous.width) errors.push(`Openings ${previous.id} and ${current.id} overlap`);
  }
  return { valid: errors.length === 0, errors };
}

export interface WallSolidBlock {
  x: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  role: 'wall' | 'sill' | 'lintel';
}

export function deriveWallSolidBlocks(wall: Pick<Wall, 'thickness' | 'height'>, wallLength: number, openings: readonly Opening[]): WallSolidBlock[] {
  const validation = validateOpeningIntervals(openings, wallLength, wall.height);
  if (!validation.valid) throw new RangeError(validation.errors.join('; '));

  const blocks: WallSolidBlock[] = [];
  let cursor = 0;
  for (const opening of [...openings].sort((a, b) => a.offset - b.offset)) {
    if (opening.offset > cursor) {
      blocks.push({ x: cursor, z: 0, width: opening.offset - cursor, height: wall.height, depth: wall.thickness, role: 'wall' });
    }
    if (opening.kind === 'window' && opening.sillHeight > 0) {
      blocks.push({ x: opening.offset, z: 0, width: opening.width, height: opening.sillHeight, depth: wall.thickness, role: 'sill' });
    }
    const lintelBottom = opening.sillHeight + opening.height;
    if (lintelBottom < wall.height) {
      blocks.push({ x: opening.offset, z: lintelBottom, width: opening.width, height: wall.height - lintelBottom, depth: wall.thickness, role: 'lintel' });
    }
    cursor = opening.offset + opening.width;
  }
  if (cursor < wallLength) {
    blocks.push({ x: cursor, z: 0, width: wallLength - cursor, height: wall.height, depth: wall.thickness, role: 'wall' });
  }
  return blocks;
}
