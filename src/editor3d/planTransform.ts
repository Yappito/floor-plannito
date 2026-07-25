/**
 * Coordinate transform between Floor Plannito plan coordinates and Three.js coordinates.
 *
 * Plan:   X → right, Y → up (on plan), elevation → height above ground
 * Three:  X → right, Y → up, Z → toward viewer
 *
 * Transform:
 *   plan X      → Three X
 *   elevation   → Three Y
 *   plan Y      → -Three Z
 */

export function planToThree(
  x: number,
  elevation: number,
  y: number,
): [number, number, number] {
  return [x, elevation, -y];
}

/** For Three.js Shape/ExtrudeGeometry where the plan Y axis maps to -Z. */
export function planYToNegativeZ(y: number): number {
  return -y;
}
