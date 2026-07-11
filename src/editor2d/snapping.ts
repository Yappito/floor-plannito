import type { Vertex } from '../domain/model';
import { closestPointOnSegment, distance, type Vec2 } from '../geometry/vector';

export interface SnapResult {
  point: Vec2;
  kind: 'none' | 'grid' | 'vertex' | 'wall' | 'orthogonal';
  targetId?: string;
}

interface SnapOptions {
  point: Vec2;
  gridSpacing: number;
  tolerance: number;
  vertices: readonly Vertex[];
  walls?: readonly { id: string; start: Vec2; end: Vec2 }[];
  grid?: boolean;
  snapVertices?: boolean;
  snapWalls?: boolean;
}

export function constrainOrthogonal(start: Vec2, point: Vec2): Vec2 {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  return Math.abs(dx) >= Math.abs(dy) ? { x: point.x, y: start.y } : { x: start.x, y: point.y };
}

export function snapPoint(options: SnapOptions): SnapResult {
  const { point, tolerance, vertices } = options;
  if (options.snapVertices !== false) {
    const nearest = vertices.reduce<{ vertex: Vertex; distance: number } | null>((best, vertex) => {
      const candidateDistance = distance(point, vertex);
      return candidateDistance <= tolerance && (!best || candidateDistance < best.distance) ? { vertex, distance: candidateDistance } : best;
    }, null);
    if (nearest) return { point: { x: nearest.vertex.x, y: nearest.vertex.y }, kind: 'vertex', targetId: nearest.vertex.id };
  }

  if (options.snapWalls && options.walls) {
    const nearest = options.walls.reduce<{ id: string; point: Vec2; distance: number } | null>((best, wall) => {
      const projected = closestPointOnSegment(point, wall.start, wall.end);
      return projected.distance <= tolerance && (!best || projected.distance < best.distance)
        ? { id: wall.id, point: projected.point, distance: projected.distance }
        : best;
    }, null);
    if (nearest) return { point: nearest.point, kind: 'wall', targetId: nearest.id };
  }

  if (options.grid !== false && options.gridSpacing > 0) {
    const gridPoint = {
      x: Math.round(point.x / options.gridSpacing) * options.gridSpacing,
      y: Math.round(point.y / options.gridSpacing) * options.gridSpacing,
    };
    if (distance(point, gridPoint) <= tolerance) return { point: gridPoint, kind: 'grid' };
  }
  return { point, kind: 'none' };
}
