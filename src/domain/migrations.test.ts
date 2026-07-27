import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { migrateProjectDocument } from './migrations';
import { CURRENT_PROJECT_SCHEMA_VERSION, PROJECT_COLLECTION_LIMITS, validateProjectDocumentV1, projectDocumentV1Schema } from './model';

function legacyProject(): Record<string, unknown> {
  const layerId = createId();
  return {
    schemaVersion: 1,
    id: createId(),
    metadata: { name: 'Legacy', description: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    settings: {
      displayUnit: 'metric',
      grid: { enabled: true, spacing: 0.5, subdivisions: 5 },
      snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: 0.12 },
    },
    layers: [{ id: layerId, name: 'Ground floor', elevation: 0, height: 2.7, visible: true, locked: false }],
    vertices: [], walls: [], openings: [], items: [],
    customFurnitureDefinitions: [], labels: [], dimensions: [],
    backgrounds: [], assets: [],
  };
}

describe('project document migrations', () => {
  it('migrates V1 doors and normalizes parsed values without mutating or changing unrelated values', () => {
    const source = legacyProject();
    const layerId = (source.layers as { id: string }[])[0].id;
    const startVertexId = createId(); const endVertexId = createId(); const wallId = createId();
    (source.metadata as Record<string, unknown>).name = ' Preserve spacing ';
    (source.metadata as Record<string, unknown>).description = 'Preserve this';
    (source.assets as unknown[]).push({ id: createId(), fileName: ' background.png ', mimeType: 'image/png', byteSize: 10, createdAt: (source.metadata as Record<string, unknown>).createdAt });
    (source.vertices as unknown[]).push({ id: startVertexId, layerId, x: 0, y: 0 }, { id: endVertexId, layerId, x: 5, y: 0 });
    (source.walls as unknown[]).push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
    (source.openings as unknown[]).push(
      { id: createId(), layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1 },
      { id: createId(), layerId, wallId, kind: 'window', offset: 3, width: 1, sillHeight: 1, height: 1 },
    );
    validateProjectDocumentV1(source);
    const before = structuredClone(source);

    const migrated = migrateProjectDocument(source);

    expect(source).toEqual(before); // no mutation
    expect(migrated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
    expect(migrated.metadata.name).toBe('Preserve spacing');
    expect(migrated.metadata.description).toBe('Preserve this');
    expect(migrated.assets[0].fileName).toBe('background.png');
    expect((migrated.openings[0] as Record<string, unknown>).id).toBe((before.openings as Record<string, unknown>[])[0].id);
    expect(migrated.openings[0]).toMatchObject({ hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' });
    expect(migrated.openings[1]).toMatchObject({ subtype: 'fixed' });
    expect(migrated.layers[0].levelId).toEqual(migrated.levels[0].id);
    expect(migrated.levels[0].name).toBe('Ground floor');
    expect(migrated.levels[0].datumElevation).toBe(0);
    expect(migrateProjectDocument(migrated)).toEqual(migrated);
  });

  it('returns normalized parsed V2 values without mutation and is value-idempotent', () => {
    const source = createDefaultProject(' Current ');
    source.assets.push({ id: createId(), fileName: ' plan.webp ', mimeType: 'image/webp', byteSize: 0, createdAt: source.metadata.createdAt });
    const before = structuredClone(source);

    const migrated = migrateProjectDocument(source);

    expect(source).toEqual(before);
    expect(migrated.metadata.name).toBe('Current');
    expect(migrated.assets[0].fileName).toBe('plan.webp');
    expect({ ...migrated, metadata: { ...migrated.metadata, name: before.metadata.name }, assets: before.assets }).toEqual(before);
    expect(migrateProjectDocument(migrated)).toEqual(migrated);
  });

  it.each([
    ['missing', undefined],
    ['string', '1'],
    ['fractional', 1.5],
    ['zero', 0],
    ['future', 3],
  ])('rejects a %s schema version', (_label, schemaVersion) => {
    const source = legacyProject();
    if (schemaVersion === undefined) delete source.schemaVersion;
    else source.schemaVersion = schemaVersion;
    expect(() => migrateProjectDocument(source)).toThrow(/schema/i);
  });

  it('rejects malformed recognized versions without repair', () => {
    const legacy = legacyProject(); legacy.unexpected = true;
    expect(() => migrateProjectDocument(legacy)).toThrow();
    const current = createDefaultProject() as unknown as Record<string, unknown>; current.unexpected = true;
    expect(() => migrateProjectDocument(current)).toThrow();
  });

  it('runs collection bounds preflight before parsing V1 elements', () => {
    const source = legacyProject();
    source.vertices = new Proxy(new Array(PROJECT_COLLECTION_LIMITS.vertices + 1), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) throw new Error('element accessed');
        return Reflect.get(target, property, receiver);
      },
    });
    expect(() => migrateProjectDocument(source)).toThrow(/vertices limit/);
  });

  describe('V1 fixture migrates to V2 correctly', () => {
    it('migrates a minimal V1 document with all required collections', () => {
      const raw: Record<string, unknown> = {
        schemaVersion: 1,
        id: createId(),
        metadata: { name: 'Minimal V1', description: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        settings: {
          displayUnit: 'imperial',
          grid: { enabled: true, spacing: 1, subdivisions: 4 },
          snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: 0.12 },
        },
        layers: [{ id: createId(), name: 'Main', elevation: 0, height: 3, visible: true, locked: false }],
        vertices: [], walls: [], openings: [], items: [],
        customFurnitureDefinitions: [], labels: [], dimensions: [],
        backgrounds: [], assets: [],
      };
      const migrated = migrateProjectDocument(raw);
      expect(migrated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
      expect(migrated.metadata.name).toBe('Minimal V1');
      expect(migrated.settings.displayUnit).toBe('imperial');
      expect(migrated.settings.grid.spacing).toBe(1);
      expect(migrated.settings.grid.rotation).toBe(0);
      expect(migrated.layers[0].levelId).toBe(migrated.levels[0].id);
      expect(migrated.levels).toHaveLength(1);
      expect(migrated.openings).toEqual([]);
      expect(migrated.rooms).toEqual([]);
    });

    it('migrates a V1 document with walls, openings, items, and backgrounds', () => {
      const layerId = createId();
      const v1 = {
        schemaVersion: 1,
        id: createId(),
        metadata: { name: 'V1 with content', description: 'Has stuff', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        settings: {
          displayUnit: 'metric',
          grid: { enabled: true, spacing: 0.5, subdivisions: 5 },
          snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: 0.12 },
        },
        layers: [{ id: layerId, name: 'Ground floor', elevation: 0, height: 2.7, visible: true, locked: false }],
        vertices: [
          { id: createId(), layerId, x: 0, y: 0 },
          { id: createId(), layerId, x: 8, y: 0 },
        ],
        walls: [{
          id: createId(), layerId,
          startVertexId: '', endVertexId: '',
          thickness: 0.2, height: 2.7,
        }],
        openings: [{ id: createId(), layerId, wallId: '', kind: 'door', offset: 1, width: 0.9, sillHeight: 0, height: 2.1 }],
        items: [{
          id: createId(), layerId, category: 'chair', catalogItemId: 'chair-1', customItemId: null,
          transform: { x: 1, y: 1, elevation: 0, rotation: 0 }, width: 0.5, depth: 0.5, height: 0.9,
        }],
        customFurnitureDefinitions: [], labels: [], dimensions: [], backgrounds: [], assets: [],
      };
      v1.walls[0].startVertexId = v1.vertices[0].id;
      v1.walls[0].endVertexId = v1.vertices[1].id;
      v1.openings[0].wallId = v1.walls[0].id;

      const doc = projectDocumentV1Schema.parse(v1);
      expect(doc.schemaVersion).toBe(1);

      const migrated = migrateProjectDocument(v1);
      expect(migrated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
      expect(migrated.walls).toHaveLength(1);
      expect(migrated.openings[0]).toMatchObject({ hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' });
      expect(migrated.items[0]).toMatchObject({ locked: false, color: null, materialTag: null });
    });
  });

  describe('orphan levelId normalization (P5.12 fix-forward)', () => {
    it('reassigns orphan layer levelIds to the first existing level', () => {
      const doc = createDefaultProject('Orphan test');
      const realLevelId = doc.levels[0].id;
      const orphanLevelId = createId(); // a level that does not exist in document.levels
      doc.layers.push({
        id: createId(), levelId: orphanLevelId, name: 'Imported page 2',
        elevation: 2.7, height: 2.7, visible: true, locked: false,
      });
      const before = structuredClone(doc);

      const migrated = migrateProjectDocument(doc);

      // The orphan layer's levelId is now the real level's id.
      expect(migrated.layers[1].levelId).toBe(realLevelId);
      // The non-orphan layer is unchanged.
      expect(migrated.layers[0].levelId).toBe(realLevelId);
      // No new levels were created.
      expect(migrated.levels).toHaveLength(1);
      // Idempotent: re-migrating the result is unchanged.
      expect(migrateProjectDocument(migrated)).toEqual(migrated);
      // Source not mutated.
      expect(doc).toEqual(before);
    });

    it('creates a default level when all layer levelIds are orphaned and document.levels is empty', () => {
      const doc = createDefaultProject('All orphan test');
      const orphanLevelId = createId();
      // Replace all layers with orphan-levelId layers and clear levels.
      doc.layers = [{
        id: createId(), levelId: orphanLevelId, name: 'Lonely layer',
        elevation: 0, height: 2.7, visible: true, locked: false,
      }];
      doc.levels = [];

      const migrated = migrateProjectDocument(doc);

      expect(migrated.levels).toHaveLength(1);
      expect(migrated.layers[0].levelId).toBe(migrated.levels[0].id);
      expect(migrated.levels[0].name).toBe('Lonely layer');
      expect(migrated.levels[0].datumElevation).toBe(0);
    });

    it('leaves documents with no orphan levelIds unchanged', () => {
      const doc = createDefaultProject('Healthy doc');
      const before = structuredClone(doc);
      const migrated = migrateProjectDocument(doc);
      expect(migrated).toEqual(before);
    });

    it('is value-idempotent on a migrated orphan document', () => {
      const doc = createDefaultProject('Idempotent orphan');
      doc.layers.push({
        id: createId(), levelId: createId(), name: 'Orphan',
        elevation: 2.7, height: 2.7, visible: true, locked: false,
      });
      const migrated = migrateProjectDocument(doc);
      expect(migrateProjectDocument(migrated)).toEqual(migrated);
    });
  });
});
