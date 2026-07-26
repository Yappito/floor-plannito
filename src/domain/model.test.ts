import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { ORIGINAL_CATALOG } from './catalog';
import { PROJECT_TEMPLATES, createDemoApartmentDocument } from './templates';
import { CURRENT_PROJECT_SCHEMA_VERSION, PROJECT_COLLECTION_LIMITS, assertProjectCollectionLimits, projectDocumentSchema, validateProjectDocument, validateProjectDocumentV1 } from './model';

describe('project V2 model', () => {
  it('creates a valid, JSON-only project with level-aware defaults', () => {
    const document = createDefaultProject('Studio', 'imperial');
    expect(validateProjectDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
    expect(document.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
    expect(document.layers[0]).toMatchObject({ elevation: 0, height: 2.7 });
    expect(document.layers[0].levelId).not.toBe(document.layers[0].id);
    expect(document.settings.displayUnit).toBe('imperial');
  });

  it('rejects missing and cross-layer references', () => {
    const document = createDefaultProject();
    document.vertices.push({ id: createId(), layerId: createId(), x: 0, y: 0 });
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.message.includes('Missing layer reference'))).toBe(true);
  });

  it('requires every collection at the validation boundary', () => {
    const document = createDefaultProject() as Record<string, unknown>;
    delete document.customFurnitureDefinitions;
    expect(() => validateProjectDocument(document)).toThrow(/collections/);
  });

  function v1Fixture(): Record<string, unknown> {
    const layerId = createId();
    return {
      schemaVersion: 1,
      id: createId(),
      metadata: { name: 'V1 test', description: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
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

  it('keeps V1 and V2 opening shapes independently strict', () => {
    const document = createDefaultProject(); const layerId = document.layers[0].id;
    const startVertexId = createId(); const endVertexId = createId(); const wallId = createId();
    document.vertices.push({ id: startVertexId, layerId, x: 0, y: 0 }, { id: endVertexId, layerId, x: 4, y: 0 });
    document.walls.push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
    const door = { id: createId(), layerId, wallId, kind: 'door' as const, offset: 1, width: .9, sillHeight: 0, height: 2.1, hingeSide: 'start' as const, swingSide: 'positive' as const, subtype: 'hinged' as const };
    document.openings.push(door);
    expect(validateProjectDocument(document)).toEqual(document);

    const legacy = v1Fixture();
    const legacyLayerId = (legacy.layers as { id: string }[])[0].id;
    (legacy.vertices as unknown[]).push({ id: startVertexId, layerId: legacyLayerId, x: 0, y: 0 }, { id: endVertexId, layerId: legacyLayerId, x: 4, y: 0 });
    (legacy.walls as unknown[]).push({ id: wallId, layerId: legacyLayerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
    (legacy.openings as unknown[]).push({ id: createId(), layerId: legacyLayerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1 });
    expect(validateProjectDocumentV1(legacy)).toEqual(legacy);
    (legacy.openings as Record<string, unknown>[])[0].hingeSide = 'start';
    expect(() => validateProjectDocumentV1(legacy)).toThrow();

    const missingDoorOrientation = structuredClone(document) as unknown as Record<string, unknown>;
    delete (missingDoorOrientation.openings as Record<string, unknown>[])[0].hingeSide;
    expect(() => validateProjectDocument(missingDoorOrientation)).toThrow();

    const windowWithOrientation = structuredClone(document) as unknown as Record<string, unknown>;
    Object.assign((windowWithOrientation.openings as Record<string, unknown>[])[0], { kind: 'window', sillHeight: 1 });
    expect(() => validateProjectDocument(windowWithOrientation)).toThrow();

    const unknownProjectKey = structuredClone(document) as unknown as Record<string, unknown>;
    unknownProjectKey.unexpected = true;
    expect(() => validateProjectDocument(unknownProjectKey)).toThrow();
  });

  it('rejects IDs duplicated across entity collections and layers', () => {
    const document = createDefaultProject();
    document.labels.push({ id: document.layers[0].id, layerId: document.layers[0].id, text: 'collision', position: { x: 0, y: 0 }, rotation: 0, fontSize: .2 });
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.message.includes('Duplicate global ID'))).toBe(true);
  });

  it('rejects custom items whose definition does not exist', () => {
    const document = createDefaultProject();
    document.items.push({
      id: createId(), layerId: document.layers[0].id, category: 'custom', catalogItemId: null, customItemId: createId(),
      transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 1, depth: 1, height: 1,
      locked: false, color: null, materialTag: null,
    });
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.message.includes('missing custom furniture definition'))).toBe(true);
  });

  it('rejects excessive entity collections and unsupported asset MIME values', () => {
    const document = createDefaultProject(); const assetId = createId();
    document.assets.push({ id: assetId, fileName: 'plan.png', mimeType: 'image/png', byteSize: 33, createdAt: new Date().toISOString() });
    document.backgrounds = Array.from({ length: PROJECT_COLLECTION_LIMITS.backgrounds + 1 }, () => ({
      id: createId(), layerId: document.layers[0].id, assetId, kind: 'image' as const, pageNumber: null, pixelWidth: 10, pixelHeight: 10,
      opacity: .5, transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, metresPerPixel: .01,
    }));
    expect(projectDocumentSchema.safeParse(document).success).toBe(false);
    document.backgrounds = [];
    (document.assets[0] as { mimeType: string }).mimeType = 'text/html';
    expect(projectDocumentSchema.safeParse(document).success).toBe(false);
  });

  it('rejects oversized raw arrays without visiting their elements', () => {
    const document = createDefaultProject();
    const oversized = new Proxy(new Array(PROJECT_COLLECTION_LIMITS.vertices + 1), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) throw new Error('element accessed');
        return Reflect.get(target, property, receiver);
      },
    });
    (document as unknown as { vertices: unknown[] }).vertices = oversized;
    expect(() => assertProjectCollectionLimits(document)).toThrow(/vertices limit/);
    expect(() => validateProjectDocument(document)).toThrow(/vertices limit/);
  });

  it('rejects an excessive aggregate count before element parsing', () => {
    const document = createDefaultProject();
    const untouched = new Proxy(new Array(PROJECT_COLLECTION_LIMITS.vertices), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) throw new Error('element accessed');
        return Reflect.get(target, property, receiver);
      },
    });
    (document as unknown as Record<string, unknown>).vertices = untouched;
    document.walls = new Array(PROJECT_COLLECTION_LIMITS.walls);
    document.openings = new Array(PROJECT_COLLECTION_LIMITS.openings);
    document.items = new Array(PROJECT_COLLECTION_LIMITS.items);
    document.customFurnitureDefinitions = new Array(PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions);
    document.labels = new Array(PROJECT_COLLECTION_LIMITS.labels);
    document.dimensions = new Array(PROJECT_COLLECTION_LIMITS.dimensions);
    expect(() => validateProjectDocument(document)).toThrow(/total entity limit/);
  });

  it('validates many wall openings and still detects overlap by wall', () => {
    const document = createDefaultProject(); const layerId = document.layers[0].id;
    for (let index = 0; index < 1_000; index += 1) {
      const startVertexId = createId(); const endVertexId = createId(); const wallId = createId();
      document.vertices.push({ id: startVertexId, layerId, x: 0, y: index }, { id: endVertexId, layerId, x: 10, y: index });
      document.walls.push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
      document.openings.push({ id: createId(), layerId, wallId, kind: 'window', offset: 2, width: 1, sillHeight: 1, height: 1, subtype: 'fixed' as const });
    }
    expect(projectDocumentSchema.safeParse(document).success).toBe(true);
    document.openings.push({ id: createId(), layerId, wallId: document.walls.at(-1)!.id, kind: 'door', offset: 2.5, width: 1, sillHeight: 0, height: 2, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const });
    const result = projectDocumentSchema.safeParse(document);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.message.includes('overlap'))).toBe(true);
  });

  it('validates a guide line in the document', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.guideLines.push({ id: createId(), layerId, x: 10, y: 20, dx: 0.6, dy: 0.8, locked: false });
    expect(validateProjectDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
  });

  it('validates a guide point in the document', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.guidePoints.push({ id: createId(), layerId, x: 15, y: 25, locked: true });
    expect(validateProjectDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
  });

  it('rejects a guide line with missing direction', () => {
    const document = createDefaultProject();
    const doc = { ...document, guideLines: [{ id: createId(), layerId: document.layers[0].id, x: 0, y: 0, locked: false }] };
    expect(() => validateProjectDocument(doc)).toThrow();
  });

  it('rejects a guide point with an extra unknown field', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const gp = { id: createId(), layerId, x: 1, y: 2, locked: false, unknownField: 'test' };
    document.guidePoints.push(gp as never);
    expect(() => validateProjectDocument(document)).toThrow();
  });

  it('enforces guide line and point collection limits', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.guideLines = Array.from({ length: PROJECT_COLLECTION_LIMITS.guideLines + 1 }, () => ({
      id: createId(), layerId, x: 0, y: 0, dx: 1, dy: 0, locked: false,
    }));
    expect(() => validateProjectDocument(document)).toThrow(/guideLines limit/);
  });

  it('enforces guide point collection limits', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.guidePoints = Array.from({ length: PROJECT_COLLECTION_LIMITS.guidePoints + 1 }, () => ({
      id: createId(), layerId, x: 0, y: 0, locked: false,
    }));
    expect(() => validateProjectDocument(document)).toThrow(/guidePoints limit/);
  });

  it('detects duplicate IDs between guide lines and guide points', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const dupId = createId();
    document.guideLines.push({ id: dupId, layerId, x: 0, y: 0, dx: 1, dy: 0, locked: false });
    document.guidePoints.push({ id: dupId, layerId, x: 1, y: 2, locked: false });
    expect(() => validateProjectDocument(document)).toThrow(/Duplicate global ID/);
  });

  it('includes guide lines and points in aggregate entity limit', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.vertices = Array.from({ length: PROJECT_COLLECTION_LIMITS.vertices }, () => ({ id: createId(), layerId, x: 0, y: 0 }));
    document.walls = Array.from({ length: PROJECT_COLLECTION_LIMITS.walls }, () => ({ id: createId(), layerId, startVertexId: document.vertices[0].id, endVertexId: document.vertices[1].id, thickness: 0.2, height: 2.7 }));
    document.openings = Array.from({ length: PROJECT_COLLECTION_LIMITS.openings }, () => ({ id: createId(), layerId, wallId: document.walls[0].id, kind: 'door', offset: 0, width: 0.5, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const }));
    document.items = Array.from({ length: PROJECT_COLLECTION_LIMITS.items }, () => ({ id: createId(), layerId, category: 'chair', catalogItemId: 'chair-1', customItemId: null, transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.6, height: 0.9, locked: false, color: null, materialTag: null }));
    document.customFurnitureDefinitions = Array.from({ length: PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions }, () => ({ id: createId(), name: 'test', category: 'chair', width: 0.6, depth: 0.6, height: 0.9, color: null }));
    document.labels = Array.from({ length: PROJECT_COLLECTION_LIMITS.labels }, () => ({ id: createId(), layerId, text: 'test', position: { x: 0, y: 0 }, rotation: 0, fontSize: 0.2 }));
    document.dimensions = Array.from({ length: PROJECT_COLLECTION_LIMITS.dimensions }, () => ({ id: createId(), layerId, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, offset: 0.5, labelOverride: null, refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null }));
    // Add one guide line and one guide point, bringing total over the 25,000 limit
    document.guideLines.push({ id: createId(), layerId, x: 0, y: 0, dx: 1, dy: 0, locked: false });
    document.guidePoints.push({ id: createId(), layerId, x: 1, y: 1, locked: false });
    expect(() => validateProjectDocument(document)).toThrow(/total entity limit/);
  });

  it('ships the required original catalog categories without treating openings as furniture', () => {
    const categories = new Set(ORIGINAL_CATALOG.map((item) => item.category));
    for (const category of ['desk', 'chair', 'table', 'sofa', 'bed', 'storage', 'shelf', 'kitchen', 'appliance', 'bath', 'plant', 'stairs', 'electronics', 'lighting', 'office', 'kids', 'outdoor']) {
      expect(categories.has(category as never)).toBe(true);
    }
    expect(categories.has('custom')).toBe(false);
  });

  describe('P2.4 precision/rounding — displayPrecision defaults', () => {
    it('has displayPrecision default to metricDecimals 2 and imperialDenominator 16', () => {
      const document = createDefaultProject();
      expect(document.settings.displayPrecision).toEqual({ metricDecimals: 2, imperialDenominator: 16 });
    });

    it('validates displayPrecision overrides', () => {
      const document = createDefaultProject();
      document.settings.displayPrecision = { metricDecimals: 3, imperialDenominator: 32 };
      expect(validateProjectDocument(JSON.parse(JSON.stringify(document))).settings.displayPrecision).toEqual({ metricDecimals: 3, imperialDenominator: 32 });
    });
  });

  describe('P2.4 rotatable grid — grid rotation and origin defaults', () => {
    it('has grid.rotation, grid.originX, and grid.originY default to 0', () => {
      const document = createDefaultProject();
      expect(document.settings.grid.rotation).toBe(0);
      expect(document.settings.grid.originX).toBe(0);
      expect(document.settings.grid.originY).toBe(0);
    });

    it('validates grid rotation, originX, and originY overrides', () => {
      const document = createDefaultProject();
      document.settings.grid.rotation = 0.785398; // ~45°
      document.settings.grid.originX = 5;
      document.settings.grid.originY = -3;
      const validated = validateProjectDocument(JSON.parse(JSON.stringify(document)));
      expect(validated.settings.grid.rotation).toBeCloseTo(0.785398);
      expect(validated.settings.grid.originX).toBe(5);
      expect(validated.settings.grid.originY).toBe(-3);
    });
  });

  describe('P2.4 structural axes — showAxes defaults', () => {
    it('has grid.showAxes default to false', () => {
      const document = createDefaultProject();
      expect(document.settings.grid.showAxes).toBe(false);
    });

    it('validates showAxes override to true', () => {
      const document = createDefaultProject();
      document.settings.grid.showAxes = true;
      expect(validateProjectDocument(JSON.parse(JSON.stringify(document))).settings.grid.showAxes).toBe(true);
    });
  });

  describe('P2.4 plot preview — plotPreview defaults', () => {
    it('has plotPreview default to false', () => {
      const document = createDefaultProject();
      expect(document.settings.plotPreview).toBe(false);
    });

    it('validates plotPreview override to true', () => {
      const document = createDefaultProject();
      document.settings.plotPreview = true;
      expect(validateProjectDocument(JSON.parse(JSON.stringify(document))).settings.plotPreview).toBe(true);
    });
  });

  describe('P2.5 wall type collection in document', () => {
    it('validates a document with wallTypes', () => {
      const document = createDefaultProject();
      expect(document.wallTypes).toHaveLength(2);
      expect(validateProjectDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
    });

    it('defaults wallTypes to empty array when absent (backward compat)', () => {
      const document = createDefaultProject();
      const raw = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
      delete raw.wallTypes;
      const validated = projectDocumentSchema.parse(raw);
      expect(validated.wallTypes).toEqual([]);
    });

    it('defaults wallTypes to empty array via assertProjectCollectionLimits', () => {
      const document = createDefaultProject();
      const raw = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
      delete raw.wallTypes;
      expect(assertProjectCollectionLimits(raw)).toBeUndefined();
      const validated = projectDocumentSchema.parse(raw);
      expect(validated.wallTypes).toEqual([]);
    });

    it('enforces the wallTypes collection limit', () => {
      const document = createDefaultProject();
      document.wallTypes = Array.from({ length: PROJECT_COLLECTION_LIMITS.wallTypes + 1 }, (_, i) => ({
        id: createId(),
        name: `WT ${i}`,
        layers: [{ thickness: 0.1, material: null, hatchPattern: 'none', hatchScale: 1 }],
        priority: 0,
      }));
      expect(() => validateProjectDocument(document)).toThrow(/wallTypes limit/);
    });

    it('detects duplicate wall type IDs across collections', () => {
      const document = createDefaultProject();
      const dupId = document.wallTypes[0].id;
      document.labels.push({ id: dupId, layerId: document.layers[0].id, text: 'collision', position: { x: 0, y: 0 }, rotation: 0, fontSize: .2 });
      expect(() => validateProjectDocument(document)).toThrow(/Duplicate global ID/);
    });

    it('includes wallTypes in the aggregate entity limit', () => {
      const document = createDefaultProject();
      document.vertices = Array.from({ length: PROJECT_COLLECTION_LIMITS.vertices }, () => ({ id: createId(), layerId: document.layers[0].id, x: 0, y: 0 }));
      document.walls = Array.from({ length: PROJECT_COLLECTION_LIMITS.walls }, () => ({ id: createId(), layerId: document.layers[0].id, startVertexId: document.vertices[0].id, endVertexId: document.vertices[1].id, thickness: 0.2, height: 2.7 }));
      document.openings = Array.from({ length: PROJECT_COLLECTION_LIMITS.openings }, () => ({ id: createId(), layerId: document.layers[0].id, wallId: document.walls[0].id, kind: 'door', offset: 0, width: 0.5, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const }));
      document.items = Array.from({ length: PROJECT_COLLECTION_LIMITS.items }, () => ({ id: createId(), layerId: document.layers[0].id, category: 'chair', catalogItemId: 'chair-1', customItemId: null, transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.6, height: 0.9, locked: false, color: null, materialTag: null }));
      document.customFurnitureDefinitions = Array.from({ length: PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions }, () => ({ id: createId(), name: 'test', category: 'chair', width: 0.6, depth: 0.6, height: 0.9, color: null }));
      document.labels = Array.from({ length: PROJECT_COLLECTION_LIMITS.labels }, () => ({ id: createId(), layerId: document.layers[0].id, text: 'test', position: { x: 0, y: 0 }, rotation: 0, fontSize: 0.2 }));
      document.dimensions = Array.from({ length: PROJECT_COLLECTION_LIMITS.dimensions }, () => ({ id: createId(), layerId: document.layers[0].id, kind: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, offset: 0.5, labelOverride: null, refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null }));
      // Add wall type pushing total over limit
      document.wallTypes.push({ id: createId(), name: 'Extra', layers: [{ thickness: 0.1, material: null, hatchPattern: 'none', hatchScale: 1 }], priority: 0 });
      expect(() => validateProjectDocument(document)).toThrow(/total entity limit/);
    });

    it('accepts walls without a typeId', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      document.vertices.push(v0, v1);
      document.walls.push({ id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
      expect(validateProjectDocument(JSON.parse(JSON.stringify(document))).walls[0]).not.toHaveProperty('typeId');
    });

    it('accepts walls with a valid typeId (UUID)', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      document.vertices.push(v0, v1);
      document.walls.push({
        id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7,
        typeId: '00000000-0000-4000-8000-000000000001',
      });
      const validated = validateProjectDocument(JSON.parse(JSON.stringify(document)));
      expect(validated.walls[0].typeId).toBe('00000000-0000-4000-8000-000000000001');
    });

    it('rejects walls with an invalid typeId (non-UUID string)', () => {
      const document = createDefaultProject();
      const layerId = document.layers[0].id;
      const v0 = { id: createId(), layerId, x: 0, y: 0 };
      const v1 = { id: createId(), layerId, x: 4, y: 0 };
      document.vertices.push(v0, v1);
      document.walls.push({
        id: createId(), layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7,
        typeId: 'not-a-uuid',
      });
      const result = projectDocumentSchema.safeParse(document);
      expect(result.success).toBe(false);
    });
  });

  describe('V1 frozen schema rejects post-V1 fields', () => {
    it('rejects V1 walls with curve', () => {
      const doc = v1Fixture();
      const layerId = (doc.layers as { id: string }[])[0].id;
      (doc.vertices as unknown[]).push({ id: createId(), layerId, x: 0, y: 0 }, { id: createId(), layerId, x: 4, y: 0 });
      (doc.walls as unknown[]).push({
        id: createId(), layerId, startVertexId: (doc.vertices as { id: string }[])[0].id,
        endVertexId: (doc.vertices as { id: string }[])[1].id, thickness: 0.2, height: 2.7,
        curve: { centerX: 2, centerY: 0, sweep: 1 },
      });
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 items with phase', () => {
      const doc = v1Fixture();
      const layerId = (doc.layers as { id: string }[])[0].id;
      (doc.items as unknown[]).push({
        id: createId(), layerId, category: 'chair', catalogItemId: 'chair-1', customItemId: null,
        transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.6, height: 0.9,
        phase: 'existing',
      });
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 with rooms collection', () => {
      const doc = v1Fixture();
      (doc as Record<string, unknown>).rooms = [];
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 with roofs collection', () => {
      const doc = v1Fixture();
      (doc as Record<string, unknown>).roofs = [];
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 with levels collection', () => {
      const doc = v1Fixture();
      (doc as Record<string, unknown>).levels = [];
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 with sheets collection', () => {
      const doc = v1Fixture();
      (doc as Record<string, unknown>).sheets = [];
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });

    it('rejects V1 with snapshots collection', () => {
      const doc = v1Fixture();
      (doc as Record<string, unknown>).snapshots = [];
      expect(() => validateProjectDocumentV1(doc)).toThrow();
    });
  });

  describe('built-in template validation', () => {
    const catalogIds = new Set(ORIGINAL_CATALOG.map((item) => item.id));

    it.each(PROJECT_TEMPLATES.map((t) => [t.id] as const))(
      'calls createDefaultProject for %s and validates it',
      (templateId) => {
        const document = createDefaultProject(templateId);
        const validated = validateProjectDocument(JSON.parse(JSON.stringify(document)));
        expect(validated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
        expect(validated.layers.length).toBeGreaterThanOrEqual(1);
      },
    );

    it('creates a valid demo-apartment document through createDemoApartmentDocument', () => {
      for (const displayUnit of ['metric', 'imperial'] as const) {
        const document = createDemoApartmentDocument(displayUnit);
        const validated = validateProjectDocument(JSON.parse(JSON.stringify(document)));
        expect(validated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
        expect(validated.settings.displayUnit).toBe(displayUnit);
        expect(validated.rooms).toHaveLength(2);
        // Catalog items referenced by the template
        for (const item of validated.items) {
          if (item.catalogItemId !== null) {
            expect(catalogIds.has(item.catalogItemId)).toBe(true);
          }
        }
      }
    });

    it('creates a valid demo-apartment document through createDefaultProject', () => {
      const document = createDefaultProject('Demo Apartment', 'metric');
      const validated = validateProjectDocument(JSON.parse(JSON.stringify(document)));
      expect(validated.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
    });
  });
});
