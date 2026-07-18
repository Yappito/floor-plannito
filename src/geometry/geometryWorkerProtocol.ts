import type { ProjectDocument } from '../domain/model';
import type { DerivedRoom } from './rooms';
import type { Vec2 } from './vector';

/**
 * Bounded request messages for the geometry worker.
 *
 * The worker is stateful: a `setDocument` message stores the derived rooms per
 * layer so that subsequent per-camera-frame `cameraSideHiddenWallIds` messages
 * only carry the camera/target pair instead of the full room set.
 *
 * `generation` and `id` are monotonic counters owned by the main thread. The
 * worker echoes them on every response so the client can drop stale results
 * that arrive after a newer request was issued.
 */
export type GeometryWorkerRequest =
  | { kind: 'setDocument'; generation: number; document: Pick<ProjectDocument, 'vertices' | 'walls'>; layerIds: readonly string[] }
  | { kind: 'cameraSideHiddenWallIds'; id: number; generation: number; camera: Vec2; target: Vec2 };

export type GeometryWorkerResponse =
  | { kind: 'roomsReady'; generation: number; roomsByLayer: ReadonlyArray<{ layerId: string; rooms: DerivedRoom[] }> }
  | { kind: 'cameraSideHiddenWallIds'; id: number; generation: number; result: string[] }
  | { kind: 'error'; id: number | null; generation: number; message: string };