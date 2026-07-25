import type { ProjectDocument, Vertex, Wall } from '../domain/model';
import { createId } from '../domain/defaults';
import { closestPointOnSegment, distance, type Vec2 } from '../geometry/vector';
import { isCurvedWall, signedArcLength, closestPointOnArc, pointAtArcT } from '../geometry/arc';

/**
 * Results of a topology edit operation.
 * The caller applies these mutations inside an Immer recipe (store.execute).
 */
export interface TopologyMutations {
  addVertices: Vertex[];
  addWalls: Wall[];
  updateVertices: { id: string; x: number; y: number }[];
  updateOpenings: { id: string; wallId: string; offset?: number; width?: number; hingeSide?: 'start' | 'end'; swingSide?: 'positive' | 'negative' }[];
  removeWallIds: string[];
  removeVertexIds: string[];
}

function emptyMutations(): TopologyMutations {
  return {
    addVertices: [], addWalls: [], updateVertices: [], updateOpenings: [],
    removeWallIds: [], removeVertexIds: [],
  };
}

/**
 * Split a wall at the given world-space point. The point is projected onto the
 * wall segment so the split lands exactly on the wall axis. A new vertex is
 * created at the split position; the original wall is replaced by two walls
 * that share the new vertex. Openings are reassigned to whichever sub-wall
 * fully contains them. An opening that straddles the split point is truncated
 * and assigned to the first sub-wall.
 */
export function splitWallAt(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallId: string,
  point: Vec2,
  minSegment = 0.001,
): TopologyMutations {
  const wall = document.walls.find((w) => w.id === wallId);
  if (!wall) throw new Error(`Wall not found: ${wallId}`);
  const start = document.vertices.find((v) => v.id === wall.startVertexId);
  const end = document.vertices.find((v) => v.id === wall.endVertexId);
  if (!start || !end) throw new Error('Wall has missing endpoints');

  if (isCurvedWall(wall)) {
    return splitCurvedWallAt(document, wall, start, end, point, minSegment);
  }

  const projection = closestPointOnSegment(point, start, end);
  const wallLength = distance(start, end);
  if (projection.t <= minSegment / wallLength || projection.t >= 1 - minSegment / wallLength) {
    throw new Error('Split point is too close to the wall endpoint.');
  }

  const splitT = projection.t;
  const newVertex: Vertex = { id: createId(), layerId: wall.layerId, x: projection.point.x, y: projection.point.y };
  const newWall1: Wall = { id: createId(), layerId: wall.layerId, startVertexId: wall.startVertexId, endVertexId: newVertex.id, thickness: wall.thickness, height: wall.height, typeId: wall.typeId, phase: wall.phase };
  const newWall2: Wall = { id: createId(), layerId: wall.layerId, startVertexId: newVertex.id, endVertexId: wall.endVertexId, thickness: wall.thickness, height: wall.height, typeId: wall.typeId, phase: wall.phase };

  const splitOffset = splitT * wallLength;
  const openingsOnWall = document.openings.filter((o) => o.wallId === wallId);
  const openingUpdates: TopologyMutations['updateOpenings'] = [];

  for (const opening of openingsOnWall) {
    const openEnd = opening.offset + opening.width;
    if (openEnd <= splitOffset + 1e-9) {
      openingUpdates.push({ id: opening.id, wallId: newWall1.id });
    } else if (opening.offset >= splitOffset - 1e-9) {
      openingUpdates.push({ id: opening.id, wallId: newWall2.id, offset: opening.offset - splitOffset });
    } else {
      openingUpdates.push({ id: opening.id, wallId: newWall1.id, width: splitOffset - opening.offset });
    }
  }

  return {
    addVertices: [newVertex],
    addWalls: [newWall1, newWall2],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wallId],
    removeVertexIds: [],
  };
}

/** Split a curved wall at a point along its arc. */
function splitCurvedWallAt(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wall: Wall & { curve: import('../geometry/arc').ArcCurve },
  start: Vertex, end: Vertex,
  point: Vec2,
  minSegment: number,
): TopologyMutations {
  const arcLen = signedArcLength(wall.curve, start, end);
  const closest = closestPointOnArc(point, wall.curve, start, end);
  const splitOffset = closest.t * arcLen;

  if (splitOffset < minSegment || splitOffset > arcLen - minSegment) {
    throw new Error('Split point is too close to the wall endpoint.');
  }

  const newPoint = pointAtArcT(wall.curve, start, end, closest.t);
  const newVertex: Vertex = { id: createId(), layerId: wall.layerId, x: newPoint.x, y: newPoint.y };

  // Both resulting walls keep the same center, sweep, type, and phase.
  const newWall1: Wall = {
    id: createId(), layerId: wall.layerId,
    startVertexId: wall.startVertexId, endVertexId: newVertex.id,
    thickness: wall.thickness, height: wall.height,
    curve: { centerX: wall.curve.centerX, centerY: wall.curve.centerY, sweep: wall.curve.sweep },
    typeId: wall.typeId, phase: wall.phase,
  };
  const newWall2: Wall = {
    id: createId(), layerId: wall.layerId,
    startVertexId: newVertex.id, endVertexId: wall.endVertexId,
    thickness: wall.thickness, height: wall.height,
    curve: { centerX: wall.curve.centerX, centerY: wall.curve.centerY, sweep: wall.curve.sweep },
    typeId: wall.typeId, phase: wall.phase,
  };

  const openingsOnWall = document.openings.filter((o) => o.wallId === wall.id);
  const openingUpdates: TopologyMutations['updateOpenings'] = [];

  for (const opening of openingsOnWall) {
    const openEnd = opening.offset + opening.width;
    if (openEnd <= splitOffset + 1e-9) {
      openingUpdates.push({ id: opening.id, wallId: newWall1.id });
    } else if (opening.offset >= splitOffset - 1e-9) {
      openingUpdates.push({ id: opening.id, wallId: newWall2.id, offset: opening.offset - splitOffset });
    } else {
      openingUpdates.push({ id: opening.id, wallId: newWall1.id, width: splitOffset - opening.offset });
    }
  }

  return {
    addVertices: [newVertex],
    addWalls: [newWall1, newWall2],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wall.id],
    removeVertexIds: [],
  };
}

/**
 * Merge two collinear walls that share a vertex. The shared vertex is removed
 * and a single wall spans the outer endpoints. Openings from both walls are
 * reassigned to the merged wall with corrected offsets.
 */
export function mergeCollinearWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>,
  wallId1: string,
  wallId2: string,
  tolerance = 0.001,
): TopologyMutations {
  const wall1 = document.walls.find((w) => w.id === wallId1);
  const wall2 = document.walls.find((w) => w.id === wallId2);
  if (!wall1 || !wall2) throw new Error('Wall not found');
  if (wall1.layerId !== wall2.layerId) throw new Error('Walls must be on the same layer');
  // Reject incompatible wall types and phases
  if (wall1.typeId !== wall2.typeId) throw new Error('Cannot merge walls with different wall types');
  if (wall1.phase !== wall2.phase) throw new Error('Cannot merge walls with different phases');

  // Find shared vertex
  const sharedVertexId =
    wall1.startVertexId === wall2.startVertexId ? wall1.startVertexId :
    wall1.startVertexId === wall2.endVertexId ? wall1.startVertexId :
    wall1.endVertexId === wall2.startVertexId ? wall1.endVertexId :
    wall1.endVertexId === wall2.endVertexId ? wall1.endVertexId : null;
  if (!sharedVertexId) throw new Error('Walls do not share a vertex');

  const outer1Id = wall1.startVertexId === sharedVertexId ? wall1.endVertexId : wall1.startVertexId;
  const outer2Id = wall2.startVertexId === sharedVertexId ? wall2.endVertexId : wall2.startVertexId;
  const outer1 = document.vertices.find((v) => v.id === outer1Id);
  const outer2 = document.vertices.find((v) => v.id === outer2Id);
  const shared = document.vertices.find((v) => v.id === sharedVertexId);
  if (!outer1 || !outer2 || !shared) throw new Error('Wall has missing endpoints');

  // Check collinearity
  const v1: Vec2 = { x: outer1.x - shared.x, y: outer1.y - shared.y };
  const v2: Vec2 = { x: outer2.x - shared.x, y: outer2.y - shared.y };
  const cross = Math.abs(v1.x * v2.y - v1.y * v2.x);
  const len1 = Math.hypot(v1.x, v1.y);
  const len2 = Math.hypot(v2.x, v2.y);
  if (cross > tolerance * Math.max(1, len1, len2)) {
    throw new Error('Walls are not collinear.');
  }

  // Determine merged wall direction: from outer1 to outer2
  const mergedWall: Wall = {
    id: createId(),
    layerId: wall1.layerId,
    startVertexId: outer1Id,
    endVertexId: outer2Id,
    thickness: wall1.thickness,
    height: wall1.height,
    typeId: wall1.typeId,
    phase: wall1.phase,
  };

  // Reassign openings
  const openings1 = document.openings.filter((o) => o.wallId === wallId1);
  const openings2 = document.openings.filter((o) => o.wallId === wallId2);
  const openingUpdates: TopologyMutations['updateOpenings'] = [];

  // For wall1: if outer1 is start, openings keep their offset; otherwise they reverse
  const wall1OuterIsStart = wall1.startVertexId === outer1Id;
  const wall1Reversed = !wall1OuterIsStart;
  const wall1Length = distance(outer1, shared);
  for (const opening of openings1) {
    const upd: TopologyMutations['updateOpenings'][number] = {
      id: opening.id,
      wallId: mergedWall.id,
      offset: wall1OuterIsStart ? opening.offset : wall1Length - opening.offset - opening.width,
    };
    if (wall1Reversed && opening.kind === 'door') {
      upd.hingeSide = opening.hingeSide === 'start' ? 'end' : 'start';
    }
    openingUpdates.push(upd);
  }

  // For wall2: openings are offset by wall1 length
  // Wall2 direction: if it starts at the shared vertex, it goes shared→outer2;
  // if it ends at the shared vertex, it goes outer2→shared (reversed).
  const wall2StartsAtShared = wall2.startVertexId === sharedVertexId;
  const wall2Reversed = !wall2StartsAtShared;
  const wall2Length = distance(outer2, shared);
  for (const opening of openings2) {
    const upd: TopologyMutations['updateOpenings'][number] = {
      id: opening.id,
      wallId: mergedWall.id,
      offset: wall2StartsAtShared ? opening.offset + wall1Length : (wall2Length - opening.offset - opening.width) + wall1Length,
    };
    if (wall2Reversed && opening.kind === 'door') {
      upd.hingeSide = opening.hingeSide === 'start' ? 'end' : 'start';
    }
    openingUpdates.push(upd);
  }

  return {
    addVertices: [],
    addWalls: [mergedWall],
    updateVertices: [],
    updateOpenings: openingUpdates,
    removeWallIds: [wallId1, wallId2],
    removeVertexIds: [sharedVertexId],
  };
}

/**
 * When two walls of different types meet at a shared vertex,
 * use type priority to determine which wall "cleans up" to the
 * other (the higher-priority wall extends through, the lower-priority
 * wall butts into it). Returns mutations to adjust the lower-priority
 * wall's endpoint.
 */
export function cleanupJoin(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'wallTypes'>,
  wallId1: string,
  wallId2: string,
): TopologyMutations {
  const wall1 = document.walls.find((w) => w.id === wallId1);
  const wall2 = document.walls.find((w) => w.id === wallId2);
  if (!wall1 || !wall2) throw new Error('Wall not found');

  // If either wall doesn't have a type, skip
  if (!wall1.typeId || !wall2.typeId) return emptyMutations();

  const type1 = document.wallTypes.find((wt) => wt.id === wall1.typeId);
  const type2 = document.wallTypes.find((wt) => wt.id === wall2.typeId);
  if (!type1 || !type2) return emptyMutations();

  // The wall with higher priority extends through
  if (type1.priority <= type2.priority) return emptyMutations(); // wall1 is not higher priority

  // wall1 has higher priority - wall2 should butt into wall1
  // This means we need to trim wall2 to the centerline of wall1
  // For now, this is a placeholder that returns empty mutations
  // Full implementation requires computing the intersection of wall2
  // with the centerline of wall1
  return emptyMutations();
}

/**
 * Prepare mutations to move a vertex to a new position. All walls attached to
 * this vertex will follow (connected-vertex drag).
 */
export function moveVertex(
  document: Pick<ProjectDocument, 'vertices'>,
  vertexId: string,
  newPosition: Vec2,
): TopologyMutations {
  if (!document.vertices.some((v) => v.id === vertexId)) {
    throw new Error(`Vertex not found: ${vertexId}`);
  }
  if (!Number.isFinite(newPosition.x) || !Number.isFinite(newPosition.y)) {
    throw new Error('New vertex position must be finite.');
  }
  return {
    ...emptyMutations(),
    updateVertices: [{ id: vertexId, x: newPosition.x, y: newPosition.y }],
  };
}

/**
 * Prepare mutations to move an entire wall (both endpoints by the same delta).
 * Returns updates for the wall's start and end vertices.
 */
export function moveWholeWall(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  wallId: string,
  delta: Vec2,
): TopologyMutations {
  const wall = document.walls.find((w) => w.id === wallId);
  if (!wall) throw new Error(`Wall not found: ${wallId}`);
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) {
    throw new Error('Delta must be finite.');
  }

  const start = document.vertices.find((v) => v.id === wall.startVertexId);
  const end = document.vertices.find((v) => v.id === wall.endVertexId);
  if (!start || !end) throw new Error('Wall has missing endpoints');

  const updates: { id: string; x: number; y: number }[] = [
    { id: wall.startVertexId, x: start.x + delta.x, y: start.y + delta.y },
    { id: wall.endVertexId, x: end.x + delta.x, y: end.y + delta.y },
  ];

  // Also update the arc center if the wall is curved.
  if (wall.curve) {
    // The wall schema doesn't allow updating curve directly via vertex updates;
    // but we need to update the wall's curve center. We add a wall-level update
    // by removing and re-adding the wall. For simplicity, we just update the
    // store's wall curve via the mutation return - but the mutation only supports
    // vertex updates. For now, return an additional remove+add pattern.
    // Actually, since the vertices move and the curve stays relative to vertices,
    // we need to move the center by the same delta. We'll encode this as a wall
    // replacement (remove old, add new).
    return {
      ...emptyMutations(),
      updateVertices: updates,
      addWalls: [{
        ...wall,
        curve: {
          centerX: wall.curve.centerX + delta.x,
          centerY: wall.curve.centerY + delta.y,
          sweep: wall.curve.sweep,
        },
      }],
      removeWallIds: [wallId],
    };
  }

  return { ...emptyMutations(), updateVertices: updates };
}

/**
 * Check whether two walls are adjacent (share a vertex).
 */
export function areWallsAdjacent(wall1: Wall, wall2: Wall): boolean {
  return wall1.startVertexId === wall2.startVertexId
    || wall1.startVertexId === wall2.endVertexId
    || wall1.endVertexId === wall2.startVertexId
    || wall1.endVertexId === wall2.endVertexId;
}

/**
 * Check whether two walls that share a vertex are collinear (merge-eligible).
 */
export function areWallsCollinear(
  document: Pick<ProjectDocument, 'vertices'>,
  wall1: Wall,
  wall2: Wall,
  tolerance = 0.001,
): boolean {
  // Curved walls are not collinear with any other wall.
  if (wall1.curve || wall2.curve) return false;

  const sharedVertexId =
    wall1.startVertexId === wall2.startVertexId ? wall1.startVertexId :
    wall1.startVertexId === wall2.endVertexId ? wall1.startVertexId :
    wall1.endVertexId === wall2.startVertexId ? wall1.endVertexId :
    wall1.endVertexId === wall2.endVertexId ? wall1.endVertexId : null;
  if (!sharedVertexId) return false;

  const shared = document.vertices.find((v) => v.id === sharedVertexId);
  if (!shared) return false;

  const outer1Id = wall1.startVertexId === sharedVertexId ? wall1.endVertexId : wall1.startVertexId;
  const outer2Id = wall2.startVertexId === sharedVertexId ? wall2.endVertexId : wall2.startVertexId;
  const outer1 = document.vertices.find((v) => v.id === outer1Id);
  const outer2 = document.vertices.find((v) => v.id === outer2Id);
  if (!outer1 || !outer2) return false;

  const v1: Vec2 = { x: outer1.x - shared.x, y: outer1.y - shared.y };
  const v2: Vec2 = { x: outer2.x - shared.x, y: outer2.y - shared.y };
  const cross = Math.abs(v1.x * v2.y - v1.y * v2.x);
  const len1 = Math.hypot(v1.x, v1.y);
  const len2 = Math.hypot(v2.x, v2.y);

  return cross <= tolerance * Math.max(1, len1, len2);
}

/**
 * Find pairs of overlapping wall entities (distinct walls occupying the same
 * segment within tolerance). Returns pairs ordered by first occurrence, or an
 * empty array if none are found.
 */
export function findOverlappingWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  tolerance = 0.001,
): Array<{ wallId1: string; wallId2: string }> {
  const results: Array<{ wallId1: string; wallId2: string }> = [];
  const verticesById = new Map(document.vertices.map((v) => [v.id, v]));

  for (let i = 0; i < document.walls.length; i++) {
    for (let j = i + 1; j < document.walls.length; j++) {
      const w1 = document.walls[i];
      const w2 = document.walls[j];
      if (w1.layerId !== w2.layerId) continue;
      // Skip curved walls for overlap detection.
      if (w1.curve || w2.curve) continue;

      const s1 = verticesById.get(w1.startVertexId);
      const e1 = verticesById.get(w1.endVertexId);
      const s2 = verticesById.get(w2.startVertexId);
      const e2 = verticesById.get(w2.endVertexId);
      if (!s1 || !e1 || !s2 || !e2) continue;

      // Check if both endpoints of one wall are on the other wall segment
      const p1 = closestPointOnSegment(s1, s2, e2);
      const p2 = closestPointOnSegment(e1, s2, e2);
      if (p1.distance <= tolerance && p2.distance <= tolerance) {
        results.push({ wallId1: w1.id, wallId2: w2.id });
      }
    }
  }
  return results;
}
