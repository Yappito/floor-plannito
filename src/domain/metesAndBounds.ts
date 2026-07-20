/**
 * Parse a bearing-and-distance string into an azimuth angle and distance in metres.
 *
 * Quadrant format: "N 45° E 100.0" → azimuth 45°, distance 100.0 m
 *   "S 30° W 50.5" → azimuth 210°, distance 50.5 m
 * Decimal format: "90.0 25.0" → azimuth 90°, distance 25.0 m
 *
 * Returns null for unparseable input.
 */
export function parseBearingDistance(input: string): { azimuthDeg: number; distance: number } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Quadrant format: [N|S] angle°? [E|W] distance
  const quadrantMatch = trimmed.match(/^([NnSs])\s*(\d+(?:\.\d+)?)°?\s*([EeWw])\s+(\d+(?:\.\d+)?)$/);
  if (quadrantMatch) {
    const [_, ns, angleStr, ew, distStr] = quadrantMatch;
    const angle = Number(angleStr);
    if (angle < 0 || angle > 90) return null;
    const distance = Number(distStr);
    if (distance <= 0 || !Number.isFinite(distance)) return null;
    // Convert quadrant bearing to azimuth
    let azimuth = 0;
    if (ns === 'N' || ns === 'n') {
      azimuth = ew === 'E' || ew === 'e' ? angle : 360 - angle;
    } else {
      azimuth = ew === 'E' || ew === 'e' ? 180 - angle : 180 + angle;
    }
    return { azimuthDeg: azimuth % 360, distance };
  }

  // Decimal format: "angle distance"
  const decimalMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/);
  if (decimalMatch) {
    const [_, angleStr, distStr] = decimalMatch;
    const angle = Number(angleStr);
    const distance = Number(distStr);
    if (!Number.isFinite(angle) || distance <= 0 || !Number.isFinite(distance)) return null;
    return { azimuthDeg: ((angle % 360) + 360) % 360, distance };
  }

  return null;
}

/**
 * Format an azimuth (degrees) and distance (metres) as a bearing-and-distance string.
 */
export function formatBearingDistance(azimuthDeg: number, distance: number): string {
  if (distance <= 0) return '';
  const normAz = ((azimuthDeg % 360) + 360) % 360;
  let quadrant: string;
  if (normAz >= 0 && normAz <= 90) { quadrant = `N ${normAz.toFixed(1)}° E`; }
  else if (normAz > 90 && normAz <= 180) { quadrant = `S ${(180 - normAz).toFixed(1)}° E`; }
  else if (normAz > 180 && normAz <= 270) { quadrant = `S ${(normAz - 180).toFixed(1)}° W`; }
  else { quadrant = `N ${(360 - normAz).toFixed(1)}° W`; }
  return `${quadrant} ${distance.toFixed(1)}`;
}
