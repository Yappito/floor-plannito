import type { Background } from '../domain/model';
import { distance, rotate, type Vec2 } from '../geometry/vector';
import { planToSource } from '../geometry/transforms';

export interface CalibrationResult {
  metresPerPixel: number;
  transform: Background['transform'];
}

export function calibrateBackground(background: Background, firstWorld: Vec2, secondWorld: Vec2, knownMetres: number): CalibrationResult {
  if (!Number.isFinite(knownMetres) || knownMetres <= 0) throw new RangeError('Known distance must be positive');
  const firstSource = planToSource(firstWorld, background);
  const secondSource = planToSource(secondWorld, background);
  const scaledPixelDistance = distance(
    { x: firstSource.x * background.transform.scaleX, y: firstSource.y * background.transform.scaleY },
    { x: secondSource.x * background.transform.scaleX, y: secondSource.y * background.transform.scaleY },
  );
  if (scaledPixelDistance === 0) throw new RangeError('Calibration points must be distinct');
  const metresPerPixel = knownMetres / scaledPixelDistance;
  const firstOffset = rotate({
    x: firstSource.x * metresPerPixel * background.transform.scaleX,
    y: firstSource.y * metresPerPixel * background.transform.scaleY,
  }, background.transform.rotation);
  return {
    metresPerPixel,
    transform: { ...background.transform, x: firstWorld.x - firstOffset.x, y: firstWorld.y - firstOffset.y },
  };
}
