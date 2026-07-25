import type { ProjectDocument, Vertex, Wall } from '../domain/model';
import { createId } from '../domain/defaults';
import { closestPointOnSegment, distance, perpDot, sub, normalize, dot, type Vec2 } from '../geometry/vector';
import type { TopologyMutations } from './topologyEditing';

// Utility to find a wall by id and its endpoints
function resolveWall(document: Pick<ProjectDocument, 'vertices' | 'walls'>, wallId: string):
  { wall: Wall; start: Vertex; end: Vertex } {
  const wall = document.walls.find((w) => w.id === wallId);
  if (!wall) throw new Error(`Wall not found: ${wallId}`);
  const start = document.vertices.find((v) => v.id === wall.startVertexId);
  const end = document.vertices.find((v) => v.id === wall.endVertexId);
  if (!start || !end) throw new Error(`Wall ${wallId} has missing endpoints`);
  return { wall, start, end };
}

// ---- Offset ----

/**
 * Create a parallel copy of a straight wall at a given perpendicular offset distance.
 * Positive offset = right side of wall direction, negative = left side.
 * Returns mutations to add the offset wall (with its own vertices).
 */
export function offsetWall(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallId: string,
  offsetDistance: number,
): TopologyMutations {
  const { wall, start, end } = resolveWall(document, wallId);
  if (wall.curve) throw new Error('Offset of curved walls is not supported yet');
  if (!Number.isFinite(offsetDistance) || Math.abs(offsetDistance) < 0.001) {
    throw new Error('Offset distance must be finite and at least 0.001m');
  }

  const dir = normalize(sub(end, start));
  const perp: Vec2 = { x: -dir.y * offsetDistance, y: dir.x * offsetDistance };

  const newStart: Vertex = { id: createId(), layerId: wall.layerId, x: start.x + perp.x, y: start.y + perp.y };
  const newEnd: Vertex = { id: createId(), layerId: wall.layerId, x: end.x + perp.x, y: end.y + perp.y };
  const newWall: Wall = {
    id: createId(), layerId: wall.layerId,
    startVertexId: newStart.id, endVertexId: newEnd.id,
    thickness: wall.thickness, height: wall.height,
    typeId: wall.typeId,
    phase: wall.phase,
  };

  return {
    addVertices: [newStart, newEnd],
    addWalls: [newWall],
    updateVertices: [],
    updateOpenings: [],
    removeWallIds: [],
    removeVertexIds: [],
  };
}

// ---- Trim ----

/**
 * Trim a wall at its intersection with another wall (the "cutting edge").
 * The wall segment from the intersection to the trimmed end is removed.
 * Returns mutations for the trimmed wall (replaced with a shorter one).
 * @param wallToTrimId - The wall to shorten
 * @param cuttingWallId - The wall whose infinite line defines the cut
 * @param trimEnd - Which end to trim: 'start' (near startVertex) or 'end' (near endVertex)
 */
export function trimWall(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallToTrimId: string,
  cuttingWallId: string,
  trimEnd: 'start' | 'end',
): TopologyMutations {
  const { wall: trimWall, start: trimStart, end: trimEnd_ } = resolveWall(document, wallToTrimId);
  const { wall: cutWall, start: cutStart, end: cutEnd } = resolveWall(document, cuttingWallId);

  if (trimWall.curve || cutWall.curve) throw new Error('Trim of curved walls is not supported yet');

  // Compute intersection of the two infinite lines
  const d1 = sub(trimEnd_, trimStart);
  const d2 = sub(cutEnd, cutStart);

  const det = perpDot(d1, d2);
  if (Math.abs(det) < 1e-12) throw new Error('Walls are parallel — no intersection to trim to');

  const dp = sub(cutStart, trimStart);
  const t = perpDot(dp, d2) / det;
  const intersectionX = trimStart.x + t * d1.x;
  const intersectionY = trimStart.y + t * d1.y;

  // Check intersection is within the cutting wall segment (within tolerance)
  const cutProj = closestPointOnSegment({ x: intersectionX, y: intersectionY }, cutStart, cutEnd);
  if (cutProj.distance > 0.01) throw new Error('Intersection is not on the cutting wall');

  // Check intersection is on the trim wall segment
  const trimLen = distance(trimStart, trimEnd_);
  const trimProj = closestPointOnSegment({ x: intersectionX, y: intersectionY }, trimStart, trimEnd_);
  if (trimProj.distance > 0.01) throw new Error('Intersection is not on the trimmed wall');
  // Check not too close to endpoints
  if (trimProj.t <= 0.001 / trimLen || trimProj.t >= 1 - 0.001 / trimLen) {
    throw new Error('Intersection is too close to the wall endpoint for a clean trim');
  }

  const newVertex: Vertex = {
    id: createId(), layerId: trimWall.layerId,
    x: intersectionX, y: intersectionY,
  };

  // If trimming the start end, keep from intersection to end
  // If trimming the end end, keep from start to intersection
  const keepStartFromVertex = trimEnd === 'end';
  const newWallId = createId();
  const newWall: Wall = {
    id: newWallId, layerId: trimWall.layerId,
    startVertexId: keepStartFromVertex ? trimWall.startVertexId : newVertex.id,
    endVertexId: keepStartFromVertex ? newVertex.id : trimWall.endVertexId,
    thickness: trimWall.thickness, height: trimWall.height,
    typeId: trimWall.typeId,
    phase: trimWall.phase,
  };

  // Reassign openings that fall within the kept segment
  const trimOffset_ = trimProj.t * trimLen;
  const openingsOnWall = document.openings.filter((o) => o.wallId === wallToTrimId);
  const openingUpdates: TopologyMutations['updateOpenings'] = [];

  for (const opening of openingsOnWall) {
    const openEnd = opening.offset + opening.width;
    if (keepStartFromVertex) {
      // Keeping start → intersection: openings must be fully within [0, trimOffset_]
      if (openEnd <= trimOffset_ + 1e-9) {
        openingUpdates.push({ id: opening.id, wallId: newWallId });
      }
      // else opening is on the removed portion — drop it
    } else {
      // Keeping intersection → end: openings must be fully within [trimOffset_, trimLen]
      if (opening.offset >= trimOffset_ - 1e-9) {
        openingUpdates.push({ id: opening.id, wallId: newWallId, offset: opening.offset - trimOffset_ });
      }
    }
  }

  return {
    addVertices: [newVertex],
    addWalls: [newWall],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wallToTrimId],
    removeVertexIds: [],
  };
}

// ---- Extend ----

/**
 * Extend a wall to meet another wall or a point along its direction.
 * The wall endpoint is moved to the intersection with the target wall's infinite line.
 * @param wallToExtendId - The wall to lengthen
 * @param targetWallId - The wall to extend to
 * @param extendEnd - Which end to extend: 'start' or 'end'
 */
export function extendWall(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  wallToExtendId: string,
  targetWallId: string,
  extendEnd: 'start' | 'end',
): TopologyMutations {
  const { wall, start, end } = resolveWall(document, wallToExtendId);
  const { wall: target, start: tStart, end: tEnd } = resolveWall(document, targetWallId);

  if (wall.curve || target.curve) throw new Error('Extend of curved walls is not supported yet');

  const wallDir = sub(end, start);
  const targetDir = sub(tEnd, tStart);

  // Compute the intersection of the wall's infinite line with the target's infinite line
  const det = perpDot(wallDir, targetDir);
  if (Math.abs(det) < 1e-12) throw new Error('Walls are parallel — cannot extend to intersection');

  // Pick the endpoint that needs to be extended
  const extendPoint = extendEnd === 'start' ? start : end;
  const fixedPoint = extendEnd === 'start' ? end : start;

  // Ray from extendPoint along wall direction (away from fixedPoint for extension)
  const rayDir = extendEnd === 'start' ? sub(fixedPoint, extendPoint) : sub(extendPoint, fixedPoint);
  const rayDirN = normalize(rayDir);

  // Find intersection of ray (extendPoint + t * rayDirN) with target infinite line
  const dp = sub(tStart, extendPoint);
  const t = perpDot(dp, targetDir) / perpDot(rayDirN, targetDir);

  if (!Number.isFinite(t) || t < 0.001) {
    throw new Error('No valid extension intersection found');
  }

  const intersection: Vec2 = { x: extendPoint.x + t * rayDirN.x, y: extendPoint.y + t * rayDirN.y };

  // Check that intersection is on the target wall (within tolerance)
  const proj = closestPointOnSegment(intersection, tStart, tEnd);
  if (proj.distance > 0.1) throw new Error('Extension does not meet the target wall');

  // Move the appropriate vertex
  return {
    addVertices: [],
    addWalls: [],
    updateVertices: [{ id: extendEnd === 'start' ? wall.startVertexId : wall.endVertexId, x: intersection.x, y: intersection.y }],
    updateOpenings: [],
    removeWallIds: [],
    removeVertexIds: [],
  };
}

// ---- Fillet ----

/**
 * Create a fillet (rounded corner) between two adjacent walls.
 * Replaces the corner vertex with two vertices offset along each wall,
 * and adds a curved (arc) wall connecting them.
 * @param wallId1 - First wall
 * @param wallId2 - Second wall (must share a vertex with wallId1)
 * @param radius - Fillet radius
 */
export function filletWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallId1: string,
  wallId2: string,
  radius: number,
): TopologyMutations {
  const { wall: w1, start: s1, end: e1 } = resolveWall(document, wallId1);
  const { wall: w2, start: s2, end: e2 } = resolveWall(document, wallId2);

  if (w1.curve || w2.curve) throw new Error('Fillet of curved walls is not supported yet');

  // Find the shared vertex
  const sharedInfo = findSharedVertex(w1, s1, e1, w2, s2, e2);
  if (!sharedInfo) throw new Error('Walls do not share a vertex');

  const { shared, outer1, outer2 } = sharedInfo;

  // Direction vectors from shared vertex outward along each wall
  const dir1 = normalize(sub(outer1, shared));
  const dir2 = normalize(sub(outer2, shared));

  // Angle between walls
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(dir1, dir2))));
  const halfAngle = angle / 2;

  // Check that radius fits on both walls
  const len1 = distance(shared, outer1);
  const len2 = distance(shared, outer2);
  const inset = radius / Math.tan(halfAngle);
  if (inset > len1 - 0.001 || inset > len2 - 0.001) {
    throw new Error('Fillet radius is too large for one of the walls');
  }

  // Create two new vertices inset from the corner
  const v1: Vertex = { id: createId(), layerId: w1.layerId, x: shared.x + dir1.x * inset, y: shared.y + dir1.y * inset };
  const v2: Vertex = { id: createId(), layerId: w2.layerId, x: shared.x + dir2.x * inset, y: shared.y + dir2.y * inset };

  // Compute arc center (perpendicular bisector intersection)
  const mid = { x: (v1.x + v2.x) / 2, y: (v1.y + v2.y) / 2 };
  const bisectorDir = normalize(sub(mid, shared));
  const centerDist = radius / Math.sin(halfAngle);
  const center: Vec2 = { x: shared.x + bisectorDir.x * centerDist, y: shared.y + bisectorDir.y * centerDist };

  // Determine sweep: the arc should be the minor (≤180°) fillet sweep.
  // The cross product of dir1×dir2 gives the turning direction; we negate it
  // so the arc follows the shorter path (minor arc) rather than the complementary 270°.
  const cross = dir1.x * dir2.y - dir1.y * dir2.x;
  const sweep = cross < 0 ? 1 : -1;

  // Replace old walls with shortened versions + arc
  const newW1Start = w1.startVertexId === shared.id ? v1.id : outer1.id;
  const newW1End = w1.endVertexId === shared.id ? v1.id : outer1.id;
  const newW2Start = w2.startVertexId === shared.id ? v2.id : outer2.id;
  const newW2End = w2.endVertexId === shared.id ? v2.id : outer2.id;

  const newW1: Wall = { id: createId(), layerId: w1.layerId, startVertexId: newW1Start, endVertexId: newW1End, thickness: w1.thickness, height: w1.height, typeId: w1.typeId, phase: w1.phase };
  const newW2: Wall = { id: createId(), layerId: w2.layerId, startVertexId: newW2Start, endVertexId: newW2End, thickness: w2.thickness, height: w2.height, typeId: w2.typeId, phase: w2.phase };
  const arcWall: Wall = {
    id: createId(), layerId: w1.layerId,
    startVertexId: v1.id, endVertexId: v2.id,
    thickness: w1.thickness, height: w1.height,
    curve: { centerX: center.x, centerY: center.y, sweep },
    typeId: w1.typeId, phase: w1.phase,
  };

  // Handle openings: reassign those that fall within the kept wall portions
  const openingUpdates: TopologyMutations['updateOpenings'] = [];
  const w1CornerIsStart = w1.startVertexId === shared.id;
  const w2CornerIsStart = w2.startVertexId === shared.id;
  if ('openings' in document) {
    const doc = document as Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>;
    for (const opening of doc.openings.filter((o) => o.wallId === wallId1)) {
      const openEnd = opening.offset + opening.width;
      if (w1CornerIsStart) {
        if (opening.offset >= inset - 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW1.id, offset: opening.offset - inset });
        }
      } else {
        if (openEnd <= len1 - inset + 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW1.id });
        }
      }
    }
    for (const opening of doc.openings.filter((o) => o.wallId === wallId2)) {
      const openEnd = opening.offset + opening.width;
      if (w2CornerIsStart) {
        if (opening.offset >= inset - 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW2.id, offset: opening.offset - inset });
        }
      } else {
        if (openEnd <= len2 - inset + 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW2.id });
        }
      }
    }
  }

  return {
    addVertices: [v1, v2],
    addWalls: [newW1, newW2, arcWall],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wallId1, wallId2],
    removeVertexIds: [shared.id],
  };
}

// ---- Chamfer ----

/**
 * Create a chamfer (beveled corner) between two adjacent walls.
 * Replaces the corner with a straight wall connecting two points.
 * @param wallId1 - First wall
 * @param wallId2 - Second wall (must share a vertex with wallId1)
 * @param distance1 - Distance from corner along wall 1
 * @param distance2 - Distance from corner along wall 2
 */
export function chamferWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallId1: string,
  wallId2: string,
  distance1: number,
  distance2: number,
): TopologyMutations {
  const { wall: w1, start: s1, end: e1 } = resolveWall(document, wallId1);
  const { wall: w2, start: s2, end: e2 } = resolveWall(document, wallId2);

  if (w1.curve || w2.curve) throw new Error('Chamfer of curved walls is not supported yet');

  const sharedInfo = findSharedVertex(w1, s1, e1, w2, s2, e2);
  if (!sharedInfo) throw new Error('Walls do not share a vertex');

  const { shared, outer1, outer2 } = sharedInfo;

  const dir1 = normalize(sub(outer1, shared));
  const dir2 = normalize(sub(outer2, shared));

  const len1 = distance(shared, outer1);
  const len2 = distance(shared, outer2);

  if (distance1 > len1 - 0.001 || distance2 > len2 - 0.001) {
    throw new Error('Chamfer distance is too large for one of the walls');
  }

  // Create vertices at chamfer distance along each wall
  const v1: Vertex = { id: createId(), layerId: w1.layerId, x: shared.x + dir1.x * distance1, y: shared.y + dir1.y * distance1 };
  const v2: Vertex = { id: createId(), layerId: w2.layerId, x: shared.x + dir2.x * distance2, y: shared.y + dir2.y * distance2 };

  // Shortened walls
  const newW1Start = w1.startVertexId === shared.id ? v1.id : outer1.id;
  const newW1End = w1.endVertexId === shared.id ? v1.id : outer1.id;
  const newW2Start = w2.startVertexId === shared.id ? v2.id : outer2.id;
  const newW2End = w2.endVertexId === shared.id ? v2.id : outer2.id;

  const newW1: Wall = { id: createId(), layerId: w1.layerId, startVertexId: newW1Start, endVertexId: newW1End, thickness: w1.thickness, height: w1.height, typeId: w1.typeId, phase: w1.phase };
  const newW2: Wall = { id: createId(), layerId: w2.layerId, startVertexId: newW2Start, endVertexId: newW2End, thickness: w2.thickness, height: w2.height, typeId: w2.typeId, phase: w2.phase };
  const chamferWall: Wall = { id: createId(), layerId: w1.layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: w1.thickness, height: w1.height, typeId: w1.typeId, phase: w1.phase };

  // Handle openings: reassign those that fall within the kept wall portions
  const openingUpdates: TopologyMutations['updateOpenings'] = [];
  const w1CornerIsStart = w1.startVertexId === shared.id;
  const w2CornerIsStart = w2.startVertexId === shared.id;
  if ('openings' in document) {
    const doc = document as Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>;
    for (const opening of doc.openings.filter((o) => o.wallId === wallId1)) {
      const openEnd = opening.offset + opening.width;
      if (w1CornerIsStart) {
        if (opening.offset >= distance1 - 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW1.id, offset: opening.offset - distance1 });
        }
      } else {
        if (openEnd <= len1 - distance1 + 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW1.id });
        }
      }
    }
    for (const opening of doc.openings.filter((o) => o.wallId === wallId2)) {
      const openEnd = opening.offset + opening.width;
      if (w2CornerIsStart) {
        if (opening.offset >= distance2 - 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW2.id, offset: opening.offset - distance2 });
        }
      } else {
        if (openEnd <= len2 - distance2 + 1e-9) {
          openingUpdates.push({ id: opening.id, wallId: newW2.id });
        }
      }
    }
  }

  return {
    addVertices: [v1, v2],
    addWalls: [newW1, newW2, chamferWall],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wallId1, wallId2],
    removeVertexIds: [shared.id],
  };
}

// ---- Array ----

/**
 * Create a linear array of selected entities.
 * Currently supports walls only (simplified for P2.3).
 * Each wall is copied `count` times, spaced `spacing` apart along `direction`.
 */
export function linearArrayWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  wallIds: string[],
  direction: Vec2,
  spacing: number,
  count: number,
): TopologyMutations {
  if (count < 2 || count > 100) throw new Error('Array count must be between 2 and 100');
  if (spacing < 0.001) throw new Error('Array spacing must be at least 0.001m');

  const dir = normalize(direction);
  const addVertices: Vertex[] = [];
  const addWalls: Wall[] = [];
  const originalWalls = document.walls.filter((w) => wallIds.includes(w.id));

  for (let i = 1; i < count; i++) {
    const offsetX = dir.x * spacing * i;
    const offsetY = dir.y * spacing * i;

    for (const wall of originalWalls) {
      const s = document.vertices.find((v) => v.id === wall.startVertexId);
      const e = document.vertices.find((v) => v.id === wall.endVertexId);
      if (!s || !e) continue;

      const newStartId = createId();
      const newEndId = createId();
      const newS: Vertex = { id: newStartId, layerId: wall.layerId, x: s.x + offsetX, y: s.y + offsetY };
      const newE: Vertex = { id: newEndId, layerId: wall.layerId, x: e.x + offsetX, y: e.y + offsetY };

      const newW: Wall = {
        id: createId(), layerId: wall.layerId,
        startVertexId: newStartId, endVertexId: newEndId,
        thickness: wall.thickness, height: wall.height,
        curve: wall.curve ? { ...wall.curve } : undefined,
      };

      addVertices.push(newS, newE);
      addWalls.push(newW);
    }
  }

  return {
    addVertices,
    addWalls,
    updateVertices: [],
    updateOpenings: [],
    removeWallIds: [],
    removeVertexIds: [],
  };
}

/**
 * Create a polar (circular) array of selected entities.
 * Each wall is copied `count` times, rotated around `center` by `angleStep` degrees each.
 */
export function polarArrayWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  wallIds: string[],
  center: Vec2,
  angleStepDeg: number,
  count: number,
): TopologyMutations {
  if (count < 2 || count > 100) throw new Error('Array count must be between 2 and 100');
  if (Math.abs(angleStepDeg) < 0.1) throw new Error('Angle step must be at least 0.1 degrees');

  const addVertices: Vertex[] = [];
  const addWalls: Wall[] = [];
  const originalWalls = document.walls.filter((w) => wallIds.includes(w.id));
  const angleStepRad = (angleStepDeg * Math.PI) / 180;

  for (let i = 1; i < count; i++) {
    const angle = angleStepRad * i;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    for (const wall of originalWalls) {
      const s = document.vertices.find((v) => v.id === wall.startVertexId);
      const e = document.vertices.find((v) => v.id === wall.endVertexId);
      if (!s || !e) continue;

      // Rotate around center
      const sx = s.x - center.x;
      const sy = s.y - center.y;
      const ex = e.x - center.x;
      const ey = e.y - center.y;

      const newStartId = createId();
      const newEndId = createId();
      const newS: Vertex = { id: newStartId, layerId: wall.layerId, x: center.x + sx * cosA - sy * sinA, y: center.y + sx * sinA + sy * cosA };
      const newE: Vertex = { id: newEndId, layerId: wall.layerId, x: center.x + ex * cosA - ey * sinA, y: center.y + ex * sinA + ey * cosA };

      let newCurve: Wall['curve'] = undefined;
      if (wall.curve) {
        const cx = wall.curve.centerX - center.x;
        const cy = wall.curve.centerY - center.y;
        newCurve = {
          centerX: center.x + cx * cosA - cy * sinA,
          centerY: center.y + cx * sinA + cy * cosA,
          sweep: wall.curve.sweep,
        };
      }

      const newW: Wall = {
        id: createId(), layerId: wall.layerId,
        startVertexId: newStartId, endVertexId: newEndId,
        thickness: wall.thickness, height: wall.height,
        curve: newCurve,
      };

      addVertices.push(newS, newE);
      addWalls.push(newW);
    }
  }

  return {
    addVertices,
    addWalls,
    updateVertices: [],
    updateOpenings: [],
    removeWallIds: [],
    removeVertexIds: [],
  };
}

// ---- Shared-vertex helper ----

interface SharedVertexInfo {
  shared: Vertex;
  outer1: Vertex;
  outer2: Vertex;
  w1StartIsShared: boolean;
  w2StartIsShared: boolean;
}

export function findSharedVertex(
  w1: Wall, s1: Vertex, e1: Vertex,
  w2: Wall, s2: Vertex, e2: Vertex,
): SharedVertexInfo | null {
  if (e1.id === s2.id) return { shared: e1, outer1: s1, outer2: e2, w1StartIsShared: false, w2StartIsShared: true };
  if (e1.id === e2.id) return { shared: e1, outer1: s1, outer2: s2, w1StartIsShared: false, w2StartIsShared: false };
  if (s1.id === s2.id) return { shared: s1, outer1: e1, outer2: e2, w1StartIsShared: true, w2StartIsShared: true };
  if (s1.id === e2.id) return { shared: s1, outer1: e1, outer2: s2, w1StartIsShared: true, w2StartIsShared: false };
  return null;
}
