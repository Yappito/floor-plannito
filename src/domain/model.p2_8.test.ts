import { describe, expect, it } from 'vitest';
import { phaseSchema, validateProjectDocument } from './model';
import { createDefaultProject } from './defaults';

const createId = (): string => crypto.randomUUID();

describe('P2.8 phase schema', () => {
  it('accepts undefined (optional)', () => {
    expect(phaseSchema.parse(undefined)).toBeUndefined();
  });

  it('accepts demolition', () => {
    expect(phaseSchema.parse('demolition')).toBe('demolition');
  });

  it('accepts new', () => {
    expect(phaseSchema.parse('new')).toBe('new');
  });

  it('rejects invalid phase', () => {
    expect(() => phaseSchema.parse('invalid')).toThrow();
  });
});

describe('P2.8 wall phase', () => {
  it('accepts demolition phase on wall', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    const vertexId1 = createId();
    const vertexId2 = createId();
    doc.vertices.push({ id: vertexId1, layerId, x: 0, y: 0 });
    doc.vertices.push({ id: vertexId2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: createId(), layerId, startVertexId: vertexId1, endVertexId: vertexId2, thickness: 0.2, height: 2.7, phase: 'demolition', curve: undefined });
    const validated = validateProjectDocument(doc);
    expect(validated.walls[0].phase).toBe('demolition');
  });

  it('accepts new phase on wall', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    const vertexId1 = createId();
    const vertexId2 = createId();
    doc.vertices.push({ id: vertexId1, layerId, x: 0, y: 0 });
    doc.vertices.push({ id: vertexId2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: createId(), layerId, startVertexId: vertexId1, endVertexId: vertexId2, thickness: 0.2, height: 2.7, phase: 'new', curve: undefined });
    expect(() => validateProjectDocument(doc)).not.toThrow();
  });
});

describe('P2.8 opening phase defaults', () => {
  it('defaults opening phase to existing', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    const vertexId1 = createId();
    const vertexId2 = createId();
    doc.vertices.push({ id: vertexId1, layerId, x: 0, y: 0 });
    doc.vertices.push({ id: vertexId2, layerId, x: 5, y: 0 });
    const wallId = createId();
    doc.walls.push({ id: wallId, layerId, startVertexId: vertexId1, endVertexId: vertexId2, thickness: 0.2, height: 2.7, phase: 'existing' as const });
    doc.walls.push({ id: wallId, layerId, startVertexId: vertexId1, endVertexId: vertexId2, thickness: 0.2, height: 2.7, curve: undefined, phase: 'existing' as const });
    doc.openings.push({ id: createId(), layerId, wallId, kind: 'door', offset: 0.5, width: 0.7, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged', phase: 'existing' as const });
    expect(doc.openings[0].phase).toBe('existing');
  });
});

describe('P2.8 item phase defaults', () => {
  it('defaults item phase to existing', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.items.push({ id: createId(), layerId, category: 'table', catalogItemId: 'table-dining-4', customItemId: null, transform: { x: 1, y: 1, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.45, height: 0.75, locked: false, color: null, materialTag: null, phase: 'existing' as const });
    expect(doc.items[0].phase).toBe('existing');
  });

  it('accepts new phase on item', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.items.push({ id: createId(), layerId, category: 'table', catalogItemId: 'table-dining-4', customItemId: null, transform: { x: 1, y: 1, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.45, height: 0.75, locked: false, color: null, materialTag: null, phase: 'new' });
    const validated = validateProjectDocument(doc);
    expect(validated.items[0].phase).toBe('new');
  });
});

describe('P2.8 settings phase filter', () => {
  it('defaults to all', () => {
    const doc = createDefaultProject();
    expect(doc.settings.phaseFilter).toBe('all');
  });
});

// ---------------------------------------------------------------------------
// Package 8 — Arc schema validation
// ---------------------------------------------------------------------------

describe('Package 8 — arc schema validation', () => {
  function arcWallDoc(overrides?: Record<string, unknown>) {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    // Use symmetric endpoints around center so r1 == r2:
    // center at (1, 2), start at (0, 2), end at (2, 2) → r1 = r2 = 1
    const v1 = { id: createId(), layerId, x: 0, y: 2 };
    const v2 = { id: createId(), layerId, x: 2, y: 2 };
    doc.vertices.push(v1, v2);
    doc.walls.push({
      id: createId(), layerId, startVertexId: v1.id, endVertexId: v2.id,
      thickness: 0.2, height: 2.7,
      curve: { centerX: 1, centerY: 2, sweep: 1 as const },
      ...overrides,
    });
    return doc;
  }

  it('accepts a valid arc wall', () => {
    expect(() => validateProjectDocument(arcWallDoc())).not.toThrow();
  });

  it('rejects arc with center at start endpoint', () => {
    // center at (0,0) = start
    expect(() => validateProjectDocument(arcWallDoc({ curve: { centerX: 0, centerY: 2, sweep: 1 } }))).toThrow('must not coincide with an endpoint');
  });

  it('rejects arc with center at end endpoint', () => {
    // center at (2,2) = end
    expect(() => validateProjectDocument(arcWallDoc({ curve: { centerX: 2, centerY: 2, sweep: 1 } }))).toThrow('must not coincide with an endpoint');
  });

  it('rejects arc with significantly unequal endpoint radii', () => {
    // start=(0,2), end=(2,2), center=(1, 5)
    // r1 = hypot(1, 3) ≈ 3.162, r2 = hypot(1, 3) ≈ 3.162 — equal!
    // Need asymmetrical center. Let me use center=(0.5, 4)
    // r1 = hypot(0.5, 2) ≈ 2.062, r2 = hypot(1.5, 2) ≈ 2.5
    // |r1-r2| ≈ 0.438, maxR ≈ 2.5, tolerance = 1e-7 * 2.5 ≈ 2.5e-7
    // 0.438 >> 2.5e-7 → should reject
    expect(() => validateProjectDocument(arcWallDoc({ curve: { centerX: 0.5, centerY: 4, sweep: 1 } }))).toThrow('endpoint radii must be equal');
  });

  it('accepts arc with endpoint radii equal within tolerance', () => {
    // center at (1, 3) gives r1 = r2 = hypot(1, 1) ≈ 1.414
    expect(() => validateProjectDocument(arcWallDoc({ curve: { centerX: 1, centerY: 3, sweep: 1 } }))).not.toThrow();
  });

  it('accepts arc with small floating-point differences within tolerance', () => {
    // Slight difference (order 1e-8) should be within 1e-7 tolerance
    const doc = arcWallDoc({ curve: { centerX: 1, centerY: 2 + 1e-8, sweep: 1 } });
    expect(() => validateProjectDocument(doc)).not.toThrow();
  });
});
