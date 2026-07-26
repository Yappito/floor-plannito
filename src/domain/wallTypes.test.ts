import { describe, expect, it } from 'vitest';
import { wallTypeSchema, wallTypeLayerSchema, projectDocumentSchema, PROJECT_COLLECTION_LIMITS } from './model';
import { createDefaultWallTypes, createDefaultProject, createId } from './defaults';

describe('wallTypeLayer schema', () => {
  it('validates a layer with positive thickness', () => {
    const layer = { thickness: 0.013, material: 'Plasterboard', hatchPattern: 'none', hatchScale: 1 };
    expect(wallTypeLayerSchema.safeParse(layer).success).toBe(true);
  });

  it('rejects a layer with negative thickness', () => {
    const layer = { thickness: -1, material: null, hatchPattern: 'none', hatchScale: 1 };
    const result = wallTypeLayerSchema.safeParse(layer);
    expect(result.success).toBe(false);
  });

  it('rejects a layer with zero thickness', () => {
    const layer = { thickness: 0, material: null, hatchPattern: 'none', hatchScale: 1 };
    const result = wallTypeLayerSchema.safeParse(layer);
    expect(result.success).toBe(false);
  });

  it('rejects a layer with material exceeding 60 characters', () => {
    const layer = { thickness: 0.1, material: 'A'.repeat(61), hatchPattern: 'none', hatchScale: 1 };
    const result = wallTypeLayerSchema.safeParse(layer);
    expect(result.success).toBe(false);
  });

  it('applies default hatchPattern and hatchScale', () => {
    const layer = { thickness: 0.1, material: null };
    const result = wallTypeLayerSchema.safeParse(layer);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hatchPattern).toBe('none');
      expect(result.data.hatchScale).toBe(1);
    }
  });

  it('rejects an invalid hatchPattern enum value', () => {
    const layer = { thickness: 0.1, material: null, hatchPattern: 'stripes' };
    const result = wallTypeLayerSchema.safeParse(layer);
    expect(result.success).toBe(false);
  });
});

describe('wallType schema', () => {
  it('validates a wall type with layers', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Test wall type',
      layers: [
        { thickness: 0.013, material: 'Plasterboard', hatchPattern: 'none', hatchScale: 1 },
        { thickness: 0.09, material: 'Timber stud', hatchPattern: 'diagonal', hatchScale: 1 },
      ],
      priority: 0,
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe('Test wall type');
      expect(result.data.layers).toHaveLength(2);
      expect(result.data.priority).toBe(0);
    }
  });

  it('accepts a wall type with default priority', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Default priority wall',
      layers: [{ thickness: 0.1, material: null, hatchPattern: 'none', hatchScale: 1 }],
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.priority).toBe(0);
    }
  });

  it('rejects a wall type with more than 10 layers', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Too many layers',
      layers: Array.from({ length: 11 }, () => ({ thickness: 0.01, material: null, hatchPattern: 'none', hatchScale: 1 })),
      priority: 0,
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(false);
  });

  it('rejects a wall type with empty layers array', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'No layers',
      layers: [],
      priority: 0,
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(false);
  });

  it('rejects a wall type with blank name', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: '   ',
      layers: [{ thickness: 0.01, material: null, hatchPattern: 'none', hatchScale: 1 }],
      priority: 0,
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(false);
  });

  it('rejects a wall type with name exceeding 80 characters', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'A'.repeat(81),
      layers: [{ thickness: 0.01, material: null, hatchPattern: 'none', hatchScale: 1 }],
      priority: 0,
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(false);
  });

  it('rejects a wall type with extra unknown field', () => {
    const wt = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Strict',
      layers: [{ thickness: 0.01, material: null, hatchPattern: 'none', hatchScale: 1 }],
      priority: 0,
      extraField: 'nope',
    };
    const result = wallTypeSchema.safeParse(wt);
    expect(result.success).toBe(false);
  });
});

describe('createDefaultWallTypes', () => {
  it('returns two default wall types', () => {
    const types = createDefaultWallTypes();
    expect(types).toHaveLength(2);
  });

  it('returns a standard stud wall and a solid brick wall', () => {
    const types = createDefaultWallTypes();
    expect(types[0].name).toBe('Standard stud wall');
    expect(types[1].name).toBe('Solid brick wall');
  });

  it('creates types with unique IDs', () => {
    const types = createDefaultWallTypes();
    expect(types[0].id).toBeTruthy();
    expect(types[1].id).toBeTruthy();
    expect(types[0].id).not.toBe(types[1].id);
  });

  it('creates a stud wall with 3 layers', () => {
    const types = createDefaultWallTypes();
    expect(types[0].layers).toHaveLength(3);
    expect(types[0].layers.map((l) => l.material)).toEqual(['Plasterboard', 'Timber stud', 'Plasterboard']);
  });

  it('creates a brick wall with 1 layer and higher priority', () => {
    const types = createDefaultWallTypes();
    expect(types[1].layers).toHaveLength(1);
    expect(types[1].layers[0].material).toBe('Brick');
    expect(types[1].priority).toBe(1);
  });
});

describe('wall type collection limit', () => {
  it('enforces the wallTypes collection limit on the document schema', () => {
    const document = createDefaultProject();
    document.wallTypes = Array.from({ length: PROJECT_COLLECTION_LIMITS.wallTypes + 1 }, (_, i) => ({
      id: createId(),
      name: `Wall type ${i}`,
      layers: [{ thickness: 0.1, material: null, hatchPattern: 'none', hatchScale: 1 }],
      priority: 0,
    }));
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
  });

  it('includes wallTypes in the total entity limit', () => {
    const document = createDefaultProject();
    document.vertices = Array.from({ length: PROJECT_COLLECTION_LIMITS.vertices }, () => ({ id: createId(), layerId: document.layers[0].id, x: 0, y: 0 }));
    document.walls = Array.from({ length: PROJECT_COLLECTION_LIMITS.walls }, () => ({ id: createId(), layerId: document.layers[0].id, startVertexId: document.vertices[0].id, endVertexId: document.vertices[1].id, thickness: 0.2, height: 2.7 }));
    document.openings = Array.from({ length: PROJECT_COLLECTION_LIMITS.openings }, () => ({ id: createId(), layerId: document.layers[0].id, wallId: document.walls[0].id, kind: 'door', offset: 0, width: 0.5, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const }));
    document.items = Array.from({ length: PROJECT_COLLECTION_LIMITS.items }, () => ({ id: createId(), layerId: document.layers[0].id, category: 'chair', catalogItemId: 'chair-1', customItemId: null, transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.6, height: 0.9, locked: false, color: null, materialTag: null }));
    document.customFurnitureDefinitions = Array.from({ length: PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions }, () => ({ id: createId(), name: 'test', category: 'chair', width: 0.6, depth: 0.6, height: 0.9, color: null }));
    document.labels = Array.from({ length: PROJECT_COLLECTION_LIMITS.labels }, () => ({ id: createId(), layerId: document.layers[0].id, text: 'test', position: { x: 0, y: 0 }, rotation: 0, fontSize: 0.2 }));
    document.dimensions = Array.from({ length: PROJECT_COLLECTION_LIMITS.dimensions }, () => ({ id: createId(), layerId: document.layers[0].id, start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, offset: 0.5, labelOverride: null, kind: 'linear', refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null }));
    // Add one wall type, bringing total over the 25,000 limit
    document.wallTypes.push({ id: createId(), name: 'Extra', layers: [{ thickness: 0.1, material: null, hatchPattern: 'none', hatchScale: 1 }], priority: 0 });
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
  });
});
