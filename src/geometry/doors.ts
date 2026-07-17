import type { DoorOpening } from '../domain/model';
import { add, normalize, perpendicular, scale, subtract, type Vec2 } from './vector';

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

export function doorPlanGeometry(door: DoorOrientation, wallStart: Vec2, wallEnd: Vec2): DoorGeometry {
  const local = doorLocalGeometry(door);
  const tangent = normalize(subtract(wallEnd, wallStart));
  const normal = perpendicular(tangent);
  const toPlan = (point: Vec2): Vec2 => add(wallStart, add(scale(tangent, point.x), scale(normal, point.y)));
  return {
    hinge: toPlan(local.hinge),
    closedLeafEnd: toPlan(local.closedLeafEnd),
    openLeafEnd: toPlan(local.openLeafEnd),
    normalSign: local.normalSign,
    arcSweepFlag: local.arcSweepFlag,
  };
}
