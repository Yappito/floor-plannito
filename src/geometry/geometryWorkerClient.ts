import type { ProjectDocument } from '../domain/model';
import { cameraSideHiddenWallIds, deriveClosedRooms, type DerivedRoom } from './rooms';
import type { GeometryWorkerRequest, GeometryWorkerResponse } from './geometryWorkerProtocol';
import type { Vec2 } from './vector';

export interface GeometryWorkerClient {
  /**
   * Store the document on the worker and derive the rooms for each layer.
   * Resolves with a Map of layerId → DerivedRoom[]. Results from a previous
   * generation are dropped via the monotonic `generation` counter.
   */
  setDocument(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerIds: readonly string[]): Promise<Map<string, DerivedRoom[]>>;
  /**
   * Compute the wall IDs to hide for the given camera/target pair against the
   * currently stored rooms. Stale responses (older `id` or `generation`) are
   * dropped by the client.
   */
  cameraSideHiddenWallIds(camera: Vec2, target: Vec2): Promise<string[]>;
  terminate(): void;
}

interface PendingRooms {
  generation: number;
  resolve: (rooms: Map<string, DerivedRoom[]>) => void;
}

interface PendingCamera {
  id: number;
  generation: number;
  resolve: (result: string[]) => void;
}

/**
 * Worker-backed client. Maintains monotonic `generation` and `cutawayId`
 * counters; any response with a stale counter is dropped, so results never
 * reflect an out-of-date document or camera position. Stale pending promises
 * resolve with empty results so callers never hang.
 */
class WorkerGeometryWorkerClient implements GeometryWorkerClient {
  private readonly worker: Worker;
  private generation = 0;
  private cutawayId = 0;
  private pendingRooms: PendingRooms | null = null;
  private readonly pendingCamera = new Map<number, PendingCamera>();

  constructor(worker: Worker) {
    this.worker = worker;
    this.worker.onmessage = (event: MessageEvent<GeometryWorkerResponse>) => this.handleResponse(event.data);
    this.worker.onerror = () => this.rejectAll();
  }

  setDocument(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerIds: readonly string[]): Promise<Map<string, DerivedRoom[]>> {
    this.generation += 1;
    const generation = this.generation;
    return new Promise<Map<string, DerivedRoom[]>>((resolve) => {
      // A previous pending setDocument is now stale: resolve it with an empty map so it does not hang.
      if (this.pendingRooms) this.pendingRooms.resolve(new Map());
      this.pendingRooms = { generation, resolve };
      const request: GeometryWorkerRequest = { kind: 'setDocument', generation, document, layerIds };
      this.worker.postMessage(request);
    });
  }

  cameraSideHiddenWallIds(camera: Vec2, target: Vec2): Promise<string[]> {
    this.cutawayId += 1;
    const id = this.cutawayId;
    const generation = this.generation;
    return new Promise<string[]>((resolve) => {
      this.pendingCamera.set(id, { id, generation, resolve });
      const request: GeometryWorkerRequest = { kind: 'cameraSideHiddenWallIds', id, generation, camera, target };
      this.worker.postMessage(request);
    });
  }

  terminate(): void {
    this.rejectAll();
    this.worker.terminate();
  }

  private handleResponse(response: GeometryWorkerResponse): void {
    if (response.kind === 'roomsReady') {
      const pending = this.pendingRooms;
      if (pending && pending.generation === response.generation) {
        this.pendingRooms = null;
        const map = new Map<string, DerivedRoom[]>();
        for (const entry of response.roomsByLayer) map.set(entry.layerId, entry.rooms);
        pending.resolve(map);
      }
      return;
    }
    if (response.kind === 'cameraSideHiddenWallIds') {
      const pending = this.pendingCamera.get(response.id);
      if (pending && pending.generation === response.generation) {
        this.pendingCamera.delete(response.id);
        pending.resolve(response.result);
      }
      return;
    }
    // error: drop pending requests gracefully
    this.rejectAll();
  }

  private rejectAll(): void {
    if (this.pendingRooms) {
      const pending = this.pendingRooms;
      this.pendingRooms = null;
      pending.resolve(new Map());
    }
    for (const pending of this.pendingCamera.values()) pending.resolve([]);
    this.pendingCamera.clear();
  }
}

/**
 * Synchronous fallback used when `Worker` is unavailable (jsdom) or worker
 * construction fails. Results are identical to the worker-backed client.
 */
class SyncGeometryWorkerClient implements GeometryWorkerClient {
  private roomsByLayer = new Map<string, DerivedRoom[]>();
  private generation = 0;

  setDocument(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerIds: readonly string[]): Promise<Map<string, DerivedRoom[]>> {
    this.generation += 1;
    this.roomsByLayer = new Map();
    for (const layerId of layerIds) this.roomsByLayer.set(layerId, deriveClosedRooms(document, layerId));
    return Promise.resolve(new Map(this.roomsByLayer));
  }

  cameraSideHiddenWallIds(camera: Vec2, target: Vec2): Promise<string[]> {
    const rooms = [...this.roomsByLayer.values()].flat();
    return Promise.resolve(cameraSideHiddenWallIds(rooms, camera, target));
  }

  terminate(): void {
    this.roomsByLayer.clear();
  }
}

/**
 * Create a geometry worker client appropriate for the current environment.
 * Falls back to a synchronous client when `Worker` is unavailable (jsdom tests)
 * or construction throws, so the 3D view always has a working client and
 * results never change between environments.
 */
export function createGeometryWorkerClient(): GeometryWorkerClient {
  if (typeof Worker === 'undefined') return new SyncGeometryWorkerClient();
  try {
    const worker = new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' });
    return new WorkerGeometryWorkerClient(worker);
  } catch {
    return new SyncGeometryWorkerClient();
  }
}

/**
 * Test-only export: build a synchronous client directly. Used by tests that
 * want deterministic, in-thread room derivation without spawning a worker.
 */
export function createSyncGeometryWorkerClient(): GeometryWorkerClient {
  return new SyncGeometryWorkerClient();
}