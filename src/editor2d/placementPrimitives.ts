import type { Vec2 } from '../geometry/vector';
import type { SnapResult } from './snapping';

export const MIN_POLYGON_PLACEMENT_POINTS = 3;
export const MAX_POLYGON_PLACEMENT_POINTS = 200;
export const MAX_PLACEMENT_ROTATION_RADIANS = Math.PI * 2;

export type PlacementMode = 'point-rotation' | 'two-point-line' | 'polygon' | 'parametric-dialog-placement';
export type PlacementStage = 'parameters' | 'placement' | 'completed' | 'cancelled';

export interface PlacementOwner {
  tool: string;
  layerId: string;
}

export interface PlacementCandidate {
  point: Vec2;
  snap: SnapResult;
  source: 'pointer' | 'numeric';
}

interface PlacementConfigBase {
  owner: PlacementOwner;
}

export type PlacementConfig<Parameters extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>> =
  | (PlacementConfigBase & { mode: 'point-rotation'; maxRotationRadians?: number })
  | (PlacementConfigBase & { mode: 'two-point-line' })
  | (PlacementConfigBase & { mode: 'polygon'; minPoints?: number; maxPoints?: number })
  | (PlacementConfigBase & { mode: 'parametric-dialog-placement'; maxRotationRadians?: number; parameters?: Parameters });

export type PlacementCompletion<Parameters extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>> =
  | { mode: 'point-rotation'; owner: PlacementOwner; point: PlacementCandidate; rotation: number | null }
  | { mode: 'two-point-line'; owner: PlacementOwner; points: readonly [PlacementCandidate, PlacementCandidate] }
  | { mode: 'polygon'; owner: PlacementOwner; points: readonly PlacementCandidate[] }
  | { mode: 'parametric-dialog-placement'; owner: PlacementOwner; parameters: Parameters; point: PlacementCandidate; rotation: number | null };

export interface PlacementSession<Parameters extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>> {
  mode: PlacementMode;
  owner: PlacementOwner;
  stage: PlacementStage;
  accepted: readonly PlacementCandidate[];
  preview: PlacementCandidate | null;
  rotation: number | null;
  rotationExplicit: boolean;
  parameters: Parameters | null;
  minPoints: number;
  maxPoints: number;
  maxRotationRadians: number;
  completion: PlacementCompletion<Parameters> | null;
}

export type PlacementEvent<Parameters extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>> =
  | { type: 'move'; candidate: PlacementCandidate }
  | { type: 'accept'; candidate: PlacementCandidate }
  | { type: 'set-rotation'; radians: number }
  | { type: 'clear-rotation' }
  | { type: 'set-parameters'; parameters: Parameters }
  | { type: 'finish' }
  | { type: 'cancel' };

function validCandidate(candidate: PlacementCandidate): boolean {
  return [candidate.point.x, candidate.point.y, candidate.snap.point.x, candidate.snap.point.y].every(Number.isFinite);
}

function samePoint(a: Vec2, b: Vec2): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= 1e-9;
}

function direction(from: Vec2, to: Vec2): number | null {
  if (samePoint(from, to)) return null;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return Number.isFinite(angle) ? angle : null;
}

function complete<Parameters extends Readonly<Record<string, unknown>>>(
  session: PlacementSession<Parameters>,
  accepted: readonly PlacementCandidate[],
  completion: PlacementCompletion<Parameters>,
): PlacementSession<Parameters> {
  return { ...session, stage: 'completed', accepted, preview: null, completion };
}

function completePoint<Parameters extends Readonly<Record<string, unknown>>>(
  session: PlacementSession<Parameters>,
  point: PlacementCandidate,
  rotation: number | null,
): PlacementSession<Parameters> {
  const accepted = [point];
  if (session.mode === 'parametric-dialog-placement') {
    if (!session.parameters) return session;
    return complete(session, accepted, {
      mode: session.mode,
      owner: session.owner,
      parameters: session.parameters,
      point,
      rotation,
    });
  }
  return complete(session, accepted, { mode: 'point-rotation', owner: session.owner, point, rotation });
}

export function createPlacementSession<Parameters extends Readonly<Record<string, unknown>> = Readonly<Record<string, unknown>>>(
  config: PlacementConfig<Parameters>,
): PlacementSession<Parameters> {
  const minPoints = config.mode === 'polygon' ? config.minPoints ?? MIN_POLYGON_PLACEMENT_POINTS : 1;
  const maxPoints = config.mode === 'polygon' ? config.maxPoints ?? MAX_POLYGON_PLACEMENT_POINTS : 2;
  if (config.mode === 'polygon' && (!Number.isInteger(minPoints) || !Number.isInteger(maxPoints)
    || minPoints < MIN_POLYGON_PLACEMENT_POINTS
    || maxPoints > MAX_POLYGON_PLACEMENT_POINTS
    || minPoints > maxPoints)) {
    throw new Error(`Polygon placement bounds must be integers between ${MIN_POLYGON_PLACEMENT_POINTS} and ${MAX_POLYGON_PLACEMENT_POINTS}.`);
  }
  const maxRotationRadians = 'maxRotationRadians' in config
    ? config.maxRotationRadians ?? MAX_PLACEMENT_ROTATION_RADIANS
    : MAX_PLACEMENT_ROTATION_RADIANS;
  if (!Number.isFinite(maxRotationRadians) || maxRotationRadians <= 0 || maxRotationRadians > MAX_PLACEMENT_ROTATION_RADIANS) {
    throw new Error('The placement rotation bound must be positive, finite, and no greater than one turn.');
  }
  const parameters = config.mode === 'parametric-dialog-placement' ? config.parameters ?? null : null;
  return {
    mode: config.mode,
    owner: { ...config.owner },
    stage: config.mode === 'parametric-dialog-placement' && !parameters ? 'parameters' : 'placement',
    accepted: [],
    preview: null,
    rotation: null,
    rotationExplicit: false,
    parameters,
    minPoints,
    maxPoints,
    maxRotationRadians,
    completion: null,
  };
}

export function transitionPlacement<Parameters extends Readonly<Record<string, unknown>>>(
  session: PlacementSession<Parameters>,
  event: PlacementEvent<Parameters>,
): PlacementSession<Parameters> {
  if (session.stage === 'completed' || session.stage === 'cancelled') return session;
  if (event.type === 'cancel') return { ...session, stage: 'cancelled', preview: null, completion: null };
  if (event.type === 'set-parameters') {
    if (session.mode !== 'parametric-dialog-placement' || session.stage !== 'parameters') return session;
    return { ...session, parameters: event.parameters, stage: 'placement' };
  }
  if (session.stage !== 'placement') return session;
  if (event.type === 'set-rotation') {
    if ((session.mode !== 'point-rotation' && session.mode !== 'parametric-dialog-placement')
      || !Number.isFinite(event.radians)
      || Math.abs(event.radians) > session.maxRotationRadians) return session;
    return { ...session, rotation: event.radians, rotationExplicit: true };
  }
  if (event.type === 'clear-rotation') {
    if (session.mode !== 'point-rotation' && session.mode !== 'parametric-dialog-placement') return session;
    return { ...session, rotation: null, rotationExplicit: false };
  }
  if (event.type === 'move') {
    if (!validCandidate(event.candidate)) return session;
    if ((session.mode === 'point-rotation' || session.mode === 'parametric-dialog-placement') && session.accepted[0]) {
      const rotation = direction(session.accepted[0].point, event.candidate.point);
      return rotation === null
        ? { ...session, preview: event.candidate }
        : { ...session, preview: event.candidate, rotation, rotationExplicit: true };
    }
    return { ...session, preview: event.candidate };
  }
  if (event.type === 'accept') {
    if (!validCandidate(event.candidate)) return session;
    if (session.accepted.some((candidate) => samePoint(candidate.point, event.candidate.point))) return session;
    if (session.mode === 'point-rotation' || session.mode === 'parametric-dialog-placement') {
      const anchor = session.accepted[0];
      if (!anchor) return { ...session, accepted: [event.candidate], preview: event.candidate };
      const rotation = direction(anchor.point, event.candidate.point);
      if (rotation === null) return session;
      return completePoint({ ...session, rotation, rotationExplicit: true }, anchor, rotation);
    }
    if (session.mode === 'two-point-line') {
      if (session.accepted.length === 0) return { ...session, accepted: [event.candidate], preview: event.candidate };
      const points = [session.accepted[0], event.candidate] as const;
      return complete(session, points, { mode: session.mode, owner: session.owner, points });
    }
    if (session.accepted.length >= session.maxPoints) return session;
    return { ...session, accepted: [...session.accepted, event.candidate], preview: event.candidate };
  }
  if (event.type === 'finish') {
    if (session.mode === 'point-rotation' || session.mode === 'parametric-dialog-placement') {
      const point = session.accepted[0] ?? session.preview;
      return point ? completePoint(session, point, session.rotation) : session;
    }
    if (session.mode === 'two-point-line') {
      if (session.accepted.length !== 1 || !session.preview || samePoint(session.accepted[0].point, session.preview.point)) return session;
      const points = [session.accepted[0], session.preview] as const;
      return complete(session, points, { mode: session.mode, owner: session.owner, points });
    }
    if (session.accepted.length < session.minPoints) return session;
    return complete(session, session.accepted, { mode: session.mode, owner: session.owner, points: session.accepted });
  }
  return session;
}
