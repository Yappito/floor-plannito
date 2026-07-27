import { describe, expect, it } from 'vitest';
import type { Vertex, Wall } from '../domain/model';
import { wallJoinPatches } from './wallJoins';

const layerId = 'layer-1';

function vertex(id: string, x: number, y: number): Vertex {
  return { id, layerId, x, y };
}

function wall(id: string, startVertexId: string, endVertexId: string, thickness = 0.2): Wall {
  return { id, layerId, startVertexId, endVertexId, thickness, height: 2.7 };
}

function polygonArea(points: readonly { x: number; y: number }[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

describe('wallJoinPatches', () => {
  it('returns nothing for a lone wall', () => {
    const vertices = new Map([['a', vertex('a', 0, 0)], ['b', vertex('b', 4, 0)]]);
    expect(wallJoinPatches([wall('w', 'a', 'b')], vertices)).toEqual([]);
  });

  it('fills the outer notch of a right-angle corner', () => {
    // East wall and north wall meeting at the origin.
    const vertices = new Map([
      ['corner', vertex('corner', 0, 0)],
      ['east', vertex('east', 4, 0)],
      ['north', vertex('north', 0, 4)],
    ]);
    const patches = wallJoinPatches([wall('w1', 'corner', 'east'), wall('w2', 'corner', 'north')], vertices);
    const cornerPatches = patches.filter((patch) => patch.vertexId === 'corner');
    expect(cornerPatches).toHaveLength(1);
    // Half thickness 0.1 → the notch is the 0.1 × 0.1 square on the outside of the corner.
    const points = cornerPatches[0].points;
    expect(polygonArea(points)).toBeCloseTo(0.01, 9);
    expect(points).toContainEqual({ x: -0.1, y: -0.1 });
    for (const point of points) {
      expect(point.x).toBeLessThanOrEqual(1e-9);
      expect(point.y).toBeLessThanOrEqual(1e-9);
    }
  });

  it('produces no patch where two collinear walls run straight through', () => {
    const vertices = new Map([
      ['a', vertex('a', 0, 0)],
      ['b', vertex('b', 4, 0)],
      ['c', vertex('c', 8, 0)],
    ]);
    const patches = wallJoinPatches([wall('w1', 'a', 'b'), wall('w2', 'b', 'c')], vertices);
    expect(patches.filter((patch) => patch.vertexId === 'b')).toEqual([]);
  });

  it('leaves a T-junction alone — its wall bodies already cover every sector', () => {
    // Walls heading east, west and north from the origin: no sector exceeds 180°,
    // so the rectangles meet exactly at each mitre point and nothing needs filling.
    const vertices = new Map([
      ['hub', vertex('hub', 0, 0)],
      ['east', vertex('east', 4, 0)],
      ['west', vertex('west', -4, 0)],
      ['north', vertex('north', 0, 4)],
    ]);
    const patches = wallJoinPatches(
      [wall('w1', 'hub', 'east'), wall('w2', 'hub', 'west'), wall('w3', 'hub', 'north')],
      vertices,
    );
    expect(patches.filter((patch) => patch.vertexId === 'hub')).toEqual([]);
  });

  it('fills only the open sector of a three-way junction', () => {
    // Walls at 0°, 45° and 90°: the 270° sector below is the only open one.
    const vertices = new Map([
      ['hub', vertex('hub', 0, 0)],
      ['east', vertex('east', 4, 0)],
      ['diagonal', vertex('diagonal', 4, 4)],
      ['north', vertex('north', 0, 4)],
    ]);
    const patches = wallJoinPatches(
      [wall('w1', 'hub', 'east'), wall('w2', 'hub', 'diagonal'), wall('w3', 'hub', 'north')],
      vertices,
    ).filter((patch) => patch.vertexId === 'hub');
    expect(patches).toHaveLength(1);
    expect(patches[0].wallIds).toEqual(['w3', 'w1']);
    expect(polygonArea(patches[0].points)).toBeCloseTo(0.01, 9);
  });

  it('bevels rather than spikes when two walls nearly overlap', () => {
    const vertices = new Map([
      ['hub', vertex('hub', 0, 0)],
      ['far', vertex('far', 4, 0)],
      ['near', vertex('near', 4, 0.004)],
    ]);
    const patches = wallJoinPatches([wall('w1', 'hub', 'far'), wall('w2', 'hub', 'near')], vertices)
      .filter((patch) => patch.vertexId === 'hub');
    for (const patch of patches) {
      for (const point of patch.points) expect(Math.hypot(point.x, point.y)).toBeLessThanOrEqual(0.61);
    }
  });

  it('joins curved walls using the arc tangent at the shared vertex', () => {
    // The arc leaves 'b' heading due south, so a wall heading east from 'b'
    // turns 90° — the same corner notch a pair of straight walls would leave.
    const vertices = new Map([
      ['a', vertex('a', 0, 0)],
      ['b', vertex('b', 2, 2)],
      ['c', vertex('c', 6, 2)],
    ]);
    const curved: Wall = { ...wall('arc', 'a', 'b'), curve: { centerX: 0, centerY: 2, sweep: 1 } };
    const patches = wallJoinPatches([curved, wall('straight', 'b', 'c')], vertices)
      .filter((patch) => patch.vertexId === 'b');
    expect(patches).toHaveLength(1);
    expect(polygonArea(patches[0].points)).toBeCloseTo(0.01, 9);
    expect(patches[0].points).toContainEqual(expect.objectContaining({ x: expect.closeTo(1.9, 9), y: expect.closeTo(2.1, 9) }));
  });
});
