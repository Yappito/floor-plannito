import { describe, it, expect } from 'vitest';
import {
  checkEgressPath,
  checkOccupancy,
  checkDoorClearWidth,
  checkCorridorWidth,
  checkStairRiserTread,
  checkStairHeadroom,
  checkMinimumRoomArea,
  checkWheelchairTurningCircle,
  checkDaylightRatio,
  checkUValue,
  checkKitchenTriangle,
  runComplianceChecks,
} from './compliance';
import { createDefaultProject } from './defaults';

describe('checkEgressPath', () => {
  it('returns info when no path points', () => {
    const result = checkEgressPath([]);
    expect(result.status).toBe('info');
    expect(result.advisory).toBe(true);
  });

  it('returns pass for short paths', () => {
    const result = checkEgressPath([{ x: 0, y: 0 }, { x: 5, y: 0 }]);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('5.0 m');
  });

  it('returns fail for long paths', () => {
    const result = checkEgressPath([{ x: 0, y: 0 }, { x: 30, y: 0 }]);
    expect(result.status).toBe('fail');
    expect(result.message).toContain('exceeds');
  });
});

describe('checkOccupancy', () => {
  it('returns pass with occupancy count', () => {
    const result = checkOccupancy(50, 'office', 0.5);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('5 persons');
  });

  it('warns when egress width is insufficient', () => {
    const result = checkOccupancy(200, 'assembly', 0.5);
    expect(result.status).toBe('warn');
  });
});

describe('checkDoorClearWidth', () => {
  it('passes for a standard 900mm door', () => {
    const result = checkDoorClearWidth({ width: 0.9 });
    expect(result.status).toBe('pass');
    expect(result.message).toContain('84 cm');
  });

  it('warns for a narrow 600mm door', () => {
    const result = checkDoorClearWidth({ width: 0.6 });
    expect(result.status).toBe('warn');
  });
});

describe('checkCorridorWidth', () => {
  it('passes for wide corridor', () => {
    expect(checkCorridorWidth(1.8).status).toBe('pass');
  });
  it('warns for narrow corridor', () => {
    expect(checkCorridorWidth(0.9).status).toBe('warn');
  });
});

describe('checkStairRiserTread', () => {
  it('passes for 175mm riser 280mm tread', () => {
    const result = checkStairRiserTread(175, 280);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('630 mm');
  });
  it('warns for extreme proportions (tread too narrow)', () => {
    const result = checkStairRiserTread(175, 150);
    expect(result.status).toBe('warn');
  });
  it('warns for extreme proportions (riser too high)', () => {
    const result = checkStairRiserTread(220, 280);
    expect(result.status).toBe('warn');
  });
});

describe('checkStairHeadroom', () => {
  it('passes when stair is fully inside a slab opening with adequate clearance', () => {
    const stair = { startX: 1, startY: 1, endX: 3, endY: 1, width: 1, totalRise: 2.7 };
    const slab = { elevation: 0, layerId: 'layer1', vertices: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }], openings: [[{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }]] };
    const slabLayerElevations = new Map([['layer1', 5]]);
    const result = checkStairHeadroom(stair, 0, [slab], slabLayerElevations);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('clear');
  });

  it('warns when headroom is below the minimum', () => {
    const stair = { startX: 1, startY: 1, endX: 3, endY: 1, width: 1, totalRise: 2.7 };
    const slab = { elevation: 0, layerId: 'layer1', vertices: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }], openings: [[{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }]] };
    const slabLayerElevations = new Map([['layer1', 3.5]]);
    const result = checkStairHeadroom(stair, 0, [slab], slabLayerElevations, 2.0);
    expect(result.status).toBe('warn');
    expect(result.message).toContain('below');
  });

  it('warns when stair footprint crosses a slab opening edge', () => {
    const stair = { startX: 2, startY: 2, endX: 8, endY: 2, width: 4, totalRise: 2.7 };
    const slab = { elevation: 0, layerId: 'layer1', vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], openings: [[{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }]] };
    const slabLayerElevations = new Map([['layer1', 5]]);
    const result = checkStairHeadroom(stair, 0, [slab], slabLayerElevations);
    expect(result.status).toBe('warn');
    expect(result.message).toMatch(/crosses|varies/i);
  });

  it('returns info when no overhead slab opening exists', () => {
    const stair = { startX: 0, startY: 0, endX: 3, endY: 0, width: 1, totalRise: 2.7 };
    const result = checkStairHeadroom(stair, 0, [], new Map());
    expect(result.status).toBe('info');
  });
});

describe('checkMinimumRoomArea', () => {
  it('passes for large rooms', () => {
    expect(checkMinimumRoomArea(20, 'Bedroom').status).toBe('pass');
  });
  it('warns for small rooms', () => {
    expect(checkMinimumRoomArea(4, 'Tiny room').status).toBe('warn');
  });
});

describe('checkWheelchairTurningCircle', () => {
  it('passes for 1.8m diameter', () => {
    expect(checkWheelchairTurningCircle(1.8).status).toBe('pass');
  });
  it('fails for 1.2m diameter', () => {
    expect(checkWheelchairTurningCircle(1.2).status).toBe('fail');
  });
});

describe('checkDaylightRatio', () => {
  it('passes with good ratio', () => {
    const result = checkDaylightRatio(3, 20);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('15.0%');
  });
  it('warns with poor ratio', () => {
    expect(checkDaylightRatio(0.5, 20).status).toBe('warn');
  });
});

describe('checkUValue', () => {
  it('calculates U-value from layers', () => {
    const result = checkUValue([
      { thickness: 0.1, material: 'Insulation (mineral wool)' },
      { thickness: 0.1, material: 'Brick' },
    ]);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('U =');
  });
  it('returns info for empty layers', () => {
    expect(checkUValue([]).status).toBe('info');
  });
});

describe('checkKitchenTriangle', () => {
  it('passes for good layout', () => {
    const result = checkKitchenTriangle(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 2 },
    );
    expect(result.status).toBe('pass');
  });
  it('warns for excessive distances', () => {
    const result = checkKitchenTriangle(
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 0, y: 5 },
    );
    expect(result.status).toBe('warn');
  });
});

describe('runComplianceChecks', () => {
  it('returns checks with disclaimer', () => {
    const doc = createDefaultProject('Test');
    const result = runComplianceChecks(doc);
    expect(result.checks.length).toBeGreaterThan(0);
    for (const check of result.checks) {
      expect(check.advisory).toBe(true);
      expect(check.disclaimer).toContain('Advisory');
    }
  });
});
