import { describe, expect, it, vi } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { PROJECT_COLLECTION_LIMITS, type Opening, type PlanItem, type Vertex, type Wall } from '../domain/model';
import { createDocumentStore } from './documentStore';

function wallFixture() {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices: Vertex[] = [
    { id: createId(), layerId, x: 0, y: 0 },
    { id: createId(), layerId, x: 4, y: 0 },
  ];
  const wall: Wall = { id: createId(), layerId, startVertexId: vertices[0].id, endVertexId: vertices[1].id, thickness: 0.2, height: 2.7 };
  const opening: Opening = { id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 0.9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const };
  return { document, vertices, wall, opening };
}

describe('document command store', () => {
  it('adds four fresh cyclic rectangle walls as one undoable command', () => {
    const document = createDefaultProject();
    const layer = document.layers[0];
    layer.height = 3.1;
    const store = createDocumentStore(document);
    const execute = vi.fn(store.getState().execute);
    store.setState({ execute });

    const wallIds = store.getState().addRectangleRoom(layer.id, { x: 4, y: 3 }, { x: 1, y: -1 });

    const state = store.getState();
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toBe('Add rectangle room');
    expect(new Set(wallIds).size).toBe(4);
    expect(state.document.vertices).toHaveLength(4);
    expect(state.document.vertices.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 1, y: -1 },
      { x: 4, y: -1 },
      { x: 4, y: 3 },
      { x: 1, y: 3 },
    ]);
    expect(state.document.walls).toHaveLength(4);
    expect(state.document.walls.map((wall) => wall.id)).toEqual(wallIds);
    state.document.walls.forEach((wall, index) => {
      expect(wall).toMatchObject({
        layerId: layer.id,
        startVertexId: state.document.vertices[index].id,
        endVertexId: state.document.vertices[(index + 1) % 4].id,
        thickness: 0.2,
        height: 3.1,
      });
    });
    expect(state.undoStack).toHaveLength(1);
    expect(state.undoStack[0].name).toBe('Add rectangle room');

    store.getState().undo();
    expect(store.getState().document.vertices).toHaveLength(0);
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().redoStack).toHaveLength(1);
    store.getState().redo();
    expect(store.getState().document.vertices).toHaveLength(4);
    expect(store.getState().document.walls.map((wall) => wall.id)).toEqual(wallIds);
  });

  it('does not reuse existing topology at coincident rectangle corners', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const existing = { id: createId(), layerId, x: 0, y: 0 };
    document.vertices.push(existing);
    const store = createDocumentStore(document);

    store.getState().addRectangleRoom(layerId, { x: 0, y: 0 }, { x: 2, y: 2 });

    expect(store.getState().document.vertices).toHaveLength(5);
    const coincident = store.getState().document.vertices.filter((vertex) => vertex.x === 0 && vertex.y === 0);
    expect(coincident).toHaveLength(2);
    expect(coincident[1].id).not.toBe(existing.id);
  });

  it('rejects missing, locked, and undersized rectangle rooms atomically', () => {
    const document = createDefaultProject();
    document.layers[0].locked = true;
    const store = createDocumentStore(document);
    const before = store.getState();

    expect(() => store.getState().addRectangleRoom(createId(), { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('Layer not found');
    expect(() => store.getState().addRectangleRoom(document.layers[0].id, { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('Unlock the layer');
    const unlockedDocument = createDefaultProject();
    const unlockedStore = createDocumentStore(unlockedDocument);
    const unlockedBefore = unlockedStore.getState();
    expect(() => unlockedStore.getState().addRectangleRoom(unlockedDocument.layers[0].id, { x: 0, y: 0 }, { x: 2, y: 0 })).toThrow('at least 0.01 m');
    expect(() => unlockedStore.getState().addRectangleRoom(unlockedDocument.layers[0].id, { x: -Number.MAX_VALUE, y: 0 }, { x: Number.MAX_VALUE, y: 1 })).toThrow('dimensions and area must remain finite');

    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);
    expect(store.getState().redoStack).toBe(before.redoStack);
    expect(unlockedStore.getState().document).toBe(unlockedBefore.document);
    expect(unlockedStore.getState().undoStack).toBe(unlockedBefore.undoStack);
    expect(unlockedStore.getState().redoStack).toBe(unlockedBefore.redoStack);
  });

  it('preflights rectangle collection limits without consuming redo history', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.vertices = Array.from({ length: PROJECT_COLLECTION_LIMITS.vertices - 3 }, (_, index) => ({ id: createId(), layerId, x: index, y: 0 }));
    const store = createDocumentStore(document);
    store.getState().execute('Prime redo', (draft) => { draft.metadata.description = 'primed'; });
    store.getState().undo();
    const before = store.getState();

    expect(() => store.getState().addRectangleRoom(layerId, { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('8,000 vertices limit');
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);
    expect(store.getState().redoStack).toBe(before.redoStack);

    store.getState().redo();
    expect(store.getState().document.metadata.description).toBe('primed');
  });

  it('preflights rectangle wall and aggregate limits', () => {
    const wallLimited = createDefaultProject();
    wallLimited.walls = Array(PROJECT_COLLECTION_LIMITS.walls - 3).fill(null) as never;
    const wallStore = createDocumentStore(wallLimited);
    expect(() => wallStore.getState().addRectangleRoom(wallLimited.layers[0].id, { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('5,000 walls limit');

    const aggregateLimited = createDefaultProject();
    aggregateLimited.vertices = Array(PROJECT_COLLECTION_LIMITS.vertices - 4).fill(null) as never;
    aggregateLimited.walls = Array(PROJECT_COLLECTION_LIMITS.walls - 4).fill(null) as never;
    aggregateLimited.openings = Array(PROJECT_COLLECTION_LIMITS.openings).fill(null) as never;
    aggregateLimited.items = Array(PROJECT_COLLECTION_LIMITS.items).fill(null) as never;
    aggregateLimited.customFurnitureDefinitions = Array(PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions).fill(null) as never;
    aggregateLimited.labels = Array(PROJECT_COLLECTION_LIMITS.labels).fill(null) as never;
    aggregateLimited.dimensions = Array(1_000).fill(null) as never;
    const aggregateStore = createDocumentStore(aggregateLimited);
    expect(() => aggregateStore.getState().addRectangleRoom(aggregateLimited.layers[0].id, { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('25,000 total entity limit');
  });

  it('keeps both history stacks unchanged when rectangle schema validation fails', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    store.getState().execute('Prime redo', (draft) => { draft.metadata.description = 'primed'; });
    store.getState().undo();
    const before = store.getState();
    const duplicateId = document.id as ReturnType<Crypto['randomUUID']>;
    const randomUuid = vi.spyOn(crypto, 'randomUUID').mockReturnValue(duplicateId);

    try {
      expect(() => store.getState().addRectangleRoom(document.layers[0].id, { x: 0, y: 0 }, { x: 2, y: 2 })).toThrow('Duplicate global ID');
    } finally {
      randomUuid.mockRestore();
    }
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);
    expect(store.getState().redoStack).toBe(before.redoStack);
  });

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
    document.openings.push({ id: opening.id, layerId: opening.layerId, wallId: opening.wallId, kind: 'window', offset: opening.offset, width: opening.width, sillHeight: .9, height: 1.2, subtype: 'fixed' as const });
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

  it('sets proMode project override via updateSettings', () => {
    const store = createDocumentStore(createDefaultProject());
    expect(store.getState().document.settings.proMode).toBeUndefined();
    store.getState().updateSettings({ proMode: true });
    expect(store.getState().document.settings.proMode).toBe(true);
    store.getState().updateSettings({ proMode: false });
    expect(store.getState().document.settings.proMode).toBe(false);
  });

  it('undoes and redoes a proMode toggle', () => {
    const store = createDocumentStore(createDefaultProject());
    store.getState().updateSettings({ proMode: true });
    expect(store.getState().document.settings.proMode).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Update project settings');

    store.getState().undo();
    expect(store.getState().document.settings.proMode).toBeUndefined();
    expect(store.getState().redoStack).toHaveLength(1);

    store.getState().redo();
    expect(store.getState().document.settings.proMode).toBe(true);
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

  it('preserves patch integrity for cross-entity undo/redo across walls, openings, items, and labels', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;

    // Add a wall
    const v1: Vertex = { id: createId(), layerId, x: 0, y: 0 };
    const v2: Vertex = { id: createId(), layerId, x: 4, y: 0 };
    const wall: Wall = { id: createId(), layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 };
    store.getState().addWall(wall, [v1, v2]);
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices).toHaveLength(2);

    // Add an opening on the wall
  const opening: Opening = { id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 0.9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const };
    store.getState().addOpening(opening);
    expect(store.getState().document.openings).toHaveLength(1);

    // Add an item
    const item: PlanItem = { id: createId(), layerId, category: 'chair', catalogItemId: 'chair-1', customItemId: null, transform: { x: 2, y: 2, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.6, height: 0.9, locked: false, color: null, materialTag: null };
    store.getState().addItem(item);
    expect(store.getState().document.items).toHaveLength(1);

    // Add a label
    store.getState().addAnnotation({ kind: 'label', value: { id: createId(), layerId, text: 'Test label', position: { x: 1, y: 1 }, rotation: 0, fontSize: 0.24 } });
    expect(store.getState().document.labels).toHaveLength(1);

    // Undo all four operations
    expect(store.getState().undoStack).toHaveLength(4);
    store.getState().undo(); // undo label
    expect(store.getState().document.labels).toHaveLength(0);
    store.getState().undo(); // undo item
    expect(store.getState().document.items).toHaveLength(0);
    store.getState().undo(); // undo opening
    expect(store.getState().document.openings).toHaveLength(0);
    store.getState().undo(); // undo wall
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().document.vertices).toHaveLength(0);

    // Redo all four
    expect(store.getState().redoStack).toHaveLength(4);
    store.getState().redo(); // redo wall
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices).toHaveLength(2);
    store.getState().redo(); // redo opening
    expect(store.getState().document.openings).toHaveLength(1);
    store.getState().redo(); // redo item
    expect(store.getState().document.items).toHaveLength(1);
    store.getState().redo(); // redo label
    expect(store.getState().document.labels).toHaveLength(1);

    // Final state matches original
    expect(store.getState().document.walls[0].id).toBe(wall.id);
    expect(store.getState().document.openings[0].id).toBe(opening.id);
    expect(store.getState().document.items[0].id).toBe(item.id);
  });

  it('bounds history at MAX_HISTORY and preserves saveStatus across undo/redo', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;

    // Perform many operations to exceed the history bound
    for (let i = 0; i < 110; i++) {
      const vId1 = createId();
      const vId2 = createId();
      store.getState().addWall(
        { id: createId(), layerId, startVertexId: vId1, endVertexId: vId2, thickness: 0.2, height: 2.7 },
        [{ id: vId1, layerId, x: i, y: 0 }, { id: vId2, layerId, x: i + 1, y: 0 }],
      );
    }

    // History is bounded to MAX_HISTORY
    expect(store.getState().undoStack.length).toBeLessThanOrEqual(100);
    expect(store.getState().undoStack).toHaveLength(100);

    // Save status remains 'dirty' after operations
    expect(store.getState().saveStatus).toBe('dirty');

    // Undoing resets saveStatus to dirty (it was already dirty)
    store.getState().undo();
    expect(store.getState().saveStatus).toBe('dirty');

    // Simulate marking saved
    store.getState().markSaved(1);
    expect(store.getState().saveStatus).toBe('saved');

    // Undo transitions from saved to dirty
    store.getState().undo();
    expect(store.getState().saveStatus).toBe('dirty');

    // Redo transitions from dirty back... still dirty (no saved state)
    store.getState().redo();
    expect(store.getState().saveStatus).toBe('dirty');
  });

  it('maintains cross-entity undo/redo across background operations', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;

    // Add a dimension
    store.getState().addAnnotation({ kind: 'dimension', value: { id: createId(), layerId, start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, offset: 0.5, labelOverride: null, kind: 'linear', refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null } });
    expect(store.getState().document.dimensions).toHaveLength(1);

    // Add a background (requires asset)
    const assetId = createId();
    store.getState().execute('Add asset metadata', (draft) => {
      draft.assets.push({ id: assetId, fileName: 'test.png', mimeType: 'image/png', byteSize: 100, createdAt: new Date().toISOString() });
    });
    store.getState().addBackground({ id: createId(), layerId, assetId, kind: 'image', pageNumber: null, pixelWidth: 100, pixelHeight: 100, opacity: 0.8, transform: { x: 0, y: 0, rotation: 0, scaleX: 0.01, scaleY: 0.01 }, metresPerPixel: 0.01 });

    expect(store.getState().document.dimensions).toHaveLength(1);
    expect(store.getState().document.backgrounds).toHaveLength(1);

    // Undo background
    store.getState().undo();
    expect(store.getState().document.backgrounds).toHaveLength(0);

    // Undo asset metadata
    store.getState().undo();
    expect(store.getState().document.assets).toHaveLength(0);

    // Undo dimension
    store.getState().undo();
    expect(store.getState().document.dimensions).toHaveLength(0);

    // No more operations
    store.getState().undo();
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('adds a guide line as an undoable command', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const gl = { id: createId(), layerId: document.layers[0].id, x: 5, y: 10, dx: 1, dy: 0, locked: false };

    store.getState().addGuideLine(gl);
    expect(store.getState().document.guideLines).toHaveLength(1);
    expect(store.getState().document.guideLines[0].id).toBe(gl.id);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Add guide line');

    store.getState().undo();
    expect(store.getState().document.guideLines).toHaveLength(0);

    store.getState().redo();
    expect(store.getState().document.guideLines).toHaveLength(1);
    expect(store.getState().document.guideLines[0].id).toBe(gl.id);
  });

  it('adds a guide point as an undoable command', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const gp = { id: createId(), layerId: document.layers[0].id, x: 3, y: 7, locked: false };

    store.getState().addGuidePoint(gp);
    expect(store.getState().document.guidePoints).toHaveLength(1);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Add guide point');

    store.getState().undo();
    expect(store.getState().document.guidePoints).toHaveLength(0);

    store.getState().redo();
    expect(store.getState().document.guidePoints).toHaveLength(1);
  });

  it('updates and deletes a guide line', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const gl = { id: createId(), layerId: document.layers[0].id, x: 0, y: 0, dx: 1, dy: 0, locked: false };
    store.getState().addGuideLine(gl);

    store.getState().updateGuideLine(gl.id, { locked: true });
    expect(store.getState().document.guideLines[0].locked).toBe(true);
    expect(store.getState().undoStack).toHaveLength(2);

    store.getState().undo();
    expect(store.getState().document.guideLines[0].locked).toBe(false);

    store.getState().deleteGuideLine(gl.id);
    expect(store.getState().document.guideLines).toHaveLength(0);

    store.getState().undo();
    expect(store.getState().document.guideLines).toHaveLength(1);
  });

  it('deletes a guide point and rejects deleting non-existent guide entities', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const gp = { id: createId(), layerId: document.layers[0].id, x: 1, y: 2, locked: false };
    store.getState().addGuidePoint(gp);
    expect(store.getState().document.guidePoints).toHaveLength(1);

    store.getState().deleteGuidePoint(gp.id);
    expect(store.getState().document.guidePoints).toHaveLength(0);

    expect(() => store.getState().deleteGuidePoint('no-such-id')).toThrow('Guide point not found');
    expect(() => store.getState().deleteGuideLine('no-such-id')).toThrow('Guide line not found');
  });

  it('updates a guide point', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const gp = { id: createId(), layerId: document.layers[0].id, x: 1, y: 2, locked: false };
    store.getState().addGuidePoint(gp);

    store.getState().updateGuidePoint(gp.id, { locked: true });
    expect(store.getState().document.guidePoints[0].locked).toBe(true);

    store.getState().updateGuidePoint(gp.id, { x: 5, y: 6 });
    expect(store.getState().document.guidePoints[0].x).toBe(5);
    expect(store.getState().document.guidePoints[0].y).toBe(6);
  });

  it('throws when updating non-existent guide line or point', () => {
    const store = createDocumentStore(createDefaultProject());
    expect(() => store.getState().updateGuideLine('no-such-id', { locked: true })).toThrow('Guide line not found');
    expect(() => store.getState().updateGuidePoint('no-such-id', { locked: true })).toThrow('Guide point not found');
  });

  it('offsetWall creates a parallel wall via the store and supports undo/redo', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const v0 = { id: createId(), layerId, x: 0, y: 0 };
    const v1 = { id: createId(), layerId, x: 4, y: 0 };
    const wall = { id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
    document.vertices.push(v0, v1);
    document.walls.push(wall);
    const store = createDocumentStore(document);

    expect(store.getState().document.walls).toHaveLength(1);
    store.getState().offsetWall(wall.id, 0.5);

    expect(store.getState().document.walls).toHaveLength(2);
    expect(store.getState().document.vertices).toHaveLength(4);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Offset wall');

    store.getState().undo();
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices).toHaveLength(2);

    store.getState().redo();
    expect(store.getState().document.walls).toHaveLength(2);
    expect(store.getState().document.vertices).toHaveLength(4);
  });

  it('offsetWall rejects locked layer', () => {
    const document = createDefaultProject();
    document.layers[0].locked = true;
    const layerId = document.layers[0].id;
    const v0 = { id: createId(), layerId, x: 0, y: 0 };
    const v1 = { id: createId(), layerId, x: 4, y: 0 };
    const wall = { id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
    document.vertices.push(v0, v1);
    document.walls.push(wall);
    const store = createDocumentStore(document);

    expect(() => store.getState().offsetWall(wall.id, 0.5)).toThrow('Unlock the layer');
  });

  describe('Package 8 — topology operations with undo/redo', () => {
    const wallId1 = createId();
    const wallId2 = createId();

    it.each([
      { desc: 'split wall', action: (store: ReturnType<typeof createDocumentStore>) => store.getState().splitWall(wallId1, { x: 2, y: 0 }), id: wallId1 },
      { desc: 'merge walls', action: (store: ReturnType<typeof createDocumentStore>) => store.getState().mergeWalls(wallId1, wallId2), id1: wallId1, id2: wallId2 },
    ])('$desc and undo/redo preserves wall count', ({ action }) => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      const v2 = { id: createId(), layerId, x: 10, y: 0 };
      document.vertices.push(v0, v1, v2);
      document.walls.push(
        { id: wallId1, layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 },
        { id: wallId2, layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 },
      );
      const store = createDocumentStore(document);
      const beforeCount = store.getState().document.walls.length;

      action(store);
      expect(store.getState().document.walls.length).not.toBe(beforeCount);
      expect(store.getState().undoStack).toHaveLength(1);

      store.getState().undo();
      expect(store.getState().document.walls).toHaveLength(beforeCount);

      store.getState().redo();
      expect(store.getState().document.walls.length).not.toBe(beforeCount);
    });

    it('offset wall with undo/redo preserves typeId and phase', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      const wid = createId();
      document.vertices.push(v0, v1);
      document.walls.push({ id: wid, layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId: document.wallTypes[0].id, phase: 'demolition' as const });
      const store = createDocumentStore(document);

      store.getState().offsetWall(wid, 0.5);
      const newWall = store.getState().document.walls.find((w) => w.id !== wid);
      expect(newWall).toBeDefined();
      expect(newWall!.typeId).toBe(document.wallTypes[0].id);
      expect(newWall!.phase).toBe('demolition');

      store.getState().undo();
      expect(store.getState().document.walls).toHaveLength(1);

      store.getState().redo();
      const restored = store.getState().document.walls.find((w) => w.id !== wid);
      expect(restored).toBeDefined();
      expect(restored!.typeId).toBe(document.wallTypes[0].id);
    });

    it('fillet walls with undo/redo preserves type and sweep', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      const v2 = { id: createId(), layerId, x: 4, y: 4 };
      const wid1 = createId();
      const wid2 = createId();
      document.vertices.push(v0, v1, v2);
      document.walls.push(
        { id: wid1, layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId: document.wallTypes[0].id, phase: 'new' as const },
        { id: wid2, layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId: document.wallTypes[0].id, phase: 'new' as const },
      );
      const store = createDocumentStore(document);

      store.getState().filletWalls(wid1, wid2, 1);
      const arcWall = store.getState().document.walls.find((w) => w.curve);
      expect(arcWall).toBeDefined();
      expect(arcWall!.typeId).toBe(document.wallTypes[0].id);
      expect(arcWall!.phase).toBe('new');
      // Sweep should be the minor arc
      expect(arcWall!.curve!.sweep).toBe(1);

      store.getState().undo();
      expect(store.getState().document.walls).toHaveLength(2);
      expect(store.getState().document.walls.some((w) => w.curve)).toBe(false);

      store.getState().redo();
      const restoredArc = store.getState().document.walls.find((w) => w.curve);
      expect(restoredArc).toBeDefined();
      expect(restoredArc!.curve!.sweep).toBe(1);
    });

    it('chamfer walls with undo/redo preserves type and phase', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      const v2 = { id: createId(), layerId, x: 4, y: 4 };
      const wid1 = createId();
      const wid2 = createId();
      document.vertices.push(v0, v1, v2);
      document.walls.push(
        { id: wid1, layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId: document.wallTypes[0].id, phase: 'existing' as const },
        { id: wid2, layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId: document.wallTypes[0].id, phase: 'existing' as const },
      );
      const store = createDocumentStore(document);

      store.getState().chamferWalls(wid1, wid2, 1, 1);
      const newWalls = store.getState().document.walls;
      for (const w of newWalls) {
        expect(w.typeId).toBe(document.wallTypes[0].id);
        expect(w.phase).toBe('existing');
      }

      store.getState().undo();
      expect(store.getState().document.walls).toHaveLength(2);
    });

    it('merge walls rejects incompatible phase via store', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      const v2 = { id: createId(), layerId, x: 10, y: 0 };
      const wid1 = createId();
      const wid2 = createId();
      document.vertices.push(v0, v1, v2);
      document.walls.push(
        { id: wid1, layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 },
        { id: wid2, layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, phase: 'demolition' },
      );
      const store = createDocumentStore(document);
      expect(() => store.getState().mergeWalls(wid1, wid2)).toThrow('different phases');
      expect(store.getState().undoStack).toHaveLength(0);
    });
  });

  it('undo/redo stack content is independently recorded via named history steps', () => {
    const store = createDocumentStore(createDefaultProject());
    const layerId = store.getState().document.layers[0].id;

    const vId1 = createId();
    const vId2 = createId();
    store.getState().addWall(
      { id: createId(), layerId, startVertexId: vId1, endVertexId: vId2, thickness: 0.2, height: 2.7 },
      [{ id: vId1, layerId, x: 0, y: 0 }, { id: vId2, layerId, x: 4, y: 0 }],
    );
    store.getState().execute('Custom step', (draft) => { draft.metadata.name = 'Renamed'; });

    expect(store.getState().undoStack).toHaveLength(2);
    expect(store.getState().undoStack[0].name).toBe('Add wall');
    expect(store.getState().undoStack[1].name).toBe('Custom step');

    store.getState().undo();
    expect(store.getState().document.metadata.name).toBe('Untitled plan');

    store.getState().undo();
    expect(store.getState().document.walls).toHaveLength(0);
  });

  describe('P2.4 updateSettings — displayPrecision, plotPreview, grid rotation/origin', () => {
    it('updates displayPrecision with partial object preserving other fields', () => {
      const store = createDocumentStore(createDefaultProject());
      expect(store.getState().document.settings.displayPrecision).toEqual({ metricDecimals: 2, imperialDenominator: 16 });
      store.getState().updateSettings({ displayPrecision: { metricDecimals: 3 } });
      expect(store.getState().document.settings.displayPrecision).toEqual({ metricDecimals: 3, imperialDenominator: 16 });
      store.getState().updateSettings({ displayPrecision: { imperialDenominator: 32 } });
      expect(store.getState().document.settings.displayPrecision).toEqual({ metricDecimals: 3, imperialDenominator: 32 });
    });

    it('toggles plotPreview via updateSettings', () => {
      const store = createDocumentStore(createDefaultProject());
      expect(store.getState().document.settings.plotPreview).toBe(false);
      store.getState().updateSettings({ plotPreview: true });
      expect(store.getState().document.settings.plotPreview).toBe(true);
      store.getState().updateSettings({ plotPreview: false });
      expect(store.getState().document.settings.plotPreview).toBe(false);
    });

    it('updates grid rotation, originX, and originY via updateSettings', () => {
      const store = createDocumentStore(createDefaultProject());
      store.getState().updateSettings({ grid: { rotation: 1.5708, originX: 10, originY: -5 } });
      expect(store.getState().document.settings.grid.rotation).toBe(1.5708);
      expect(store.getState().document.settings.grid.originX).toBe(10);
      expect(store.getState().document.settings.grid.originY).toBe(-5);
    });

    it('supports undo/redo for displayPrecision, grid rotation/origin, and plotPreview changes', () => {
      const store = createDocumentStore(createDefaultProject());
      const initial = structuredClone(store.getState().document.settings);

      store.getState().updateSettings({
        displayPrecision: { metricDecimals: 3, imperialDenominator: 32 },
        grid: { rotation: 45, originX: 2, originY: 3 },
        plotPreview: true,
      });

      const middle = store.getState().document.settings;
      expect(middle.displayPrecision).toEqual({ metricDecimals: 3, imperialDenominator: 32 });
      expect(middle.grid.rotation).toBe(45);
      expect(middle.grid.originX).toBe(2);
      expect(middle.grid.originY).toBe(3);
      expect(middle.plotPreview).toBe(true);
      expect(store.getState().undoStack).toHaveLength(1);

      store.getState().undo();
      const undone = store.getState().document.settings;
      expect(undone.displayPrecision).toEqual(initial.displayPrecision);
      expect(undone.grid.rotation).toBe(initial.grid.rotation);
      expect(undone.grid.originX).toBe(initial.grid.originX);
      expect(undone.grid.originY).toBe(initial.grid.originY);
      expect(undone.plotPreview).toBe(initial.plotPreview);

      store.getState().redo();
      const redone = store.getState().document.settings;
      expect(redone.displayPrecision).toEqual({ metricDecimals: 3, imperialDenominator: 32 });
      expect(redone.grid.rotation).toBe(45);
      expect(redone.plotPreview).toBe(true);
    });
  });
});
