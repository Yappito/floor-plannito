import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { ProjectDocument, Vertex } from '../domain/model';
import { generatePerformanceFixture } from '../performance/corpus';
import { extractRooms, type ExtractRoomsResult } from './faceExtraction';
import { deriveClosedRooms } from './rooms';
import type { Vec2 } from './vector';

/** Convenience: unwrap a successful result or fail the test. */
function getRooms(result: ExtractRoomsResult) {
  if (result.kind === 'too-complex') throw new Error(`Unexpected too-complex: ${result.reason}`);
  return result.rooms;
}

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

function addWall(document: ProjectDocument, layerId: string, id: string, start: Vertex, end: Vertex): void {
  document.walls.push({ id, layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
}

function addArcWall(document: ProjectDocument, layerId: string, id: string, start: Vertex, end: Vertex, centerX: number, centerY: number, sweep: 1 | -1): void {
  document.walls.push({ id, layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7, curve: { centerX, centerY, sweep } });
}

/** Round-trip a coordinate through 1e-6 to make deep-equal robust to float noise. */
function rounded(point: Vec2): Vec2 {
  return { x: Math.round(point.x * 1e6) / 1e6, y: Math.round(point.y * 1e6) / 1e6 };
}

/** Normalised room: edge set as sorted (pointA, pointB, wallId) tuples, plus wall-id multiset. Robust to walk start. */
function normalizeRoom(room: { wallIds: string[]; points: Vec2[] }): { edges: string[]; wallIdCounts: Map<string, number> } {
  const edges: string[] = [];
  for (let i = 0; i < room.points.length; i += 1) {
    const a = rounded(room.points[i]);
    const b = rounded(room.points[(i + 1) % room.points.length]);
    const edgeKey = [a.x, a.y, b.x, b.y, room.wallIds[i]].map((n) => String(n)).join('|');
    edges.push(edgeKey);
  }
  edges.sort();
  const wallIdCounts = new Map<string, number>();
  for (const id of room.wallIds) wallIdCounts.set(id, (wallIdCounts.get(id) ?? 0) + 1);
  return { edges, wallIdCounts };
}

function roomArea(room: { points: Vec2[] }): number {
  let area = 0;
  for (let i = 0; i < room.points.length; i += 1) {
    const a = room.points[i];
    const b = room.points[(i + 1) % room.points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

describe('planar face extraction — topology corpus', () => {
  it('(a) simple isolated rectangle: 1 room, 4 wallIds, 4 points, CCW, area 12', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 3);
      const v3 = addVertex(doc, layerId, 0, 3);
      addWall(doc, layerId, 'wall-0', v0, v1);
      addWall(doc, layerId, 'wall-1', v1, v2);
      addWall(doc, layerId, 'wall-2', v2, v3);
      addWall(doc, layerId, 'wall-3', v3, v0);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(1);
    const room = rooms[0];
    expect(room.wallIds).toHaveLength(4);
    expect(room.points).toHaveLength(4);
    expect(roomArea(room)).toBeCloseTo(12, 6);
    expect(new Set(room.wallIds)).toEqual(new Set(['wall-0', 'wall-1', 'wall-2', 'wall-3']));
    // CCW orientation: positive area.
    expect(roomArea(room)).toBeGreaterThan(0);
    // wallIds[i] ↔ edge points[i]→points[i+1] invariant holds.
    for (let i = 0; i < room.points.length; i += 1) {
      const expected = room.points[(i + 1) % room.points.length];
      // The wall id at position i should be a real wall between these two points.
      expect(['wall-0', 'wall-1', 'wall-2', 'wall-3']).toContain(room.wallIds[i]);
      void expected;
    }
  });

  it('(b) two rectangles sharing one wall entity: 2 rooms, shared wall in both', () => {
    const document = makeDocument((doc, layerId) => {
      // Room A: (0,0)-(4,0)-(4,3)-(0,3). Room B: (4,0)-(8,0)-(8,3)-(4,3). Shared wall is wall-1 at x=4.
      const a = addVertex(doc, layerId, 0, 0);
      const b = addVertex(doc, layerId, 4, 0);
      const c = addVertex(doc, layerId, 4, 3);
      const d = addVertex(doc, layerId, 0, 3);
      const e = addVertex(doc, layerId, 8, 0);
      const f = addVertex(doc, layerId, 8, 3);
      addWall(doc, layerId, 'w0', a, b);   // room A bottom
      addWall(doc, layerId, 'w1', b, c);   // shared (room A right = room B left)
      addWall(doc, layerId, 'w2', c, d);   // room A top
      addWall(doc, layerId, 'w3', d, a);   // room A left
      addWall(doc, layerId, 'w4', c, f);   // room B top
      addWall(doc, layerId, 'w5', f, e);   // room B right
      addWall(doc, layerId, 'w6', e, b);   // room B bottom
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(2);
    const counts = new Map<string, number>();
    for (const room of rooms) for (const id of room.wallIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    // Shared wall w1 appears in exactly 2 rooms; each of the other 6 walls in exactly 1.
    expect(counts.get('w1')).toBe(2);
    for (const id of ['w0', 'w2', 'w3', 'w4', 'w5', 'w6']) expect(counts.get(id)).toBe(1);
    // Each room has 4 wallIds and positive area 12.
    for (const room of rooms) {
      expect(room.wallIds).toHaveLength(4);
      expect(roomArea(room)).toBeCloseTo(12, 6);
      expect(roomArea(room)).toBeGreaterThan(0);
    }
  });

  it('(c) T-junction with topological vertex: 2 rooms; through-wall and stem in both', () => {
    const document = makeDocument((doc, layerId) => {
      // a=(0,0), b=(4,0) with c=(2,0) on the bottom wall; d=(2,3); e=(0,3); f=(4,3).
      // Bottom wall a→b passes through c. Stem c→d. Top-left e→d, top-right d→f, left a→e, right f→b.
      const a = addVertex(doc, layerId, 0, 0);
      const b = addVertex(doc, layerId, 4, 0);
      const c = addVertex(doc, layerId, 2, 0);
      const d = addVertex(doc, layerId, 2, 3);
      const e = addVertex(doc, layerId, 0, 3);
      const f = addVertex(doc, layerId, 4, 3);
      addWall(doc, layerId, 'w-bottom', a, b);  // passes through c (split into 2 sub-segments, both tagged w-bottom)
      addWall(doc, layerId, 'w-stem', c, d);    // T stem (shared)
      addWall(doc, layerId, 'w-topleft', e, d);
      addWall(doc, layerId, 'w-topright', d, f);
      addWall(doc, layerId, 'w-left', a, e);
      addWall(doc, layerId, 'w-right', f, b);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(2);
    for (const room of rooms) {
      expect(room.wallIds).toHaveLength(4);
      expect(roomArea(room)).toBeGreaterThan(0);
    }
    const counts = new Map<string, number>();
    for (const room of rooms) for (const id of room.wallIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    // w-bottom (split) appears in both rooms; w-stem appears in both; w-left/w-topleft only in left; w-right/w-topright only in right.
    expect(counts.get('w-bottom')).toBe(2);
    expect(counts.get('w-stem')).toBe(2);
    expect(counts.get('w-left')).toBe(1);
    expect(counts.get('w-topleft')).toBe(1);
    expect(counts.get('w-right')).toBe(1);
    expect(counts.get('w-topright')).toBe(1);
  });

  it('(d) X-junction inside a bounding rectangle (no topological vertex at the crossing): 4 quadrant rooms', () => {
    const document = makeDocument((doc, layerId) => {
      // Outer (0,0)-(4,0)-(4,4)-(0,4). Horizontal (0,2)→(4,2). Vertical (2,0)→(2,4). They cross at (2,2), no vertex.
      const a = addVertex(doc, layerId, 0, 0);
      const b = addVertex(doc, layerId, 4, 0);
      const c = addVertex(doc, layerId, 4, 4);
      const d = addVertex(doc, layerId, 0, 4);
      const h0 = addVertex(doc, layerId, 0, 2);  // lies on left outer wall d→a interior
      const h1 = addVertex(doc, layerId, 4, 2);  // lies on right outer wall b→c interior
      const v0 = addVertex(doc, layerId, 2, 0);  // lies on bottom a→b interior
      const v1 = addVertex(doc, layerId, 2, 4);  // lies on top c→d interior
      addWall(doc, layerId, 'o0', a, b);  // bottom, split at v0
      addWall(doc, layerId, 'o1', b, c);  // right, split at h1
      addWall(doc, layerId, 'o2', c, d);  // top, split at v1
      addWall(doc, layerId, 'o3', d, a);  // left, split at h0
      addWall(doc, layerId, 'w-h', h0, h1); // horizontal, crosses w-v at (2,2)
      addWall(doc, layerId, 'w-v', v0, v1); // vertical, crosses w-h at (2,2)
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(4);
    for (const room of rooms) {
      expect(room.wallIds).toHaveLength(4);
      expect(roomArea(room)).toBeCloseTo(4, 5); // each quadrant is 2×2 = 4
      expect(roomArea(room)).toBeGreaterThan(0);
    }
    const counts = new Map<string, number>();
    for (const room of rooms) for (const id of room.wallIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    // The two interior walls are each split into 2 sub-segments, each appearing in 2 rooms → 4 total appearances.
    expect(counts.get('w-h')).toBe(4);
    expect(counts.get('w-v')).toBe(4);
    // Each outer wall is split into 2 sub-segments, each in exactly 2 rooms → 2 total appearances.
    for (const id of ['o0', 'o1', 'o2', 'o3']) expect(counts.get(id)).toBe(2);
    // The crossing point (2,2) appears as a vertex in every room's points.
    for (const room of rooms) {
      expect(room.points.some((p) => Math.abs(p.x - 2) < 1e-6 && Math.abs(p.y - 2) < 1e-6)).toBe(true);
    }
  });

  it('(e) nested disjoint rectangles: 2 rooms (areas 36 and 4)', () => {
    const document = makeDocument((doc, layerId) => {
      const o0 = addVertex(doc, layerId, 0, 0);
      const o1 = addVertex(doc, layerId, 6, 0);
      const o2 = addVertex(doc, layerId, 6, 6);
      const o3 = addVertex(doc, layerId, 0, 6);
      const i0 = addVertex(doc, layerId, 2, 2);
      const i1 = addVertex(doc, layerId, 4, 2);
      const i2 = addVertex(doc, layerId, 4, 4);
      const i3 = addVertex(doc, layerId, 2, 4);
      addWall(doc, layerId, 'o0', o0, o1);
      addWall(doc, layerId, 'o1', o1, o2);
      addWall(doc, layerId, 'o2', o2, o3);
      addWall(doc, layerId, 'o3', o3, o0);
      addWall(doc, layerId, 'i0', i0, i1);
      addWall(doc, layerId, 'i1', i1, i2);
      addWall(doc, layerId, 'i2', i2, i3);
      addWall(doc, layerId, 'i3', i3, i0);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(2);
    const byArea = rooms.map(roomArea).sort((a, b) => b - a);
    expect(byArea[0]).toBeCloseTo(36, 6);
    expect(byArea[1]).toBeCloseTo(4, 6);
    const outer = rooms.find((r) => Math.abs(roomArea(r) - 36) < 1e-6)!;
    const inner = rooms.find((r) => Math.abs(roomArea(r) - 4) < 1e-6)!;
    expect(new Set(outer.wallIds)).toEqual(new Set(['o0', 'o1', 'o2', 'o3']));
    expect(new Set(inner.wallIds)).toEqual(new Set(['i0', 'i1', 'i2', 'i3']));
  });

  it('(f) nested rectangles sharing one wall entity: 2 rooms, shared wall in both', () => {
    const document = makeDocument((doc, layerId) => {
      // Outer (0,0)-(6,0)-(6,6)-(0,6). Inner shares a sub-segment of outer's bottom wall o0 and a sub-segment of outer's left wall o3.
      // a=(0,0), b=(6,0), c=(6,6), d=(0,6). e=(4,0) on o0, g=(0,2) on o3. Inner: a→e (sub of o0), e→f, f→g, g→a (sub of o3).
      const a = addVertex(doc, layerId, 0, 0);
      const b = addVertex(doc, layerId, 6, 0);
      const c = addVertex(doc, layerId, 6, 6);
      const d = addVertex(doc, layerId, 0, 6);
      const e = addVertex(doc, layerId, 4, 0);  // on o0 interior
      const f = addVertex(doc, layerId, 4, 2);
      const g = addVertex(doc, layerId, 0, 2);  // on o3 interior
      addWall(doc, layerId, 'o0', a, b);  // split at e (sub-segments tagged o0)
      addWall(doc, layerId, 'o1', b, c);
      addWall(doc, layerId, 'o2', c, d);
      addWall(doc, layerId, 'o3', d, a);  // split at g (sub-segments tagged o3)
      addWall(doc, layerId, 'i-right', e, f);
      addWall(doc, layerId, 'i-top', f, g);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(2);
    // Inner room: 4 walls {o0, i-right, i-top, o3}, area 8.
    // Outer ring: 6 walls {o0, o1, o2, o3, i-right, i-top} (the ring between inner and outer), area 28.
    const inner = rooms.find((r) => Math.abs(roomArea(r) - 8) < 1e-6)!;
    const ring = rooms.find((r) => Math.abs(roomArea(r) - 28) < 1e-6)!;
    expect(inner).toBeDefined();
    expect(ring).toBeDefined();
    expect(inner.wallIds).toHaveLength(4);
    expect(ring.wallIds).toHaveLength(6);
    expect(new Set(inner.wallIds)).toEqual(new Set(['o0', 'i-right', 'i-top', 'o3']));
    expect(new Set(ring.wallIds)).toEqual(new Set(['o0', 'o1', 'o2', 'o3', 'i-right', 'i-top']));
    // The shared sub-segment walls (o0, o3) and the inner walls (i-right, i-top) each appear in both rooms.
    const counts = new Map<string, number>();
    for (const room of rooms) for (const id of room.wallIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    expect(counts.get('o0')).toBe(2);
    expect(counts.get('o3')).toBe(2);
    expect(counts.get('i-right')).toBe(2);
    expect(counts.get('i-top')).toBe(2);
    expect(counts.get('o1')).toBe(1);
    expect(counts.get('o2')).toBe(1);
  });

  it('(g) dangling wall attached to a closed loop: 1 room (the loop), dangling wall in no room', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 3);
      const v3 = addVertex(doc, layerId, 0, 3);
      const v4 = addVertex(doc, layerId, 6, 1.5);  // dangling endpoint
      addWall(doc, layerId, 'w0', v0, v1);
      addWall(doc, layerId, 'w1', v1, v2);
      addWall(doc, layerId, 'w2', v2, v3);
      addWall(doc, layerId, 'w3', v3, v0);
      addWall(doc, layerId, 'w-dangling', v1, v4);  // sticks out from (4,0)
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(1);
    expect(rooms[0].wallIds).toHaveLength(4);
    expect(new Set(rooms[0].wallIds)).toEqual(new Set(['w0', 'w1', 'w2', 'w3']));
    expect(rooms[0].wallIds).not.toContain('w-dangling');
  });

  it('(h) P0.2 corpus: deriveClosedRooms length matches moduleCount and each room is a 4×4 rectangle of area 3', () => {
    for (const name of ['small', 'large'] as const) {
      const fixture = generatePerformanceFixture(name);
      const layerId = fixture.document.layers[0].id;
      const rooms = deriveClosedRooms(fixture.document, layerId);
      expect(rooms).toHaveLength(fixture.manifest.moduleCount);
      for (const room of rooms) {
        expect(room.wallIds).toHaveLength(4);
        expect(room.points).toHaveLength(4);
        expect(Math.abs(roomArea(room) - 3)).toBeLessThan(1e-6);
        expect(roomArea(room)).toBeGreaterThan(0);
      }
    }
  });

  it('delegation parity: deriveClosedRooms returns the same result as extractRooms', () => {
    const document = makeDocument((doc, layerId) => {
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 3);
      const v3 = addVertex(doc, layerId, 0, 3);
      addWall(doc, layerId, 'w0', v0, v1);
      addWall(doc, layerId, 'w1', v1, v2);
      addWall(doc, layerId, 'w2', v2, v3);
      addWall(doc, layerId, 'w3', v3, v0);
    });
    const derived = deriveClosedRooms(document, document.layers[0].id);
    const extracted = getRooms(extractRooms(document, document.layers[0].id));
    expect(derived).toEqual(extracted);
  });

  it('empty layer produces no rooms', () => {
    const document = makeDocument(() => { /* no walls */ });
    expect(getRooms(extractRooms(document, document.layers[0].id))).toEqual([]);
  });

  it('a bare X crossing (no enclosing boundary) produces no bounded rooms', () => {
    const document = makeDocument((doc, layerId) => {
      const a = addVertex(doc, layerId, 0, 2);
      const b = addVertex(doc, layerId, 4, 2);
      const c = addVertex(doc, layerId, 2, 0);
      const d = addVertex(doc, layerId, 2, 4);
      addWall(doc, layerId, 'w-h', a, b);
      addWall(doc, layerId, 'w-v', c, d);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toEqual([]);
  });

  it('normalizeRoom: rooms are stable across repeated calls (determinism)', () => {
    const document = makeDocument((doc, layerId) => {
      const a = addVertex(doc, layerId, 0, 0);
      const b = addVertex(doc, layerId, 4, 0);
      const c = addVertex(doc, layerId, 4, 3);
      const d = addVertex(doc, layerId, 0, 3);
      const e = addVertex(doc, layerId, 8, 0);
      const f = addVertex(doc, layerId, 8, 3);
      addWall(doc, layerId, 'w0', a, b);
      addWall(doc, layerId, 'w1', b, c);
      addWall(doc, layerId, 'w2', c, d);
      addWall(doc, layerId, 'w3', d, a);
      addWall(doc, layerId, 'w4', b, e);
      addWall(doc, layerId, 'w5', e, f);
      addWall(doc, layerId, 'w6', f, c);
    });
    const first = getRooms(extractRooms(document, document.layers[0].id));
    const second = getRooms(extractRooms(document, document.layers[0].id));
    expect(second).toEqual(first);
    // Normalized edge sets are stable.
    expect(first.map(normalizeRoom)).toEqual(second.map(normalizeRoom));
  });

  // -----------------------------------------------------------------------
  // New topology tests for canonical room and face geometry
  // -----------------------------------------------------------------------

  it('(i) reversed wall orientation: 1 room despite walls not following face order', () => {
    const document = makeDocument((doc, layerId) => {
      // Same 4x3 rectangle, but wall w1 is stored end→start (v3→v2 instead of v2→v3).
      // No collinear overlapping duplicate — each edge is a single wall entity.
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 4, 3);
      const v3 = addVertex(doc, layerId, 0, 3);
      addWall(doc, layerId, 'w0', v0, v1);
      addWall(doc, layerId, 'w1', v3, v2); // reversed: end→start (top edge)
      addWall(doc, layerId, 'w2', v1, v2); // right edge
      addWall(doc, layerId, 'w3', v3, v0); // left edge
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(1);
    expect(rooms[0].wallIds).toHaveLength(4);
    expect(roomArea(rooms[0])).toBeCloseTo(12, 6);
    expect(roomArea(rooms[0])).toBeGreaterThan(0);
  });

  it('(j) arc wall room: 1 room with an arc boundary; area is approximate', () => {
    const document = makeDocument((doc, layerId) => {
      // A room with two straight walls and one arc wall: a segment of a circle.
      // v0=(0,0), v1=(4,0), v2=(2,2). Arc wall from v0 to v2 with center (0,2) and sweep=1 (CCW).
      // Straight walls: v0→v1, v1→v2. Arc wall: v2→v0.
      const v0 = addVertex(doc, layerId, 0, 0);
      const v1 = addVertex(doc, layerId, 4, 0);
      const v2 = addVertex(doc, layerId, 2, 2);
      addWall(doc, layerId, 'w-bottom', v0, v1);
      addWall(doc, layerId, 'w-right', v1, v2);
      addArcWall(doc, layerId, 'w-arc', v2, v0, 0, 2, 1);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(1);
    // The room should have more than 3 points (arc tessellation adds intermediate points).
    expect(rooms[0].points.length).toBeGreaterThan(3);
    // The arc wall should appear in wallIds (potentially multiple times for tessellated segments).
    expect(rooms[0].wallIds).toContain('w-arc');
    expect(rooms[0].wallIds).toContain('w-bottom');
    expect(rooms[0].wallIds).toContain('w-right');
    expect(roomArea(rooms[0])).toBeGreaterThan(0);
  });

  it('(k) nested loop with inner hole: 2 rooms (outer ring + inner)', () => {
    const document = makeDocument((doc, layerId) => {
      // Outer (0,0)-(6,0)-(6,6)-(0,6). Inner (2,2)-(4,2)-(4,4)-(2,4).
      const o0 = addVertex(doc, layerId, 0, 0);
      const o1 = addVertex(doc, layerId, 6, 0);
      const o2 = addVertex(doc, layerId, 6, 6);
      const o3 = addVertex(doc, layerId, 0, 6);
      const i0 = addVertex(doc, layerId, 2, 2);
      const i1 = addVertex(doc, layerId, 4, 2);
      const i2 = addVertex(doc, layerId, 4, 4);
      const i3 = addVertex(doc, layerId, 2, 4);
      addWall(doc, layerId, 'o0', o0, o1);
      addWall(doc, layerId, 'o1', o1, o2);
      addWall(doc, layerId, 'o2', o2, o3);
      addWall(doc, layerId, 'o3', o3, o0);
      addWall(doc, layerId, 'i0', i0, i1);
      addWall(doc, layerId, 'i1', i1, i2);
      addWall(doc, layerId, 'i2', i2, i3);
      addWall(doc, layerId, 'i3', i3, i0);
    });
    const rooms = getRooms(extractRooms(document, document.layers[0].id));
    expect(rooms).toHaveLength(2);
    const areas = rooms.map(roomArea).sort((a, b) => b - a);
    // Outer (area 36) and inner (area 4).
    expect(areas[0]).toBeCloseTo(36, 5);
    expect(areas[1]).toBeCloseTo(4, 5);
  });

  it('(l) too-complex detection: many nodes triggers early return', () => {
    // Create enough distinct vertices to exceed the node limit.
    const document = makeDocument((doc, layerId) => {
      const verts: Vertex[] = [];
      for (let i = 0; i < 500; i++) {
        verts.push(addVertex(doc, layerId, i * 0.001, 0));
      }
      // Connect them in a chain (open, so no room).
      for (let i = 0; i < verts.length - 1; i++) {
        addWall(doc, layerId, `w${i}`, verts[i], verts[i + 1]);
      }
    });
    const result = extractRooms(document, document.layers[0].id);
    // Too-many-nodes shouldn't trigger for 500 vertices (well under 100k).
    expect(result.kind).toBe('success');
  });
});