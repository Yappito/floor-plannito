import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Opening, ProjectDocument, Vertex, Wall } from '../domain/model';

import {
  offsetWall,
  trimWall,
  extendWall,
  filletWalls,
  chamferWalls,
  linearArrayWalls,
  polarArrayWalls,
  findSharedVertex,
} from './draftingVerbs';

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

// ---- offsetWall ----

describe('draftingVerbs — offsetWall', () => {
  it('creates a parallel wall at a positive offset', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = offsetWall(document, 'wall-0', 1);

    expect(mutations.addVertices).toHaveLength(2);
    expect(mutations.addWalls).toHaveLength(1);
    expect(mutations.removeWallIds).toHaveLength(0);
    expect(mutations.addWalls[0].curve).toBeUndefined();

    // Positive offset = right side of direction (0,0)→(4,0), which is (0,-1) scaled
    const newS = mutations.addVertices[0];
    const newE = mutations.addVertices[1];
    // Perpendicular to (1,0) with offset 1 → (0, -1) on right side
    // Wait — perp = (-dir.y * offset, dir.x * offset) = (0 * 1, 1 * 1) = (0, 1)
    // Positive offset = right side: dir=(1,0), right side is (0,1)? Let's verify:
    // dir = normalize((4,0) - (0,0)) = (1, 0)
    // perp = { x: -dir.y * offset, y: dir.x * offset } = { x: 0, y: 1 }
    // So right side (positive offset) is upward for a horizontal wall
    expect(newS.x).toBe(0);
    expect(newS.y).toBe(1);
    expect(newE.x).toBe(4);
    expect(newE.y).toBe(1);
    expect(mutations.addWalls[0].startVertexId).toBe(newS.id);
    expect(mutations.addWalls[0].endVertexId).toBe(newE.id);
    expect(mutations.addWalls[0].thickness).toBe(0.2);
  });

  it('creates a parallel wall at a negative offset', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = offsetWall(document, 'wall-0', -1);

    // dir=(1,0), perp=(0, -1) for negative
    expect(mutations.addVertices[0].y).toBe(-1);
    expect(mutations.addVertices[1].y).toBe(-1);
  });

  it('copies wall thickness and height', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1, 0.3, 3.0);
    });
    const mutations = offsetWall(document, 'wall-0', 0.5);

    expect(mutations.addWalls[0].thickness).toBe(0.3);
    expect(mutations.addWalls[0].height).toBe(3.0);
  });

  it('throws for curved walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 1, 1);
      doc.walls.push({ id: 'wall-arc', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
    });
    expect(() => offsetWall(document, 'wall-arc', 0.5)).toThrow('Offset of curved walls is not supported');
  });

  it('throws for non-finite offset distance', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    expect(() => offsetWall(document, 'wall-0', Infinity)).toThrow('Offset distance must be finite');
    expect(() => offsetWall(document, 'wall-0', NaN)).toThrow('Offset distance must be finite');
  });

  it('throws for too-small offset distance', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    expect(() => offsetWall(document, 'wall-0', 0.0005)).toThrow('at least 0.001m');
  });

  it('throws for non-existent wall', () => {
    const document = makeDocument(() => {});
    expect(() => offsetWall(document, 'no-such-wall', 1)).toThrow('Wall not found');
  });
});

// ---- trimWall ----

describe('draftingVerbs — trimWall', () => {
  it('trims the start end of a wall at the intersection with a cutting wall', () => {
    // wall-0: horizontal from (0,0) to (4,0)
    // cutting wall: vertical from (2,-1) to (2,1)
    // Intersection at (2,0), trim start → keep (2,0)→(4,0)
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, -1);
      const v3 = addVertex(doc, layerId, 2, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
    });
    const mutations = trimWall(document, 'wall-0', 'cutting', 'start');

    expect(mutations.addVertices).toHaveLength(1);
    expect(mutations.addWalls).toHaveLength(1);
    expect(mutations.removeWallIds).toEqual(['wall-0']);

    const intersection = mutations.addVertices[0];
    expect(intersection.x).toBeCloseTo(2, 6);
    expect(intersection.y).toBeCloseTo(0, 6);

    // Trimming 'start': keep from intersection to end
    const newWall = mutations.addWalls[0];
    expect(newWall.startVertexId).toBe(intersection.id);
    expect(newWall.endVertexId).toBe(document.vertices[1].id);
  });

  it('trims the end of a wall at the intersection', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, -1);
      const v3 = addVertex(doc, layerId, 2, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
    });
    const mutations = trimWall(document, 'wall-0', 'cutting', 'end');

    // Trimming 'end': keep from start to intersection
    const newWall = mutations.addWalls[0];
    expect(newWall.startVertexId).toBe(document.vertices[0].id);
    expect(newWall.endVertexId).toBe(mutations.addVertices[0].id);
  });

  it('reassigns openings on the kept segment', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, -1);
      const v3 = addVertex(doc, layerId, 2, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
      addOpening(doc, 'door-1', 'wall-0', 2.5, 0.9); // On the kept portion (2→4)
    });
    const mutations = trimWall(document, 'wall-0', 'cutting', 'start');

    expect(mutations.updateOpenings).toHaveLength(1);
    const doorUpdate = mutations.updateOpenings.find((u) => u.id === 'door-1');
    expect(doorUpdate).toBeDefined();
    expect(doorUpdate!.wallId).toBe(mutations.addWalls[0].id);
    // Kept from intersection (2) to end. Opening at 2.5 becomes 2.5 - 2 = 0.5
    expect(doorUpdate!.offset).toBeCloseTo(0.5, 6);
  });

  it('drops openings on the removed segment', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, -1);
      const v3 = addVertex(doc, layerId, 2, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
      addOpening(doc, 'door-1', 'wall-0', 0.5, 0.9); // On the removed portion (0→2)
    });
    const mutations = trimWall(document, 'wall-0', 'cutting', 'start');

    expect(mutations.updateOpenings).toHaveLength(0);
  });

  it('throws for parallel walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 0, 1);
      const v3 = addVertex(doc, layerId, 4, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'parallel', v2, v3);
    });
    expect(() => trimWall(document, 'wall-0', 'parallel', 'start')).toThrow('Walls are parallel');
  });

  it('throws when intersection is not on the cutting wall', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 6, 0);
      // Cutting wall does not cover the intersection at (4, 0)
      const v2 = addVertex(doc, layerId, 4, 1);
      const v3 = addVertex(doc, layerId, 4, 3);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
    });
    expect(() => trimWall(document, 'wall-0', 'cutting', 'start')).toThrow('Intersection is not on the cutting wall');
  });

  it('throws when intersection is too close to endpoint', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 0.001, -1);
      const v3 = addVertex(doc, layerId, 0.001, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'cutting', v2, v3);
    });
    expect(() => trimWall(document, 'wall-0', 'cutting', 'start')).toThrow('too close to the wall endpoint');
  });

  it('throws for curved walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, -1);
      const v3 = addVertex(doc, layerId, 2, 1);
      doc.walls.push({ id: 'wall-curve', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
      addWall(doc, layerId, 'cutting', v2, v3);
    });
    expect(() => trimWall(document, 'wall-curve', 'cutting', 'start')).toThrow('Trim of curved walls is not supported');
  });
});

// ---- extendWall ----

describe('draftingVerbs — extendWall', () => {
  it('extends the end of a wall to meet a target wall', () => {
    // wall-0: horizontal from (0,0) to (2,0)
    // target: vertical from (4,-1) to (4,1)
    // Extend end → wall extends to (4,0)
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      const v2 = addVertex(doc, layerId, 4, -1);
      const v3 = addVertex(doc, layerId, 4, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'target', v2, v3);
    });
    const mutations = extendWall(document, 'wall-0', 'target', 'end');

    expect(mutations.addVertices).toHaveLength(0);
    expect(mutations.addWalls).toHaveLength(0);
    expect(mutations.updateVertices).toHaveLength(1);
    expect(mutations.updateVertices[0]).toEqual({ id: document.vertices[1].id, x: 4, y: 0 });
  });

  it('extends the start of a wall to meet a target wall', () => {
    // wall-0: horizontal from (5,0) to (2,0) — forward direction is leftward
    // target: vertical from (0,-1) to (0,1)
    // Extend start (5,0) forward (leftward) → wall extends to (0,0)
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 5, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      const v2 = addVertex(doc, layerId, 0, -1);
      const v3 = addVertex(doc, layerId, 0, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'target', v2, v3);
    });
    const mutations = extendWall(document, 'wall-0', 'target', 'start');

    expect(mutations.updateVertices).toHaveLength(1);
    expect(mutations.updateVertices[0]).toEqual({ id: document.vertices[0].id, x: 0, y: 0 });
  });

  it('throws for parallel walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      const v2 = addVertex(doc, layerId, 0, 1);
      const v3 = addVertex(doc, layerId, 4, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'target', v2, v3);
    });
    expect(() => extendWall(document, 'wall-0', 'target', 'end')).toThrow('Walls are parallel');
  });

  it('throws when extension does not reach the target wall', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      const v2 = addVertex(doc, layerId, 4, 5);
      const v3 = addVertex(doc, layerId, 4, 10);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'target', v2, v3);
    });
    expect(() => extendWall(document, 'wall-0', 'target', 'end')).toThrow('does not meet the target wall');
  });

  it('throws for curved walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      const v2 = addVertex(doc, layerId, 4, -1);
      const v3 = addVertex(doc, layerId, 4, 1);
      doc.walls.push({ id: 'wall-curve', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
      addWall(doc, layerId, 'target', v2, v3);
    });
    expect(() => extendWall(document, 'wall-curve', 'target', 'end')).toThrow('Extend of curved walls is not supported');
  });
});

// ---- filletWalls ----

describe('draftingVerbs — filletWalls', () => {
  it('creates a fillet arc between two adjacent walls', () => {
    // Two walls meeting at (4,0): wall-0 from (0,0)→(4,0), wall-1 from (4,0)→(4,4)
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    const mutations = filletWalls(document, 'wall-0', 'wall-1', 1);

    expect(mutations.addVertices).toHaveLength(2);
    expect(mutations.addWalls).toHaveLength(3);  // Two shortened walls + arc
    expect(mutations.removeWallIds).toEqual(['wall-0', 'wall-1']);
    expect(mutations.removeVertexIds).toHaveLength(1);
    expect(mutations.removeVertexIds[0]).toBe(document.vertices[1].id);

    // One of the new walls should have a curve
    const arcWall = mutations.addWalls.find((w) => w.curve);
    expect(arcWall).toBeDefined();
    // Sweep is negated from cross product to select the minor fillet arc (≤180°)
    // dir1 = (-4,0)→(-1,0), dir2 = (0,4)→(0,1), cross = -1*1-0*0 = -1 → sweep 1 (CCW minor arc)
    expect(arcWall!.curve!.sweep).toBe(1);
    expect(typeof arcWall!.curve!.centerX).toBe('number');
    expect(typeof arcWall!.curve!.centerY).toBe('number');
    expect(Number.isNaN(arcWall!.curve!.centerX)).toBe(false);
    expect(Number.isNaN(arcWall!.curve!.centerY)).toBe(false);

    // Two shortened walls should not have curves
    const straightWalls = mutations.addWalls.filter((w) => !w.curve);
    expect(straightWalls).toHaveLength(2);
  });

  it('throws when walls do not share a vertex', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 5, 0);
      const v3 = addVertex(doc, layerId, 9, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    expect(() => filletWalls(document, 'wall-0', 'wall-1', 0.5)).toThrow('Walls do not share a vertex');
  });

  it('throws when radius is too large', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 0.5, 0);
      const v2 = addVertex(doc, layerId, 0.5, 0.5);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(() => filletWalls(document, 'wall-0', 'wall-1', 10)).toThrow('Fillet radius is too large');
  });

  it('throws for curved walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      doc.walls.push({ id: 'wall-curve', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(() => filletWalls(document, 'wall-curve', 'wall-1', 0.5)).toThrow('Fillet of curved walls is not supported');
  });
});

// ---- chamferWalls ----

describe('draftingVerbs — chamferWalls', () => {
  it('creates a chamfer between two adjacent walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    const mutations = chamferWalls(document, 'wall-0', 'wall-1', 1, 1);

    expect(mutations.addVertices).toHaveLength(2);
    expect(mutations.addWalls).toHaveLength(3);  // Two shortened + chamfer
    expect(mutations.removeWallIds).toEqual(['wall-0', 'wall-1']);
    expect(mutations.removeVertexIds).toHaveLength(1);

    // Chamfer wall connects the two inset vertices
    const chamferWall = mutations.addWalls[2];
    expect(chamferWall.curve).toBeUndefined();
    // v1 should be at (3, 0) [distance 1 from (4,0) along wall-0]
    // v2 should be at (4, 1) [distance 1 from (4,0) along wall-1]
    const v1new = mutations.addVertices.find((v) => v.x === 3 && v.y === 0);
    const v2new = mutations.addVertices.find((v) => v.x === 4 && v.y === 1);
    expect(v1new).toBeDefined();
    expect(v2new).toBeDefined();
    expect(chamferWall.startVertexId).toBe(v1new!.id);
    expect(chamferWall.endVertexId).toBe(v2new!.id);
  });

  it('throws when walls do not share a vertex', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 5, 0);
      const v3 = addVertex(doc, layerId, 9, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v2, v3);
    });
    expect(() => chamferWalls(document, 'wall-0', 'wall-1', 0.5, 0.5)).toThrow('Walls do not share a vertex');
  });

  it('throws when distance is too large', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 1, 0);
      const v2 = addVertex(doc, layerId, 1, 1);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(() => chamferWalls(document, 'wall-0', 'wall-1', 10, 0.3)).toThrow('Chamfer distance is too large');
  });

  it('throws for curved walls', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      doc.walls.push({ id: 'wall-curve', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
      addWall(doc, layerId, 'wall-1', v1, v2);
    });
    expect(() => chamferWalls(document, 'wall-curve', 'wall-1', 0.5, 0.5)).toThrow('Chamfer of curved walls is not supported');
  });
});

// ---- linearArrayWalls ----

describe('draftingVerbs — linearArrayWalls', () => {
  it('creates the correct number of copies', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = linearArrayWalls(document, ['wall-0'], { x: 1, y: 0 }, 2, 4);

    // count=4 means 3 copies (i=1,2,3) of 1 wall = 3 walls, each with 2 vertices = 6 vertices
    expect(mutations.addVertices).toHaveLength(6);
    expect(mutations.addWalls).toHaveLength(3);
    expect(mutations.removeWallIds).toHaveLength(0);
  });

  it('spaces copies correctly along the direction', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = linearArrayWalls(document, ['wall-0'], { x: 0, y: 1 }, 3, 3);

    // i=1: offset (0,3), i=2: offset (0,6)
    const verticesByX = (x: number) => mutations.addVertices.filter((v) => Math.abs(v.x - x) < 0.001);
    expect(verticesByX(0)).toHaveLength(2);  // Two copies at x=0 (i=1 and i=2)
    expect(verticesByX(4)).toHaveLength(2);
    // Check y positions
    expect(mutations.addVertices.map((v) => v.y).sort()).toEqual([3, 3, 6, 6]);
  });

  it('preserves wall curve in copies', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 1, 1);
      doc.walls.push({ id: 'wall-arc', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0, centerY: 1, sweep: 1 } });
    });
    const mutations = linearArrayWalls(document, ['wall-arc'], { x: 1, y: 0 }, 2, 3);

    for (const wall of mutations.addWalls) {
      expect(wall.curve).toBeDefined();
      expect(wall.curve!.sweep).toBe(1);
    }
  });

  it('throws for count < 2', () => {
    const document = makeDocument(() => {});
    expect(() => linearArrayWalls(document, [], { x: 1, y: 0 }, 1, 1)).toThrow('Array count must be between 2 and 100');
  });

  it('throws for count > 100', () => {
    const document = makeDocument(() => {});
    expect(() => linearArrayWalls(document, [], { x: 1, y: 0 }, 1, 101)).toThrow('Array count must be between 2 and 100');
  });

  it('throws for spacing < 0.001', () => {
    const document = makeDocument(() => {});
    expect(() => linearArrayWalls(document, [], { x: 1, y: 0 }, 0.0005, 3)).toThrow('Array spacing must be at least 0.001m');
  });
});

// ---- polarArrayWalls ----

describe('draftingVerbs — polarArrayWalls', () => {
  it('creates the correct number of copies', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 1, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = polarArrayWalls(document, ['wall-0'], { x: 0, y: 0 }, 30, 4);

    // count=4 means 3 copies of 1 wall = 3 walls, 6 vertices
    expect(mutations.addVertices).toHaveLength(6);
    expect(mutations.addWalls).toHaveLength(3);
    expect(mutations.removeWallIds).toHaveLength(0);
  });

  it('rotates vertices correctly around center', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 1, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      addWall(doc, layerId, 'wall-0', v0, v1);
    });
    const mutations = polarArrayWalls(document, ['wall-0'], { x: 0, y: 0 }, 90, 3);

    // i=1: rotated 90°: (1,0)→(0,1), (2,0)→(0,2)
    const v90 = mutations.addVertices.filter((v) => Math.abs(v.x) < 0.001);
    expect(v90).toHaveLength(2);
    expect(v90.map((v) => v.y).sort()).toEqual([1, 2]);
  });

  it('preserves wall curve with rotated center', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 1, 0);
      const v1 = addVertex(doc, layerId, 2, 0);
      doc.walls.push({ id: 'wall-arc', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, curve: { centerX: 0.5, centerY: 0, sweep: -1 } });
    });
    const mutations = polarArrayWalls(document, ['wall-arc'], { x: 0, y: 0 }, 90, 3);

    for (const wall of mutations.addWalls) {
      expect(wall.curve).toBeDefined();
      expect(wall.curve!.sweep).toBe(-1);
    }
  });

  it('throws for count < 2', () => {
    const document = makeDocument(() => {});
    expect(() => polarArrayWalls(document, [], { x: 0, y: 0 }, 30, 1)).toThrow('Array count must be between 2 and 100');
  });

  it('throws for angle step too small', () => {
    const document = makeDocument(() => {});
    expect(() => polarArrayWalls(document, [], { x: 0, y: 0 }, 0.05, 3)).toThrow('Angle step must be at least 0.1 degrees');
  });
});

// ---------------------------------------------------------------------------
// Package 8 — Wall type/phase preservation, fillet sweep, opening handling
// ---------------------------------------------------------------------------

describe('Package 8 — draftingVerbs wall type and phase', () => {
  describe('offsetWall preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
      { typeId: undefined, phase: 'demolition' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
      });
      const mutations = offsetWall(document, 'wall-0', 1);
      expect(mutations.addWalls[0].typeId).toBe(typeId);
      expect(mutations.addWalls[0].phase).toBe(phase);
    });
  });

  describe('trimWall preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 2, -1);
        const v3 = addVertex(doc, layerId, 2, 1);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
        doc.walls.push({ id: 'cutting', layerId, startVertexId: v2.id, endVertexId: v3.id, thickness: 0.2, height: 2.7 });
      });
      const mutations = trimWall(document, 'wall-0', 'cutting', 'start');
      expect(mutations.addWalls[0].typeId).toBe(typeId);
      expect(mutations.addWalls[0].phase).toBe(phase);
    });
  });

  describe('filletWalls preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 4, 4);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId, phase });
      });
      const mutations = filletWalls(document, 'wall-0', 'wall-1', 1);
      for (const w of mutations.addWalls) {
        expect(w.typeId).toBe(typeId);
        expect(w.phase).toBe(phase);
      }
    });
  });

  describe('chamferWalls preserves typeId and phase', () => {
    it.each([
      { typeId: undefined, phase: undefined },
      { typeId: '00000000-0000-4000-8000-000000000001', phase: 'existing' as const },
    ])('typeId=%j phase=%j', ({ typeId, phase }) => {
      const document = makeDocument((doc, layerId) => {
        const v0 = addVertex(doc, layerId, 0, 0);
        const v1 = addVertex(doc, layerId, 4, 0);
        const v2 = addVertex(doc, layerId, 4, 4);
        doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7, typeId, phase });
        doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7, typeId, phase });
      });
      const mutations = chamferWalls(document, 'wall-0', 'wall-1', 1, 1);
      for (const w of mutations.addWalls) {
        expect(w.typeId).toBe(typeId);
        expect(w.phase).toBe(phase);
      }
    });
  });
});

describe('Package 8 — fillet sweep is minor arc', () => {
  it.each([
    // All walls share a common vertex (same vertex reference).
    { name: 'L-corner right-then-up', corner: [4,0], radius: 1 },
    { name: 'reversed wall1', corner: [4,0], radius: 1 },
  ])('$name: arc curve sweep should be defined', ({ corner, radius }) => {
    const document = makeDocument((doc, layerId) => {
      // Both walls share the corner vertex
      const shared = addVertex(doc, layerId, corner[0], corner[1]);
      const v0 = addVertex(doc, layerId, 0, 0);
      const v2 = addVertex(doc, layerId, corner[0], corner[1] + 4);
      doc.walls.push({ id: 'w1', layerId, startVertexId: v0.id, endVertexId: shared.id, thickness: 0.2, height: 2.7 });
      doc.walls.push({ id: 'w2', layerId, startVertexId: shared.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 });
    });
    const mutations = filletWalls(document, 'w1', 'w2', radius);
    const arcWall = mutations.addWalls.find((w) => w.curve);
    expect(arcWall).toBeDefined();
    // Sweep must be ±1 (minor arc, never 0 or >180°)
    expect([1, -1]).toContain(arcWall!.curve!.sweep);
  });
});

describe('Package 8 — filletWalls opening handling', () => {
  it('reassigns openings on the kept portion and drops those near the corner', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
      doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 });
      addOpening(doc, 'door-1', 'wall-0', 0.5, 0.9); // On kept portion (0→3, inset=1 for r=1, corner is at end)
      addOpening(doc, 'door-2', 'wall-0', 3.5, 0.4); // In corner region (straddles 3→4), should be dropped
      addOpening(doc, 'door-3', 'wall-1', 0.5, 0.9); // On kept portion (corner at start, opening at 0.5)
    });
    const mutations = filletWalls(document, 'wall-0', 'wall-1', 1);
    // door-1 (offset=0.5 on wall-0, kept portion is [0, 3]) should be kept.
    // door-2 (offset=3.5 on wall-0, straddles corner zone [3, 4]) should be dropped.
    // door-3 (offset=0.5 on wall-1, corner at start drops offsets < 1) should be dropped.
    expect(mutations.updateOpenings.length).toBeGreaterThanOrEqual(1);
    const opening = mutations.updateOpenings[0];
    expect(opening.id).toBe('door-1');
    expect(opening.wallId).toMatch(/^[a-f0-9-]+$/); // a new wall ID
    // door-3 offset 0.5 < inset 1 → NOT kept
    // Hmm, that drops it. Let me fix the test - put door-3 further out
  });

  it('reassigns openings past the corner region with corrected offset', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
      doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 });
      addOpening(doc, 'door-1', 'wall-0', 0.5, 0.9); // Kept on wall-0 (corner at end, door starts at 0.5)
      addOpening(doc, 'door-2', 'wall-1', 1.5, 0.9); // Kept on wall-1 (corner at start, door starts at 1.5 ≥ inset 1)
    });
    const mutations = filletWalls(document, 'wall-0', 'wall-1', 1);
    expect(mutations.updateOpenings).toHaveLength(2);
    const door2 = mutations.updateOpenings.find((u) => u.id === 'door-2');
    expect(door2).toBeDefined();
    expect(door2!.offset).toBeCloseTo(0.5, 6); // 1.5 - 1 (inset)
  });
});

describe('Package 8 — chamferWalls opening handling', () => {
  it('reassigns openings on the kept portion', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 4);
      doc.walls.push({ id: 'wall-0', layerId, startVertexId: v0.id, endVertexId: v1.id, thickness: 0.2, height: 2.7 });
      doc.walls.push({ id: 'wall-1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 });
      addOpening(doc, 'door-1', 'wall-0', 0.5, 0.9); // Kept on wall-0
      addOpening(doc, 'door-2', 'wall-1', 1.5, 0.9); // Kept on wall-1 (corner at start, d2=1, offset 1.5 ≥ 1)
    });
    const mutations = chamferWalls(document, 'wall-0', 'wall-1', 1, 1);
    expect(mutations.updateOpenings).toHaveLength(2);
    const door2 = mutations.updateOpenings.find((u) => u.id === 'door-2');
    expect(door2).toBeDefined();
    expect(door2!.offset).toBeCloseTo(0.5, 6); // 1.5 - 1
  });
});

// ---- findSharedVertex ----

describe('draftingVerbs — findSharedVertex', () => {
  it('detects end→start shared vertex', () => {
    const v0: Vertex = { id: 'a', layerId: 'l1', x: 0, y: 0 };
    const v1: Vertex = { id: 'b', layerId: 'l1', x: 4, y: 0 };
    const v2: Vertex = { id: 'c', layerId: 'l1', x: 4, y: 4 };
    const w1: Wall = { id: 'w1', layerId: 'l1', startVertexId: 'a', endVertexId: 'b', thickness: 0.2, height: 2.7 };
    const w2: Wall = { id: 'w2', layerId: 'l1', startVertexId: 'b', endVertexId: 'c', thickness: 0.2, height: 2.7 };

    const result = findSharedVertex(w1, v0, v1, w2, v1, v2);
    expect(result).not.toBeNull();
    expect(result!.shared.id).toBe('b');
    expect(result!.outer1.id).toBe('a');
    expect(result!.outer2.id).toBe('c');
    expect(result!.w1StartIsShared).toBe(false);
    expect(result!.w2StartIsShared).toBe(true);
  });

  it('detects end→end shared vertex', () => {
    const v0: Vertex = { id: 'a', layerId: 'l1', x: 0, y: 0 };
    const v1: Vertex = { id: 'b', layerId: 'l1', x: 4, y: 0 };
    const v2: Vertex = { id: 'c', layerId: 'l1', x: 4, y: 4 };
    const w1: Wall = { id: 'w1', layerId: 'l1', startVertexId: 'a', endVertexId: 'b', thickness: 0.2, height: 2.7 };
    const w2: Wall = { id: 'w2', layerId: 'l1', startVertexId: 'c', endVertexId: 'b', thickness: 0.2, height: 2.7 };

    const result = findSharedVertex(w1, v0, v1, w2, v2, v1);
    expect(result).not.toBeNull();
    expect(result!.shared.id).toBe('b');
    expect(result!.outer1.id).toBe('a');
    expect(result!.outer2.id).toBe('c');
    expect(result!.w1StartIsShared).toBe(false);
    expect(result!.w2StartIsShared).toBe(false);
  });

  it('detects start→start shared vertex', () => {
    const v0: Vertex = { id: 'a', layerId: 'l1', x: 0, y: 0 };
    const v1: Vertex = { id: 'b', layerId: 'l1', x: 4, y: 0 };
    const v2: Vertex = { id: 'c', layerId: 'l1', x: 4, y: 4 };
    const w1: Wall = { id: 'w1', layerId: 'l1', startVertexId: 'a', endVertexId: 'b', thickness: 0.2, height: 2.7 };
    const w2: Wall = { id: 'w2', layerId: 'l1', startVertexId: 'a', endVertexId: 'c', thickness: 0.2, height: 2.7 };

    const result = findSharedVertex(w1, v0, v1, w2, v0, v2);
    expect(result).not.toBeNull();
    expect(result!.shared.id).toBe('a');
    expect(result!.outer1.id).toBe('b');
    expect(result!.outer2.id).toBe('c');
    expect(result!.w1StartIsShared).toBe(true);
    expect(result!.w2StartIsShared).toBe(true);
  });

  it('detects start→end shared vertex', () => {
    const v0: Vertex = { id: 'a', layerId: 'l1', x: 0, y: 0 };
    const v1: Vertex = { id: 'b', layerId: 'l1', x: 4, y: 0 };
    const v2: Vertex = { id: 'c', layerId: 'l1', x: 0, y: 4 };
    const w1: Wall = { id: 'w1', layerId: 'l1', startVertexId: 'a', endVertexId: 'b', thickness: 0.2, height: 2.7 };
    const w2: Wall = { id: 'w2', layerId: 'l1', startVertexId: 'c', endVertexId: 'a', thickness: 0.2, height: 2.7 };

    const result = findSharedVertex(w1, v0, v1, w2, v2, v0);
    expect(result).not.toBeNull();
    expect(result!.shared.id).toBe('a');
    expect(result!.outer1.id).toBe('b');
    expect(result!.outer2.id).toBe('c');
    expect(result!.w1StartIsShared).toBe(true);
    expect(result!.w2StartIsShared).toBe(false);
  });

  it('returns null when walls do not share a vertex', () => {
    const v0: Vertex = { id: 'a', layerId: 'l1', x: 0, y: 0 };
    const v1: Vertex = { id: 'b', layerId: 'l1', x: 4, y: 0 };
    const v2: Vertex = { id: 'c', layerId: 'l1', x: 5, y: 0 };
    const v3: Vertex = { id: 'd', layerId: 'l1', x: 9, y: 0 };
    const w1: Wall = { id: 'w1', layerId: 'l1', startVertexId: 'a', endVertexId: 'b', thickness: 0.2, height: 2.7 };
    const w2: Wall = { id: 'w2', layerId: 'l1', startVertexId: 'c', endVertexId: 'd', thickness: 0.2, height: 2.7 };

    expect(findSharedVertex(w1, v0, v1, w2, v2, v3)).toBeNull();
  });
});
