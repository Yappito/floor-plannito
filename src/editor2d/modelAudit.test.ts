import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { ProjectDocument, Vertex, Wall } from '../domain/model';
import { auditModel } from './modelAudit';

function makeDocument(build: (document: ProjectDocument, layerId: string) => void): ProjectDocument {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  build(document, layerId);
  return document;
}

function addVertex(document: ProjectDocument, layerId: string, x: number, y: number): Vertex {
  const vertex = { id: createId(), layerId, x, y };
  document.vertices.push(vertex);
  return vertex;
}

function addWall(document: ProjectDocument, layerId: string, id: string, start: Vertex, end: Vertex, thickness = 0.2, height = 2.7): Wall {
  const wall: Wall = { id, layerId, startVertexId: start.id, endVertexId: end.id, thickness, height };
  document.walls.push(wall);
  return wall;
}

describe('auditModel', () => {
  it('returns no issues for an empty document', () => {
    const document = createDefaultProject();
    const result = auditModel(document);
    expect(result.issues).toHaveLength(0);
    expect(result.totalErrors).toBe(0);
    expect(result.totalWarnings).toBe(0);
    expect(result.totalInfos).toBe(0);
  });

  it('detects orphan vertices', () => {
    const document = makeDocument((doc, layerId) => {
      // Add an orphan vertex not referenced by any wall
      doc.vertices.push({ id: createId(), layerId, x: 5, y: 5 });
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'orphan-vertex')).toHaveLength(1);
    expect(result.totalWarnings).toBe(1);
  });

  it('detects overlapping walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-a', v0, v1);
      addWall(doc, layerId, 'wall-b', v0, v1);
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'overlapping-walls')).toHaveLength(1);
    expect(result.totalErrors).toBe(1);
  });

  it('detects zero-area rooms (rooms with < 3 walls)', () => {
    const document = makeDocument((doc, layerId) => {
      doc.rooms.push({
        id: createId(),
        layerId,
        name: 'Tiny',
        wallIds: ['w1', 'w2'],
        fill: null,
        materialTag: null,
        labelPosition: null,
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      });
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'zero-area-room')).toHaveLength(1);
    expect(result.totalErrors).toBe(1);
  });

  it('detects openings at wall joins', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const wall = addWall(doc, layerId, 'wall-1', v0, v1);
      doc.openings.push({
        id: createId(),
        layerId,
        wallId: wall.id,
        offset: 0,
        width: 0.9,
        sillHeight: 0,
        height: 2.1,
        kind: 'door',
        hingeSide: 'start',
        swingSide: 'positive',
        subtype: 'hinged',
      });
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'opening-at-join')).toHaveLength(1);
    // Also detects 2 unclosed-loop warnings for the single wall's dangling endpoints
  });

  it('detects near-ortho walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      // 1.5° off horizontal — within 2° tolerance but not exact
      const v1 = addVertex(doc, layerId, 10, Math.tan(1.5 * Math.PI / 180) * 10);
      addWall(doc, layerId, 'wall-near', v0, v1);
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'near-ortho-wall')).toHaveLength(1);
    expect(result.totalInfos).toBe(1);
  });

  it('non-zero walls outside tolerance are not flagged as near-ortho', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      // 10° off horizontal — outside tolerance
      const v1 = addVertex(doc, layerId, 10, Math.tan(10 * Math.PI / 180) * 10);
      addWall(doc, layerId, 'wall-ok', v0, v1);
    });
    const result = auditModel(document);
    expect(result.issues.filter((i) => i.code === 'near-ortho-wall')).toHaveLength(0);
  });
});
