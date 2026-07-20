import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { roomArea, roomPerimeter, roomCentroid, reconcileRooms, computeRoomGeometry } from './rooms';
import type { ProjectDocument, Room } from './model';
import type { Vec2 } from '../geometry/vector';

function makePoint(x: number, y: number): Vec2 & { id: string; layerId: string } {
  return { id: createId(), layerId: 'layer-1', x, y };
}

function makeWall(startVertexId: string, endVertexId: string, id?: string) {
  return { id: id ?? createId(), layerId: 'layer-1', startVertexId, endVertexId, thickness: 0.2, height: 2.7 };
}

describe('room utilities', () => {
  describe('roomArea', () => {
    it('computes the shoelace area of a 4×3 rectangle', () => {
      const pts: Vec2[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
      expect(roomArea(pts)).toBeCloseTo(12, 10);
    });

    it('returns 0 for a degenerate (collinear) polygon', () => {
      const pts: Vec2[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 0 }];
      expect(roomArea(pts)).toBe(0);
    });
  });

  describe('roomPerimeter', () => {
    it('computes the perimeter of a 4×3 rectangle', () => {
      const pts: Vec2[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
      expect(roomPerimeter(pts)).toBeCloseTo(14, 10);
    });
  });

  describe('roomCentroid', () => {
    it('finds the centroid of a 4×3 rectangle', () => {
      const pts: Vec2[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
      const c = roomCentroid(pts);
      expect(c.x).toBeCloseTo(2, 10);
      expect(c.y).toBeCloseTo(1.5, 10);
    });
  });

  describe('reconcileRooms', () => {
    function makeDocument(vts: ReturnType<typeof makePoint>[], wls: ReturnType<typeof makeWall>[]) {
      const doc = createDefaultProject('Test');
      doc.layers[0].id = 'layer-1';
      return {
        ...doc,
        vertices: vts,
        walls: wls,
        layers: doc.layers,
      } as unknown as ProjectDocument;
    }

    it('creates a room for a simple closed wall loop', () => {
      const v1 = makePoint(0, 0); const v2 = makePoint(4, 0); const v3 = makePoint(4, 3); const v4 = makePoint(0, 3);
      const w1 = makeWall(v1.id, v2.id);
      const w2 = makeWall(v2.id, v3.id);
      const w3 = makeWall(v3.id, v4.id);
      const w4 = makeWall(v4.id, v1.id);
      const rooms = reconcileRooms([], makeDocument([v1, v2, v3, v4], [w1, w2, w3, w4]));
      expect(rooms).toHaveLength(1);
      expect(rooms[0].name).toBe('Room 1');
      expect(rooms[0].layerId).toBe('layer-1');
      expect(rooms[0].fill).toBeNull();
    });

    it('matches persisted rooms to extracted faces by wallId overlap', () => {
      const v1 = makePoint(0, 0); const v2 = makePoint(4, 0); const v3 = makePoint(4, 3); const v4 = makePoint(0, 3);
      const w1 = makeWall(v1.id, v2.id);
      const w2 = makeWall(v2.id, v3.id);
      const w3 = makeWall(v3.id, v4.id);
      const w4 = makeWall(v4.id, v1.id);
      const doc = makeDocument([v1, v2, v3, v4], [w1, w2, w3, w4]);

      // Pre-populate a room that should match the extracted face.
      const persistedRoom: Room = {
        id: createId(),
        layerId: 'layer-1',
        name: 'Living Room',
        fill: '#ff0000',
        materialTag: 'wood',
        ceilingHeight: null,
        wallIds: [w1.id, w2.id, w3.id, w4.id],
        labelPosition: { x: 2, y: 1.5 },
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      };

      const rooms = reconcileRooms([persistedRoom], doc);
      expect(rooms).toHaveLength(1);
      // The matched room keeps its identity.
      expect(rooms[0].id).toBe(persistedRoom.id);
      expect(rooms[0].name).toBe('Living Room');
      expect(rooms[0].fill).toBe('#ff0000');
      expect(rooms[0].materialTag).toBe('wood');
    });

    it('creates new rooms for unmatched extracted faces', () => {
      // Two disjoint rectangles.
      const doc = createDefaultProject('Double') as unknown as ProjectDocument;
      doc.layers[0].id = 'layer-1';
      const v1 = makePoint(0, 0); const v2 = makePoint(4, 0); const v3 = makePoint(4, 3); const v4 = makePoint(0, 3);
      const v5 = makePoint(6, 0); const v6 = makePoint(10, 0); const v7 = makePoint(10, 3); const v8 = makePoint(6, 3);
      doc.vertices = [v1, v2, v3, v4, v5, v6, v7, v8];
      doc.walls = [
        makeWall(v1.id, v2.id, 'w1'), makeWall(v2.id, v3.id, 'w2'), makeWall(v3.id, v4.id, 'w3'), makeWall(v4.id, v1.id, 'w4'),
        makeWall(v5.id, v6.id, 'w5'), makeWall(v6.id, v7.id, 'w6'), makeWall(v7.id, v8.id, 'w7'), makeWall(v8.id, v5.id, 'w8'),
      ];

      const rooms = reconcileRooms([], doc);
      expect(rooms).toHaveLength(2);
      expect(rooms[0].name).toBe('Room 1');
      expect(rooms[1].name).toBe('Room 2');
    });

    it('preserves orphaned persisted rooms (no matching face)', () => {
      const v1 = makePoint(0, 0); const v2 = makePoint(4, 0); const v3 = makePoint(4, 3); const v4 = makePoint(0, 3);
      const w1 = makeWall(v1.id, v2.id);
      const w2 = makeWall(v2.id, v3.id);
      const w3 = makeWall(v3.id, v4.id);
      const w4 = makeWall(v4.id, v1.id);
      const doc = makeDocument([v1, v2, v3, v4], [w1, w2, w3, w4]);

      // Orphan room with wallIds that don't match any face.
      const orphan: Room = {
        id: createId(),
        layerId: 'layer-1',
        name: 'Orphan',
        fill: null,
        materialTag: null,
        ceilingHeight: null,
        wallIds: ['nonexistent'],
        labelPosition: { x: 0, y: 0 },
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      };

      const rooms = reconcileRooms([orphan], doc);
      // Orphan is kept alongside the new matched room.
      expect(rooms).toHaveLength(2);
      expect(rooms.some((r) => r.id === orphan.id)).toBe(true);
    });

    it('returns empty when no walls exist', () => {
      const doc = createDefaultProject() as unknown as ProjectDocument;
      const rooms = reconcileRooms([], doc);
      expect(rooms).toEqual([]);
    });
  });

  describe('computeRoomGeometry', () => {
    it('computes points, area, and perimeter for a room with valid wallIds', () => {
      const doc = createDefaultProject() as unknown as ProjectDocument;
      doc.layers[0].id = 'layer-1';
      const v1 = makePoint(0, 0); const v2 = makePoint(4, 0); const v3 = makePoint(4, 3); const v4 = makePoint(0, 3);
      doc.vertices = [v1, v2, v3, v4];
      const w1 = makeWall(v1.id, v2.id);
      const w2 = makeWall(v2.id, v3.id);
      const w3 = makeWall(v3.id, v4.id);
      const w4 = makeWall(v4.id, v1.id);
      doc.walls = [w1, w2, w3, w4];

      const room: Room = {
        id: createId(),
        layerId: 'layer-1',
        name: 'Test',
        fill: null,
        materialTag: null,
        ceilingHeight: null,
        wallIds: [w1.id, w2.id, w3.id, w4.id],
        labelPosition: null,
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      };

      const result = computeRoomGeometry(room, doc);
      expect(result).not.toBeNull();
      expect(result!.points).toHaveLength(4);
      expect(result!.area).toBeCloseTo(12, 10);
      expect(result!.perimeter).toBeCloseTo(14, 10);
    });

    it('returns null when wallIds are invalid', () => {
      const doc = createDefaultProject() as unknown as ProjectDocument;
      const room: Room = {
        id: createId(),
        layerId: 'layer-1',
        name: 'Bad',
        fill: null,
        materialTag: null,
        ceilingHeight: null,
        wallIds: ['nonexistent'],
        labelPosition: null,
        hatchPattern: 'none',
        hatchScale: 1,
        hatchColor: null,
      };
      expect(computeRoomGeometry(room, doc)).toBeNull();
    });
  });
});
