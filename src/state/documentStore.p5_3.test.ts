import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Roof, SitePad, Slab, Zone } from '../domain/model';
import { createDocumentStore } from './documentStore';

function slabFixture(): { document: ReturnType<typeof createDefaultProject>; slab: Slab } {
  const document = createDefaultProject();
  const slab: Slab = {
    id: createId(), layerId: document.layers[0].id,
    vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    openings: [], thickness: 0.2, elevation: 0,
  };
  document.slabs.push(slab);
  return { document, slab };
}

describe('P5.3 document store region APIs', () => {
  it('adds and deletes a validated shaft opening as single named history entries', () => {
    const { document, slab } = slabFixture();
    const store = createDocumentStore(document);
    const opening = [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }];

    store.getState().addSlabOpening(slab.id, opening);
    expect(store.getState().document.slabs[0].openings).toEqual([opening]);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Add slab opening');
    store.getState().undo();
    expect(store.getState().document.slabs[0].openings).toEqual([]);
    store.getState().redo();

    store.getState().deleteSlabOpening(slab.id, 0);
    expect(store.getState().document.slabs[0].openings).toEqual([]);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Delete slab opening');
  });

  it('rejects touching, overlapping, outside, self-crossing, and locked-layer openings atomically', () => {
    const { document, slab } = slabFixture();
    slab.openings.push([{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]);
    const store = createDocumentStore(document);

    expect(() => store.getState().addSlabOpening(slab.id, [{ x: 4, y: 2 }, { x: 5, y: 2 }, { x: 5, y: 3 }])).toThrow('overlap or touch');
    expect(() => store.getState().addSlabOpening(slab.id, [{ x: 9, y: 9 }, { x: 11, y: 9 }, { x: 9, y: 10 }])).toThrow('strictly inside');
    expect(() => store.getState().addSlabOpening(slab.id, [{ x: 6, y: 6 }, { x: 8, y: 8 }, { x: 6, y: 8 }, { x: 8, y: 6 }])).toThrow(/polygon ring/i);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().document.slabs[0].openings).toHaveLength(1);

    document.layers[0].locked = true;
    const lockedStore = createDocumentStore(document);
    expect(() => lockedStore.getState().addSlabOpening(slab.id, [{ x: 6, y: 6 }, { x: 8, y: 6 }, { x: 8, y: 8 }])).toThrow('Unlock the layer');
    expect(() => lockedStore.getState().deleteSlabOpening(slab.id, 0)).toThrow('Unlock the layer');
  });

  it('mutates zones, clears room references, and protects placed zones on locked layers', () => {
    const document = createDefaultProject();
    const zone: Zone = {
      id: createId(), name: 'North zone', color: '#335577',
      geometry: { layerId: document.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] },
    };
    document.rooms.push({
      id: createId(), layerId: document.layers[0].id, name: 'Room', fill: null, materialTag: null,
      wallIds: [], labelPosition: null, zoneId: zone.id, hatchPattern: 'none', hatchScale: 1, hatchColor: null,
    });
    const store = createDocumentStore(document);

    store.getState().addZone(zone);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Add zone');
    store.getState().updateZone(zone.id, { name: 'Updated zone' });
    expect(store.getState().document.zones[0].name).toBe('Updated zone');
    expect(store.getState().undoStack.at(-1)?.name).toBe('Update zone');
    store.getState().deleteZone(zone.id);
    expect(store.getState().document.rooms[0].zoneId).toBeNull();
    expect(store.getState().undoStack.at(-1)?.name).toBe('Delete zone');

    const lockedDocument = createDefaultProject();
    lockedDocument.layers[0].locked = true;
    const lockedStore = createDocumentStore(lockedDocument);
    expect(() => lockedStore.getState().addZone({ ...zone, id: createId(), geometry: { ...zone.geometry!, layerId: lockedDocument.layers[0].id } })).toThrow('Unlock the layer');
  });

  it('removes zones on layer deletion and clears references from retained rooms', () => {
    const document = createDefaultProject();
    const deletedLayerId = createId();
    document.layers.push({ ...document.layers[0], id: deletedLayerId, name: 'Delete me' });
    const zoneId = createId();
    document.zones.push({
      id: zoneId, name: 'Deleted zone', color: '#335577',
      geometry: { layerId: deletedLayerId, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] },
    });
    document.rooms.push({
      id: createId(), layerId: document.layers[0].id, name: 'Retained room', fill: null, materialTag: null,
      wallIds: [], labelPosition: null, zoneId, hatchPattern: 'none', hatchScale: 1, hatchColor: null,
    });
    const store = createDocumentStore(document);

    store.getState().deleteLayer(deletedLayerId);

    expect(store.getState().document.zones).toEqual([]);
    expect(store.getState().document.rooms[0].zoneId).toBeNull();
  });

  it('adds, updates, and deletes project-global site pads through validated settings', () => {
    const store = createDocumentStore(createDefaultProject());
    const pad: SitePad = { id: createId(), name: 'Terrace', elevation: 0.15, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] };

    store.getState().addSitePad(pad);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Add site pad');
    store.getState().updateSitePad(pad.id, { elevation: 0.3 });
    expect(store.getState().document.settings.site.flatPads[0].elevation).toBe(0.3);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Update site pad');
    const historyLength = store.getState().undoStack.length;
    expect(() => store.getState().updateSitePad(pad.id, { vertices: [{ x: 0, y: 0 }] })).toThrow();
    expect(store.getState().undoStack).toHaveLength(historyLength);
    store.getState().deleteSitePad(pad.id);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Delete site pad');
    expect(store.getState().document.settings.site.flatPads).toEqual([]);
  });

  it('keeps zone and site-pad add/update validation failures atomic', () => {
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    const before = store.getState();
    const invalidZone = { id: createId(), name: 'Invalid', color: 'blue', geometry: null } as unknown as Zone;
    const invalidPad = { id: createId(), name: 'Invalid', elevation: 0, vertices: [{ x: 0, y: 0 }] } as unknown as SitePad;

    expect(() => store.getState().addZone(invalidZone)).toThrow();
    expect(() => store.getState().addSitePad(invalidPad)).toThrow();
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);

    const zone: Zone = { id: createId(), name: 'Zone', color: '#335577', geometry: null };
    const pad: SitePad = { id: createId(), name: 'Pad', elevation: 0, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] };
    store.getState().addZone(zone);
    store.getState().addSitePad(pad);
    const afterAdds = store.getState();
    expect(() => store.getState().updateZone(zone.id, { geometry: { layerId: createId(), vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] } })).toThrow('Missing layer reference');
    expect(() => store.getState().updateSitePad(pad.id, { name: '' })).toThrow();
    expect(store.getState().document).toBe(afterAdds.document);
    expect(store.getState().undoStack).toBe(afterAdds.undoStack);
  });

  it('deep-copies slab openings and placed zones when copying entities to a level', () => {
    const { document, slab } = slabFixture();
    slab.openings.push([{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }]);
    const zone: Zone = {
      id: createId(), name: 'Zone', color: '#335577',
      geometry: { layerId: slab.layerId, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] },
    };
    document.zones.push(zone);
    const targetLevelId = createId();
    document.levels.push({ ...document.levels[0], id: targetLevelId, name: 'Level 2', datumElevation: 3 });
    const store = createDocumentStore(document);

    const newLayerId = store.getState().copyEntitiesToLevel(slab.layerId, targetLevelId);
    const copiedSlab = store.getState().document.slabs.find((entry) => entry.layerId === newLayerId)!;
    const copiedZone = store.getState().document.zones.find((entry) => entry.geometry?.layerId === newLayerId)!;
    expect(copiedSlab.id).not.toBe(slab.id);
    expect(copiedSlab.openings).toEqual(slab.openings);
    expect(copiedSlab.openings).not.toBe(store.getState().document.slabs[0].openings);
    expect(copiedSlab.openings[0]).not.toBe(store.getState().document.slabs[0].openings[0]);
    expect(copiedZone.id).not.toBe(zone.id);
    expect(copiedZone.geometry?.vertices).toEqual(zone.geometry?.vertices);
    expect(copiedZone.geometry?.vertices).not.toBe(store.getState().document.zones[0].geometry?.vertices);
  });

  it('rejects invalid region geometry at every new store boundary without history or partial writes', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const slab: Slab = { id: createId(), layerId, vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], openings: [], thickness: 0.2, elevation: 0 };
    const zone: Zone = { id: createId(), name: 'Zone', color: '#335577', geometry: { layerId, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] } };
    const pad: SitePad = { id: createId(), name: 'Pad', elevation: 0, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] };
    document.slabs.push(slab);
    document.zones.push(zone);
    document.settings.site.flatPads.push(pad);
    const store = createDocumentStore(document);
    const before = store.getState();
    const crossed = [{ x: 0, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }, { x: 3, y: 0 }];

    expect(() => store.getState().addSlab({ ...slab, id: createId(), vertices: crossed })).toThrow(/boundary is invalid/i);
    expect(() => store.getState().updateSlab(slab.id, { vertices: crossed })).toThrow(/boundary is invalid/i);
    expect(() => store.getState().updateSlab(slab.id, { openings: [[{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 4, y: 6 }]] })).toThrow(/strictly inside/i);
    expect(() => store.getState().addZone({ ...zone, id: createId(), geometry: { layerId, vertices: crossed } })).toThrow(/boundary is invalid/i);
    expect(() => store.getState().updateZone(zone.id, { geometry: { layerId, vertices: crossed } })).toThrow(/boundary is invalid/i);
    expect(() => store.getState().addSitePad({ ...pad, id: createId(), vertices: crossed })).toThrow(/boundary is invalid/i);
    expect(() => store.getState().updateSitePad(pad.id, { vertices: crossed })).toThrow(/boundary is invalid/i);
    const roof: Roof = { id: createId(), layerId, roofType: 'flat', vertices: crossed, pitch: 0, overhang: 0.3, fasciaDepth: 0, elevation: 0, thickness: 0.2, ridgeDirection: 0 };
    expect(() => store.getState().addRoof(roof)).toThrow(/boundary is invalid/i);
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);
  });

  it('rejects new site-pad ID collisions and ambiguous imported duplicate pad IDs', () => {
    const collisionDocument = createDefaultProject();
    const store = createDocumentStore(collisionDocument);
    const validVertices = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }];
    expect(() => store.getState().addSitePad({ id: collisionDocument.layers[0].id, name: 'Collision', elevation: 0, vertices: validVertices })).toThrow(/ID already exists/i);
    expect(store.getState().undoStack).toEqual([]);

    const ambiguousDocument = createDefaultProject();
    const duplicateId = createId();
    ambiguousDocument.settings.site.flatPads.push(
      { id: duplicateId, name: 'One', elevation: 0, vertices: validVertices },
      { id: duplicateId, name: 'Two', elevation: 1, vertices: validVertices.map((point) => ({ x: point.x + 5, y: point.y })) },
    );
    const ambiguousStore = createDocumentStore(ambiguousDocument);
    expect(() => ambiguousStore.getState().updateSitePad(duplicateId, { name: 'Changed' })).toThrow(/ambiguous/i);
    expect(() => ambiguousStore.getState().deleteSitePad(duplicateId)).toThrow(/ambiguous/i);
    expect(ambiguousStore.getState().document.settings.site.flatPads.map((pad) => pad.name)).toEqual(['One', 'Two']);
    expect(ambiguousStore.getState().undoStack).toEqual([]);
  });

  it('allows scalar-only updates on legacy malformed slabs without geometry validation', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    // Collinear vertices — schema-valid only because openings is empty
    doc.slabs.push({ id: createId(), layerId, vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], openings: [], thickness: 0.2, elevation: 0 });
    const store = createDocumentStore(doc);
    const slabId = store.getState().document.slabs[0].id;
    store.getState().updateSlab(slabId, { thickness: 0.3 });
    expect(store.getState().document.slabs[0].thickness).toBe(0.3);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Update slab');
  });

  it('allows scalar-only updates on legacy malformed site pads without geometry validation', () => {
    const doc = createDefaultProject();
    // Collinear vertices — schema-valid legacy pad
    doc.settings.site.flatPads.push({ id: createId(), name: 'Bad Pad', elevation: 0, vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] });
    const store = createDocumentStore(doc);
    const padId = store.getState().document.settings.site.flatPads[0].id;
    store.getState().updateSitePad(padId, { elevation: 0.5 });
    expect(store.getState().document.settings.site.flatPads[0].elevation).toBe(0.5);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0].name).toBe('Update site pad');
  });

  it('rejects updateRoof with self-crossing vertices atomically and accepts valid vertex updates', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.roofs.push({ id: createId(), layerId, roofType: 'flat', vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], pitch: 0, overhang: 0.3, fasciaDepth: 0.15, elevation: 0, thickness: 0.2, ridgeDirection: 0 });
    const store = createDocumentStore(doc);
    const roofId = store.getState().document.roofs[0].id;
    const before = store.getState();
    // Self-crossing (bowtie) vertices
    const bowtie = [{ x: 0, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }, { x: 3, y: 0 }];
    expect(() => store.getState().updateRoof(roofId, { vertices: bowtie })).toThrow(/boundary is invalid/i);
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().undoStack).toBe(before.undoStack);
    // Valid vertex update succeeds
    const validSquare = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }];
    store.getState().updateRoof(roofId, { vertices: validSquare });
    expect(store.getState().document.roofs[0].vertices).toEqual(validSquare);
    expect(store.getState().undoStack.at(-1)!.name).toBe('Update roof');
  });
});
