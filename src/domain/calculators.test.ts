import { describe, expect, it } from 'vitest';
import { paintCalculator, flooringCalculator, wallpaperCalculator } from './calculators';

describe('paint calculator', () => {
  it('computes paint for a rectangular room with no openings', () => {
    const result = paintCalculator(14, 2.7, [], 2);
    expect(result.wallAreaM2).toBeCloseTo(37.8);
    expect(result.netWallAreaM2).toBeCloseTo(37.8);
    expect(result.totalLitres).toBeCloseTo(7.6, 0); // 37.8 / 10 * 2
    expect(result.assumptions.length).toBeGreaterThan(0);
  });

  it('deducts half the opening area', () => {
    const openings = [{ width: 0.9, height: 2.1 }, { width: 1.2, height: 1.2 }];
    const result = paintCalculator(14, 2.7, openings, 2);
    const openingArea = 0.9 * 2.1 + 1.2 * 1.2;
    expect(result.openingDeductionM2).toBeCloseTo(openingArea * 0.5);
    expect(result.netWallAreaM2).toBeCloseTo(37.8 - openingArea * 0.5, 1);
  });

  it('defaults to 2 coats', () => {
    const result = paintCalculator(14, 2.7, []);
    expect(result.coats).toBe(2);
  });

  it('handles large openings that exceed wall area gracefully', () => {
    const result = paintCalculator(10, 2.7, [{ width: 10, height: 3 }], 2);
    expect(result.netWallAreaM2).toBeGreaterThanOrEqual(0);
    expect(result.totalLitres).toBeGreaterThanOrEqual(0);
  });
});

describe('flooring calculator', () => {
  it('computes packs for a room with default waste', () => {
    const result = flooringCalculator(20, 5);
    // 20 * 1.1 = 22, ceil(22 / 5) = 5
    expect(result.packsNeeded).toBe(5);
    expect(result.roomAreaM2).toBeCloseTo(20);
    expect(result.wasteFraction).toBeCloseTo(0.1);
  });

  it('uses custom waste fraction', () => {
    const result = flooringCalculator(20, 5, 0.15);
    // 20 * 1.15 = 23, ceil(23 / 5) = 5
    expect(result.packsNeeded).toBe(5);
    expect(result.wasteFraction).toBeCloseTo(0.15);
  });

  it('adjusts for larger pack coverage', () => {
    const result = flooringCalculator(25, 3.5, 0.1);
    // 25 * 1.1 = 27.5, ceil(27.5 / 3.5) = 8
    expect(result.packsNeeded).toBe(8);
  });

  it('handles zero area gracefully', () => {
    const result = flooringCalculator(0, 5);
    expect(result.packsNeeded).toBe(0);
  });
});

describe('wallpaper calculator', () => {
  it('computes rolls for a simple room', () => {
    const result = wallpaperCalculator(14, 2.7);
    // strips per roll: floor(10 / 2.7) = 3
    // strips needed: ceil(14 / 0.53) = 27
    // rolls: ceil(27 / 3) = 9
    expect(result.stripsPerRoll).toBe(3);
    expect(result.stripsNeeded).toBe(27);
    expect(result.rollsNeeded).toBe(9);
  });

  it('accounts for pattern repeat', () => {
    const result = wallpaperCalculator(14, 2.7, 0.53, 10, 0.3);
    // effective drop: 2.7 + 0.3 = 3.0
    // strips per roll: floor(10 / 3.0) = 3
    // strips needed: ceil(14 / 0.53) = 27
    // rolls: ceil(27 / 3) = 9
    expect(result.stripsPerRoll).toBe(3);
    expect(result.rollsNeeded).toBe(9);
    expect(result.patternRepeatM).toBeCloseTo(0.3);
  });

  it('handles tall walls with fewer strips per roll', () => {
    const result = wallpaperCalculator(14, 3.5, 0.53, 10);
    // strips per roll: floor(10 / 3.5) = 2
    // strips needed: 27
    // rolls: ceil(27 / 2) = 14
    expect(result.stripsPerRoll).toBe(2);
    expect(result.rollsNeeded).toBe(14);
  });
});
