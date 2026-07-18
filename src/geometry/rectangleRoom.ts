import type { Vec2 } from './vector';

export const MIN_RECTANGLE_ROOM_SIDE_METRES = 0.01;
export const MAX_RECTANGLE_ROOM_SIDE_METRES = 1_000_000;

export interface RectangleRoomGeometry {
  corners: readonly [Vec2, Vec2, Vec2, Vec2];
  width: number;
  height: number;
  area: number;
}

const MINIMUM_COMPARISON_TOLERANCE = MIN_RECTANGLE_ROOM_SIDE_METRES * 1e-9;
const MAXIMUM_COMPARISON_TOLERANCE = MAX_RECTANGLE_ROOM_SIDE_METRES * 1e-12;

export function deriveRectangleRoom(first: Vec2, opposite: Vec2): RectangleRoomGeometry {
  if (![first.x, first.y, opposite.x, opposite.y].every(Number.isFinite)) {
    throw new RangeError('Rectangle room points must have finite coordinates.');
  }

  const minX = Math.min(first.x, opposite.x);
  const minY = Math.min(first.y, opposite.y);
  const maxX = Math.max(first.x, opposite.x);
  const maxY = Math.max(first.y, opposite.y);
  const width = maxX - minX;
  const height = maxY - minY;
  const area = width * height;
  if (![width, height, area].every(Number.isFinite)) {
    throw new RangeError('Rectangle room dimensions and area must remain finite.');
  }
  if (width <= 0 || height <= 0 || width + MINIMUM_COMPARISON_TOLERANCE < MIN_RECTANGLE_ROOM_SIDE_METRES || height + MINIMUM_COMPARISON_TOLERANCE < MIN_RECTANGLE_ROOM_SIDE_METRES) {
    throw new RangeError(`Rectangle room must be at least ${MIN_RECTANGLE_ROOM_SIDE_METRES} m wide and ${MIN_RECTANGLE_ROOM_SIDE_METRES} m high.`);
  }
  if (width - MAXIMUM_COMPARISON_TOLERANCE > MAX_RECTANGLE_ROOM_SIDE_METRES || height - MAXIMUM_COMPARISON_TOLERANCE > MAX_RECTANGLE_ROOM_SIDE_METRES) {
    throw new RangeError(`Rectangle room sides may not exceed ${MAX_RECTANGLE_ROOM_SIDE_METRES.toLocaleString('en-US')} m.`);
  }

  return {
    corners: [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
    width,
    height,
    area,
  };
}
