import type { DoorOpening, Wall, WindowOpening } from '../domain/model';
import { add, normalize, perpendicular, scale, subtract, type Vec2 } from './vector';
import { isCurvedWall, signedArcLength, arcTangentAtT, pointAtArcT, type ArcCurve } from './arc';

type DoorOrientation = Pick<DoorOpening, 'offset' | 'width' | 'hingeSide' | 'swingSide'>;
const FULL_CIRCLE = Math.PI * 2;
const ARC_ANGLE_TOLERANCE = 1e-10;

export interface DoorGeometry {
  hinge: Vec2;
  closedLeafEnd: Vec2;
  openLeafEnd: Vec2;
  normalSign: 1 | -1;
  arcSweepFlag: 0 | 1;
}

/** Rendering elements for a door's plan view for a given subtype. */
export interface DoorSubtypeElements {
  leafs?: Array<{ hinge: Vec2; leafEnd: Vec2; arcEnd: Vec2; arcSweepFlag: 0 | 1 }>;
  /** Panel: a rectangle from start→end at an offset perpendicular to the wall. */
  panels?: Array<{ start: Vec2; end: Vec2; sideOffset: number }>;
  /** A dashed slot in the wall plane, e.g. for pocket doors. */
  dashedSlot?: { start: Vec2; end: Vec2 };
  /** Fold points for folding doors — zigzag vertices. */
  foldPoints?: Vec2[];
  /** Normal sign for the main leaf. */
  normalSign: 1 | -1;
}

/** Rendering elements for a window's plan view for a given subtype. */
export interface WindowSubtypeElements {
  /** For casement windows: the hinged leaf. */
  leafs?: Array<{ hinge: Vec2; leafEnd: Vec2; arcEnd: Vec2; arcSweepFlag: 0 | 1 }>;
  /** Normal sign for the main leaf. */
  normalSign: 1 | -1;
}

function normalizedAngle(angle: number): number {
  const normalized = angle % FULL_CIRCLE;
  return normalized < 0 ? normalized + FULL_CIRCLE : normalized;
}

export function doorGeometryBoundsPoints(geometry: DoorGeometry, radius: number): Vec2[] {
  const startAngle = Math.atan2(geometry.closedLeafEnd.y - geometry.hinge.y, geometry.closedLeafEnd.x - geometry.hinge.x);
  const endAngle = Math.atan2(geometry.openLeafEnd.y - geometry.hinge.y, geometry.openLeafEnd.x - geometry.hinge.x);
  const direction = geometry.arcSweepFlag === 1 ? 1 : -1;
  const sweepAngle = normalizedAngle(direction * (endAngle - startAngle));
  const points = [geometry.hinge, geometry.closedLeafEnd, geometry.openLeafEnd];
  const extrema = [
    { angle: 0, point: { x: geometry.hinge.x + radius, y: geometry.hinge.y } },
    { angle: Math.PI / 2, point: { x: geometry.hinge.x, y: geometry.hinge.y + radius } },
    { angle: Math.PI, point: { x: geometry.hinge.x - radius, y: geometry.hinge.y } },
    { angle: Math.PI * 3 / 2, point: { x: geometry.hinge.x, y: geometry.hinge.y - radius } },
  ];
  for (const { angle, point } of extrema) {
    const angleFromStart = normalizedAngle(direction * (angle - startAngle));
    if (angleFromStart <= sweepAngle + ARC_ANGLE_TOLERANCE || FULL_CIRCLE - angleFromStart <= ARC_ANGLE_TOLERANCE) {
      points.push(point);
    }
  }
  return points;
}

export function doorLocalGeometry(door: DoorOrientation): DoorGeometry {
  const normalSign = door.swingSide === 'positive' ? 1 : -1;
  const hingeAtStart = door.hingeSide === 'start';
  const hingeX = hingeAtStart ? door.offset : door.offset + door.width;
  const closedLeafEndX = hingeAtStart ? door.offset + door.width : door.offset;
  return {
    hinge: { x: hingeX, y: 0 },
    closedLeafEnd: { x: closedLeafEndX, y: 0 },
    openLeafEnd: { x: hingeX, y: normalSign * door.width },
    normalSign,
    arcSweepFlag: hingeAtStart === (normalSign === 1) ? 1 : 0,
  };
}

/**
 * Compute door plan geometry, handling curved walls by using the wall tangent
 * at the opening's offset position. For straight walls this behaves identically
 * to the original implementation.
 */
export function doorPlanGeometry(
  door: DoorOrientation,
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve'> | null,
): DoorGeometry {
  const local = doorLocalGeometry(door);

  let tangent: Vec2;
  let normal: Vec2;
  let origin: Vec2;

  if (wall && isCurvedWall(wall as Wall)) {
    const arcCurve = wall.curve as ArcCurve;
    const totalLength = signedArcLength(arcCurve, wallStart, wallEnd);
    const midOffset = door.offset + door.width / 2;
    const t = totalLength > 0 ? Math.max(0, Math.min(1, midOffset / totalLength)) : 0;
    tangent = normalize(arcTangentAtT(arcCurve, wallStart, wallEnd, t));
    normal = perpendicular(tangent);
    const originT = totalLength > 0 ? Math.max(0, Math.min(1, door.offset / totalLength)) : 0;
    origin = pointAtArcT(arcCurve, wallStart, wallEnd, originT);
  } else {
    tangent = normalize(subtract(wallEnd, wallStart));
    normal = perpendicular(tangent);
    origin = { x: wallStart.x, y: wallStart.y };
  }

  const toPlan = (point: Vec2): Vec2 => add(origin, add(scale(tangent, point.x), scale(normal, point.y)));
  return {
    hinge: toPlan(local.hinge),
    closedLeafEnd: toPlan(local.closedLeafEnd),
    openLeafEnd: toPlan(local.openLeafEnd),
    normalSign: local.normalSign,
    arcSweepFlag: local.arcSweepFlag,
  };
}

/**
 * Build wall frame vectors for an opening: tangent, normal, begin, end.
 * Handles both straight and curved walls.
 */
function computeWallFrame(
  opening: { offset: number; width: number },
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve'> | null,
): { tangent: Vec2; normal: Vec2; begin: Vec2; end: Vec2; length: number } {
  let tangent: Vec2;
  let normal: Vec2;
  let begin: Vec2;
  let end: Vec2;
  let length: number;

  if (wall && isCurvedWall(wall as Wall)) {
    const arcCurve = wall.curve as ArcCurve;
    length = signedArcLength(arcCurve, wallStart, wallEnd);
    const midOffset = opening.offset + opening.width / 2;
    const t = length > 0 ? Math.max(0, Math.min(1, midOffset / length)) : 0;
    tangent = normalize(arcTangentAtT(arcCurve, wallStart, wallEnd, t));
    normal = perpendicular(tangent);
    const beginT = length > 0 ? Math.max(0, Math.min(1, opening.offset / length)) : 0;
    const endT = length > 0 ? Math.max(0, Math.min(1, (opening.offset + opening.width) / length)) : 0;
    begin = pointAtArcT(arcCurve, wallStart, wallEnd, beginT);
    end = pointAtArcT(arcCurve, wallStart, wallEnd, endT);
  } else {
    tangent = normalize(subtract(wallEnd, wallStart));
    normal = perpendicular(tangent);
    length = Math.hypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
    begin = add(wallStart, scale(tangent, opening.offset));
    end = add(wallStart, scale(tangent, opening.offset + opening.width));
  }
  return { tangent, normal, begin, end, length };
}

/**
 * Compute door-subtype-specific plan-view rendering elements.
 * For hinged doors, this produces the same result as doorPlanGeometry.
 */
export function doorSubtypeGeometry(
  opening: Pick<DoorOpening, 'offset' | 'width' | 'hingeSide' | 'swingSide' | 'subtype'>,
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve' | 'thickness'> | null,
): DoorSubtypeElements {
  const { subtype } = opening;
  const normalSign = opening.swingSide === 'positive' ? 1 : -1;
  const { tangent, normal, begin, end } = computeWallFrame(opening, wallStart, wallEnd, wall);
  const thickness = wall?.thickness ?? 0.2;

  switch (subtype) {
    case 'hinged': {
      const geo = doorPlanGeometry(opening, wallStart, wallEnd, wall);
      return {
        leafs: [{
          hinge: geo.hinge,
          leafEnd: geo.openLeafEnd,
          arcEnd: geo.closedLeafEnd,
          arcSweepFlag: geo.arcSweepFlag,
        }],
        normalSign,
      };
    }
    case 'sliding': {
      // Sliding door panel: a thin rectangle offset outward from the wall face,
      // shown in the partially-open position (overlapping the wall by ~half width).
      const offsetDist = thickness * 0.3;
      const slideOffset = opening.width * 0.4; // panel is slid open by 40%
      const panelLen = opening.width * 0.95;
      const slideStartV = add(begin, scale(tangent, slideOffset));
      const slideEndV = add(slideStartV, scale(tangent, panelLen));
      const panelDepth = thickness * 0.08;
      return {
        panels: [{
          start: add(slideStartV, scale(normal, normalSign * offsetDist)),
          end: add(slideEndV, scale(normal, normalSign * offsetDist)),
          sideOffset: panelDepth,
        }],
        normalSign,
      };
    }
    case 'pocket': {
      // Pocket door: a dashed slot in the wall extending from the opening,
      // plus a small visible panel partially protruding from the pocket.
      const pocketDepth = opening.width * 0.9;
      const slotEnd = opening.hingeSide === 'start'
        ? add(end, scale(tangent, pocketDepth))
        : subtract(begin, scale(tangent, pocketDepth));
      const slotStart = opening.hingeSide === 'start' ? end : begin;
      const offsetDist = thickness * 0.25;
      const visibleLen = opening.width * 0.2;
      const panelDepth = thickness * 0.08;
      const panelStart = opening.hingeSide === 'start'
        ? subtract(end, scale(tangent, visibleLen))
        : begin;
      return {
        dashedSlot: { start: slotStart, end: slotEnd },
        panels: [{
          start: add(panelStart, scale(normal, normalSign * offsetDist)),
          end: add(add(panelStart, scale(tangent, visibleLen)), scale(normal, normalSign * offsetDist)),
          sideOffset: panelDepth,
        }],
        normalSign,
      };
    }
    case 'double': {
      // Double doors: two leaves, each swinging from its respective jamb.
      const halfWidth = opening.width / 2;
      const toPlan = (point: Vec2): Vec2 => add(begin, add(scale(tangent, point.x), scale(normal, point.y)));
      const leftHingeLocal: Vec2 = { x: 0, y: 0 };
      const rightHingeLocal: Vec2 = { x: opening.width, y: 0 };
      const leftLeafEndLocal: Vec2 = { x: 0, y: normalSign * halfWidth };
      const rightLeafEndLocal: Vec2 = { x: opening.width, y: normalSign * halfWidth };
      const midLocal: Vec2 = { x: halfWidth, y: 0 };
      return {
        leafs: [
          { hinge: toPlan(leftHingeLocal), leafEnd: toPlan(leftLeafEndLocal), arcEnd: toPlan(midLocal), arcSweepFlag: normalSign === 1 ? 0 : 1 },
          { hinge: toPlan(rightHingeLocal), leafEnd: toPlan(rightLeafEndLocal), arcEnd: toPlan(midLocal), arcSweepFlag: normalSign === 1 ? 1 : 0 },
        ],
        normalSign,
      };
    }
    case 'folding': {
      // Folding door: zigzag fold pattern with 4 panels.
      const panelCount = 4;
      const panelW = opening.width / panelCount;
      const foldAmp = opening.width * 0.12;
      const foldPoints: Vec2[] = [];
      for (let i = 0; i <= panelCount; i += 1) {
        const alongX = opening.offset + i * panelW;
        const perp = i > 0 && i < panelCount ? (i % 2 === 0 ? 0 : normalSign * foldAmp) : 0;
        const fp = add(begin, add(scale(tangent, alongX - opening.offset), scale(normal, perp)));
        foldPoints.push(fp);
      }
      const offsetDist = thickness * 0.15;
      const panelDepth = thickness * 0.08;
      return {
        foldPoints,
        panels: [{
          start: add(begin, scale(normal, normalSign * offsetDist)),
          end: add(end, scale(normal, normalSign * offsetDist)),
          sideOffset: panelDepth,
        }],
        normalSign,
      };
    }
    case 'cased': {
      // Cased opening: no leaf, just the opening frame.
      return { normalSign };
    }
    default:
      return { normalSign };
  }
}

/** Compute window-subtype-specific plan-view rendering elements. */
export function windowSubtypeGeometry(
  opening: Pick<WindowOpening, 'offset' | 'width' | 'subtype'>,
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve' | 'thickness'> | null,
): WindowSubtypeElements {
  const { begin: openingBegin } = computeWallFrame(opening, wallStart, wallEnd, wall);

  switch (opening.subtype) {
    case 'casement': {
      // Casement window: hinged from one side, with swing arc.
      const { tangent, normal } = computeWallFrame(opening, wallStart, wallEnd, wall);
      const toPlan = (point: Vec2): Vec2 => add(openingBegin, add(scale(tangent, point.x), scale(normal, point.y)));
      const hinge = toPlan({ x: 0, y: 0 });
      const leafEnd = toPlan({ x: 0, y: opening.width * 0.5 });
      const arcEnd = toPlan({ x: opening.width, y: 0 });
      return {
        leafs: [{ hinge, leafEnd, arcEnd, arcSweepFlag: 1 }],
        normalSign: 1,
      };
    }
    default:
      // Fixed (default) and sliding both use the standard two-line rendering.
      // Sliding adds slight sash overlap — handled in rendering code.
      return { normalSign: 1 };
  }
}

/** Compute door-swing clearance zone points for hinged/double doors. */
export function doorSwingClearance(
  opening: Pick<DoorOpening, 'offset' | 'width' | 'hingeSide' | 'swingSide'>,
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve'> | null,
): Vec2[] {
  const geo = doorPlanGeometry(opening, wallStart, wallEnd, wall);
  const points: Vec2[] = [geo.hinge];
  const startAngle = Math.atan2(geo.closedLeafEnd.y - geo.hinge.y, geo.closedLeafEnd.x - geo.hinge.x);
  const endAngle = Math.atan2(geo.openLeafEnd.y - geo.hinge.y, geo.openLeafEnd.x - geo.hinge.x);
  const direction = geo.arcSweepFlag === 1 ? 1 : -1;
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const frac = i / steps;
    const sweep = normalizedAngle(direction * (endAngle - startAngle));
    const angle = startAngle + direction * frac * sweep;
    points.push({
      x: geo.hinge.x + opening.width * Math.cos(angle),
      y: geo.hinge.y + opening.width * Math.sin(angle),
    });
  }
  return points;
}

/** Compute walkway clearance zone for any door: a rectangle in front of the opening. */
export function doorWalkwayClearance(
  opening: { offset: number; width: number },
  wallStart: Vec2,
  wallEnd: Vec2,
  wall?: Pick<Wall, 'curve'> | null,
  walkwayDepth: number = 1.2,
  walkwayWidth: number = 0.9,
): Vec2[] {
  const { tangent, normal, begin, end } = computeWallFrame(opening, wallStart, wallEnd, wall);
  const halfDiff = Math.max(0, (walkwayWidth - opening.width) / 2);
  const p1 = add(begin, add(scale(tangent, -halfDiff), scale(normal, walkwayDepth)));
  const p2 = add(end, add(scale(tangent, halfDiff), scale(normal, walkwayDepth)));
  const p3 = add(end, scale(tangent, halfDiff));
  const p4 = add(begin, scale(tangent, -halfDiff));
  return [p1, p2, p3, p4];
}
