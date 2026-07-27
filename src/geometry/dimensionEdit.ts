import type { Dimension, ProjectDocument, Vertex } from '../domain/model';
import { distance, type Vec2 } from './vector';

/**
 * Describes a vertex position change needed to set a dimension's length.
 */
export interface VertexMove {
  id: string;
  x: number;
  y: number;
}

/**
 * Compute the vertex moves needed to set a dimension's length to a target value.
 *
 * The dimension→geometry associativity (P6.1) inverts the normal geometry→dimension
 * direction: instead of the dimension following the geometry, the geometry moves to
 * match a user-typed dimension length.
 *
 * Strategy: keep the start endpoint fixed and move the end endpoint along the
 * start→end direction so the distance equals the target. The end endpoint's
 * referenced entity (vertex or wall endpoint) is the one that moves.
 *
 * Returns null if the dimension has no usable references (pure annotation — the
 * geometry cannot be inferred), or if the target is non-positive/non-finite.
 */
export function computeDimensionGeometryEdit(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  dimension: Dimension,
  targetLength: number,
): VertexMove[] | null {
  if (!Number.isFinite(targetLength) || targetLength <= 0) return null;

  const start = dimension.start;
  const end = dimension.end;
  const currentLength = distance(start, end);
  if (currentLength < 1e-12) return null; // degenerate — can't determine direction

  // Compute the new end position: same direction, target length from start.
  const dx = (end.x - start.x) / currentLength;
  const dy = (end.y - start.y) / currentLength;
  const newEnd: Vec2 = { x: start.x + dx * targetLength, y: start.y + dy * targetLength };

  const moves: VertexMove[] = [];

  // Move the end-referenced entity to newEnd.
  if (dimension.refEndKind === 'vertex' && dimension.refEndId) {
    const vertex = document.vertices.find((v) => v.id === dimension.refEndId);
    if (vertex) moves.push({ id: vertex.id, x: newEnd.x, y: newEnd.y });
  } else if (dimension.refEndKind === 'wall' && dimension.refEndId && dimension.refEndParam !== null) {
    // The dimension end is at a parametric position along a wall. Move the wall's
    // endpoint vertex that is closest to the param position to the new end point.
    const wall = document.walls.find((w) => w.id === dimension.refEndId);
    if (wall) {
      const startVertex = document.vertices.find((v) => v.id === wall.startVertexId);
      const endVertex = document.vertices.find((v) => v.id === wall.endVertexId);
      if (startVertex && endVertex) {
        // The param is 0..1 along the wall. Move the nearer endpoint.
        const moveVertex = dimension.refEndParam < 0.5 ? startVertex : endVertex;
        moves.push({ id: moveVertex.id, x: newEnd.x, y: newEnd.y });
      }
    }
  }

  // If the start endpoint also references a vertex and the dimension is anchored
  // at both ends, we keep the start fixed (the geometry moves relative to start).
  // No move for the start-referenced entity — it stays put.

  // If no moves were computed, the dimension has no usable references.
  return moves.length > 0 ? moves : null;
}

/**
 * Apply dimension geometry edits to a document's vertices.
 * Returns the updated vertices array (pure — does not mutate the input).
 */
export function applyDimensionGeometryEdit(
  vertices: Vertex[],
  moves: VertexMove[],
): Vertex[] {
  const moveMap = new Map(moves.map((m) => [m.id, m]));
  return vertices.map((v) => {
    const move = moveMap.get(v.id);
    return move ? { ...v, x: move.x, y: move.y } : v;
  });
}