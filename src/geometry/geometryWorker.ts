/// <reference lib="webworker" />
import type { GeometryWorkerRequest, GeometryWorkerResponse } from './geometryWorkerProtocol';
import { cameraSideHiddenWallIds, deriveClosedRooms, type DerivedRoom } from './rooms';

interface StoredDocument {
  generation: number;
  roomsByLayer: Map<string, DerivedRoom[]>;
}

const context = self as unknown as DedicatedWorkerGlobalScope;

let stored: StoredDocument | null = null;

function post(message: GeometryWorkerResponse): void {
  context.postMessage(message);
}

function handleSetDocument(request: Extract<GeometryWorkerRequest, { kind: 'setDocument' }>): void {
  const roomsByLayer = new Map<string, DerivedRoom[]>();
  for (const layerId of request.layerIds) {
    roomsByLayer.set(layerId, deriveClosedRooms(request.document, layerId));
  }
  stored = { generation: request.generation, roomsByLayer };
  const serialised = request.layerIds.map((layerId) => ({ layerId, rooms: roomsByLayer.get(layerId) ?? [] }));
  post({ kind: 'roomsReady', generation: request.generation, roomsByLayer: serialised });
}

function handleCameraSideHiddenWallIds(request: Extract<GeometryWorkerRequest, { kind: 'cameraSideHiddenWallIds' }>): void {
  if (!stored || stored.generation !== request.generation) {
    post({ kind: 'cameraSideHiddenWallIds', id: request.id, generation: request.generation, result: [] });
    return;
  }
  const rooms = [...stored.roomsByLayer.values()].flat();
  const result = cameraSideHiddenWallIds(rooms, request.camera, request.target);
  post({ kind: 'cameraSideHiddenWallIds', id: request.id, generation: request.generation, result });
}

context.onmessage = (event: MessageEvent<GeometryWorkerRequest>) => {
  const request = event.data;
  try {
    if (request.kind === 'setDocument') handleSetDocument(request);
    else handleCameraSideHiddenWallIds(request);
  } catch (error) {
    post({ kind: 'error', id: request.kind === 'cameraSideHiddenWallIds' ? request.id : null, generation: request.generation, message: error instanceof Error ? error.message : 'Geometry worker failed' });
  }
};