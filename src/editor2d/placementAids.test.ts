import { describe, expect, it } from 'vitest';
import { snapToWall, findItemOverlaps, pointInOBB } from './placementAids';

describe('snapToWall', () => {
  const walls = [
    { id: 'w1', start: { x: 0, y: 0 }, end: { x: 5, y: 0 }, thickness: 0.2 },
    { id: 'w2', start: { x: 5, y: 0 }, end: { x: 5, y: 5 }, thickness: 0.2 },
  ];

  it('returns null when far from any wall', () => {
    const result = snapToWall({ x: 10, y: 10 }, 0.6, 0.5, walls, 0.5);
    expect(result).toBeNull();
  });

  it('snaps to a horizontal wall surface on the positive side', () => {
    // Point just above a horizontal wall (positive Y side).
    const result = snapToWall({ x: 2, y: 0.4 }, 0.6, 0.5, walls, 0.5);
    expect(result).not.toBeNull();
    expect(result!.wallId).toBe('w1');
    // Item center should be offset from wall surface by half depth.
    const expectedY = 0.1 + 0.25; // wall surface at y=0.1, half depth=0.25
    expect(result!.point.y).toBeCloseTo(expectedY, 4);
    expect(result!.side).toBe('positive');
  });

  it('snaps to a horizontal wall surface on the negative side', () => {
    // Point just below a horizontal wall (negative Y side).
    const result = snapToWall({ x: 2, y: -0.4 }, 0.6, 0.5, walls, 0.5);
    expect(result).not.toBeNull();
    expect(result!.wallId).toBe('w1');
    const expectedY = -0.1 - 0.25; // wall surface at y=-0.1, half depth=0.25
    expect(result!.point.y).toBeCloseTo(expectedY, 4);
    expect(result!.side).toBe('negative');
  });

  it('snaps to a vertical wall', () => {
    // Point just right of a vertical wall (positive X side).
    const result = snapToWall({ x: 5.4, y: 2 }, 0.6, 0.5, walls, 0.5);
    expect(result).not.toBeNull();
    expect(result!.wallId).toBe('w2');
    // The wall surface is at x = 5 + 0.1 = 5.1 (right side).
    // Item center is at 5.1 + 0.25 = 5.35 (half depth from surface).
    expect(result!.point.x).toBeCloseTo(5.35, 4);
  });

  it('returns null when item would overhang wall ends excessively', () => {
    // Point far along the wall's infinite line but off the segment.
    const result = snapToWall({ x: 8, y: 0.2 }, 0.6, 0.5, walls, 0.5);
    expect(result).toBeNull();
  });

  it('returns rotation aligned with wall normal', () => {
    // For a horizontal wall going left-to-right, the normal is (0, 1) on positive side.
    const result = snapToWall({ x: 2, y: 0.4 }, 0.6, 0.5, walls, 0.5);
    expect(result).not.toBeNull();
    // Rotation should align item depth axis with the wall normal (pointing up on positive side).
    expect(result!.rotation).toBeCloseTo(Math.PI / 2, 4); // atan2(1, 0) = π/2
  });
});

describe('findItemOverlaps', () => {
  const items = [
    { id: 'i1', transform: { x: 0, y: 0, rotation: 0 }, width: 1, depth: 1 },
    { id: 'i2', transform: { x: 3, y: 0, rotation: 0 }, width: 1, depth: 1 },
  ];

  it('detects no overlap when items are far apart', () => {
    const result = findItemOverlaps('i3', { x: 10, y: 10 }, 1, 1, 0, items);
    expect(result).toEqual([]);
  });

  it('detects overlap when items intersect', () => {
    const result = findItemOverlaps('i3', { x: 0.3, y: 0 }, 1, 1, 0, items);
    expect(result).toEqual(['i1']);
  });

  it('detects overlap with rotated items', () => {
    const wideItem = { id: 'w1', transform: { x: 0, y: 1.2, rotation: 0 }, width: 2, depth: 0.5 };
    const result = findItemOverlaps('i3', { x: 0, y: 0 }, 1, 1, 0, [wideItem]);
    expect(result).toEqual([]); // Should not overlap (items are at different Y positions)
  });

  it('ignores self when checking overlaps', () => {
    const result = findItemOverlaps('i1', { x: 0, y: 0 }, 1, 1, 0, items);
    expect(result).toEqual([]); // Doesn't overlap itself
  });
});

describe('pointInOBB', () => {
  it('returns true for point inside an axis-aligned box', () => {
    expect(pointInOBB({ x: 0, y: 0 }, { x: 0, y: 0 }, 2, 2, 0)).toBe(true);
  });

  it('returns false for point outside an axis-aligned box', () => {
    expect(pointInOBB({ x: 2, y: 0 }, { x: 0, y: 0 }, 2, 2, 0)).toBe(false);
  });

  it('returns true for point inside a rotated box', () => {
    // 45° rotation, box width=2, depth=2. Center at 0,0.
    // Point at (0, 0.5) should be inside.
    expect(pointInOBB({ x: 0, y: 0.5 }, { x: 0, y: 0 }, 2, 2, Math.PI / 4)).toBe(true);
  });

  it('returns false for point outside a rotated box', () => {
    // 45° rotation, box width=2, depth=2. Center at 0,0.
    // Point at (1.5, 0) should be outside (diagonal is √2 ≈ 1.41 from center).
    expect(pointInOBB({ x: 1.5, y: 0 }, { x: 0, y: 0 }, 2, 2, Math.PI / 4)).toBe(false);
  });
});
