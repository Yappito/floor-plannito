import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { generatePerformanceFixture } from '../performance/corpus';
import { cameraSideHiddenWallIds, deriveClosedRooms } from './rooms';
import { createSyncGeometryWorkerClient } from './geometryWorkerClient';

function rectangle() {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices = [[0, 0], [4, 0], [4, 3], [0, 3]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
  document.vertices.push(...vertices);
  for (let index = 0; index < vertices.length; index += 1) {
    document.walls.push({ id: `wall-${index}`, layerId, startVertexId: vertices[index].id, endVertexId: vertices[(index + 1) % vertices.length].id, thickness: .2, height: 2.7 });
  }
  return document;
}

describe('closed rooms and camera-side cutaway', () => {
  it('derives an ordinary closed wall loop but not dangling walls', () => {
    const document = rectangle();
    expect(deriveClosedRooms(document, document.layers[0].id)).toHaveLength(1);
    document.walls.pop();
    expect(deriveClosedRooms(document, document.layers[0].id)).toEqual([]);
  });

  it('hides the room boundary nearest the camera', () => {
    const document = rectangle();
    const rooms = deriveClosedRooms(document, document.layers[0].id);
    expect(cameraSideHiddenWallIds(rooms, { x: 2, y: -5 }, { x: 2, y: 1.5 })).toEqual(['wall-0']);
    expect(cameraSideHiddenWallIds(rooms, { x: 8, y: 1.5 }, { x: 2, y: 1.5 })).toEqual(['wall-1']);
    expect(cameraSideHiddenWallIds(rooms, { x: 2, y: 1.5 }, { x: 8, y: 1.5 })).toEqual([]);
  });
});

describe('worker client parity with direct room derivation', () => {
  it('small fixture: sync client rooms match direct deriveClosedRooms', async () => {
    const fixture = generatePerformanceFixture('small');
    const layerIds = fixture.document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(fixture.document, layerIds);
    for (const layerId of layerIds) {
      expect(roomsByLayer.get(layerId)).toEqual(deriveClosedRooms(fixture.document, layerId));
    }
    client.terminate();
  });

  it('large fixture: sync client rooms match direct deriveClosedRooms', async () => {
    const fixture = generatePerformanceFixture('large');
    const layerIds = fixture.document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(fixture.document, layerIds);
    for (const layerId of layerIds) {
      expect(roomsByLayer.get(layerId)).toEqual(deriveClosedRooms(fixture.document, layerId));
    }
    client.terminate();
  });

  it('sync client cutaway matches direct cameraSideHiddenWallIds for deterministic camera/target pairs', async () => {
    const document = rectangle();
    const layerIds = document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, layerIds);
    const directRooms = layerIds.flatMap((layerId) => deriveClosedRooms(document, layerId));
    const cases: Array<[import('./vector').Vec2, import('./vector').Vec2]> = [
      [{ x: 2, y: -5 }, { x: 2, y: 1.5 }],
      [{ x: 8, y: 1.5 }, { x: 2, y: 1.5 }],
      [{ x: 2, y: 1.5 }, { x: 8, y: 1.5 }],
      [{ x: 2, y: 1.5 }, { x: 2, y: -5 }],   // camera inside room, target outside
      [{ x: 0, y: 0 }, { x: 0, y: 0 }],       // camera == target
      [{ x: -100, y: -100 }, { x: 2, y: 1.5 }], // camera far outside
    ];
    for (const [camera, target] of cases) {
      expect(await client.cameraSideHiddenWallIds(camera, target)).toEqual(cameraSideHiddenWallIds(directRooms, camera, target));
    }
    client.terminate();
  });

  it('nested rooms: inner and outer rooms both derived consistently', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    // Outer room 0..6 x 0..6
    const outer = [[0, 0], [6, 0], [6, 6], [0, 6]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
    // Inner room 2..4 x 2..4
    const inner = [[2, 2], [4, 2], [4, 4], [2, 4]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
    document.vertices.push(...outer, ...inner);
    for (let i = 0; i < 4; i += 1) {
      document.walls.push({ id: `outer-${i}`, layerId, startVertexId: outer[i].id, endVertexId: outer[(i + 1) % 4].id, thickness: .2, height: 2.7 });
      document.walls.push({ id: `inner-${i}`, layerId, startVertexId: inner[i].id, endVertexId: inner[(i + 1) % 4].id, thickness: .2, height: 2.7 });
    }
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(document, [layerId]);
    const direct = deriveClosedRooms(document, layerId);
    expect(roomsByLayer.get(layerId)).toEqual(direct);
    expect(direct.length).toBe(2);
    client.terminate();
  });

  it('branched network: shared vertex across multiple walls derives consistently', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    // Two rooms sharing a wall: room A (0..4 x 0..3) and room B (4..8 x 0..3) sharing the wall at x=4.
    const a = [[0, 0], [4, 0], [4, 3], [0, 3]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
    const b = [[4, 0], [8, 0], [8, 3], [4, 3]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
    document.vertices.push(...a, ...b);
    // Room A walls
    for (let i = 0; i < 4; i += 1) document.walls.push({ id: `a-${i}`, layerId, startVertexId: a[i].id, endVertexId: a[(i + 1) % 4].id, thickness: .2, height: 2.7 });
    // Room B walls — note walls a[1]->a[2] and b[0]->b[3] overlap the shared edge (4,0)-(4,3).
    for (let i = 0; i < 4; i += 1) document.walls.push({ id: `b-${i}`, layerId, startVertexId: b[i].id, endVertexId: b[(i + 1) % 4].id, thickness: .2, height: 2.7 });
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(document, [layerId]);
    const direct = deriveClosedRooms(document, layerId);
    expect(roomsByLayer.get(layerId)).toEqual(direct);
    client.terminate();
  });
});
