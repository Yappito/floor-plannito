import { describe, expect, it } from 'vitest';
import { ORIGINAL_CATALOG } from './catalog';
import { createDefaultProject, createId } from './defaults';
import type { Room } from './model';
import { autoFurnishRoom, applyAutoFurnish } from './autoFurnish';

describe('autoFurnishRoom', () => {
  it('suggests sofa, coffee table, TV stand for a living room', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Living Room', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    const ids = suggestions.map((s) => s.catalogItemId);
    expect(ids).toContain('sofa-3-seat');
    expect(ids).toContain('table-coffee');
    expect(ids).toContain('cabinet-tv');
  });

  it('suggests bed and storage for a bedroom', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Master Bedroom', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    const ids = suggestions.map((s) => s.catalogItemId);
    expect(ids).toContain('bed-double');
    expect(ids).toContain('chest-drawers');
  });

  it('suggests kitchen items for a kitchen', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Kitchen', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    const ids = suggestions.map((s) => s.catalogItemId);
    expect(ids).toContain('counter-base');
    expect(ids).toContain('appliance-fridge');
    expect(ids).toContain('kitchen-cooker');
  });

  it('suggests desk and chair for an office', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Office', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    const ids = suggestions.map((s) => s.catalogItemId);
    expect(ids).toContain('desk-writing');
    expect(ids).toContain('chair-office');
  });

  it('suggests bathroom items for a bathroom', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Bathroom', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    const ids = suggestions.map((s) => s.catalogItemId);
    expect(ids).toContain('bath-toilet');
    expect(ids).toContain('bath-basin');
    expect(ids).toContain('bath-shower');
  });

  it('returns default suggestions for unknown room types', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Closet', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    expect(suggestions.length).toBeGreaterThanOrEqual(1);
  });

  it('matches room names case-insensitively', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'LIVING ROOM', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    expect(suggestions.map((s) => s.catalogItemId)).toContain('sofa-3-seat');
  });

  it('matches "Great Room" as living', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Great Room', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    expect(suggestions.map((s) => s.catalogItemId)).toContain('sofa-3-seat');
  });

  it('matches "Den" as office', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'Den', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    expect(suggestions.map((s) => s.catalogItemId)).toContain('desk-writing');
  });

  it('matches "WC" as bathroom', () => {
    const room: Pick<Room, 'name' | 'wallIds'> = { name: 'WC', wallIds: [] };
    const suggestions = autoFurnishRoom(room, ORIGINAL_CATALOG);
    expect(suggestions.map((s) => s.catalogItemId)).toContain('bath-toilet');
  });
});

describe('applyAutoFurnish', () => {
  it('produces items for rooms with valid geometry and no existing furniture', () => {
    const doc = createDefaultProject('Test');
    // Add a room with geometry
    const layer = doc.layers[0];
    const v1 = { id: createId(), layerId: layer.id, x: 0, y: 0 };
    const v2 = { id: createId(), layerId: layer.id, x: 4, y: 0 };
    const v3 = { id: createId(), layerId: layer.id, x: 4, y: 3 };
    const v4 = { id: createId(), layerId: layer.id, x: 0, y: 3 };
    doc.vertices.push(v1, v2, v3, v4);
    const w1 = { id: createId(), layerId: layer.id, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 };
    const w2 = { id: createId(), layerId: layer.id, startVertexId: v2.id, endVertexId: v3.id, thickness: 0.2, height: 2.7 };
    const w3 = { id: createId(), layerId: layer.id, startVertexId: v3.id, endVertexId: v4.id, thickness: 0.2, height: 2.7 };
    const w4 = { id: createId(), layerId: layer.id, startVertexId: v4.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
    doc.walls.push(w1, w2, w3, w4);
    doc.rooms.push({
      id: createId(),
      layerId: layer.id,
      name: 'Living Room',
      fill: null,
      materialTag: null,
      labelPosition: { x: 2, y: 1.5 },
      wallIds: [w1.id, w2.id, w3.id, w4.id],
      ceilingHeight: null,
      hatchPattern: 'none',
      hatchScale: 1,
      hatchColor: null,
    });

    const result = applyAutoFurnish(doc, ORIGINAL_CATALOG);
    expect(result.items.length).toBeGreaterThanOrEqual(3); // sofa, coffee table, TV stand

    // All items should have the room's layerId
    for (const item of result.items) {
      expect(item.layerId).toBe(layer.id);
    }

    // Items should reference valid catalog items
    for (const item of result.items) {
      expect(item.catalogItemId).not.toBeNull();
      const catalogItem = ORIGINAL_CATALOG.find((c) => c.id === item.catalogItemId);
      expect(catalogItem).toBeDefined();
      expect(item.width).toBe(catalogItem!.width);
      expect(item.depth).toBe(catalogItem!.depth);
      expect(item.height).toBe(catalogItem!.height);
    }
  });

  it('skips rooms that already have furniture', () => {
    const doc = createDefaultProject('Test');
    const layer = doc.layers[0];
    const v1 = { id: createId(), layerId: layer.id, x: 0, y: 0 };
    const v2 = { id: createId(), layerId: layer.id, x: 4, y: 0 };
    const v3 = { id: createId(), layerId: layer.id, x: 4, y: 3 };
    const v4 = { id: createId(), layerId: layer.id, x: 0, y: 3 };
    doc.vertices.push(v1, v2, v3, v4);
    const w1 = { id: createId(), layerId: layer.id, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 };
    const w2 = { id: createId(), layerId: layer.id, startVertexId: v2.id, endVertexId: v3.id, thickness: 0.2, height: 2.7 };
    const w3 = { id: createId(), layerId: layer.id, startVertexId: v3.id, endVertexId: v4.id, thickness: 0.2, height: 2.7 };
    const w4 = { id: createId(), layerId: layer.id, startVertexId: v4.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
    doc.walls.push(w1, w2, w3, w4);
    doc.rooms.push({
      id: createId(),
      layerId: layer.id,
      name: 'Living Room',
      fill: null,
      materialTag: null,
      labelPosition: { x: 2, y: 1.5 },
      wallIds: [w1.id, w2.id, w3.id, w4.id],
      ceilingHeight: null,
      hatchPattern: 'none',
      hatchScale: 1,
      hatchColor: null,
    });
    // Add an existing item near the room centroid
    doc.items.push({
      id: createId(),
      layerId: layer.id,
      category: 'sofa',
      catalogItemId: 'sofa-3-seat',
      customItemId: null,
      transform: { x: 2, y: 1.5, elevation: 0, rotation: 0 },
      width: 2.1,
      depth: 0.9,
      height: 0.82,
      locked: false,
      color: null,
      materialTag: null,
    });

    const result = applyAutoFurnish(doc, ORIGINAL_CATALOG);
    expect(result.items).toHaveLength(0); // Room already has furniture
  });

  it('returns no items for a room with no catalog match', () => {
    const doc = createDefaultProject('Test');
    const layer = doc.layers[0];
    const v1 = { id: createId(), layerId: layer.id, x: 0, y: 0 };
    const v2 = { id: createId(), layerId: layer.id, x: 4, y: 0 };
    const v3 = { id: createId(), layerId: layer.id, x: 4, y: 3 };
    const v4 = { id: createId(), layerId: layer.id, x: 0, y: 3 };
    doc.vertices.push(v1, v2, v3, v4);
    const w1 = { id: createId(), layerId: layer.id, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 };
    const w2 = { id: createId(), layerId: layer.id, startVertexId: v2.id, endVertexId: v3.id, thickness: 0.2, height: 2.7 };
    const w3 = { id: createId(), layerId: layer.id, startVertexId: v3.id, endVertexId: v4.id, thickness: 0.2, height: 2.7 };
    const w4 = { id: createId(), layerId: layer.id, startVertexId: v4.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 };
    doc.walls.push(w1, w2, w3, w4);
    doc.rooms.push({
      id: createId(),
      layerId: layer.id,
      name: 'Living Room',
      fill: null,
      materialTag: null,
      labelPosition: { x: 2, y: 1.5 },
      wallIds: [w1.id, w2.id, w3.id, w4.id],
      ceilingHeight: null,
      hatchPattern: 'none',
      hatchScale: 1,
      hatchColor: null,
    });

    const result = applyAutoFurnish(doc, []);
    expect(result.items).toHaveLength(0);
  });
});
