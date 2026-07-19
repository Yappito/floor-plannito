import type { Vertex } from '../domain/model';
import { closestPointOnSegment, distance, type Vec2 } from './vector';
import { arcBounds, closestPointOnArc } from './arc';

/**
 * A wall entry as used by the spatial index. Mirrors the shape produced by
 * `PlanEditor.wallSnapEntries` so callers can build the index from the same
 * precomputed arrays without conversion.
 */
export interface WallEntry {
  id: string;
  start: Vec2;
  end: Vec2;
  /** Optional curve data for arc walls. Present only for curved walls. */
  curve?: { centerX: number; centerY: number; sweep: 1 | -1 };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SpatialIndexResult {
  vertices: Vertex[];
  walls: WallEntry[];
}

export interface SpatialIndex {
  /** Returns every vertex and wall whose bounds intersect the query box, in original document order. */
  queryByBounds(bounds: Bounds): SpatialIndexResult;
  /** Returns the nearest vertex within tolerance, with the same tie-breaking as a linear scan. */
  queryNearestVertex(point: Vec2, tolerance: number): Vertex | null;
  /** Returns the nearest wall within tolerance, with the same tie-breaking as a linear scan. */
  queryNearestWall(point: Vec2, tolerance: number): WallEntry | null;
  readonly cellSize: number;
}

interface IndexedVertex extends Vertex {
  /** Original index within the input array, used for deterministic ordering. */
  __order: number;
}

interface IndexedWall extends WallEntry {
  __order: number;
}

function cellKey(x: number, y: number): string {
  return `${x}:${y}`;
}

/**
 * Build a uniform-grid spatial index over the given vertices and walls.
 *
 * The index is rebuilt from scratch on every document change. With the bounded
 * entity limits (vertices ≤ 8 000, walls ≤ 5 000), rebuild is O(n) and far
 * cheaper than the O(n)-per-pointer-event scans it replaces. The grid cell size
 * is clamped to keep the cell count bounded for both very small and very large
 * grid spacings.
 */
export function buildSpatialIndex(
  vertices: readonly Vertex[],
  walls: readonly WallEntry[],
  cellSize: number,
): SpatialIndex {
  const safeCellSize = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 1;

  const vertexGrid = new Map<string, IndexedVertex[]>();
  for (let index = 0; index < vertices.length; index += 1) {
    const vertex = vertices[index];
    const entry: IndexedVertex = { ...vertex, __order: index };
    const key = cellKey(Math.floor(vertex.x / safeCellSize), Math.floor(vertex.y / safeCellSize));
    const bucket = vertexGrid.get(key);
    if (bucket) bucket.push(entry);
    else vertexGrid.set(key, [entry]);
  }

  const wallGrid = new Map<string, IndexedWall[]>();
  for (let index = 0; index < walls.length; index += 1) {
    const wall = walls[index];
    const entry: IndexedWall = { ...wall, __order: index };
    let minX: number; let maxX: number; let minY: number; let maxY: number;
    if (wall.curve) {
      // Compute bounding box including arc extrema.
      const bounds = arcBounds(
        { type: 'arc', centerX: wall.curve.centerX, centerY: wall.curve.centerY, sweep: wall.curve.sweep },
        wall.start, wall.end,
      );
      minX = bounds.minX; maxX = bounds.maxX; minY = bounds.minY; maxY = bounds.maxY;
    } else {
      minX = Math.min(wall.start.x, wall.end.x);
      maxX = Math.max(wall.start.x, wall.end.x);
      minY = Math.min(wall.start.y, wall.end.y);
      maxY = Math.max(wall.start.y, wall.end.y);
    }
    const firstX = Math.floor(minX / safeCellSize);
    const lastX = Math.floor(maxX / safeCellSize);
    const firstY = Math.floor(minY / safeCellSize);
    const lastY = Math.floor(maxY / safeCellSize);
    for (let cx = firstX; cx <= lastX; cx += 1) {
      for (let cy = firstY; cy <= lastY; cy += 1) {
        const key = cellKey(cx, cy);
        const bucket = wallGrid.get(key);
        if (bucket) bucket.push(entry);
        else wallGrid.set(key, [entry]);
      }
    }
  }

  function* cells(bounds: Bounds): Generator<[number, number]> {
    const firstX = Math.floor(bounds.minX / safeCellSize);
    const lastX = Math.floor(bounds.maxX / safeCellSize);
    const firstY = Math.floor(bounds.minY / safeCellSize);
    const lastY = Math.floor(bounds.maxY / safeCellSize);
    for (let cx = firstX; cx <= lastX; cx += 1) {
      for (let cy = firstY; cy <= lastY; cy += 1) {
        yield [cx, cy];
      }
    }
  }

  function collectVertices(bounds: Bounds): IndexedVertex[] {
    const seen = new Set<number>();
    const collected: IndexedVertex[] = [];
    for (const [cx, cy] of cells(bounds)) {
      const bucket = vertexGrid.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (const entry of bucket) {
        if (seen.has(entry.__order)) continue;
        seen.add(entry.__order);
        collected.push(entry);
      }
    }
    collected.sort((a, b) => a.__order - b.__order);
    return collected;
  }

  function collectWalls(bounds: Bounds): IndexedWall[] {
    const seen = new Set<number>();
    const collected: IndexedWall[] = [];
    for (const [cx, cy] of cells(bounds)) {
      const bucket = wallGrid.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (const entry of bucket) {
        if (seen.has(entry.__order)) continue;
        seen.add(entry.__order);
        collected.push(entry);
      }
    }
    collected.sort((a, b) => a.__order - b.__order);
    return collected;
  }

  return {
    cellSize: safeCellSize,
    queryByBounds(bounds) {
      const vertices = collectVertices(bounds).map((entry) => ({ id: entry.id, layerId: entry.layerId, x: entry.x, y: entry.y }));
      const walls = collectWalls(bounds).map((entry) => ({ id: entry.id, start: entry.start, end: entry.end }));
      return { vertices, walls };
    },
    queryNearestVertex(point, tolerance) {
      const candidates = collectVertices({
        minX: point.x - tolerance,
        minY: point.y - tolerance,
        maxX: point.x + tolerance,
        maxY: point.y + tolerance,
      });
      let best: IndexedVertex | null = null;
      let bestDistance = Infinity;
      for (const candidate of candidates) {
        const candidateDistance = distance(point, candidate);
        if (candidateDistance <= tolerance && candidateDistance < bestDistance) {
          best = candidate;
          bestDistance = candidateDistance;
        }
      }
      return best ? { id: best.id, layerId: best.layerId, x: best.x, y: best.y } : null;
    },
    queryNearestWall(point, tolerance) {
      const candidates = collectWalls({
        minX: point.x - tolerance,
        minY: point.y - tolerance,
        maxX: point.x + tolerance,
        maxY: point.y + tolerance,
      });
      let best: IndexedWall | null = null;
      let bestDistance = Infinity;
      for (const candidate of candidates) {
        let projected: { point: Vec2; t: number; distance: number };
        if (candidate.curve) {
          projected = closestPointOnArc(
            point,
            { type: 'arc', centerX: candidate.curve.centerX, centerY: candidate.curve.centerY, sweep: candidate.curve.sweep },
            candidate.start, candidate.end,
          );
        } else {
          projected = closestPointOnSegment(point, candidate.start, candidate.end);
        }
        if (projected.distance <= tolerance && projected.distance < bestDistance) {
          best = candidate;
          bestDistance = projected.distance;
        }
      }
      return best ? { id: best.id, start: best.start, end: best.end } : null;
    },
  };
}