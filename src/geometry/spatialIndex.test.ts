import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Vertex } from '../domain/model';
import { generatePerformanceFixture } from '../performance/corpus';
import { buildSpatialIndex, type WallEntry } from './spatialIndex';
import { snapPoint } from '../editor2d/snapping';
import type { Vec2 } from './vector';

interface SnapInputs {
  vertices: readonly Vertex[];
  walls: readonly WallEntry[];
  gridSpacing: number;
  tolerance: number;
}

function linearSnap(inputs: SnapInputs, point: Vec2) {
  return snapPoint({
    point,
    gridSpacing: inputs.gridSpacing,
    tolerance: inputs.tolerance,
    vertices: inputs.vertices,
    walls: inputs.walls,
    snapVertices: true,
    snapWalls: true,
    grid: false,
  });
}

function indexSnap(inputs: SnapInputs, point: Vec2, cellSize: number) {
  const index = buildSpatialIndex(inputs.vertices, inputs.walls, cellSize);
  return snapPoint({
    point,
    gridSpacing: inputs.gridSpacing,
    tolerance: inputs.tolerance,
    vertices: inputs.vertices,
    walls: inputs.walls,
    snapVertices: true,
    snapWalls: true,
    grid: false,
    index,
  });
}

/** Deterministic query points derived from vertex coords, offsets, grid boundaries. */
function queryPoints(vertices: readonly Vertex[], gridSpacing: number): Vec2[] {
  const points: Vec2[] = [];
  for (const vertex of vertices.slice(0, 200)) {
    points.push({ x: vertex.x, y: vertex.y });
    points.push({ x: vertex.x + 0.05, y: vertex.y + 0.05 });
    points.push({ x: vertex.x - 0.05, y: vertex.y - 0.05 });
  }
  for (let i = 0; i < 20; i += 1) {
    points.push({ x: i * gridSpacing, y: i * gridSpacing });
    points.push({ x: i * gridSpacing + 0.001, y: i * gridSpacing - 0.001 });
  }
  points.push({ x: 0, y: 0 }, { x: -1000, y: -1000 }, { x: 1000, y: 1000 });
  return points;
}

describe('spatial index snap parity with linear scan', () => {
  it('matches the linear scan for the small performance fixture across deterministic query points', () => {
    const fixture = generatePerformanceFixture('small');
    const vertices = fixture.document.vertices;
    const walls: WallEntry[] = [];
    const byId = new Map(vertices.map((v) => [v.id, v]));
    for (const wall of fixture.document.walls) {
      const start = byId.get(wall.startVertexId);
      const end = byId.get(wall.endVertexId);
      if (start && end) walls.push({ id: wall.id, start, end });
    }
    const inputs: SnapInputs = { vertices, walls, gridSpacing: fixture.document.settings.grid.spacing, tolerance: fixture.document.settings.snap.tolerance };
    for (const point of queryPoints(vertices, inputs.gridSpacing)) {
      expect(indexSnap(inputs, point, inputs.gridSpacing)).toEqual(linearSnap(inputs, point));
    }
  });

  it('matches the linear scan for the large performance fixture across deterministic query points', () => {
    const fixture = generatePerformanceFixture('large');
    const vertices = fixture.document.vertices;
    const byId = new Map(vertices.map((v) => [v.id, v]));
    const walls: WallEntry[] = [];
    for (const wall of fixture.document.walls) {
      const start = byId.get(wall.startVertexId);
      const end = byId.get(wall.endVertexId);
      if (start && end) walls.push({ id: wall.id, start, end });
    }
    const inputs: SnapInputs = { vertices, walls, gridSpacing: fixture.document.settings.grid.spacing, tolerance: fixture.document.settings.snap.tolerance };
    let checked = 0;
    for (const point of queryPoints(vertices, inputs.gridSpacing)) {
      expect(indexSnap(inputs, point, inputs.gridSpacing)).toEqual(linearSnap(inputs, point));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(100);
  }, 15_000);

  it('returns no vertex snap for an empty layer', () => {
    const index = buildSpatialIndex([], [], 1);
    expect(index.queryNearestVertex({ x: 0, y: 0 }, 1)).toBeNull();
    expect(index.queryNearestWall({ x: 0, y: 0 }, 1)).toBeNull();
    expect(index.queryByBounds({ minX: -1, minY: -1, maxX: 1, maxY: 1 })).toEqual({ vertices: [], walls: [] });
  });

  it('handles a single wall and returns the nearest wall within tolerance', () => {
    const vertices: Vertex[] = [
      { id: createId(), layerId: 'layer', x: 0, y: 0 },
      { id: createId(), layerId: 'layer', x: 4, y: 0 },
    ];
    const walls: WallEntry[] = [{ id: 'wall-0', start: vertices[0], end: vertices[1] }];
    const index = buildSpatialIndex(vertices, walls, 1);
    const result = index.queryNearestWall({ x: 2, y: 0.05 }, 0.1);
    expect(result).toMatchObject(walls[0]);
    expect(result?.projectedPoint).toEqual({ x: 2, y: 0 });
    expect(index.queryNearestWall({ x: 2, y: 0.5 }, 0.1)).toBeNull();
  });

  it('preserves first-in-document-order tie-breaking for coincident vertices', () => {
    const vertices: Vertex[] = [
      { id: 'first', layerId: 'layer', x: 1, y: 1 },
      { id: 'second', layerId: 'layer', x: 1, y: 1 },
    ];
    const index = buildSpatialIndex(vertices, [], 1);
    expect(index.queryNearestVertex({ x: 1, y: 1 }, 0.5)?.id).toBe('first');
  });

  it('preserves first-in-document-order tie-breaking for equidistant walls', () => {
    const vertices: Vertex[] = [
      { id: createId(), layerId: 'layer', x: 0, y: 0 },
      { id: createId(), layerId: 'layer', x: 4, y: 0 },
    ];
    const walls: WallEntry[] = [
      { id: 'wall-a', start: vertices[0], end: vertices[1] },
      { id: 'wall-b', start: vertices[0], end: vertices[1] },
    ];
    const index = buildSpatialIndex(vertices, walls, 1);
    expect(index.queryNearestWall({ x: 2, y: 0.01 }, 0.1)?.id).toBe('wall-a');
  });

  it('finds shared-wall vertices (T-junction) and branched networks', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    // T-junction: vertices at (0,0), (4,0), (2,0) branching up to (2,3)
    const a = { id: createId(), layerId, x: 0, y: 0 };
    const b = { id: createId(), layerId, x: 4, y: 0 };
    const c = { id: createId(), layerId, x: 2, y: 0 };
    const d = { id: createId(), layerId, x: 2, y: 3 };
    document.vertices.push(a, b, c, d);
    document.walls.push(
      { id: 'w-ab', layerId, startVertexId: a.id, endVertexId: b.id, thickness: .2, height: 2.7 },
      { id: 'w-cd', layerId, startVertexId: c.id, endVertexId: d.id, thickness: .2, height: 2.7 },
    );
    const walls: WallEntry[] = [
      { id: 'w-ab', start: a, end: b },
      { id: 'w-cd', start: c, end: d },
    ];
    const index = buildSpatialIndex(document.vertices, walls, 1);
    // Querying near the T-junction point finds vertex c.
    expect(index.queryNearestVertex({ x: 2, y: 0 }, 0.1)?.id).toBe(c.id);
    // Querying a point clearly on the horizontal wall (and not on w-cd) finds w-ab.
    expect(index.queryNearestWall({ x: 0.5, y: 0.01 }, 0.1)?.id).toBe('w-ab');
    // Querying a point on the vertical leg finds w-cd.
    expect(index.queryNearestWall({ x: 2, y: 1.5 }, 0.1)?.id).toBe('w-cd');
  });

  it('handles walls aligned to grid cell boundaries without dropping candidates', () => {
    const vertices: Vertex[] = [
      { id: createId(), layerId: 'layer', x: 0, y: 0 },
      { id: createId(), layerId: 'layer', x: 2, y: 2 },
    ];
    const walls: WallEntry[] = [{ id: 'w', start: vertices[0], end: vertices[1] }];
    // Cell size 1 means this diagonal wall crosses cells (0,0),(1,0),(1,1),(2,1) etc.
    const index = buildSpatialIndex(vertices, walls, 1);
    expect(index.queryNearestWall({ x: 1, y: 1 }, 0.05)?.id).toBe('w');
  });

  it('returns the query point itself when nothing is within tolerance (no false positives)', () => {
    const vertices: Vertex[] = [{ id: createId(), layerId: 'layer', x: 10, y: 10 }];
    const walls: WallEntry[] = [{ id: 'w', start: { x: 20, y: 20 }, end: { x: 24, y: 20 } }];
    const index = buildSpatialIndex(vertices, walls, 1);
    expect(index.queryNearestVertex({ x: 0, y: 0 }, 0.5)).toBeNull();
    expect(index.queryNearestWall({ x: 0, y: 0 }, 0.5)).toBeNull();
  });

  it('treats the tolerance boundary inclusively (distance === tolerance matches)', () => {
    const vertices: Vertex[] = [{ id: createId(), layerId: 'layer', x: 1, y: 0 }];
    const index = buildSpatialIndex(vertices, [], 1);
    // distance exactly 0.5 with tolerance 0.5 should match (<=).
    expect(index.queryNearestVertex({ x: 0.5, y: 0 }, 0.5)?.id).toBe(vertices[0].id);
  });

  it('queryByBounds returns vertices and walls in original document order', () => {
    const vertices: Vertex[] = [
      { id: 'v2', layerId: 'layer', x: 1, y: 1 },
      { id: 'v1', layerId: 'layer', x: 0, y: 0 },
    ];
    const walls: WallEntry[] = [
      { id: 'w2', start: { x: 1, y: 1 }, end: { x: 1, y: 2 } },
      { id: 'w1', start: { x: 0, y: 0 }, end: { x: 0, y: 2 } },
    ];
    const index = buildSpatialIndex(vertices, walls, 1);
    const result = index.queryByBounds({ minX: -1, minY: -1, maxX: 2, maxY: 3 });
    expect(result.vertices.map((v) => v.id)).toEqual(['v2', 'v1']);
    expect(result.walls.map((w) => w.id)).toEqual(['w2', 'w1']);
  });

  it('clamps a non-positive cell size to a safe default without throwing', () => {
    const vertices: Vertex[] = [{ id: createId(), layerId: 'layer', x: 0, y: 0 }];
    const index = buildSpatialIndex(vertices, [], 0);
    expect(index.queryNearestVertex({ x: 0, y: 0 }, 0.1)?.id).toBe(vertices[0].id);
  });
});
