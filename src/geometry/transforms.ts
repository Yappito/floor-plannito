import type { Background } from '../domain/model';
import { add, distance, rotate, subtract, type Vec2 } from './vector';

type SourceTransform = Pick<Background, 'metresPerPixel' | 'transform'>;

export function sourceToPlan(point: Vec2, background: SourceTransform): Vec2 {
  const scaled = {
    x: point.x * background.metresPerPixel * background.transform.scaleX,
    y: point.y * background.metresPerPixel * background.transform.scaleY,
  };
  return add(rotate(scaled, background.transform.rotation), background.transform);
}

export function planToSource(point: Vec2, background: SourceTransform): Vec2 {
  const translated = subtract(point, background.transform);
  const unrotated = rotate(translated, -background.transform.rotation);
  return {
    x: unrotated.x / (background.metresPerPixel * background.transform.scaleX),
    y: unrotated.y / (background.metresPerPixel * background.transform.scaleY),
  };
}

export function calibrationScale(sourceStart: Vec2, sourceEnd: Vec2, knownMetres: number): number {
  const pixelDistance = distance(sourceStart, sourceEnd);
  if (pixelDistance === 0 || !Number.isFinite(knownMetres) || knownMetres <= 0) {
    throw new RangeError('Calibration requires a positive distance and two distinct source points');
  }
  return knownMetres / pixelDistance;
}
