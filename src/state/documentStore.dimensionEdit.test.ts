import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Dimension, Vertex, Wall } from '../domain/model';
import { createDocumentStore } from './documentStore';
import { distance } from '../geometry/vector';

function dimensionFixture(): { store: ReturnType<typeof createDocumentStore>; dimension: Dimension; v0: Vertex; v1: Vertex; wall: Wall } {
  const document = createDefaultProject('Dimension edit test');
  const layerId = document.layers[0].id;
  const v0: Vertex = { id: createId(), layerId, x: 0, y: 0 };
  const v1: Vertex = { id: createId(), layerId, x: 4, y: 0 };
  document.vertices.push(v0, v1);
  const wall: Wall = { id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
  document.walls.push(wall);
  const dimension: Dimension = {
    id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null,
    refStartId: v0.id, refEndId: v1.id, refStartKind: 'vertex', refEndKind: 'vertex', refStartParam: null, refEndParam: null, styleId: null,
  };
  document.dimensions.push(dimension);
  return { store: createDocumentStore(document), dimension, v0, v1, wall };
}

describe('setDimensionLength', () => {
  it('moves the referenced vertex to match the target length', () => {
    const { store, dimension, v1 } = dimensionFixture();
    store.getState().setDimensionLength(dimension.id, 6);
    const after = store.getState().document.vertices.find((vertex) => vertex.id === v1.id)!;
    expect(after.x).toBeCloseTo(6);
    expect(after.y).toBeCloseTo(0);
    const dimAfter = store.getState().document.dimensions.find((d) => d.id === dimension.id)!;
    expect(distance(dimAfter.start, dimAfter.end)).toBeCloseTo(6);
  });

  it('records a named undo step', () => {
    const { store, dimension } = dimensionFixture();
    store.getState().setDimensionLength(dimension.id, 6);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Set dimension length');
  });

  it('supports undo/redo', () => {
    const { store, dimension, v1 } = dimensionFixture();
    const originalX = v1.x;
    store.getState().setDimensionLength(dimension.id, 6);
    expect(store.getState().document.vertices.find((vertex) => vertex.id === v1.id)!.x).toBeCloseTo(6);
    store.getState().undo();
    expect(store.getState().document.vertices.find((vertex) => vertex.id === v1.id)!.x).toBeCloseTo(originalX);
    store.getState().redo();
    expect(store.getState().document.vertices.find((vertex) => vertex.id === v1.id)!.x).toBeCloseTo(6);
  });

  it('throws when the dimension has no geometry references', () => {
    const document = createDefaultProject('No-ref test');
    const layerId = document.layers[0].id;
    const dimension: Dimension = {
      id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0, labelOverride: null,
      refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null,
    };
    document.dimensions.push(dimension);
    const store = createDocumentStore(document);
    expect(() => store.getState().setDimensionLength(dimension.id, 5)).toThrow('no geometry references');
  });

  it('throws when the dimension is not found', () => {
    const { store } = dimensionFixture();
    expect(() => store.getState().setDimensionLength('nonexistent', 5)).toThrow('Dimension not found');
  });

  it('throws for a non-positive target length', () => {
    const { store, dimension } = dimensionFixture();
    expect(() => store.getState().setDimensionLength(dimension.id, 0)).toThrow();
    expect(() => store.getState().setDimensionLength(dimension.id, -1)).toThrow();
  });
});