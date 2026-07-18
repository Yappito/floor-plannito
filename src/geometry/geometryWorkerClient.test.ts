import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { ProjectDocument } from '../domain/model';
import { generatePerformanceFixture } from '../performance/corpus';
import { cameraSideHiddenWallIds, deriveClosedRooms } from './rooms';
import { createSyncGeometryWorkerClient, createGeometryWorkerClient } from './geometryWorkerClient';

function rectangleDocument(width = 4, height = 3): ProjectDocument {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
  document.vertices.push(...vertices);
  for (let index = 0; index < vertices.length; index += 1) {
    document.walls.push({ id: `wall-${index}`, layerId, startVertexId: vertices[index].id, endVertexId: vertices[(index + 1) % vertices.length].id, thickness: .2, height: 2.7 });
  }
  return document;
}

describe('geometry worker client — synchronous fallback parity', () => {
  it('createGeometryWorkerClient returns the sync client in environments without Worker', () => {
    // jsdom does not provide a real Worker constructor.
    expect(typeof Worker).toBe('undefined');
    const client = createGeometryWorkerClient();
    expect(client).toBeDefined();
  });

  it('setDocument returns the same rooms as direct deriveClosedRooms calls', async () => {
    const fixture = generatePerformanceFixture('small');
    const layerIds = fixture.document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(fixture.document, layerIds);
    for (const layerId of layerIds) {
      expect(roomsByLayer.get(layerId)).toEqual(deriveClosedRooms(fixture.document, layerId));
    }
    client.terminate();
  });

  it('cameraSideHiddenWallIds returns the same wall IDs as the direct function', async () => {
    const document = rectangleDocument();
    const layerIds = document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, layerIds);
    const directRooms = layerIds.flatMap((layerId) => deriveClosedRooms(document, layerId));
    const camera = { x: 2, y: -5 };
    const target = { x: 2, y: 1.5 };
    const result = await client.cameraSideHiddenWallIds(camera, target);
    expect(result).toEqual(cameraSideHiddenWallIds(directRooms, camera, target));
    client.terminate();
  });

  it('matches the direct derivation for the large performance fixture', async () => {
    const fixture = generatePerformanceFixture('large');
    const layerIds = fixture.document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    const roomsByLayer = await client.setDocument(fixture.document, layerIds);
    for (const layerId of layerIds) {
      expect(roomsByLayer.get(layerId)).toEqual(deriveClosedRooms(fixture.document, layerId));
    }
    client.terminate();
  });

  it('returns empty cutaway for an empty document', async () => {
    const document = createDefaultProject();
    const layerIds = document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, layerIds);
    const result = await client.cameraSideHiddenWallIds({ x: 0, y: 0 }, { x: 1, y: 1 });
    expect(result).toEqual([]);
    client.terminate();
  });

  it('returns empty cutaway for a document with no closed rooms', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const a = { id: createId(), layerId, x: 0, y: 0 };
    const b = { id: createId(), layerId, x: 4, y: 0 };
    document.vertices.push(a, b);
    document.walls.push({ id: 'dangling', layerId, startVertexId: a.id, endVertexId: b.id, thickness: .2, height: 2.7 });
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, [layerId]);
    const result = await client.cameraSideHiddenWallIds({ x: 2, y: -5 }, { x: 2, y: 0 });
    expect(result).toEqual([]);
    client.terminate();
  });

  it('handles camera inside a room and target outside consistently', async () => {
    const document = rectangleDocument();
    const layerIds = document.layers.map((layer) => layer.id);
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, layerIds);
    const directRooms = layerIds.flatMap((layerId) => deriveClosedRooms(document, layerId));
    // Camera inside the room, target outside.
    const camera = { x: 2, y: 1.5 };
    const target = { x: 2, y: -5 };
    const result = await client.cameraSideHiddenWallIds(camera, target);
    expect(result).toEqual(cameraSideHiddenWallIds(directRooms, camera, target));
    client.terminate();
  });

  it('terminate clears stored rooms so subsequent cutaway returns empty', async () => {
    const document = rectangleDocument();
    const client = createSyncGeometryWorkerClient();
    await client.setDocument(document, document.layers.map((l) => l.id));
    client.terminate();
    const result = await client.cameraSideHiddenWallIds({ x: 2, y: -5 }, { x: 2, y: 1.5 });
    expect(result).toEqual([]);
  });
});