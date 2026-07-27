import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Dimension, ProjectDocument, Vertex, Wall } from '../domain/model';
import { computeDimensionGeometryEdit, applyDimensionGeometryEdit, type VertexMove } from './dimensionEdit';
import { distance } from './vector';

function fixture(build: (doc: ProjectDocument, layerId: string) => { dimension: Dimension }): { document: ProjectDocument; dimension: Dimension } {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const { dimension } = build(document, layerId);
  return { document, dimension };
}

describe('computeDimensionGeometryEdit', () => {
  it('returns null for a non-positive target length', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      doc.vertices.push(v0, v1);
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null, refStartId: v0.id, refEndId: v1.id, refStartKind: 'vertex', refEndKind: 'vertex', refStartParam: null, refEndParam: null, styleId: null };
      return { dimension };
    });
    expect(computeDimensionGeometryEdit(document, dimension, 0)).toBeNull();
    expect(computeDimensionGeometryEdit(document, dimension, -1)).toBeNull();
    expect(computeDimensionGeometryEdit(document, dimension, NaN)).toBeNull();
  });

  it('returns null when the dimension has no references', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null, refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null };
      return { dimension };
    });
    expect(computeDimensionGeometryEdit(document, dimension, 5)).toBeNull();
  });

  it('moves the end vertex to match the target length along the dimension direction', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      doc.vertices.push(v0, v1);
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null, refStartId: v0.id, refEndId: v1.id, refStartKind: 'vertex', refEndKind: 'vertex', refStartParam: null, refEndParam: null, styleId: null };
      return { dimension };
    });
    const moves = computeDimensionGeometryEdit(document, dimension, 6)!;
    expect(moves).toHaveLength(1);
    expect(moves[0].id).toBe(document.vertices[1].id);
    expect(moves[0].x).toBeCloseTo(6);
    expect(moves[0].y).toBeCloseTo(0);
  });

  it('preserves the dimension direction for a non-axis-aligned dimension', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 3, y: 4 }; // 5 units at ~53°
      doc.vertices.push(v0, v1);
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 3, y: 4 }, offset: 0, labelOverride: null, refStartId: v0.id, refEndId: v1.id, refStartKind: 'vertex', refEndKind: 'vertex', refStartParam: null, refEndParam: null, styleId: null };
      return { dimension };
    });
    const moves = computeDimensionGeometryEdit(document, dimension, 10)!;
    expect(moves).toHaveLength(1);
    // Direction should be (3/5, 4/5), so new end = (6, 8)
    expect(moves[0].x).toBeCloseTo(6);
    expect(moves[0].y).toBeCloseTo(8);
    expect(distance({ x: 0, y: 0 }, { x: moves[0].x, y: moves[0].y })).toBeCloseTo(10);
  });

  it('moves the wall endpoint vertex when the end references a wall at param >= 0.5', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      doc.vertices.push(v0, v1);
      const wall: Wall = { id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
      doc.walls.push(wall);
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null, refStartId: 'wall-0', refEndId: 'wall-0', refStartKind: 'wall', refEndKind: 'wall', refStartParam: 0, refEndParam: 1, styleId: null };
      return { dimension };
    });
    const moves = computeDimensionGeometryEdit(document, dimension, 6)!;
    expect(moves).toHaveLength(1);
    // param 1.0 >= 0.5, so the end vertex (v1) moves.
    expect(moves[0].id).toBe(document.vertices[1].id);
    expect(moves[0].x).toBeCloseTo(6);
  });

  it('moves the wall start vertex when the end references a wall at param < 0.5', () => {
    const { document, dimension } = fixture((doc, layerId) => {
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      doc.vertices.push(v0, v1);
      const wall: Wall = { id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
      doc.walls.push(wall);
      // Dimension from v1 (param 1) to v0 (param 0) — end is at param 0, so start vertex moves.
      const dimension: Dimension = { id: createId(), layerId, kind: 'linear', start: { x: 4, y: 0 }, end: { x: 0, y: 0 }, offset: 0, labelOverride: null, refStartId: 'wall-0', refEndId: 'wall-0', refStartKind: 'wall', refEndKind: 'wall', refStartParam: 1, refEndParam: 0, styleId: null };
      return { dimension };
    });
    const moves = computeDimensionGeometryEdit(document, dimension, 6)!;
    expect(moves).toHaveLength(1);
    // param 0 < 0.5, so the start vertex (v0) moves. Direction is from (4,0) to (0,0), so
    // new end = (4,0) + (-1,0) * 6 = (-2, 0).
    expect(moves[0].id).toBe(document.vertices[0].id);
    expect(moves[0].x).toBeCloseTo(-2);
  });
});

describe('applyDimensionGeometryEdit', () => {
  it('applies moves to the vertices array without mutating the input', () => {
    const vertices: Vertex[] = [
      { id: 'a', layerId: 'l', x: 0, y: 0 },
      { id: 'b', layerId: 'l', x: 4, y: 0 },
    ];
    const moves: VertexMove[] = [{ id: 'b', x: 6, y: 0 }];
    const result = applyDimensionGeometryEdit(vertices, moves);
    expect(result[1].x).toBe(6);
    expect(result[1].y).toBe(0);
    // Input not mutated.
    expect(vertices[1].x).toBe(4);
  });

  it('leaves non-moved vertices unchanged', () => {
    const vertices: Vertex[] = [
      { id: 'a', layerId: 'l', x: 0, y: 0 },
      { id: 'b', layerId: 'l', x: 4, y: 0 },
    ];
    const result = applyDimensionGeometryEdit(vertices, []);
    expect(result).toEqual(vertices);
  });
});