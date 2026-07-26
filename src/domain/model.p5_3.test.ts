import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { CURRENT_PROJECT_SCHEMA_VERSION, MAX_PROJECT_SLAB_OPENING_POINTS, MAX_SLAB_OPENING_POINTS, sitePadSchema, validateProjectDocument } from './model';

function circle(cx: number, cy: number, radius: number, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

function slabWithOpeningBudget(document: ReturnType<typeof createDefaultProject>, openingCount = 5) {
  return {
    id: createId(), layerId: document.layers[0].id,
    vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
    openings: Array.from({ length: openingCount }, (_, index) => circle(10 + index * 15, 10, 1, 200)),
    thickness: 0.2, elevation: 0,
  };
}

describe('P5.3 compatible project schema additions', () => {
  it('keeps schema v2 and normalizes defaults in old v2 documents', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const raw = structuredClone(document) as unknown as Record<string, unknown>;
    raw.slabs = [{
      id: createId(), layerId,
      vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }],
      thickness: 0.2, elevation: 0,
    }];
    raw.zones = [{ id: createId(), name: 'Legacy metadata zone', color: '#335577' }];

    const normalized = validateProjectDocument(raw);

    expect(CURRENT_PROJECT_SCHEMA_VERSION).toBe(2);
    expect(normalized.schemaVersion).toBe(2);
    expect(normalized.slabs[0].openings).toEqual([]);
    expect(normalized.zones[0].geometry).toBeNull();
  });

  it('exports the existing non-strict site pad wire schema unchanged', () => {
    const pad = { id: createId(), name: 'Lower terrace', elevation: -0.25, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }], legacy: true };
    expect(sitePadSchema.parse(pad)).toEqual({ id: pad.id, name: pad.name, elevation: pad.elevation, vertices: pad.vertices });
  });

  it('requires geometric zones to reference an existing layer', () => {
    const document = createDefaultProject();
    document.zones.push({
      id: createId(), name: 'Placed zone', color: '#335577',
      geometry: { layerId: createId(), vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] },
    });
    expect(() => validateProjectDocument(document)).toThrow('Missing layer reference');
  });

  it('rejects malicious new zone and slab-opening geometry while preserving legacy slabs without openings', () => {
    const zoneDocument = createDefaultProject();
    zoneDocument.zones.push({
      id: createId(), name: 'Crossed', color: '#335577',
      geometry: { layerId: zoneDocument.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 }] },
    });
    const crossedVertices = structuredClone(zoneDocument.zones[0].geometry!.vertices);
    expect(() => validateProjectDocument(zoneDocument)).toThrow();
    expect(zoneDocument.zones[0].geometry!.vertices).toEqual(crossedVertices);

    const slabDocument = createDefaultProject();
    slabDocument.slabs.push({
      id: createId(), layerId: slabDocument.layers[0].id,
      vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }],
      openings: [[{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 4, y: 6 }]], thickness: 0.2, elevation: 0,
    });
    expect(() => validateProjectDocument(slabDocument)).toThrow(/strictly inside/i);

    const legacy = createDefaultProject();
    legacy.slabs.push({
      id: createId(), layerId: legacy.layers[0].id,
      vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
      openings: [], thickness: 0.2, elevation: 0,
    });
    expect(validateProjectDocument(legacy).slabs[0].vertices).toEqual(legacy.slabs[0].vertices);
  });

  it('enforces per-slab and project-wide slab-opening point budgets at their boundaries', () => {
    expect(MAX_SLAB_OPENING_POINTS).toBe(1_000);
    expect(MAX_PROJECT_SLAB_OPENING_POINTS).toBe(50_000);
    const perSlab = createDefaultProject();
    perSlab.slabs.push(slabWithOpeningBudget(perSlab));
    expect(validateProjectDocument(perSlab).slabs[0].openings.flat()).toHaveLength(MAX_SLAB_OPENING_POINTS);
    perSlab.slabs[0].openings.push(circle(85, 10, 1, 3));
    expect(() => validateProjectDocument(perSlab)).toThrow(/1,000 total points/i);

    const boundary = createDefaultProject();
    boundary.slabs = Array.from({ length: 50 }, () => slabWithOpeningBudget(boundary));
    expect(validateProjectDocument(boundary).slabs).toHaveLength(50);
    const overBudget = structuredClone(boundary);
    overBudget.slabs.push(slabWithOpeningBudget(overBudget));
    expect(() => validateProjectDocument(overBudget)).toThrow(/50,000 total points/i);
  }, 20_000);
});
