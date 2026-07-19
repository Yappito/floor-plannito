/**
 * Local paint, flooring, and wallpaper calculators.
 *
 * All functions are pure, unit-aware arithmetic with transparent assumptions.
 * Results are advisory — always verify against local conditions.
 */

import type { Opening } from './model';

const PAINT_COVERAGE_M2_PER_LITRE = 10;
const DEFAULT_WASTE_FRACTION = 0.1;
const WALLPAPER_ROLL_WIDTH_M = 0.53;
const WALLPAPER_ROLL_LENGTH_M = 10;
const TYPICAL_ROLL_COVERAGE_M2 = 5; // For tile packs — 5 m² per box (common tile box size).

export interface PaintEstimate {
  wallAreaM2: number;
  openingDeductionM2: number;
  netWallAreaM2: number;
  litresPerCoat: number;
  coats: number;
  totalLitres: number;
  assumptions: string[];
}

export interface FlooringEstimate {
  roomAreaM2: number;
  wasteFraction: number;
  adjustedAreaM2: number;
  packCoverageM2: number;
  packsNeeded: number;
  assumptions: string[];
}

export interface WallpaperEstimate {
  perimeterM: number;
  wallHeightM: number;
  stripsPerRoll: number;
  stripsNeeded: number;
  rollsNeeded: number;
  patternRepeatM: number;
  assumptions: string[];
}

/**
 * Compute paint quantity for a room.
 *
 * @param perimeter — room wall centre-line perimeter (metres).
 * @param wallHeight — wall height (metres).
 * @param openings — openings on the room's walls (only width × height matter).
 * @param coats — number of coats (default 2).
 */
export function paintCalculator(
  perimeter: number,
  wallHeight: number,
  openings: Pick<Opening, 'width' | 'height'>[],
  coats: number = 2,
): PaintEstimate {
  const wallArea = perimeter * wallHeight;
  // Deduct half the opening area (standard decorating rule-of-thumb).
  const openingArea = openings.reduce((sum, o) => sum + o.width * o.height, 0);
  const deduction = openingArea * 0.5;
  const netArea = Math.max(0, wallArea - deduction);
  const litresPerCoat = netArea / PAINT_COVERAGE_M2_PER_LITRE;
  const totalLitres = litresPerCoat * coats;

  return {
    wallAreaM2: Number(wallArea.toFixed(2)),
    openingDeductionM2: Number(deduction.toFixed(2)),
    netWallAreaM2: Number(netArea.toFixed(2)),
    litresPerCoat: Number(litresPerCoat.toFixed(1)),
    coats,
    totalLitres: Number(totalLitres.toFixed(1)),
    assumptions: [
      `Paint coverage: ${PAINT_COVERAGE_M2_PER_LITRE} m²/L per coat`,
      'Half the opening area is deducted (standard rule of thumb)',
      'Does not account for texture, porosity, or multiple colours',
      'Advisory only — verify with your paint retailer',
    ],
  };
}

/**
 * Compute flooring material quantity for a room.
 *
 * @param roomAreaM2 — floor area of the room (square metres).
 * @param packCoverageM2 — coverage per pack (e.g. a box of planks or tiles).
 * @param wasteFraction — waste allowance as a decimal (e.g. 0.1 for 10 %).
 */
export function flooringCalculator(
  roomAreaM2: number,
  packCoverageM2: number = TYPICAL_ROLL_COVERAGE_M2,
  wasteFraction: number = DEFAULT_WASTE_FRACTION,
): FlooringEstimate {
  const adjustedArea = roomAreaM2 * (1 + wasteFraction);
  const packs = Math.ceil(adjustedArea / packCoverageM2);

  return {
    roomAreaM2: Number(roomAreaM2.toFixed(2)),
    wasteFraction,
    adjustedAreaM2: Number(adjustedArea.toFixed(2)),
    packCoverageM2,
    packsNeeded: packs,
    assumptions: [
      `Waste factor: ${(wasteFraction * 100).toFixed(0)}%`,
      'Actual waste depends on room layout and plank/tile orientation',
      'Buy an extra pack for cuts and future repairs',
      'Advisory only — measure your space before purchasing',
    ],
  };
}

/**
 * Compute wallpaper quantity for a room.
 *
 * @param perimeter — room wall centre-line perimeter (metres).
 * @param wallHeight — wall height (metres).
 * @param rollWidth — roll width in metres (default 0.53 m).
 * @param rollLength — roll length in metres (default 10 m).
 * @param patternRepeat — vertical pattern repeat in metres (default 0).
 */
export function wallpaperCalculator(
  perimeter: number,
  wallHeight: number,
  rollWidth: number = WALLPAPER_ROLL_WIDTH_M,
  rollLength: number = WALLPAPER_ROLL_LENGTH_M,
  patternRepeat: number = 0,
): WallpaperEstimate {
  const effectiveDrop = wallHeight + patternRepeat;
  const stripsPerRoll = effectiveDrop > 0 ? Math.floor(rollLength / effectiveDrop) : 0;
  const stripsNeeded = rollWidth > 0 ? Math.ceil(perimeter / rollWidth) : 0;
  const rollsNeeded = stripsPerRoll > 0 ? Math.ceil(stripsNeeded / stripsPerRoll) : 0;

  return {
    perimeterM: Number(perimeter.toFixed(2)),
    wallHeightM: Number(wallHeight.toFixed(2)),
    stripsPerRoll,
    stripsNeeded,
    rollsNeeded,
    patternRepeatM: patternRepeat,
    assumptions: [
      patternRepeat > 0
        ? `Pattern repeat: ${patternRepeat} m (adds waste per drop)`
        : 'No pattern repeat (plain or random match)',
      'Standard UK/EU roll width 0.53 m × 10 m length assumed',
      'Does not deduct doors/windows (standard trade method)',
      'Advisory only — verify with your decorator',
    ],
  };
}
