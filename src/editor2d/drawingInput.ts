import type { DisplayUnit } from '../domain/model';
import { parseLength } from '../geometry/units';
import type { Vec2 } from '../geometry/vector';
import type { SnapResult } from './snapping';

export const MAX_DRAWING_INPUT_LENGTH = 64;
export const MIN_TYPED_DRAWING_LENGTH_METRES = 0.01;
export const MAX_TYPED_WALL_LENGTH_METRES = 1_000_000;

export type DrawingLengthStatus =
  | { status: 'empty' }
  | { status: 'valid'; metres: number }
  | { status: 'invalid'; message: string };

export interface DrawingEndpointResolution {
  point: Vec2;
  snap: SnapResult;
  actualLength: number;
  error: string | null;
}

export interface DrawingAngleLockResult {
  lockedAngle: number | null;
  error: string | null;
}

export function drawingLengthTolerance(metres: number): number {
  return Math.max(1e-9, Math.abs(metres) * 1e-12);
}

function invalid(message: string): DrawingLengthStatus {
  return { status: 'invalid', message };
}

export function parseDrawingLength(text: string, displayUnit: DisplayUnit, maxMetres: number): DrawingLengthStatus {
  if (text.length > MAX_DRAWING_INPUT_LENGTH) return invalid(`Lengths may not exceed ${MAX_DRAWING_INPUT_LENGTH} characters.`);
  if (!text.trim()) return { status: 'empty' };
  const metres = parseLength(text, displayUnit);
  if (metres === null) return invalid('Enter a supported length such as 2.5, 250 cm, or 5\' 6 1/2".');
  if (!Number.isFinite(metres) || metres <= 0) return invalid('Length must be a positive finite value.');
  if (metres < MIN_TYPED_DRAWING_LENGTH_METRES) return invalid(`Length must be at least ${MIN_TYPED_DRAWING_LENGTH_METRES} m.`);
  if (!Number.isFinite(maxMetres) || maxMetres < MIN_TYPED_DRAWING_LENGTH_METRES) return invalid('The drawing length limit is invalid.');
  if (metres > maxMetres) return invalid(`Length may not exceed ${maxMetres.toLocaleString('en-US')} m.`);
  return { status: 'valid', metres };
}

export function drawingAngle(anchor: Vec2, point: Vec2): number | null {
  if (![anchor.x, anchor.y, point.x, point.y].every(Number.isFinite)) return null;
  const dx = point.x - anchor.x;
  const dy = point.y - anchor.y;
  if (dx === 0 && dy === 0) return null;
  const angle = Math.atan2(dy, dx);
  return Number.isFinite(angle) ? angle : null;
}

export function toggleDrawingAngleLock(anchor: Vec2, point: Vec2, lockedAngle: number | null): DrawingAngleLockResult {
  if (lockedAngle !== null) return { lockedAngle: null, error: null };
  const angle = drawingAngle(anchor, point);
  return angle === null
    ? { lockedAngle: null, error: 'Move the pointer away from the anchor before locking the angle.' }
    : { lockedAngle: angle, error: null };
}

function snapForPoint(candidate: SnapResult, point: Vec2): SnapResult {
  if (candidate.kind !== 'orthogonal' && point.x === candidate.point.x && point.y === candidate.point.y) return candidate;
  return { point, kind: candidate.kind === 'orthogonal' ? 'orthogonal' : 'none' };
}

function unresolved(anchor: Vec2, candidate: SnapResult, error: string): DrawingEndpointResolution {
  const actualLength = Math.hypot(candidate.point.x - anchor.x, candidate.point.y - anchor.y);
  return {
    point: candidate.point,
    snap: snapForPoint(candidate, candidate.point),
    actualLength: Number.isFinite(actualLength) ? actualLength : 0,
    error,
  };
}

export function resolveDrawingEndpoint(
  anchor: Vec2,
  candidate: SnapResult,
  lengthStatus: DrawingLengthStatus,
  lockedAngle: number | null,
  maxMetres: number,
): DrawingEndpointResolution {
  if (![anchor.x, anchor.y, candidate.point.x, candidate.point.y].every(Number.isFinite)) return unresolved(anchor, candidate, 'Drawing points must have finite coordinates.');
  const candidateLength = Math.hypot(candidate.point.x - anchor.x, candidate.point.y - anchor.y);
  if (!Number.isFinite(candidateLength)) return unresolved(anchor, candidate, 'The drawing length must remain finite.');
  if (lengthStatus.status === 'invalid') return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: lengthStatus.message };
  if (lengthStatus.status === 'valid' && (lengthStatus.metres < MIN_TYPED_DRAWING_LENGTH_METRES || lengthStatus.metres > maxMetres)) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: `Length must be between ${MIN_TYPED_DRAWING_LENGTH_METRES} m and ${maxMetres.toLocaleString('en-US')} m.` };
  }
  if (lengthStatus.status === 'empty' && lockedAngle === null) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: null };
  }

  const candidateAngle = drawingAngle(anchor, candidate.point);
  const requestedLength = lengthStatus.status === 'valid' ? lengthStatus.metres : candidateLength;
  if (candidate.kind !== 'orthogonal' && requestedLength === candidateLength && (lockedAngle === null || lockedAngle === candidateAngle)) {
    return { point: candidate.point, snap: candidate, actualLength: candidateLength, error: null };
  }
  const angle = lockedAngle ?? candidateAngle;
  if (angle === null || !Number.isFinite(angle)) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: 'Move the pointer away from the anchor to set the drawing direction.' };
  }
  const point = {
    x: anchor.x + Math.cos(angle) * requestedLength,
    y: anchor.y + Math.sin(angle) * requestedLength,
  };
  if (![point.x, point.y].every(Number.isFinite)) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: 'The resolved drawing endpoint must remain finite.' };
  }
  const actualLength = Math.hypot(point.x - anchor.x, point.y - anchor.y);
  if (!Number.isFinite(actualLength)) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: 'The resolved drawing length must remain finite.' };
  }
  if (lengthStatus.status === 'valid' && Math.abs(actualLength - requestedLength) > drawingLengthTolerance(requestedLength)) {
    return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: candidateLength, error: 'That exact length cannot be represented at this plan location.' };
  }
  return { point, snap: snapForPoint(candidate, point), actualLength, error: null };
}
