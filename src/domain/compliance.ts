/**
 * Advisory compliance checker.
 *
 * Every result includes `advisory: true` and a disclaimer.
 * All calculations are local arithmetic — no network, no certification.
 */
import type { ProjectDocument, WindowOpening } from './model';
import { distance } from '../geometry/vector';
import { computeRoomGeometry } from './rooms';
import { classifyPointInPolygon, segmentsIntersect } from '../geometry/regionGeometry';

// ── Types ────────────────────────────────────────────────────────────────────

export interface ComplianceCheck {
  name: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  message: string;
  detail?: string;
  advisory: true;
  disclaimer: string;
  /** Entity ID this check relates to, if any. Used for inline plan markers. */
  entityId?: string;
}

export interface ComplianceResult {
  checks: ComplianceCheck[];
}

const DISCLAIMER = 'Advisory only — verify against local codes and a qualified professional.';

function advisory(status: ComplianceCheck['status'], name: string, message: string, detail?: string): ComplianceCheck {
  return { name, status, message, detail, advisory: true as const, disclaimer: DISCLAIMER };
}

// ── Egress path ─────────────────────────────────────────────────────────────
// Configurable maximum escape route length (default 18m for residential)
const DEFAULT_MAX_EGRESS_M = 18;

export function checkEgressPath(points: { x: number; y: number }[], maxLengthM = DEFAULT_MAX_EGRESS_M): ComplianceCheck {
  if (points.length < 2) {
    return advisory('info', 'Egress path', 'Draw an escape route on the plan to check its length against limits.');
  }
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i]);
  }
  if (total <= maxLengthM) {
    return advisory('pass', 'Egress path', `Escape route is ${total.toFixed(1)} m (limit: ${maxLengthM} m).`, `Advisory maximum: ${maxLengthM} m for residential means of egress.`);
  }
  return advisory('fail', 'Egress path', `Escape route is ${total.toFixed(1)} m — exceeds the ${maxLengthM} m advisory limit.`, 'Consider adding an additional exit or shortening the route.');
}

// ── Occupancy load ──────────────────────────────────────────────────────────
// Area ÷ per-use factor → persons, then derived egress width.

const OCCUPANCY_FACTORS: Record<string, number> = {
  'residential': 18, // m² per person
  'office': 10,
  'retail': 7,
  'assembly': 1.5, // concentrated
  'educational': 4,
  'industrial': 10,
};

export function checkOccupancy(areaM2: number, useCategory: string, egressWidthM: number): ComplianceCheck {
  const factor = OCCUPANCY_FACTORS[useCategory] ?? 10;
  const persons = Math.ceil(areaM2 / factor);
  const requiredEgressM = persons * 0.006; // 6 mm per person (simplified)
  const messages = [`~${persons} persons at ${factor} m²/person (${useCategory}).`];
  if (persons > 0) {
    messages.push(`Advisory egress width needed: ${requiredEgressM.toFixed(3)} m.`);
  }
  if (egressWidthM > 0 && egressWidthM < requiredEgressM) {
    return advisory('warn', 'Occupancy load', messages.join(' '), `Current egress: ${egressWidthM.toFixed(2)} m < ${requiredEgressM.toFixed(3)} m advisory minimum. Verify against local code.`);
  }
  return advisory('pass', 'Occupancy load', messages.join(' '));
}

// ── Accessibility checks ────────────────────────────────────────────────────

export function checkDoorClearWidth(door: { width: number }): ComplianceCheck {
  const clearWidth = door.width - 0.06; // ~60mm frame deduction
  const minClear = 0.8; // 800mm advisory minimum clear opening
  if (clearWidth >= minClear) {
    return advisory('pass', 'Door clear width', `${(clearWidth * 100).toFixed(0)} cm clear (${(door.width * 100).toFixed(0)} cm nominal).`, `Advisory minimum clear opening: ${(minClear * 100).toFixed(0)} cm.`);
  }
  return advisory('warn', 'Door clear width', `${(clearWidth * 100).toFixed(0)} cm clear — below ${(minClear * 100).toFixed(0)} cm advisory minimum.`, 'Wider doors improve wheelchair and accessibility compliance.');
}

export function checkCorridorWidth(widthM: number): ComplianceCheck {
  if (widthM <= 0) return advisory('info', 'Corridor width', 'Measure a corridor to check its width.');
  const minCorridor = 1.2; // 1200mm advisory minimum
  if (widthM >= minCorridor) {
    return advisory('pass', 'Corridor width', `${(widthM * 100).toFixed(0)} cm wide (min: ${(minCorridor * 100).toFixed(0)} cm).`);
  }
  return advisory('warn', 'Corridor width', `${(widthM * 100).toFixed(0)} cm — below ${(minCorridor * 100).toFixed(0)} cm advisory minimum.`, 'Narrow corridors may not meet accessibility requirements.');
}

export function checkStairRiserTread(riserMm: number, treadMm: number): ComplianceCheck {
  const twoRT = 2 * riserMm + treadMm;
  const inRange = twoRT >= 550 && twoRT <= 700;
  if (riserMm < 100 || riserMm > 200 || treadMm < 225) {
    return advisory('warn', 'Stair riser/tread', `Riser ${riserMm} mm or tread ${treadMm} mm outside typical ranges (riser 100–200 mm, tread ≥225 mm).`, `2R+T = ${twoRT} mm. Verify against local building code.`);
  }
  if (!inRange) {
    return advisory('warn', 'Stair riser/tread', `2R+T = ${twoRT} mm — outside the 550–700 mm advisory range.`, `Riser: ${riserMm} mm, Tread: ${treadMm} mm. Verify against local building code.`);
  }
  return advisory('pass', 'Stair riser/tread', `2R+T = ${twoRT} mm (range: 550–700 mm).`, `Riser: ${riserMm} mm, Tread: ${treadMm} mm.`);
}

/**
 * Check stair headroom against overhead slab openings.
 * A stair under a solid slab is the normal multi-storey case (not a violation).
 * Only where an opening exists directly above the stair is the clear headroom meaningful.
 */
export function checkStairHeadroom(
  stair: { startX: number; startY: number; endX: number; endY: number; width: number; totalRise: number },
  stairLayerElevation: number,
  slabs: Array<{ elevation: number; vertices: { x: number; y: number }[]; openings: { x: number; y: number }[][]; layerId: string }>,
  slabLayerElevations: Map<string, number>,
  minHeadroomM = 2.0,
): ComplianceCheck {
  // Stair footprint rectangle: start/end ± width/2 perpendicular.
  const dx = stair.endX - stair.startX;
  const dy = stair.endY - stair.startY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return advisory('info', 'Stair headroom', 'Stair has zero length; headroom not checked.');
  const px = -dy / len * stair.width / 2;
  const py = dx / len * stair.width / 2;
  const footprint = [
    { x: stair.startX + px, y: stair.startY + py },
    { x: stair.endX + px, y: stair.endY + py },
    { x: stair.endX - px, y: stair.endY - py },
    { x: stair.startX - px, y: stair.startY - py },
  ];

  const stairTop = stairLayerElevation + stair.totalRise;
  let foundOpening = false;

  for (const slab of slabs) {
    const slabZ = (slabLayerElevations.get(slab.layerId) ?? 0) + slab.elevation;
    if (slabZ <= stairTop + 1e-9) continue; // not overhead
    for (const opening of slab.openings) {
      // Check if footprint intersects or is inside the opening.
      const cornersInside = footprint.filter((p) => classifyPointInPolygon(p, opening) !== 'outside');
      const edgesCross = footprint.some((_, i) => {
        const j = (i + 1) % footprint.length;
        return opening.some((_, oi) => {
          const oj = (oi + 1) % opening.length;
          return segmentsIntersect(footprint[i], footprint[j], opening[oi], opening[oj]);
        });
      });
      if (cornersInside.length === 4) {
        // Fully inside opening — clear headroom = slabZ - stairTop.
        foundOpening = true;
        const headroom = slabZ - stairTop;
        if (headroom >= minHeadroomM) {
          return advisory('pass', 'Stair headroom', `${headroom.toFixed(2)} m clear above stair (min: ${minHeadroomM} m).`, 'Measured through overhead slab opening.');
        }
        return advisory('warn', 'Stair headroom', `${headroom.toFixed(2)} m clear — below ${minHeadroomM} m advisory minimum.`, 'Verify against local building code.');
      }
      if (cornersInside.length > 0 || edgesCross) {
        foundOpening = true;
        return advisory('warn', 'Stair headroom', 'Stair footprint crosses a slab opening edge — headroom varies.', 'Verify clear headroom at the opening boundary.');
      }
    }
  }

  if (!foundOpening) {
    return advisory('info', 'Stair headroom', 'No overhead slab opening above stair; headroom not checked.', 'A stair under a solid slab is the normal multi-storey termination case.');
  }
  return advisory('pass', 'Stair headroom', 'Headroom is adequate.', 'Advisory only — verify against local building code.');
}

export function checkMinimumRoomArea(areaM2: number, roomName: string, minAreaM2 = 6): ComplianceCheck {
  if (areaM2 <= 0) return advisory('info', 'Room area', `"${roomName}" area not available.`);
  if (areaM2 < minAreaM2) {
    return advisory('warn', 'Room area', `"${roomName}" is ${areaM2.toFixed(1)} m² — below ${minAreaM2} m² advisory minimum for habitable rooms.`);
  }
  return advisory('pass', 'Room area', `"${roomName}" is ${areaM2.toFixed(1)} m² (min: ${minAreaM2} m²).`);
}

export function checkMinimumRoomHeight(heightM: number, minHeightM = 2.4): ComplianceCheck {
  if (heightM <= 0) return advisory('info', 'Room height', 'Room height not available.');
  if (heightM < minHeightM) {
    return advisory('warn', 'Room height', `${heightM.toFixed(2)} m ceiling — below ${minHeightM} m advisory minimum.`);
  }
  return advisory('pass', 'Room height', `${heightM.toFixed(2)} m ceiling (min: ${minHeightM} m).`);
}

// ── Wheelchair turning circle ───────────────────────────────────────────────

export function checkWheelchairTurningCircle(clearDiameterM: number): ComplianceCheck {
  if (clearDiameterM <= 0) return advisory('info', 'Wheelchair turning', 'Place a Ø1500 mm circle template on the plan to check clear turning space.');
  const minDiameter = 1.5;
  if (clearDiameterM >= minDiameter) {
    return advisory('pass', 'Wheelchair turning', `Ø${(clearDiameterM * 100).toFixed(0)} cm clear (min: ${(minDiameter * 100).toFixed(0)} cm).`);
  }
  return advisory('fail', 'Wheelchair turning', `Ø${(clearDiameterM * 100).toFixed(0)} cm — below ${(minDiameter * 100).toFixed(0)} cm advisory minimum.`, 'A 1500 mm clear turning circle is the minimum for wheelchair accessibility.');
}

// ── Daylight / ventilation ratios ───────────────────────────────────────────

export function checkDaylightRatio(windowAreaM2: number, floorAreaM2: number): ComplianceCheck {
  if (floorAreaM2 <= 0 || windowAreaM2 <= 0) {
    return advisory('info', 'Daylight ratio', 'Add windows and room area data to calculate the window-to-floor ratio.');
  }
  const ratio = windowAreaM2 / floorAreaM2;
  const minRatio = 0.08; // 8% advisory minimum
  if (ratio >= minRatio) {
    return advisory('pass', 'Daylight ratio', `${(ratio * 100).toFixed(1)}% glazed area / floor area (min: ${(minRatio * 100).toFixed(0)}%).`);
  }
  return advisory('warn', 'Daylight ratio', `${(ratio * 100).toFixed(1)}% glazed area / floor area — below ${(minRatio * 100).toFixed(0)}% advisory minimum.`, 'Consider adding more or larger windows.');
}

export function checkVentilationRatio(openableAreaM2: number, floorAreaM2: number): ComplianceCheck {
  if (floorAreaM2 <= 0 || openableAreaM2 <= 0) {
    return advisory('info', 'Ventilation ratio', 'Add openable window area and room data for ventilation check.');
  }
  const ratio = openableAreaM2 / floorAreaM2;
  const minRatio = 0.05; // 5% advisory minimum
  if (ratio >= minRatio) {
    return advisory('pass', 'Ventilation ratio', `${(ratio * 100).toFixed(1)}% openable / floor area (min: ${(minRatio * 100).toFixed(0)}%).`);
  }
  return advisory('warn', 'Ventilation ratio', `${(ratio * 100).toFixed(1)}% openable / floor area — below ${(minRatio * 100).toFixed(0)}% advisory minimum.`, 'Consider adding openable windows or mechanical ventilation.');
}

// ── Thermal estimates ──────────────────────────────────────────────────────

// Thermal conductivity (W/m·K) for common materials
const THERMAL_CONDUCTIVITY: Record<string, number> = {
  'Plasterboard': 0.25,
  'Timber stud': 0.13,
  'Brick': 0.77,
  'Concrete block': 1.13,
  'Insulation (mineral wool)': 0.04,
  'Insulation (PIR)': 0.022,
  'Cavity': 0.18,
  'Render': 0.5,
};

export function checkUValue(layers: { thickness: number; material: string }[]): ComplianceCheck {
  if (layers.length === 0) {
    return advisory('info', 'U-value', 'Define wall assembly layers to calculate U-value.');
  }
  let rTotal = 0;
  for (const layer of layers) {
    const k = THERMAL_CONDUCTIVITY[layer.material] ?? 0.25;
    rTotal += layer.thickness / k;
  }
  // Add surface resistances (simplified: 0.13 inside + 0.04 outside)
  rTotal += 0.17;
  if (rTotal <= 0) return advisory('info', 'U-value', 'Cannot calculate U-value — check layer definitions.');
  const uValue = 1 / rTotal;
  const passThresh = 0.28; // W/m²K (passivhaus-ish)
  const warnThresh = 0.45; // typical building regs
  if (uValue <= passThresh) {
    return advisory('pass', 'U-value', `U = ${uValue.toFixed(3)} W/m²K (high performance).`, `Total R = ${rTotal.toFixed(2)} m²K/W across ${layers.length} layers.`);
  }
  if (uValue <= warnThresh) {
    return advisory('pass', 'U-value', `U = ${uValue.toFixed(3)} W/m²K (meets typical standards).`, `Total R = ${rTotal.toFixed(2)} m²K/W. Consider additional insulation for high performance.`);
  }
  return advisory('warn', 'U-value', `U = ${uValue.toFixed(3)} W/m²K — above ${warnThresh} W/m²K advisory threshold.`, `Total R = ${rTotal.toFixed(2)} m²K/W. Adding insulation would improve thermal performance.`);
}

export function checkHeatLoss(uValue: number, areaM2: number, deltaT = 20): ComplianceCheck {
  if (areaM2 <= 0 || uValue <= 0) return advisory('info', 'Heat loss', 'Provide U-value and area for heat loss estimate.');
  const watts = uValue * areaM2 * deltaT;
  return advisory('info', 'Heat loss', `~${watts.toFixed(0)} W at ΔT=${deltaT}°C (rough estimate for radiator sizing).`, `U = ${uValue.toFixed(3)} W/m²K × ${areaM2.toFixed(1)} m² × ${deltaT}°C. Advisory only — consult a heating engineer.`);
}

// ── Kitchen work triangle ───────────────────────────────────────────────────

export function checkKitchenTriangle(
  sink: { x: number; y: number },
  hob: { x: number; y: number },
  fridge: { x: number; y: number },
): ComplianceCheck {
  const sinkToHob = distance(sink, hob);
  const hobToFridge = distance(hob, fridge);
  const fridgeToSink = distance(fridge, sink);
  const perimeter = sinkToHob + hobToFridge + fridgeToSink;
  const legs = [sinkToHob, hobToFridge, fridgeToSink];

  const issues: string[] = [];
  const maxLeg = 2.7; // 2.7m advisory maximum per leg
  const minLeg = 1.2; // 1.2m advisory minimum per leg
  const maxPerimeter = 8; // 8m advisory maximum perimeter

  for (const [i, leg] of ['sink→hob', 'hob→fridge', 'fridge→sink'].entries()) {
    if (legs[i] > maxLeg) issues.push(`${leg}: ${(legs[i] * 100).toFixed(0)} cm exceeds ${(maxLeg * 100).toFixed(0)} cm max`);
    if (legs[i] < minLeg) issues.push(`${leg}: ${(legs[i] * 100).toFixed(0)} cm below ${(minLeg * 100).toFixed(0)} cm min`);
  }

  const detail = `Legs: ${legs.map((l) => (l * 100).toFixed(0)).join(' / ')} cm · Perimeter: ${(perimeter * 100).toFixed(0)} cm`;

  if (issues.length > 0) {
    return advisory('warn', 'Kitchen triangle', `${issues.join('; ')}.`, detail + ' — Advisory work triangle guidelines: legs 1.2–2.7 m each, perimeter 4–8 m.');
  }

  if (perimeter > maxPerimeter) {
    return advisory('warn', 'Kitchen triangle', `Work triangle perimeter ${(perimeter * 100).toFixed(0)} cm exceeds ${(maxPerimeter * 100).toFixed(0)} cm advisory max.`, detail);
  }

  return advisory('pass', 'Kitchen triangle', `Work triangle is within advisory guidelines.`, detail);
}

// ── Window-room association ──────────────────────────────────────────────────

/**
 * Determine which rooms a window belongs to based on its host wall.
 * A window belongs to a room only when its host wall bounds exactly that room.
 * If a wall bounds multiple rooms (partition wall), the window is ambiguous
 * and excluded with a diagnostic.
 */
function resolveWindowRooms(
  document: ProjectDocument,
): { windowRoomMap: Map<string, string[]>; diagnostics: ComplianceCheck[] } {
  const windowRoomMap = new Map<string, string[]>();
  const diagnostics: ComplianceCheck[] = [];

  // Build a map of wallId → set of roomIds that use that wall.
  const wallRooms = new Map<string, string[]>();
  for (const room of document.rooms) {
    for (const wallId of room.wallIds) {
      const rooms = wallRooms.get(wallId) ?? [];
      rooms.push(room.id);
      wallRooms.set(wallId, rooms);
    }
  }

  for (const opening of document.openings) {
    if (opening.kind !== 'window') continue;
    const window = opening as WindowOpening;
    const wall = document.walls.find((w) => w.id === window.wallId);
    if (!wall) {
      diagnostics.push(advisory('info', 'Window-room association', `Window ${window.id} has no host wall — excluded.`));
      continue;
    }

    const roomIds = wallRooms.get(window.wallId);
    if (!roomIds || roomIds.length === 0) {
      // Wall does not bound any room — window is orphaned.
      diagnostics.push(advisory('info', 'Window-room association', `Window ${window.id} host wall bounds no room — excluded.`));
      windowRoomMap.set(window.id, []);
    } else if (roomIds.length === 1) {
      // Wall bounds exactly one room — unambiguous.
      windowRoomMap.set(window.id, [roomIds[0]]);
    } else {
      // Wall bounds multiple rooms — ambiguous.
      diagnostics.push(advisory('warn', 'Window-room association', `Window ${window.id} host wall bounds ${roomIds.length} rooms — ambiguous, excluded. Consider splitting the wall.`));
      windowRoomMap.set(window.id, []);
    }
  }

  return { windowRoomMap, diagnostics };
}

/**
 * Compute openable area for a window based on its subtype.
 * - Fixed: 0 openable area
 * - Casement: 50% of glazed area
 * - Sliding: 50% of glazed area
 */
function openableArea(window: WindowOpening): number {
  const glazedArea = window.width * window.height;
  switch (window.subtype) {
    case 'fixed': return 0;
    case 'casement': return glazedArea * 0.5;
    case 'sliding': return glazedArea * 0.5;
    default: return glazedArea * 0.5;
  }
}

// ── Run all checks for a document ───────────────────────────────────────────

export function runComplianceChecks(document: ProjectDocument, options?: {
  egressPath?: { x: number; y: number }[];
  corridorWidthM?: number;
  wheelchairDiameterM?: number;
}): ComplianceResult {
  const checks: ComplianceCheck[] = [];

  // Egress
  checks.push(checkEgressPath(options?.egressPath ?? []));

  // Occupancy — uses measured room area, never targetArea
  const firstRoom = document.rooms[0];
  if (firstRoom) {
    const geom = computeRoomGeometry(firstRoom, document);
    if (geom) {
      checks.push(checkOccupancy(geom.area, firstRoom.useTag ?? 'residential', 0));
    }
  }

  // Door clear width (check all doors)
  for (const opening of document.openings) {
    if (opening.kind === 'door') {
      const check = checkDoorClearWidth(opening);
      check.entityId = opening.id;
      checks.push(check);
    }
  }

  // Corridor width
  checks.push(checkCorridorWidth(options?.corridorWidthM ?? 0));

  // Stair riser/tread
  for (const stair of document.stairs) {
    const riserMm = (stair.totalRise / stair.numRisers) * 1000;
    const run = distance({ x: stair.startX, y: stair.startY }, { x: stair.endX, y: stair.endY });
    const treadMm = (run / stair.numRisers) * 1000;
    if (riserMm > 0 && treadMm > 0) {
      const check = checkStairRiserTread(riserMm, treadMm);
      check.entityId = stair.id;
      checks.push(check);
    }
  }

  // Wheelchair turning
  checks.push(checkWheelchairTurningCircle(options?.wheelchairDiameterM ?? 0));

  // Room area/height checks — use canonical measured geometry
  for (const room of document.rooms) {
    const geom = computeRoomGeometry(room, document);
    if (geom) {
      const check = checkMinimumRoomArea(geom.area, room.name);
      check.entityId = room.id;
      checks.push(check);
    } else {
      checks.push(checkMinimumRoomArea(0, room.name));
    }
    const layer = document.layers.find((l) => l.id === room.layerId);
    if (layer?.height) {
      const check = checkMinimumRoomHeight(layer.height);
      check.entityId = room.id;
      checks.push(check);
    }
  }

  // Window-room association with diagnostics for ambiguous windows
  const { windowRoomMap, diagnostics: wrDiagnostics } = resolveWindowRooms(document);
  checks.push(...wrDiagnostics);

  // Daylight / ventilation — uses per-room assigned windows
  let totalRoomFloorArea = 0;
  const roomFloorAreas = new Map<string, number>();
  for (const room of document.rooms) {
    const geom = computeRoomGeometry(room, document);
    const area = geom ? geom.area : 0;
    roomFloorAreas.set(room.id, area);
    totalRoomFloorArea += area;
  }

  // Per-room window area (only unambiguously assigned windows)
  const roomWindowAreas = new Map<string, number>();
  const roomOpenableAreas = new Map<string, number>();
  for (const opening of document.openings) {
    if (opening.kind !== 'window') continue;
    const window = opening as WindowOpening;
    const assignedRooms = windowRoomMap.get(window.id) ?? [];
    // Only count windows assigned to exactly one room
    for (const roomId of assignedRooms) {
      const wa = (roomWindowAreas.get(roomId) ?? 0) + window.width * window.height;
      roomWindowAreas.set(roomId, wa);
      const oa = (roomOpenableAreas.get(roomId) ?? 0) + openableArea(window);
      roomOpenableAreas.set(roomId, oa);
    }
  }

  // Aggregate for document-level checks
  let totalWindowArea = 0;
  let totalOpenableArea = 0;
  for (const opening of document.openings) {
    if (opening.kind !== 'window') continue;
    const window = opening as WindowOpening;
    const assignedRooms = windowRoomMap.get(window.id) ?? [];
    // Only count unambiguously assigned windows
    if (assignedRooms.length === 1) {
      totalWindowArea += window.width * window.height;
      totalOpenableArea += openableArea(window);
    }
  }

  if (document.rooms.length > 0) {
    for (const room of document.rooms) {
      const floorArea = roomFloorAreas.get(room.id) ?? 0;
      const winArea = roomWindowAreas.get(room.id) ?? 0;
      const openArea = roomOpenableAreas.get(room.id) ?? 0;
      if (floorArea > 0) {
        const dlCheck = checkDaylightRatio(winArea, floorArea);
        dlCheck.entityId = room.id;
        checks.push(dlCheck);
        const vnCheck = checkVentilationRatio(openArea, floorArea);
        vnCheck.entityId = room.id;
        checks.push(vnCheck);
      }
    }
  } else {
    checks.push(checkDaylightRatio(totalWindowArea, totalRoomFloorArea));
    checks.push(checkVentilationRatio(totalOpenableArea, totalRoomFloorArea || 20));
  }

  // Thermal
  for (const wallType of document.wallTypes) {
    const layers = wallType.layers.map((l) => ({ thickness: l.thickness, material: l.material ?? 'Unknown' }));
    checks.push(checkUValue(layers));
    if (firstRoom) {
      const geom = computeRoomGeometry(firstRoom, document);
      if (geom) {
        const wallArea = geom.area * 4; // rough wall area estimate
        const rTotal = layers.reduce((s, l) => s + l.thickness / (THERMAL_CONDUCTIVITY[l.material as string] ?? 0.25), 0) + 0.17;
        if (rTotal > 0) {
          checks.push(checkHeatLoss(1 / rTotal, wallArea));
        }
      }
    }
  }

  // Kitchen triangle (sample positions if items exist)
  const sinkItem = document.items.find((i) => i.catalogItemId === 'kitchen-sink');
  const hobItem = document.items.find((i) => i.catalogItemId?.includes('hob') || i.catalogItemId === 'kitchen-hob');
  const fridgeItem = document.items.find((i) => i.catalogItemId?.includes('fridge') || i.catalogItemId === 'kitchen-fridge');
  if (sinkItem && hobItem && fridgeItem) {
    const kitchenCheck = checkKitchenTriangle(
      { x: sinkItem.transform.x, y: sinkItem.transform.y },
      { x: hobItem.transform.x, y: hobItem.transform.y },
      { x: fridgeItem.transform.x, y: fridgeItem.transform.y },
    );
    // Kitchen triangle applies to all three items; use sink as primary anchor.
    kitchenCheck.entityId = sinkItem.id;
    checks.push(kitchenCheck);
  }

  return { checks };
}
