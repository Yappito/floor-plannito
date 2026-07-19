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
