import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Opening, Vertex, Wall } from '../domain/model';
import { createDocumentStore } from './documentStore';

function wallFixture() {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices: Vertex[] = [
    { id: createId(), layerId, x: 0, y: 0 },
    { id: createId(), layerId, x: 4, y: 0 },
  ];
  const wall: Wall = { id: createId(), layerId, startVertexId: vertices[0].id, endVertexId: vertices[1].id, thickness: 0.2, height: 2.7 };
  const opening: Opening = { id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 0.9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive' };
  return { document, vertices, wall, opening };
}

describe('document command store', () => {
  it('records one patch history item per command and supports undo/redo', () => {
    const { document, vertices, wall } = wallFixture();
    const store = createDocumentStore(document);
    store.getState().addWall(wall, vertices);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().saveStatus).toBe('dirty');

    store.getState().undo();
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().redoStack).toHaveLength(1);
    store.getState().redo();
    expect(store.getState().document.walls[0].id).toBe(wall.id);
  });

  it('updates door orientation as one named command and supports undo/redo', () => {
    const { document, vertices, wall, opening } = wallFixture();
    document.vertices.push(...vertices);
    document.walls.push(wall);
    document.openings.push(opening);
    const store = createDocumentStore(document);

    store.getState().updateOpening(opening.id, { hingeSide: 'end', swingSide: 'negative' });
    expect(store.getState().document.openings[0]).toMatchObject({ hingeSide: 'end', swingSide: 'negative' });
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Update opening');

    store.getState().undo();
    expect(store.getState().document.openings[0]).toMatchObject({ hingeSide: 'start', swingSide: 'positive' });
    store.getState().redo();
    expect(store.getState().document.openings[0]).toMatchObject({ hingeSide: 'end', swingSide: 'negative' });
  });

  it('rejects door-only orientation changes on windows without recording history', () => {
    const { document, vertices, wall, opening } = wallFixture();
    document.vertices.push(...vertices);
    document.walls.push(wall);
    document.openings.push({ id: opening.id, layerId: opening.layerId, wallId: opening.wallId, kind: 'window', offset: opening.offset, width: opening.width, sillHeight: .9, height: 1.2 });
    const store = createDocumentStore(document);

    expect(() => store.getState().updateOpening(opening.id, { hingeSide: 'end' })).toThrow();
    expect(store.getState().document.openings[0]).not.toHaveProperty('hingeSide');
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('cascades wall openings and removes only orphaned endpoint vertices', () => {
    const { document, vertices, wall, opening } = wallFixture();
    const store = createDocumentStore(document);
    store.getState().addWall(wall, vertices);
    store.getState().addOpening(opening);
    const sharedEnd = vertices[1];
    const third: Vertex = { id: createId(), layerId: wall.layerId, x: 6, y: 0 };
    store.getState().addWall({ ...wall, id: createId(), startVertexId: sharedEnd.id, endVertexId: third.id }, [third]);

    store.getState().deleteWall(wall.id);
    expect(store.getState().document.openings).toHaveLength(0);
    expect(store.getState().document.vertices.some((vertex) => vertex.id === vertices[0].id)).toBe(false);
    expect(store.getState().document.vertices.some((vertex) => vertex.id === sharedEnd.id)).toBe(true);
  });

  it('caps history at 100 and clears redo after a new command', () => {
    const store = createDocumentStore(createDefaultProject());
    for (let index = 0; index < 105; index += 1) store.getState().execute('Change description', (draft) => { draft.metadata.description = String(index); });
    expect(store.getState().undoStack).toHaveLength(100);
    store.getState().undo();
    expect(store.getState().redoStack).toHaveLength(1);
    store.getState().execute('New change', (draft) => { draft.metadata.description = 'new'; });
    expect(store.getState().redoStack).toHaveLength(0);
  });

  it('rejects invalid opening edits without changing document history', () => {
    const { document, vertices, wall, opening } = wallFixture();
    const store = createDocumentStore(document);
    store.getState().addWall(wall, vertices);
    const historyLength = store.getState().undoStack.length;
    expect(() => store.getState().addOpening({ ...opening, offset: 3.5, width: 1 })).toThrow('extends beyond the wall');
    expect(store.getState().document.openings).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(historyLength);
  });

  it('merges nested project setting changes without clobbering siblings', () => {
    const store = createDocumentStore(createDefaultProject());
    const before = structuredClone(store.getState().document.settings);
    store.getState().updateSettings({ grid: { enabled: false }, snap: { enabled: false } });
    expect(store.getState().document.settings.grid).toEqual({ ...before.grid, enabled: false });
    expect(store.getState().document.settings.snap).toEqual({ ...before.snap, enabled: false });
  });

  it('rejects direct and generic mutations of locked-layer entities while allowing layer management', () => {
    const { document, vertices, wall } = wallFixture();
    document.vertices.push(...vertices);
    document.walls.push(wall);
    document.layers[0].locked = true;
    const store = createDocumentStore(document);

    expect(() => store.getState().updateWall(wall.id, { thickness: .3 })).toThrow('Unlock the layer');
    expect(() => store.getState().addAnnotation({ kind: 'label', value: { id: createId(), layerId: document.layers[0].id, text: 'blocked', position: { x: 0, y: 0 }, rotation: 0, fontSize: .2 } })).toThrow('Unlock the layer');
    expect(() => store.getState().execute('Delete selected wall', (draft) => { draft.walls = []; draft.vertices = []; })).toThrow('Unlock the layer');
    expect(store.getState().document.walls[0].thickness).toBe(.2);
    expect(store.getState().document.labels).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    store.getState().updateLayer(document.layers[0].id, { locked: false });
    store.getState().updateWall(wall.id, { thickness: .3 });
    expect(store.getState().document.walls[0].thickness).toBe(.3);
  });
});
