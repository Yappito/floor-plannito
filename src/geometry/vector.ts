export interface Vec2 {
  x: number;
  y: number;
}

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const subtract = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
/** Alias for `subtract`. */
export const sub = subtract;
export const perpDot = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const scale = (vector: Vec2, factor: number): Vec2 => ({ x: vector.x * factor, y: vector.y * factor });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const length = (vector: Vec2): number => Math.hypot(vector.x, vector.y);
export const distance = (a: Vec2, b: Vec2): number => length(subtract(a, b));
export const normalize = (vector: Vec2): Vec2 => {
  const magnitude = length(vector);
  if (magnitude === 0) throw new RangeError('Cannot normalize a zero-length vector');
  return scale(vector, 1 / magnitude);
};
export const perpendicular = (vector: Vec2): Vec2 => ({ x: -vector.y, y: vector.x });
export const rotate = (vector: Vec2, radians: number): Vec2 => ({
  x: vector.x * Math.cos(radians) - vector.y * Math.sin(radians),
  y: vector.x * Math.sin(radians) + vector.y * Math.cos(radians),
});

export function closestPointOnSegment(point: Vec2, start: Vec2, end: Vec2): { point: Vec2; t: number; distance: number } {
  const segment = subtract(end, start);
  const squaredLength = dot(segment, segment);
  const t = squaredLength === 0 ? 0 : Math.max(0, Math.min(1, dot(subtract(point, start), segment) / squaredLength));
  const closest = add(start, scale(segment, t));
  return { point: closest, t, distance: distance(point, closest) };
}
