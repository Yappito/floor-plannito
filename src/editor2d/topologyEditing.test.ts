import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Opening, ProjectDocument, Vertex, Wall } from '../domain/model';
import {
  splitWallAt,
  mergeCollinearWalls,
  moveVertex,
  moveWholeWall,
  areWallsAdjacent,
  areWallsCollinear,
  findOverlappingWalls,
  cleanupJoin,
} from './topologyEditing';
import { createDocumentStore } from '../state/documentStore';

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

function addOpening(document: ProjectDocument, id: string, wallId: string, offset: number, width: number, kind: 'door' | 'window' = 'door'): Opening {
  const opening: Opening = kind === 'door'
    ? { id, layerId: document.layers[0].id, wallId, kind, offset, width, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const }
    : { id, layerId: document.layers[0].id, wallId, kind, offset, width, sillHeight: 0.9, height: 1.2, subtype: 'fixed' as const };
  document.openings.push(opening);
  return opening;
}

describe('topologyEditing — splitWallAt', () => {
  it('splits a wall at its midpoint', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = splitWallAt(document, 'wall-0', { x: 2, y: 0 });

    expect(mutations.addVertices).toHaveLength(1);
    expect(mutations.addWalls).toHaveLength(2);
    expect(mutations.removeWallIds).toEqual(['wall-0']);
    expect(mutations.addVertices[0]).toMatchObject({ x: 2, y: 0, layerId: document.layers[0].id });
    expect(mutations.addWalls[0].startVertexId).toBe(document.vertices[0].id);
    expect(mutations.addWalls[0].endVertexId).toBe(mutations.addVertices[0].id);
    expect(mutations.addWalls[1].startVertexId).toBe(mutations.addVertices[0].id);
    expect(mutations.addWalls[1].endVertexId).toBe(document.vertices[1].id);
    expect(mutations.updateOpenings).toHaveLength(0);
    expect(mutations.removeVertexIds).toHaveLength(0);
  });

  it('preserves openings on the correct sub-wall after split', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addOpening(doc, 'door-1', 'wall-0', 0.5, 0.9);  // Fully in first half
      addOpening(doc, 'door-2', 'wall-0', 2.5, 0.9);  // Fully in second half
      addOpening(doc, 'door-3', 'wall-0', 1.5, 1.0);  // Fully in first half (ends at 2.5, split at 2.0)
    });
    const mutations = splitWallAt(document, 'wall-0', { x: 2, y: 0 });

    expect(mutations.updateOpenings).toHaveLength(3);

    const door1Update = mutations.updateOpenings.find((u) => u.id === 'door-1');
    expect(door1Update?.wallId).toBe(mutations.addWalls[0].id);
    expect(door1Update?.offset).toBeUndefined();

    const door2Update = mutations.updateOpenings.find((u) => u.id === 'door-2');
    expect(door2Update?.wallId).toBe(mutations.addWalls[1].id);
    expect(door2Update?.offset).toBeCloseTo(0.5, 6);

    const door3Update = mutations.updateOpenings.find((u) => u.id === 'door-3');
    expect(door3Update?.wallId).toBe(mutations.addWalls[0].id);
  });

  it('throws when split point is at endpoint', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    expect(() => splitWallAt(document, 'wall-0', { x: 0, y: 0 })).toThrow('Split point is too close');
  });

  it('throws for non-existent wall', () => {
    const document = makeDocument(() => {});
    expect(() => splitWallAt(document, 'no-such-wall', { x: 0, y: 0 })).toThrow('Wall not found');
  });

  it('splits a wall at an arbitrary interior point', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = splitWallAt(document, 'wall-0', { x: 3, y: 0.5 });
    expect(mutations.addVertices[0].x).toBeCloseTo(3, 6);
    expect(mutations.addVertices[0].y).toBeCloseTo(0, 6);
    expect(mutations.addWalls).toHaveLength(2);
  });

  it('truncates an opening that straddles the split point', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addOpening(doc, 'door-1', 'wall-0', 1.5, 1.5);  // 1.5 to 3.0 — straddles split at 2.0
    });
    const mutations = splitWallAt(document, 'wall-0', { x: 2, y: 0 });

    const doorUpdate = mutations.updateOpenings.find((u) => u.id === 'door-1');
    expect(doorUpdate).toBeDefined();
    expect(doorUpdate!.wallId).toBe(mutations.addWalls[0].id);
    expect(doorUpdate!.width).toBeCloseTo(0.5, 6);  // Truncated to split - offset = 2.0 - 1.5
  });
});

describe('topologyEditing — mergeCollinearWalls', () => {
  it('merges two collinear walls sharing a vertex', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    const mutations = mergeCollinearWalls(document, 'wall-0', 'wall-1');

    expect(mutations.addWalls).toHaveLength(1);
    expect(mutations.removeWallIds).toEqual(['wall-0', 'wall-1']);
    expect(mutations.removeVertexIds).toHaveLength(1);
    const merged = mutations.addWalls[0];
    expect(merged.startVertexId).toBe(document.vertices[0].id);
    expect(merged.endVertexId).toBe(document.vertices[2].id);
  });

  it('preserves openings after merge with correct offsets', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
      addOpening(doc, 'door-1', 'wall-0', 1, 0.9);   // On first wall, offset 1
      addOpening(doc, 'door-2', 'wall-1', 1, 0.9);   // On second wall, offset 1 from v1 = offset 5 from v0
    });
    const mutations = mergeCollinearWalls(document, 'wall-0', 'wall-1');

    expect(mutations.updateOpenings).toHaveLength(2);
    const merged = mutations.addWalls[0];
    const door1Update = mutations.updateOpenings.find((u) => u.id === 'door-1');
    expect(door1Update!.wallId).toBe(merged.id);
    expect(door1Update!.offset).toBeCloseTo(1, 6);

    const door2Update = mutations.updateOpenings.find((u) => u.id === 'door-2');
    expect(door2Update!.wallId).toBe(merged.id);
    expect(door2Update!.offset).toBeCloseTo(5, 6);  // 4 (wall-0 length) + 1 (original offset)
  });

  it('rejects walls that do not share a vertex', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 6, 0);
      const v3 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    expect(() => mergeCollinearWalls(document, 'wall-0', 'wall-1')).toThrow('do not share a vertex');
  });

  it('rejects non-collinear walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(() => mergeCollinearWalls(document, 'wall-0', 'wall-1')).toThrow('are not collinear');
  });

  it('rejects walls on different layers', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      // Manually add a second layer and place wall-1 on it
      const layer2Id = createId();
      doc.layers.push({ id: layer2Id, levelId: createId(), name: 'Layer 2', elevation: 3, height: 2.7, visible: true, locked: false });
      const v3 = addVertex(doc, layer2Id, 4, 0);
      const v4 = addVertex(doc, layer2Id, 10, 0);
      addWall(doc, layer2Id, 'wall-1', v3, v4);
    });
    expect(() => mergeCollinearWalls(document, 'wall-0', 'wall-1')).toThrow('same layer');
  });
});

describe('topologyEditing — moveVertex', () => {
  it('returns the vertex update', () => {
    const document = makeDocument((_doc, layerId) => {
      addVertex(_doc, layerId, 5, 5);
    });
    const mutations = moveVertex(document, document.vertices[0].id, { x: 10, y: 20 });
    expect(mutations.updateVertices).toHaveLength(1);
    expect(mutations.updateVertices[0]).toEqual({ id: document.vertices[0].id, x: 10, y: 20 });
  });

  it('throws for non-existent vertex', () => {
    const document = makeDocument(() => {});
    expect(() => moveVertex(document, 'no-such-vertex', { x: 0, y: 0 })).toThrow('Vertex not found');
  });

  it('throws for non-finite position', () => {
    const document = makeDocument((_doc, layerId) => {
      addVertex(_doc, layerId, 0, 0);
    });
    expect(() => moveVertex(document, document.vertices[0].id, { x: Infinity, y: 0 })).toThrow('must be finite');
  });
});

describe('topologyEditing — moveWholeWall', () => {
  it('moves both endpoints by the delta', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = moveWholeWall(document, 'wall-0', { x: 1, y: 2 });
    expect(mutations.updateVertices).toHaveLength(2);
    expect(mutations.updateVertices).toContainEqual({ id: document.vertices[0].id, x: 1, y: 2 });
    expect(mutations.updateVertices).toContainEqual({ id: document.vertices[1].id, x: 5, y: 2 });
  });

  it('throws for non-existent wall', () => {
    const document = makeDocument(() => {});
    expect(() => moveWholeWall(document, 'no-such-wall', { x: 0, y: 0 })).toThrow('Wall not found');
  });
});

describe('topologyEditing — adjacency and collinearity checks', () => {
  it('areWallsAdjacent detects shared vertex', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 8, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(areWallsAdjacent(document.walls[0], document.walls[1])).toBe(true);
  });

  it('areWallsAdjacent returns false for disconnected walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 6, 0);
      const v3 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    expect(areWallsAdjacent(document.walls[0], document.walls[1])).toBe(false);
  });

  it('areWallsCollinear detects collinear adjacent walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(areWallsCollinear(document, document.walls[0], document.walls[1])).toBe(true);
  });

  it('areWallsCollinear returns false for non-collinear adjacent walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(areWallsCollinear(document, document.walls[0], document.walls[1])).toBe(false);
  });
});

describe('topologyEditing — findOverlappingWalls', () => {
  it('detects coincident walls on the same segment', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 5, 0);
      const v2 = addVertex(doc, layerId, 0, 0);  // Same position as v0
      const v3 = addVertex(doc, layerId, 5, 0);  // Same position as v1
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    const results = findOverlappingWalls(document);
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({ wallId1: 'wall-0', wallId2: 'wall-1' });
  });

  it('returns empty for non-overlapping walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 6, 0);
      const v3 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    expect(findOverlappingWalls(document)).toHaveLength(0);
  });
});

describe('topologyEditing — cleanupJoin', () => {
  it('returns empty mutations when both walls lack typeIds', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    const mutations = cleanupJoin(document, 'wall-0', 'wall-1');
    expect(mutations.addVertices).toHaveLength(0);
    expect(mutations.addWalls).toHaveLength(0);
    expect(mutations.updateVertices).toHaveLength(0);
    expect(mutations.updateOpenings).toHaveLength(0);
    expect(mutations.removeWallIds).toHaveLength(0);
    expect(mutations.removeVertexIds).toHaveLength(0);
  });

  it('returns empty mutations when only one wall has a typeId', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      const wall1 = addWall(doc, layerId, 'wall-1', v1, v2);
      wall1.typeId = '00000000-0000-4000-8000-000000000001';
    });
    const mutations = cleanupJoin(document, 'wall-0', 'wall-1');
    expect(mutations.addVertices).toHaveLength(0);
  });

  it('returns empty mutations when wall type IDs do not resolve to existing types', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      const wall0 = addWall(doc, layerId, 'wall-0', v0, v1);
      const wall1 = addWall(doc, layerId, 'wall-1', v1, v2);
      wall0.typeId = '00000000-0000-4000-8000-000000000001';
      wall1.typeId = '00000000-0000-4000-8000-000000000002';
    });
    const mutations = cleanupJoin(document, 'wall-0', 'wall-1');
    expect(mutations.addVertices).toHaveLength(0);
  });

  it('returns empty mutations when both walls share the same wall type priority', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      const wall0 = addWall(doc, layerId, 'wall-0', v0, v1);
      const wall1 = addWall(doc, layerId, 'wall-1', v1, v2);
      // Both walls reference the same type (priority 0)
      wall0.typeId = doc.wallTypes[0].id;
      wall1.typeId = doc.wallTypes[0].id;
    });
    const mutations = cleanupJoin(document, 'wall-0', 'wall-1');
    // type1.priority (0) <= type2.priority (0) → equal priorities, no wall dominates
    expect(mutations.addVertices).toHaveLength(0);
  });

  it('returns empty mutations when wall1 has higher priority (placeholder implementation)', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      const wall0 = addWall(doc, layerId, 'wall-0', v0, v1);
      const wall1 = addWall(doc, layerId, 'wall-1', v1, v2);
      wall0.typeId = doc.wallTypes[1].id;  // priority 1 (higher)
      wall1.typeId = doc.wallTypes[0].id;  // priority 0 (lower)
    });
    // wall1='wall-0' has type1 (priority 1), wall2='wall-1' has type2 (priority 0)
    // type1.priority (1) > type2.priority (0) → wall1 dominates
    // Implementation returns emptyMutations as placeholder
    const mutations = cleanupJoin(document, 'wall-0', 'wall-1');
    expect(mutations.addVertices).toHaveLength(0);
  });

  it('throws when wall1 is not found', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    expect(() => cleanupJoin(document, 'no-such-wall', 'wall-0')).toThrow('Wall not found');
  });

  it('throws when wall2 is not found', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    expect(() => cleanupJoin(document, 'wall-0', 'no-such-wall')).toThrow('Wall not found');
  });
});

// ---------------------------------------------------------------------------
// Package 8 — Wall type/phase preservation, join rejection, hinge/swing
// ---------------------------------------------------------------------------

describe('Package 8 — topologyEditing wall type and phase', () => {
  describe('splitWallAt preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: undefined },
      { typeId: undefined, phase: 'demolition' as const },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'new' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
      });
      const mutations = splitWallAt(document, 'wall-0', { x: 2, y: 0 });
      for (const w of mutations.addWalls) {
        expect(w.typeId).toBe(typeId);
        expect(w.phase).toBe(phase);
      }
    });
  });

  describe('splitCurvedWallAt preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        // Symmetric arc: start=(0,0), end=(2,0), center=(1,1) gives r1=r2=√2
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 2, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 1, centerY: 1, sweep: 1 }, typeId, phase });
      });
      // Split at point (1, 0.5) which projects to angle -π/2, t=0.5 along the arc
      const mutations = splitWallAt(document, 'wall-0', { x: 1, y: 0.5 });
      for (const w of mutations.addWalls) {
        expect(w.typeId).toBe(typeId);
        expect(w.phase).toBe(phase);
      }
    });
  });

  describe('mergeCollinearWalls rejects incompatible type and phase', () => {
    it('rejects different typeIds', () => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 10, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId: '00000000-0000-4000-8000-000000000001' });
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId: '00000000-0000-4000-8000-000000000002' });
      });
      expect(() => mergeCollinearWalls(document, 'wall-0', 'wall-1')).toThrow('different wall types');
    });

    it('rejects different phases', () => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 10, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, phase: 'existing' });
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, phase: 'demolition' });
      });
      expect(() => mergeCollinearWalls(document, 'wall-0', 'wall-1')).toThrow('different phases');
    });
  });

  describe('mergeCollinearWalls preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
      { typeId: undefined, phase: 'demolition' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 10, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId, phase });
      });
      const mutations = mergeCollinearWalls(document, 'wall-0', 'wall-1');
      expect(mutations.addWalls[0].typeId).toBe(typeId);
      expect(mutations.addWalls[0].phase).toBe(phase);
    });
  });

  describe('door hingeSide reversal on merge', () => {
    it('flips hingeSide when wall direction reverses in merge', () => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 10, 0);
        // wall-0: outer1=v0, shared=v1, direction v0→v1 (same as merged wall v0→v2)
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
        // wall-1: outer2=v2, shared=v1, direction v2→v1 (reversed from merged direction v0→v2)
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v2.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
        addOpening(doc, 'door-1', 'wall-0', 1, 0.9);
        addOpening(doc, 'door-2', 'wall-1', 1, 0.9);
      });
      const mutations = mergeCollinearWalls(document, 'wall-0', 'wall-1');
      void mutations.addWalls[0].id;

      // wall-0 direction same as merged → hinge stays 'start'
      const door1 = mutations.updateOpenings.find((u) => u.id === 'door-1');
      expect(door1!.hingeSide).toBeUndefined();

      // wall-1 direction reversed → hinge flips 'start' → 'end'
      const door2 = mutations.updateOpenings.find((u) => u.id === 'door-2');
      expect(door2!.hingeSide).toBe('end');
    });
  });

  describe('moveWholeWall translates arc center', () => {
    it('translates curve center by delta', () => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 2, 0);
        doc.walls.push({ id: 'wall-arc', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
      });
      const mutations = moveWholeWall(document, 'wall-arc', { x: 3, y: 5 });
      // moveWholeWall replaces the wall (remove+add) when curved
      expect(mutations.removeWallIds).toContain('wall-arc');
      const movedWall = mutations.addWalls.find((w) => w.curve);
      expect(movedWall).toBeDefined();
      expect(movedWall!.curve!.centerX).toBe(3);
      expect(movedWall!.curve!.centerY).toBe(6);
    });
  });
});

describe('topologyEditing — integration via store', () => {
  it('split wall is undoable via store', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const store = createDocumentStore(document);
    expect(store.getState().document.walls).toHaveLength(1);

    store.getState().splitWall('wall-0', { x: 2, y: 0 });
    expect(store.getState().document.walls).toHaveLength(2);
    expect(store.getState().document.vertices).toHaveLength(3);  // Original 2 + new split vertex

    store.getState().undo();
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices).toHaveLength(2);

    store.getState().redo();
    expect(store.getState().document.walls).toHaveLength(2);
  });

  it('merge walls is undoable via store', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 10, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    const store = createDocumentStore(document);
    expect(store.getState().document.walls).toHaveLength(2);

    store.getState().mergeWalls('wall-0', 'wall-1');
    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices).toHaveLength(2);  // Shared vertex removed

    store.getState().undo();
    expect(store.getState().document.walls).toHaveLength(2);
    expect(store.getState().document.vertices).toHaveLength(3);
  });
});
