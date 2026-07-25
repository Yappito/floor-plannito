import type { Vertex } from '../domain/model';
import type { SpatialIndex } from '../geometry/spatialIndex';
import { closestPointOnSegment, distance, subtract, type Vec2 } from '../geometry/vector';

export type SnapKind = 'none' | 'grid' | 'vertex' | 'midpoint' | 'wall' | 'extension' | 'perpendicular' | 'intersection' | 'parallel' | 'angle' | 'orthogonal';

export interface SnapResult {
  point: Vec2;
  kind: SnapKind;
  targetId?: string;
}

/** Priority rank: higher = better. Used to select among multiple valid snap candidates. */
const SNAP_PRIORITY: Record<SnapKind, number> = {
  none: 0,
  grid: 1,
  parallel: 2,
  extension: 3,
  angle: 4,
  wall: 5,
  perpendicular: 6,
  intersection: 7,
  midpoint: 8,
  orthogonal: 9,
  vertex: 10,
};

interface SnapOptions {
  point: Vec2;
  gridSpacing: number;
  tolerance: number;
  vertices: readonly Vertex[];
  /** Optional anchor point for angle/extension snaps (typically the previous wall endpoint). */
  anchor?: Vec2;
  walls?: readonly { id: string; start: Vec2; end: Vec2 }[];
  grid?: boolean;
  snapVertices?: boolean;
  snapWalls?: boolean;
  /** Enable v2 snap types: midpoint, intersection, perpendicular, extension, parallel, angle. Off by default for performance. */
  snapV2?: boolean;
  /** Maintained spatial index. When present, vertex and wall queries iterate only the cells overlapping the tolerance box. */
  index?: SpatialIndex;
  /** Grid rotation in radians (for rotated grid support). */
  gridRotation?: number;
  /** Grid origin X coordinate. */
  gridOriginX?: number;
  /** Grid origin Y coordinate. */
  gridOriginY?: number;
}

export function constrainOrthogonal(start: Vec2, point: Vec2): Vec2 {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  return Math.abs(dx) >= Math.abs(dy) ? { x: point.x, y: start.y } : { x: start.x, y: point.y };
}

/** Snap to 15° angles from an anchor point (like orthogonal but with 15° increments). */
export function constrainAngle(anchor: Vec2, point: Vec2, stepDeg = 15): Vec2 {
  const dx = point.x - anchor.x;
  const dy = point.y - anchor.y;
  if (dx === 0 && dy === 0) return point;
  const angle = Math.atan2(dy, dx);
  const snappedDeg = Math.round(angle * 180 / Math.PI / stepDeg) * stepDeg;
  const snappedRad = snappedDeg * Math.PI / 180;
  const len = Math.hypot(dx, dy);
  return { x: anchor.x + len * Math.cos(snappedRad), y: anchor.y + len * Math.sin(snappedRad) };
}

/** Find the midpoint of the nearest wall segment within tolerance. */
function snapMidpoint(
  point: Vec2,
  walls: readonly { id: string; start: Vec2; end: Vec2 }[],
  tolerance: number,
): { point: Vec2; id: string; distance: number } | null {
  let best: { point: Vec2; id: string; distance: number } | null = null;
  for (const wall of walls) {
    const mid: Vec2 = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    const dist = distance(point, mid);
    if (dist <= tolerance && (!best || dist < best.distance)) {
      best = { point: mid, id: wall.id, distance: dist };
    }
  }
  return best;
}

/** Find the intersection point of two walls' infinite lines within tolerance.
 *  When a spatial index is provided, only test pairs from overlapping cells
 *  (bounded nearby pairs) instead of O(n²) all-pairs.
 */
function snapIntersection(
  point: Vec2,
  walls: readonly { id: string; start: Vec2; end: Vec2 }[],
  tolerance: number,
  index?: import('../geometry/spatialIndex').SpatialIndex,
): { point: Vec2; distance: number; id1: string; id2: string } | null {
  let best: { point: Vec2; distance: number; id1: string; id2: string } | null = null;
  if (index) {
    // Build candidate pairs from walls that overlap within the query radius.
    const nearby = index.queryByBounds({
      minX: point.x - tolerance * 10,
      minY: point.y - tolerance * 10,
      maxX: point.x + tolerance * 10,
      maxY: point.y + tolerance * 10,
    });
    const nearbyIds = new Set(nearby.walls.map((w) => w.id));
    const nearbyWalls = walls.filter((w) => nearbyIds.has(w.id));
    for (let i = 0; i < nearbyWalls.length; i++) {
      for (let j = i + 1; j < nearbyWalls.length; j++) {
        const a1 = nearbyWalls[i].start;
        const a2 = nearbyWalls[i].end;
        const b1 = nearbyWalls[j].start;
        const b2 = nearbyWalls[j].end;
        const result = lineSegmentIntersection(a1, a2, b1, b2);
        if (result && result.onA && result.onB) {
          const dist = distance(point, result.point);
          if (dist <= tolerance && (!best || dist < best.distance)) {
            best = { point: result.point, distance: dist, id1: nearbyWalls[i].id, id2: nearbyWalls[j].id };
          }
        }
      }
    }
  } else {
    for (let i = 0; i < walls.length; i++) {
      for (let j = i + 1; j < walls.length; j++) {
        const a1 = walls[i].start;
        const a2 = walls[i].end;
        const b1 = walls[j].start;
        const b2 = walls[j].end;
        const result = lineSegmentIntersection(a1, a2, b1, b2);
        if (result && result.onA && result.onB) {
          const dist = distance(point, result.point);
          if (dist <= tolerance && (!best || dist < best.distance)) {
            best = { point: result.point, distance: dist, id1: walls[i].id, id2: walls[j].id };
          }
        }
      }
    }
  }
  return best;
}

/** Find a perpendicular snap from a point to a wall within tolerance. */
function snapPerpendicular(
  point: Vec2,
  walls: readonly { id: string; start: Vec2; end: Vec2 }[],
  tolerance: number,
): { point: Vec2; id: string; distance: number } | null {
  let best: { point: Vec2; id: string; distance: number } | null = null;
  for (const wall of walls) {
    const projected = closestPointOnSegment(point, wall.start, wall.end);
    if (projected.distance <= tolerance && (!best || projected.distance < best.distance)) {
      best = { point: projected.point, id: wall.id, distance: projected.distance };
    }
  }
  return best;
}

/** Find wall extension snap (point along the infinite line of a wall extended past its endpoint). */
function snapExtension(
  point: Vec2,
  _anchor: Vec2,
  walls: readonly { id: string; start: Vec2; end: Vec2 }[],
  tolerance: number,
): { point: Vec2; id: string; distance: number } | null {
  let best: { point: Vec2; id: string; distance: number } | null = null;
  for (const wall of walls) {
    const wallDir = subtract(wall.end, wall.start);
    const wallLen = Math.hypot(wallDir.x, wallDir.y);
    if (wallLen === 0) continue;
    // Project point onto the wall's infinite line.
    // t is the parametric position along the wall, where t=0 at start, t=1 at end.
    const t = ((point.x - wall.start.x) * wallDir.x + (point.y - wall.start.y) * wallDir.y) / (wallLen * wallLen);
    // If t is outside [0,1], the point projects beyond the wall segment.
    // Find the nearest point on the infinite line.
    const proj: Vec2 = { x: wall.start.x + t * wallDir.x, y: wall.start.y + t * wallDir.y };
    const perpDist = distance(point, proj);
    if (perpDist <= tolerance && (t < 0 || t > 1)) {
      if (!best || perpDist < best.distance) {
        best = { point: proj, id: wall.id, distance: perpDist };
      }
    }
  }
  return best;
}

/** Find parallel wall alignment: point aligns with another wall's edge at equal spacing. */
function snapParallel(
  point: Vec2,
  walls: readonly { id: string; start: Vec2; end: Vec2 }[],
  tolerance: number,
): { point: Vec2; id: string; distance: number } | null {
  let best: { point: Vec2; id: string; distance: number } | null = null;
  for (const wall of walls) {
    // Get perpendicular distance from point to wall line
    const projected = closestPointOnSegment(point, wall.start, wall.end);
    const perpDist = projected.distance;
    if (perpDist > tolerance * 10) continue; // Only consider close-to-parallel walls

    // The aligned point is the projection of the current point onto the wall
    const dist = distance(point, projected.point);
    if (dist <= tolerance && (!best || dist < best.distance)) {
      best = { point: projected.point, id: wall.id, distance: dist };
    }
  }
  return best;
}

/**
 * Compute the intersection of two line segments (or their infinite extensions).
 * Returns null if the lines are parallel (within tolerance).
 */
function lineSegmentIntersection(
  a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2,
): { point: Vec2; onA: boolean; onB: boolean } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-12) return null; // Parallel
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;
  return {
    point: { x: a1.x + t * dax, y: a1.y + t * day },
    onA: t >= 0 && t <= 1,
    onB: u >= 0 && u <= 1,
  };
}

/**
 * Extended snap function with v2 snap types.
 * Evaluates all candidate snap types with deterministic priority ordering.
 */
export function snapPoint(options: SnapOptions): SnapResult {
  const { point, tolerance, vertices, walls, index, anchor } = options;
  const candidates: Array<{ result: SnapResult; priority: number }> = [];

  // 1. Vertex snap (highest priority)
  if (options.snapVertices !== false) {
    if (index) {
      const candidate = index.queryNearestVertex(point, tolerance);
      if (candidate) {
        const dist = distance(point, candidate);
        candidates.push({ result: { point: { x: candidate.x, y: candidate.y }, kind: 'vertex', targetId: candidate.id }, priority: SNAP_PRIORITY.vertex - dist });
      }
    } else {
      let best: Vertex | null = null;
      let bestDist = Infinity;
      for (const vertex of vertices) {
        const dist = distance(point, vertex);
        if (dist <= tolerance && dist < bestDist) { best = vertex; bestDist = dist; }
      }
      if (best) {
        candidates.push({ result: { point: { x: best.x, y: best.y }, kind: 'vertex', targetId: best.id }, priority: SNAP_PRIORITY.vertex - bestDist });
      }
    }
  }

  if (options.snapWalls && walls) {
    // V2 snap types (opt-in via snapV2 flag). All O(n) in walls except intersection (O(n²)) which is skipped when no index is available.
    if (options.snapV2) {
      // 2. Midpoint snap
      const midpoint = snapMidpoint(point, walls, tolerance);
      if (midpoint) {
        candidates.push({ result: { point: midpoint.point, kind: 'midpoint', targetId: midpoint.id }, priority: SNAP_PRIORITY.midpoint - midpoint.distance });
      }

      // 3. Intersection snap (O(n²), only when spatial index is available for pruning)
      if (index) {
        const intersection = snapIntersection(point, walls, tolerance, index);
        if (intersection) {
          candidates.push({ result: { point: intersection.point, kind: 'intersection' }, priority: SNAP_PRIORITY.intersection - intersection.distance });
        }
      }

      // 4. Perpendicular snap
      const perpendicular = snapPerpendicular(point, walls, tolerance);
      if (perpendicular) {
        candidates.push({ result: { point: perpendicular.point, kind: 'perpendicular', targetId: perpendicular.id }, priority: SNAP_PRIORITY.perpendicular - perpendicular.distance });
      }

      // 6. Extension snap (only if anchor provided)
      if (anchor) {
        const extension = snapExtension(point, anchor, walls, tolerance);
        if (extension) {
          candidates.push({ result: { point: extension.point, kind: 'extension', targetId: extension.id }, priority: SNAP_PRIORITY.extension - extension.distance });
        }
      }

      // 7. Parallel snap
      const parallel = snapParallel(point, walls, tolerance);
      if (parallel) {
        candidates.push({ result: { point: parallel.point, kind: 'parallel', targetId: parallel.id }, priority: SNAP_PRIORITY.parallel - parallel.distance });
      }
    }

    // 5. Wall snap (body) — always available
    if (index) {
      const candidate = index.queryNearestWall(point, tolerance);
      if (candidate) {
        // Use the projected point from the index (avoids recomputing closestPointOnSegment).
        candidates.push({ result: { point: candidate.projectedPoint, kind: 'wall', targetId: candidate.id }, priority: SNAP_PRIORITY.wall - distance(point, candidate.projectedPoint) });
      }
    } else {
      let best: { id: string; point: Vec2; distance: number } | null = null;
      for (const wall of walls) {
        const projected = closestPointOnSegment(point, wall.start, wall.end);
        if (projected.distance <= tolerance && (!best || projected.distance < best.distance)) {
          best = { id: wall.id, point: projected.point, distance: projected.distance };
        }
      }
      if (best) {
        candidates.push({ result: { point: best.point, kind: 'wall', targetId: best.id }, priority: SNAP_PRIORITY.wall - best.distance });
      }
    }
  }

  // 8. Grid snap (with optional rotation and origin)
  if (options.grid !== false && options.gridSpacing > 0) {
    let gridPoint: Vec2;
    const rot = options.gridRotation ?? 0;
    const ox = options.gridOriginX ?? 0;
    const oy = options.gridOriginY ?? 0;
    if (rot === 0 && ox === 0 && oy === 0) {
      gridPoint = {
        x: Math.round(point.x / options.gridSpacing) * options.gridSpacing,
        y: Math.round(point.y / options.gridSpacing) * options.gridSpacing,
      };
    } else {
      // Translate to origin, rotate to grid alignment, snap, rotate back, translate back
      const dx = point.x - ox;
      const dy = point.y - oy;
      const cosA = Math.cos(-rot);
      const sinA = Math.sin(-rot);
      const rx = dx * cosA - dy * sinA;
      const ry = dx * sinA + dy * cosA;
      const sx = Math.round(rx / options.gridSpacing) * options.gridSpacing;
      const sy = Math.round(ry / options.gridSpacing) * options.gridSpacing;
      const cosB = Math.cos(rot);
      const sinB = Math.sin(rot);
      gridPoint = {
        x: sx * cosB - sy * sinB + ox,
        y: sx * sinB + sy * cosB + oy,
      };
    }
    const gridDist = distance(point, gridPoint);
    if (gridDist <= tolerance) {
      candidates.push({ result: { point: gridPoint, kind: 'grid' }, priority: SNAP_PRIORITY.grid - gridDist });
    }
  }

  // Select the best candidate by priority (higher is better), then by distance (lower is better) on tie
  candidates.sort((a, b) => b.priority - a.priority || a.result.kind.localeCompare(b.result.kind));

  if (candidates.length > 0) {
    const best = candidates[0];
    const bestResult = best.result;

    // Apply v2 angle snap if snapV2 is enabled, anchor is provided, and result is not already anchored to a vertex
    if (options.snapV2 && anchor && bestResult.kind !== 'vertex' && bestResult.kind !== 'angle') {
      const angleSnapped = constrainAngle(anchor, bestResult.point, 15);
      const angleDist = distance(bestResult.point, angleSnapped);
      if (angleDist > 0.001) {
        // Check whether the angle-snapped point still makes sense with the candidate
        const snapAtAngle = { point: angleSnapped, kind: 'angle' as const };
        candidates.push({ result: snapAtAngle, priority: SNAP_PRIORITY.angle - angleDist });
        candidates.sort((a, b) => b.priority - a.priority || a.result.kind.localeCompare(b.result.kind));
        return candidates[0].result;
      }
    }

    return bestResult;
  }

  return { point, kind: 'none' };
}

export { lineSegmentIntersection };
