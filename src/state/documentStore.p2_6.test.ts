import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createDocumentStore } from './documentStore';

const createId = (): string => crypto.randomUUID();

describe('P2.6 document store — column methods', () => {
  it('adds a rectangular column', () => {
    const store = createDocumentStore(createDefaultProject());
    const column = {
      id: createId(),
      layerId: store.getState().document.layers[0].id,
      shape: 'rectangular' as const,
      x: 5, y: 3, rotation: 0,
      width: 0.4, depth: 0.4, height: 3.0,
    };
    store.getState().addColumn(column);
    expect(store.getState().document.columns).toHaveLength(1);
    expect(store.getState().document.columns[0].x).toBe(5);
  });

  it('adds a circular column', () => {
    const store = createDocumentStore(createDefaultProject());
    const column = {
      id: createId(),
      layerId: store.getState().document.layers[0].id,
      shape: 'circular' as const,
      x: 2, y: 4, radius: 0.3, height: 3.0,
    };
    store.getState().addColumn(column);
    expect(store.getState().document.columns).toHaveLength(1);
    expect(store.getState().document.columns[0].shape).toBe('circular');
  });

  it('deletes a column', () => {
    const store = createDocumentStore(createDefaultProject());
    const column = {
      id: createId(),
      layerId: store.getState().document.layers[0].id,
      shape: 'rectangular' as const,
      x: 5, y: 3, rotation: 0,
      width: 0.4, depth: 0.4, height: 3.0,
    };
    store.getState().addColumn(column);
    expect(store.getState().document.columns).toHaveLength(1);
    store.getState().deleteColumn(column.id);
    expect(store.getState().document.columns).toHaveLength(0);
  });

  it('undoes and redoes column operations', () => {
    const store = createDocumentStore(createDefaultProject());
    const column = {
      id: createId(),
      layerId: store.getState().document.layers[0].id,
      shape: 'circular' as const,
      x: 3, y: 3, radius: 0.25, height: 3.0,
    };
    store.getState().addColumn(column);
    expect(store.getState().document.columns).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.columns).toHaveLength(0);
    store.getState().redo();
    expect(store.getState().document.columns).toHaveLength(1);
  });
});

describe('P2.6 document store — beam methods', () => {
  it('adds and deletes beams', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;
    const beam = {
      id: createId(), layerId,
      startX: 0, startY: 0, endX: 5, endY: 0,
      width: 0.3, depth: 0.4, elevation: 2.4,
    };
    store.getState().addBeam(beam);
    expect(store.getState().document.beams).toHaveLength(1);
    store.getState().deleteBeam(beam.id);
    expect(store.getState().document.beams).toHaveLength(0);
  });
});

describe('P2.6 document store — wiring polyline methods', () => {
  it('adds and deletes wiring polylines', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;
    const polyline = {
      id: createId(), layerId,
      points: [{ x: 0, y: 0 }, { x: 1, y: 0.5 }, { x: 2, y: 0 }],
      routed: true,
      counts: 1,
    };
    store.getState().addWiringPolyline(polyline);
    expect(store.getState().document.wiringPolylines).toHaveLength(1);
    store.getState().deleteWiringPolyline(polyline.id);
    expect(store.getState().document.wiringPolylines).toHaveLength(0);
  });
});

describe('P2.6 document store — layer deletion cleans up new entity types', () => {
  it('removes columns, beams, wiringPolylines when layer is deleted', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId1 = store.getState().document.layers[0].id;
    // Add a second layer so we can delete the first
    store.getState().addLayer({ id: createId(), levelId: createId(), name: 'Layer 2', elevation: 2.7, height: 2.7, visible: true, locked: false });
    store.getState().addColumn({ id: createId(), layerId: layerId1, shape: 'rectangular' as const, x: 1, y: 1, rotation: 0, width: 0.3, depth: 0.3, height: 3.0 });
    store.getState().addBeam({ id: createId(), layerId: layerId1, startX: 0, startY: 0, endX: 2, endY: 0, width: 0.2, depth: 0.3, elevation: 2.5 });
    store.getState().addWiringPolyline({ id: createId(), layerId: layerId1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], routed: true, counts: 1 });
    expect(store.getState().document.columns).toHaveLength(1);
    expect(store.getState().document.beams).toHaveLength(1);
    expect(store.getState().document.wiringPolylines).toHaveLength(1);
    store.getState().deleteLayer(layerId1);
    expect(store.getState().document.columns).toHaveLength(0);
    expect(store.getState().document.beams).toHaveLength(0);
    expect(store.getState().document.wiringPolylines).toHaveLength(0);
  });
});
