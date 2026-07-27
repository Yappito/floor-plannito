import type { Phase, Vertex, Wall } from '../domain/model';
import { arcTangentAtT, isCurvedWall } from '../geometry/arc';
import { normalize, perpendicular, scale, subtract, type Vec2 } from '../geometry/vector';

/**
 * Wall bodies are stroked with butt caps so a wall ends exactly at its endpoint
 * (see `.wall-line` in styles.css). That leaves a notch on the outer side of every
 * corner where two walls meet. `wallJoinPatches` returns the small filled polygons
 * that close those notches, mitred like a drafted plan.
 */
export interface WallJoinPatch {
  /** Vertex the patch is anchored to. */
  vertexId: string;
  /** The two walls whose corner this patch fills, in CCW order around the vertex. */
  wallIds: [string, string];
  /** Polygon in world coordinates, CCW. */
  points: Vec2[];
}

/**
 * Fill for a corner patch, mirroring the wall colours in styles.css. A patch is
 * only tinted when both of its walls agree, so a junction between phases stays
 * the neutral wall colour rather than claiming one side's meaning.
 */
export function wallJoinColor(options: { selected: boolean; phase?: Phase; plotPreview?: boolean }): string {
  if (options.selected) return '#c15e3e';
  if (options.phase === 'demolition') return '#d4a017';
  if (options.phase === 'new') return '#1a7a3a';
  return options.plotPreview ? '#000' : '#314a40';
}

interface IncidentWall {
  wallId: string;
  /** Unit direction pointing away from the shared vertex, along the wall. */
  direction: Vec2;
  /** CCW normal of `direction`. */
  normal: Vec2;
  halfThickness: number;
  angle: number;
}

/**
 * A miter longer than this many half-thicknesses is replaced by a bevel, so
 * near-parallel walls do not grow a long spike out of the junction.
 */
const MITER_LIMIT = 6;

/** Unit direction leaving `vertexId` along `wall` (arc tangent for curved walls). */
function outgoingDirection(wall: Wall, start: Vertex, end: Vertex, vertexId: string): Vec2 | null {
  try {
    if (isCurvedWall(wall)) {
      return vertexId === wall.startVertexId
        ? normalize(arcTangentAtT(wall.curve, start, end, 0))
        : scale(normalize(arcTangentAtT(wall.curve, start, end, 1)), -1);
    }
    return vertexId === wall.startVertexId
      ? normalize(subtract(end, start))
      : normalize(subtract(start, end));
  } catch {
    // Zero-length wall — nothing sensible to join.
    return null;
  }
}

/** Intersection of the lines `a + t·da` and `b + u·db`, or null when parallel. */
function lineIntersection(a: Vec2, da: Vec2, b: Vec2, db: Vec2): Vec2 | null {
  const denominator = da.x * db.y - da.y * db.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((b.x - a.x) * db.y - (b.y - a.y) * db.x) / denominator;
  return { x: a.x + t * da.x, y: a.y + t * da.y };
}

/**
 * Build the corner patches for a set of walls (typically one layer's worth).
 *
 * At each vertex the incident walls are sorted counter-clockwise. Between two
 * consecutive walls the sector is either covered by the wall bodies themselves
 * (a turn of at most 180°, nothing to draw) or open — the outside of the corner,
 * where the notch lives. Open sectors get a quad bounded by the two wall butt
 * ends, the two wall faces, and the mitre point where those faces cross.
 */
export function wallJoinPatches(
  walls: readonly Wall[],
  verticesById: ReadonlyMap<string, Vertex>,
): WallJoinPatch[] {
  const incidentByVertex = new Map<string, IncidentWall[]>();
  for (const wall of walls) {
    const start = verticesById.get(wall.startVertexId);
    const end = verticesById.get(wall.endVertexId);
    if (!start || !end) continue;
    for (const vertexId of [wall.startVertexId, wall.endVertexId]) {
      const direction = outgoingDirection(wall, start, end, vertexId);
      if (!direction) continue;
      const list = incidentByVertex.get(vertexId);
      const incident: IncidentWall = {
        wallId: wall.id,
        direction,
        normal: perpendicular(direction),
        halfThickness: wall.thickness / 2,
        angle: Math.atan2(direction.y, direction.x),
      };
      if (list) list.push(incident); else incidentByVertex.set(vertexId, [incident]);
    }
  }

  const patches: WallJoinPatch[] = [];
  for (const [vertexId, incidents] of incidentByVertex) {
    if (incidents.length < 2) continue;
    const vertex = verticesById.get(vertexId);
    if (!vertex) continue;
    const origin: Vec2 = { x: vertex.x, y: vertex.y };
    const ordered = [...incidents].sort((a, b) => a.angle - b.angle);

    for (let index = 0; index < ordered.length; index += 1) {
      const current = ordered[index];
      const next = ordered[(index + 1) % ordered.length];
      // CCW sweep from `current` to `next`. Only the reflex side (> 180°) is the
      // outside of the corner; the other side is already covered by the walls.
      let sweep = next.angle - current.angle;
      if (index === ordered.length - 1) sweep += Math.PI * 2;
      if (sweep <= Math.PI + 1e-9) continue;

      // Face of `current` on its CCW side, and face of `next` on its CW side.
      const currentFace: Vec2 = {
        x: origin.x + current.normal.x * current.halfThickness,
        y: origin.y + current.normal.y * current.halfThickness,
      };
      const nextFace: Vec2 = {
        x: origin.x - next.normal.x * next.halfThickness,
        y: origin.y - next.normal.y * next.halfThickness,
      };
      const points: Vec2[] = [origin, currentFace];
      const miter = lineIntersection(currentFace, current.direction, nextFace, next.direction);
      const miterLimit = MITER_LIMIT * Math.max(current.halfThickness, next.halfThickness);
      if (miter && Math.hypot(miter.x - origin.x, miter.y - origin.y) <= miterLimit) points.push(miter);
      points.push(nextFace);
      patches.push({ vertexId, wallIds: [current.wallId, next.wallId], points });
    }
  }
  return patches;
}
