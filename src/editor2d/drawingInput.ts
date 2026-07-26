import type { DisplayUnit } from '../domain/model';
import { parseLength } from '../geometry/units';
import { add } from '../geometry/vector';
import type { Vec2 } from '../geometry/vector';
import type { SnapResult } from './snapping';

export const MAX_DRAWING_INPUT_LENGTH = 64;
export const MAX_CAD_INPUT_LENGTH = 80;
export const MIN_TYPED_DRAWING_LENGTH_METRES = 0.01;
export const MAX_TYPED_WALL_LENGTH_METRES = 1_000_000;
export const MAX_TYPED_PLACEMENT_ANGLE_DEGREES = 360;

export type DrawingLengthStatus =
  | { status: 'empty' }
  | { status: 'valid'; metres: number }
  | { status: 'invalid'; message: string };

export type DrawingAngleStatus =
  | { status: 'empty' }
  | { status: 'valid'; degrees: number; radians: number }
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

function invalid(message: string): { status: 'invalid'; message: string } {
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

export function parseDrawingAngle(text: string): DrawingAngleStatus {
  if (text.length > MAX_DRAWING_INPUT_LENGTH) return invalid(`Angles may not exceed ${MAX_DRAWING_INPUT_LENGTH} characters.`);
  const trimmed = text.trim();
  if (!trimmed) return { status: 'empty' };
  const match = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:°|deg)?$/i);
  if (!match) return invalid('Enter an angle in degrees, such as 45 or -90.');
  const degrees = Number(match[1]);
  if (!Number.isFinite(degrees)) return invalid('Angle must be finite.');
  if (Math.abs(degrees) > MAX_TYPED_PLACEMENT_ANGLE_DEGREES) return invalid(`Angle must be between -${MAX_TYPED_PLACEMENT_ANGLE_DEGREES}° and ${MAX_TYPED_PLACEMENT_ANGLE_DEGREES}°.`);
  return { status: 'valid', degrees, radians: degrees * Math.PI / 180 };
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
  cadInput: CadInputResult | null = null,
): DrawingEndpointResolution {
  // CAD input that fully resolves to a point takes priority over snap/length.
  if (cadInput && cadInput.kind === 'resolved') {
    const actualLength = cadInput.actualLength;
    if (!Number.isFinite(actualLength)) {
      return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength: 0, error: 'The resolved length must remain finite.' };
    }
    if (!Number.isFinite(maxMetres) || maxMetres < MIN_TYPED_DRAWING_LENGTH_METRES) {
      return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength, error: 'The drawing length limit is invalid.' };
    }
    if (actualLength + drawingLengthTolerance(MIN_TYPED_DRAWING_LENGTH_METRES) < MIN_TYPED_DRAWING_LENGTH_METRES) {
      return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength, error: `Length must be at least ${MIN_TYPED_DRAWING_LENGTH_METRES} m.` };
    }
    if (actualLength - drawingLengthTolerance(maxMetres) > maxMetres) {
      return { point: candidate.point, snap: snapForPoint(candidate, candidate.point), actualLength, error: `Length may not exceed ${maxMetres.toLocaleString('en-US')} m.` };
    }
    return { point: cadInput.point, snap: snapForPoint(candidate, cadInput.point), actualLength, error: null };
  }
  if (cadInput && cadInput.kind === 'invalid') {
    return unresolved(anchor, candidate, cadInput.message);
  }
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

/**
 * Result of parsing a CAD command-line strip input.
 * `resolved` means the input fully determines a world-coordinate endpoint.
 */
export type CadInputResult =
  | { kind: 'empty' }
  | { kind: 'invalid'; message: string }
  | { kind: 'resolved'; point: Vec2; actualLength: number };

function cadInvalid(message: string): CadInputResult {
  return { kind: 'invalid', message };
}

/**
 * Parse a CAD command-line input relative to a drawing anchor.
 *
 * Supported grammars:
 *   @dx,dy       — Relative displacement in display-unit world metres
 *   distance<ang — Polar: distance from anchor at ang degrees (CCW from +X)
 *   @dist<ang    — Relative polar
 *   bare number  — Falls back to parseDrawingLength (existing behaviour)
 */
export function parseCadInput(
  text: string,
  anchor: Vec2,
  displayUnit: DisplayUnit,
  maxMetres: number,
): CadInputResult {
  if (text.length > MAX_CAD_INPUT_LENGTH) return cadInvalid(`CAD input may not exceed ${MAX_CAD_INPUT_LENGTH} characters.`);
  const trimmed = text.trim();
  if (!trimmed) return { kind: 'empty' };

  if (![anchor.x, anchor.y].every(Number.isFinite)) return cadInvalid('Anchor point must have finite coordinates.');

  // Try @dx,dy — relative displacement
  const relativeMatch = trimmed.match(/^@\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*[,，]\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/);
  if (relativeMatch) {
    const dx = parseLength(relativeMatch[1], displayUnit);
    const dy = parseLength(relativeMatch[2], displayUnit);
    if (dx === null || dy === null || !Number.isFinite(dx) || !Number.isFinite(dy)) return cadInvalid('Relative displacement must be finite.');
    if (Math.abs(dx) > maxMetres || Math.abs(dy) > maxMetres) return cadInvalid(`Displacement may not exceed ${maxMetres.toLocaleString('en-US')} m per axis.`);
    const point = add(anchor, { x: dx, y: dy });
    if (![point.x, point.y].every(Number.isFinite)) return cadInvalid('The resolved point must remain finite.');
    const actualLength = Math.hypot(dx, dy);
    return { kind: 'resolved', point, actualLength: Number.isFinite(actualLength) ? actualLength : 0 };
  }

  // Try @distance<angle — relative polar
  const relativePolarMatch = trimmed.match(/^@\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*<\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/);
  if (relativePolarMatch) {
    const dist = parseLength(relativePolarMatch[1], displayUnit);
    const angleDeg = parseFloat(relativePolarMatch[2]);
    if (dist === null || !Number.isFinite(dist) || dist <= 0) return cadInvalid('Polar distance must be a positive finite value.');
    if (dist > maxMetres) return cadInvalid(`Polar distance may not exceed ${maxMetres.toLocaleString('en-US')} m.`);
    if (!Number.isFinite(angleDeg)) return cadInvalid('Polar angle must be finite.');
    const rad = angleDeg * (Math.PI / 180);
    const point = { x: anchor.x + Math.cos(rad) * dist, y: anchor.y + Math.sin(rad) * dist };
    if (![point.x, point.y].every(Number.isFinite)) return cadInvalid('The resolved point must remain finite.');
    return { kind: 'resolved', point, actualLength: dist };
  }

  // Try distance<angle — polar from anchor
  const polarMatch = trimmed.match(/^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*<\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/);
  if (polarMatch) {
    const dist = parseLength(polarMatch[1], displayUnit);
    const angleDeg = parseFloat(polarMatch[2]);
    if (dist === null || !Number.isFinite(dist) || dist <= 0) return cadInvalid('Polar distance must be a positive finite value.');
    if (dist > maxMetres) return cadInvalid(`Polar distance may not exceed ${maxMetres.toLocaleString('en-US')} m.`);
    if (!Number.isFinite(angleDeg)) return cadInvalid('Polar angle must be finite.');
    const rad = angleDeg * (Math.PI / 180);
    const point = { x: anchor.x + Math.cos(rad) * dist, y: anchor.y + Math.sin(rad) * dist };
    if (![point.x, point.y].every(Number.isFinite)) return cadInvalid('The resolved point must remain finite.');
    return { kind: 'resolved', point, actualLength: dist };
  }

  // Fall back to bare-length parsing for legacy compatibility
  if (/^[0-9.\s'm"cm]+$/.test(trimmed) || /^[0-9]/.test(trimmed)) {
    const lenResult = parseDrawingLength(trimmed, displayUnit, maxMetres);
    if (lenResult.status === 'invalid') return cadInvalid(lenResult.message);
    if (lenResult.status === 'empty') return { kind: 'empty' };
    // Bare length alone cannot resolve to a full point — needs direction.
    // Return empty so the caller uses the snap direction.
    return { kind: 'empty' };
  }

  return cadInvalid('Enter @dx,dy (relative), 2.5<45 (polar), @3<90 (relative polar), or a length.');
}
