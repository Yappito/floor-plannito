import type { Vec2 } from '../geometry/vector';
import { distance, subtract, normalize, perpendicular } from '../geometry/vector';

/** Result of a wall-flush snap computation. */
export interface WallFlushSnap {
  /** The adjusted placement point (center of the item). */
  point: Vec2;
  /** The wall the item is flush against. */
  wallId: string;
  /** The rotation to apply so the item is aligned with the wall (radians). */
  rotation: number;
  /** The side of the wall the item is on: 'positive' or 'negative' normal side. */
  side: 'positive' | 'negative';
}

/**
 * Compute a wall-flush position for an item being placed near walls.
 * If the placement point is within `tolerance` metres of any wall's surface,
 * returns a snap that positions the item flush against that wall.
 */
export function snapToWall(
  placementPoint: Vec2,
  itemWidth: number,
  itemDepth: number,
  walls: readonly { id: string; start: Vec2; end: Vec2; thickness: number }[],
  tolerance: number,
): WallFlushSnap | null {
  let best: WallFlushSnap | null = null;
  let bestDist = tolerance;

  for (const wall of walls) {
    const wallDir = subtract(wall.end, wall.start);
    const wallLen = Math.hypot(wallDir.x, wallDir.y);
    if (wallLen < 1e-9) continue;
    const wallNorm = normalize(wallDir);

    // Wall surface offset from centerline.
    const halfThick = wall.thickness / 2;

    // Project placement point onto the wall's centerline (t as fraction along wall length).
    const t = ((placementPoint.x - wall.start.x) * wallDir.x + (placementPoint.y - wall.start.y) * wallDir.y) / (wallLen * wallLen);
    // Clamp t to the wall segment (with some overhang tolerance for corner items).
    const clampedT = Math.max(-0.3, Math.min(1.3, t));
    const centerProj: Vec2 = {
      x: wall.start.x + clampedT * wallDir.x,
      y: wall.start.y + clampedT * wallDir.y,
    };

    // Perpendicular vector (wall normal).
    const wallPerp = perpendicular(wallNorm); // 90° CCW

    // Check both sides of the wall.
    for (const side of ['positive', 'negative'] as const) {
      const sign = side === 'positive' ? 1 : -1;
      const surfacePoint: Vec2 = {
        x: centerProj.x + wallPerp.x * halfThick * sign,
        y: centerProj.y + wallPerp.y * halfThick * sign,
      };

      // Distance from placement point to this surface point.
      const dist = distance(placementPoint, surfacePoint);

      if (dist <= bestDist) {
        // The item sits with its back edge at the wall surface, extending outward.
        // Item center is offset by half the item depth from the wall surface.
        const halfDepth = itemDepth / 2;
        const itemCenter: Vec2 = {
          x: surfacePoint.x + wallPerp.x * halfDepth * sign,
          y: surfacePoint.y + wallPerp.y * halfDepth * sign,
        };

        // Rotation: align item's depth axis with the wall normal.
        const rotation = Math.atan2(wallPerp.y * sign, wallPerp.x * sign);

        // Check if the item center is within the wall's length (plus overhang).
        const itemProjT = ((itemCenter.x - wall.start.x) * wallDir.x + (itemCenter.y - wall.start.y) * wallDir.y) / (wallLen * wallLen);
        // Allow item to overhang wall ends by up to 50% of its width.
        const overhang = itemWidth / wallLen * 0.5;
        if (itemProjT < -overhang || itemProjT > 1 + overhang) continue;

        bestDist = dist;
        best = { point: itemCenter, wallId: wall.id, rotation, side };
      }
    }
  }

  return best;
}

/** Check if a placed item overlaps with any other items on the same layer. */
export function findItemOverlaps(
  itemId: string,
  itemCenter: Vec2,
  itemWidth: number,
  itemDepth: number,
  itemRotation: number,
  otherItems: readonly { id: string; transform: { x: number; y: number; rotation: number }; width: number; depth: number }[],
): string[] {
  const overlaps: string[] = [];
  const cosR = Math.cos(itemRotation);
  const sinR = Math.sin(itemRotation);
  const corners = relativeCorners(itemWidth, itemDepth).map((c) => ({
    x: itemCenter.x + c.x * cosR - c.y * sinR,
    y: itemCenter.y + c.x * sinR + c.y * cosR,
  }));
  const bounds = axisAlignedBounds(corners);

  for (const other of otherItems) {
    if (other.id === itemId) continue;
    const oCos = Math.cos(other.transform.rotation);
    const oSin = Math.sin(other.transform.rotation);
    const oCorners = relativeCorners(other.width, other.depth).map((c) => ({
      x: other.transform.x + c.x * oCos - c.y * oSin,
      y: other.transform.y + c.x * oSin + c.y * oCos,
    }));
    const oBounds = axisAlignedBounds(oCorners);

    // Quick AABB rejection.
    if (bounds.minX > oBounds.maxX || bounds.maxX < oBounds.minX ||
        bounds.minY > oBounds.maxY || bounds.maxY < oBounds.minY) continue;

    // SAT overlap check (simplified: check if either center is inside the other's OBB).
    if (pointInOBB({ x: other.transform.x, y: other.transform.y }, itemCenter, itemWidth, itemDepth, itemRotation) ||
        pointInOBB(itemCenter, { x: other.transform.x, y: other.transform.y }, other.width, other.depth, other.transform.rotation)) {
      overlaps.push(other.id);
    }
  }

  return overlaps;
}

function relativeCorners(w: number, d: number): Vec2[] {
  return [
    { x: -w / 2, y: -d / 2 },
    { x: w / 2, y: -d / 2 },
    { x: w / 2, y: d / 2 },
    { x: -w / 2, y: d / 2 },
  ];
}

function axisAlignedBounds(corners: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Check if `point` is inside the oriented bounding box defined by center, size, and rotation. */
export function pointInOBB(
  point: Vec2,
  center: Vec2,
  width: number,
  depth: number,
  rotation: number,
): boolean {
  const cosR = Math.cos(-rotation);
  const sinR = Math.sin(-rotation);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const localX = dx * cosR - dy * sinR;
  const localY = dx * sinR + dy * cosR;
  return Math.abs(localX) <= width / 2 && Math.abs(localY) <= depth / 2;
}
