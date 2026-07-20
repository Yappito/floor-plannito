import type { ProjectDocument, Room } from './model';
import { createId } from './defaults';
import { extractRooms } from '../geometry/faceExtraction';
import type { Vec2 } from '../geometry/vector';

/**
 * Live-compute the shoelace area and perimeter of a room's polygon points.
 */
export function roomArea(points: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

export function roomPerimeter(points: readonly Vec2[]): number {
  let perimeter = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return perimeter;
}

export function roomCentroid(points: readonly Vec2[]): Vec2 {
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  return { x: cx / points.length, y: cy / points.length };
}

/**
 * Compute the live geometry for a persisted room by looking up its wall
 * vertices. Returns `null` if the room's walls cannot be resolved.
 */
export function computeRoomGeometry(
  room: Room,
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
): { points: Vec2[]; area: number; perimeter: number } | null {
  const wallEntities = room.wallIds
    .map((wid) => document.walls.find((w) => w.id === wid))
    .filter((w): w is NonNullable<typeof w> => w !== undefined);

  if (wallEntities.length < 3) return null;

  const points: Vec2[] = [];
  const vertexMap = new Map(document.vertices.map((v) => [v.id, v]));

  for (const wall of wallEntities) {
    const start = vertexMap.get(wall.startVertexId);
    if (!start) return null;
    points.push({ x: start.x, y: start.y });
  }

  if (points.length < 3) return null;

  const area = roomArea(points);
  const perimeter = roomPerimeter(points);
  return { points, area, perimeter };
}

/**
 * Reconciliation interface: an extracted face that can be matched to a
 * persisted room.
 */
interface ExtractedFace {
  layerId: string;
  wallIds: string[];
  points: Vec2[];
}

/**
 * Reconcile the persisted room collection with the current face extraction
 * results. Returns the updated rooms array with:
 * - Matched rooms keeping their identity (id, name, fill, materialTag)
 * - New rooms auto-created for unmatched extracted faces
 * - Orphaned rooms (no longer matching any face) kept as-is for manual cleanup
 */
export function reconcileRooms(
  persistedRooms: readonly Room[],
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'layers'>,
): Room[] {
  const updatedRooms: Room[] = [];
  const usedPersistedIds = new Set<string>();

  // Extract faces for each layer that has walls.
  const allFaces: ExtractedFace[] = [];
  for (const layer of document.layers) {
    const faces = extractRooms(document as Pick<ProjectDocument, 'vertices' | 'walls'>, layer.id);
    for (const face of faces) {
      allFaces.push({ layerId: face.layerId, wallIds: face.wallIds, points: face.points });
    }
  }

  for (const face of allFaces) {
    // Find the best matching persisted room on the same layer.
    let bestMatch: Room | null = null;
    let bestScore = 0;

    for (const pr of persistedRooms) {
      if (usedPersistedIds.has(pr.id)) continue;
      if (pr.layerId !== face.layerId) continue;

      // Score by wallId set overlap (Jaccard index).
      const faceWallSet = new Set(face.wallIds);
      const roomWallSet = new Set(pr.wallIds);
      const intersection = new Set([...faceWallSet].filter((id) => roomWallSet.has(id)));
      const union = new Set([...faceWallSet, ...roomWallSet]);
      const score = union.size > 0 ? intersection.size / union.size : 0;

      if (score > bestScore) {
        bestScore = score;
        bestMatch = pr;
      }
    }

    if (bestMatch && bestScore > 0.3) {
      // Update wallIds on the matched room.
      usedPersistedIds.add(bestMatch.id);
      updatedRooms.push({
        ...bestMatch,
        wallIds: face.wallIds,
      });
    } else {
      // Create a new room.
      const roomNumber = updatedRooms.filter((r) => !usedPersistedIds.has(r.id)).length + 1;
      updatedRooms.push({
        id: createId(),
        layerId: face.layerId,
        name: `Room ${roomNumber}`,
        fill: null,
        materialTag: null,
        ceilingHeight: null,
        labelPosition: roomCentroid(face.points),
        wallIds: face.wallIds,
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      });
    }
  }

  // Keep unmatched persisted rooms (orphaned during editing).
  for (const pr of persistedRooms) {
    if (!usedPersistedIds.has(pr.id)) {
      updatedRooms.push(pr);
    }
  }

  return updatedRooms;
}
