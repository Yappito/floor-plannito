import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Constraint, ProjectDocument, Vertex, Wall } from '../domain/model';
import { solveConstraints } from './constraintSolver';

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

function addWall(document: ProjectDocument, layerId: string, id: string, start: Vertex, end: Vertex): Wall {
  const wall: Wall = { id, layerId, startVertexId: start.id, endVertexId: end.id, thickness: 0.2, height: 2.7 };
  document.walls.push(wall);
  return wall;
}

function addConstraint(document: ProjectDocument, constraint: Constraint): void {
  document.constraints.push(constraint);
}

describe('constraintSolver', () => {
  describe('horizontal', () => {
    it('returns no adjustments when already horizontal', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 1);
        const v1 = addVertex(d, layerId, 4, 1);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        addConstraint(d, { id: createId(), name: '', kind: 'horizontal', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(0);
    });

    it('adjusts endpoints to have same Y when not horizontal', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 2);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        addConstraint(d, { id: createId(), name: '', kind: 'horizontal', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);
      // Both should end up at same Y
      const y0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)?.y;
      const y1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)?.y;
      expect(y0).toBe(y1);
      expect(y0).toBe(1); // average of 0 and 2
    });
  });

  describe('vertical', () => {
    it('adjusts endpoints to have same X when not vertical', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 2);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        addConstraint(d, { id: createId(), name: '', kind: 'vertical', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);
      const x0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)?.x;
      const x1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)?.x;
      expect(x0).toBe(x1);
      expect(x0).toBe(2); // average of 0 and 4
    });
  });

  describe('fixedLength', () => {
    it('adjusts endpoints to achieve the target length', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        addConstraint(d, { id: createId(), name: '', kind: 'fixedLength', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: 6, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);

      // Original: 0,0 to 4,0 → length 4. Target: 6. Scale about midpoint (2,0).
      // New: 2-3,0 = (-1,0) and 2+3,0 = (5,0)
      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
      expect(u0.x).toBe(-1);
      expect(u1.x).toBe(5);
      expect(u0.y).toBe(0);
      expect(u1.y).toBe(0);
    });

    it('returns no adjustments when already at target length', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 3, 0);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        addConstraint(d, { id: createId(), name: '', kind: 'fixedLength', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: 3, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(0);
    });
  });

  describe('fixedAngle', () => {
    it('rotates the segment to match the target angle', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1);
        // Target angle: 90° (π/2)
        addConstraint(d, { id: createId(), name: '', kind: 'fixedAngle', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: Math.PI / 2, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);

      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
      // Midpoint is (2,0). Half-length is 2. Angle π/2 means vertical up.
      expect(u0.x).toBeCloseTo(2);
      expect(u0.y).toBeCloseTo(-2);
      expect(u1.x).toBeCloseTo(2);
      expect(u1.y).toBeCloseTo(2);
    });
  });

  describe('parallel', () => {
    it('rotates entityA to match entityB angle', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 0);
        const v3 = addVertex(d, layerId, 2, 2);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1); // horizontal
        const w1 = addWall(d, layerId, 'wall-1', v2, v3); // 45°
        addConstraint(d, { id: createId(), name: '', kind: 'parallel', entityIdA: w0.id, entityIdB: w1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);

      // wall-0 should now be at 45° (angle of wall-1)
      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
      const angle = Math.atan2(u1.y - u0.y, u1.x - u0.x);
      expect(Math.abs(angle - Math.PI / 4)).toBeLessThan(1e-6);
    });
  });

  describe('perpendicular', () => {
    it('rotates entityA to be perpendicular to entityB', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 0);
        const v3 = addVertex(d, layerId, 2, 2);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1); // horizontal
        const w1 = addWall(d, layerId, 'wall-1', v2, v3); // 45°
        addConstraint(d, { id: createId(), name: '', kind: 'perpendicular', entityIdA: w0.id, entityIdB: w1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);

      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
      const angle = Math.atan2(u1.y - u0.y, u1.x - u0.x);
      // Should be 45° + 90° = 135° (or -45°, i.e., 45° + π/2 normalized)
      const expected = Math.PI / 4 + Math.PI / 2; // 135°
      expect(Math.abs(normalizeAngle(angle) - normalizeAngle(expected))).toBeLessThan(1e-6);
    });
  });

  describe('equalLength', () => {
    it('scales entityA to match entityB length', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 0);
        const v3 = addVertex(d, layerId, 0, 3);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1); // length 4
        const w1 = addWall(d, layerId, 'wall-1', v2, v3); // length 3
        addConstraint(d, { id: createId(), name: '', kind: 'equalLength', entityIdA: w0.id, entityIdB: w1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-0']));
      expect(result.updateVertices).toHaveLength(2);

      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
      const len = Math.hypot(u1.x - u0.x, u1.y - u0.y);
      expect(len).toBeCloseTo(3);
    });
  });

  describe('collinear', () => {
    it('projects entityB onto the line of entityA', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 1);
        const v3 = addVertex(d, layerId, 4, 2);
        const w0 = addWall(d, layerId, 'wall-0', v0, v1); // horizontal
        const w1 = addWall(d, layerId, 'wall-1', v2, v3); // not collinear
        addConstraint(d, { id: createId(), name: '', kind: 'collinear', entityIdA: w0.id, entityIdB: w1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set(['wall-1']));
      expect(result.updateVertices).toHaveLength(2);

      const u0 = result.updateVertices.find((u) => u.id === doc.vertices[2].id)!;
      const u1 = result.updateVertices.find((u) => u.id === doc.vertices[3].id)!;
      // Both should have y=0 (on the horizontal line through wall-0)
      expect(u0.y).toBeCloseTo(0);
      expect(u1.y).toBeCloseTo(0);
    });
  });

  it('ignores constraints that do not reference moved entities', () => {
    const doc = makeDocument((d, layerId) => {
      const v0 = addVertex(d, layerId, 0, 0);
      const v1 = addVertex(d, layerId, 4, 2);
      const w0 = addWall(d, layerId, 'wall-0', v0, v1);
      addConstraint(d, { id: createId(), name: '', kind: 'horizontal', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: null, layerId: null });
    });
    // Move an unrelated vertex (not referenced by constraint)
    const result = solveConstraints(doc, new Set(['unrelated-entity']));
    expect(result.updateVertices).toHaveLength(0);
  });

  it('handles multiple constraints on the same wall iteratively', () => {
    const doc = makeDocument((d, layerId) => {
      const v0 = addVertex(d, layerId, 0, 0);
      const v1 = addVertex(d, layerId, 4, 2);
      const w0 = addWall(d, layerId, 'wall-0', v0, v1);
      addConstraint(d, { id: createId(), name: '', kind: 'horizontal', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: null, layerId: null });
      addConstraint(d, { id: createId(), name: '', kind: 'fixedLength', entityIdA: w0.id, entityIdB: null, entityIdC: null, value: 5, layerId: null });
    });
    const result = solveConstraints(doc, new Set(['wall-0']));
    expect(result.updateVertices).toHaveLength(2);

    const u0 = result.updateVertices.find((u) => u.id === doc.vertices[0].id)!;
    const u1 = result.updateVertices.find((u) => u.id === doc.vertices[1].id)!;
    // Should be horizontal (same Y) and length 5
    expect(u0.y).toBeCloseTo(u1.y);
    const len = Math.hypot(u1.x - u0.x, u1.y - u0.y);
    expect(len).toBeCloseTo(5);
  });

  it('returns empty mutations when there are no constraints', () => {
    const doc = makeDocument(() => {});
    const result = solveConstraints(doc, new Set(['anything']));
    expect(result.updateVertices).toHaveLength(0);
    expect(result.addVertices).toHaveLength(0);
    expect(result.addWalls).toHaveLength(0);
    expect(result.removeWallIds).toHaveLength(0);
    expect(result.removeVertexIds).toHaveLength(0);
  });

  describe('coincident', () => {
    it('moves vertex A to vertex B position when not coincident', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 3, 4);
        addConstraint(d, { id: createId(), name: '', kind: 'coincident', entityIdA: v0.id, entityIdB: v1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set([doc.vertices[0].id]));
      expect(result.updateVertices).toHaveLength(1);
      expect(result.updateVertices[0].id).toBe(doc.vertices[0].id);
      expect(result.updateVertices[0].x).toBeCloseTo(3);
      expect(result.updateVertices[0].y).toBeCloseTo(4);
    });

    it('is satisfied when vertices are already at the same position', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 2, 2);
        const v1 = addVertex(d, layerId, 2, 2);
        addConstraint(d, { id: createId(), name: '', kind: 'coincident', entityIdA: v0.id, entityIdB: v1.id, entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set([doc.vertices[0].id]));
      expect(result.updateVertices).toHaveLength(0);
    });
  });

  describe('midpoint', () => {
    it('moves vertex A to the midpoint of segment B', () => {
      const doc = makeDocument((d, layerId) => {
        const v0 = addVertex(d, layerId, 0, 0);
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 6);
        addWall(d, layerId, 'wall-0', v1, v2);
        addConstraint(d, { id: createId(), name: '', kind: 'midpoint', entityIdA: v0.id, entityIdB: 'wall-0', entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set([doc.vertices[0].id]));
      expect(result.updateVertices).toHaveLength(1);
      expect(result.updateVertices[0].id).toBe(doc.vertices[0].id);
      expect(result.updateVertices[0].x).toBeCloseTo(2);
      expect(result.updateVertices[0].y).toBeCloseTo(3);
    });

    it('is satisfied when the vertex is already at the midpoint', () => {
      const doc = makeDocument((d, layerId) => {
        const v1 = addVertex(d, layerId, 4, 0);
        const v2 = addVertex(d, layerId, 0, 6);
        const v0 = addVertex(d, layerId, 2, 3);
        addWall(d, layerId, 'wall-0', v1, v2);
        addConstraint(d, { id: createId(), name: '', kind: 'midpoint', entityIdA: v0.id, entityIdB: 'wall-0', entityIdC: null, value: null, layerId: null });
      });
      const result = solveConstraints(doc, new Set([doc.vertices[0].id]));
      expect(result.updateVertices).toHaveLength(0);
    });
  });
});

function normalizeAngle(a: number): number {
  a = a % (Math.PI * 2);
  return a < 0 ? a + Math.PI * 2 : a;
}
