import { describe, expect, it } from 'vitest';
import {
  columnShapeSchema,
  columnSchema,
  beamSchema,
  wiringPolylineSchema,
  PROJECT_COLLECTION_LIMITS,
  type Column,
  type Beam,
  type WiringPolyline,
} from './model';
import { createDefaultProject } from './defaults';

const createId = (): string => crypto.randomUUID();

describe('P2.6 column schema', () => {
  it('accepts a valid rectangular column', () => {
    const col: Column = {
      id: createId(),
      layerId: createId(),
      shape: 'rectangular',
      x: 5,
      y: 3,
      rotation: 0,
      width: 0.4,
      depth: 0.4,
      height: 3.0,
    };
    expect(columnSchema.parse(col)).toEqual(col);
  });

  it('accepts a valid circular column', () => {
    const col: Column = {
      id: createId(),
      layerId: createId(),
      shape: 'circular',
      x: 5,
      y: 3,
      radius: 0.25,
      height: 3.0,
    };
    expect(columnSchema.parse(col)).toEqual(col);
  });

  it('rejects rectangular column missing width', () => {
    expect(() => columnSchema.parse({
      id: createId(),
      layerId: createId(),
      shape: 'rectangular',
      x: 5,
      y: 3,
      rotation: 0,
      depth: 0.4,
      height: 3.0,
    })).toThrow();
  });

  it('rejects circular column with negative radius', () => {
    expect(() => columnSchema.parse({
      id: createId(),
      layerId: createId(),
      shape: 'circular',
      x: 5,
      y: 3,
      radius: -0.1,
      height: 3.0,
    })).toThrow();
  });

  it('rejects column with non-finite coordinates', () => {
    expect(() => columnSchema.parse({
      id: createId(),
      layerId: createId(),
      shape: 'rectangular',
      x: Infinity,
      y: 3,
      rotation: 0,
      width: 0.4,
      depth: 0.4,
      height: 3.0,
    })).toThrow();
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.columns).toBe(500);
  });
});

describe('P2.6 beam schema', () => {
  it('accepts a valid beam', () => {
    const beam: Beam = {
      id: createId(),
      layerId: createId(),
      startX: 0,
      startY: 0,
      endX: 5,
      endY: 0,
      width: 0.3,
      depth: 0.4,
      elevation: 2.4,
    };
    expect(beamSchema.parse(beam)).toEqual(beam);
  });

  it('rejects beam with zero width', () => {
    expect(() => beamSchema.parse({
      id: createId(),
      layerId: createId(),
      startX: 0,
      startY: 0,
      endX: 5,
      endY: 0,
      width: 0,
      depth: 0.4,
      elevation: 2.4,
    })).toThrow();
  });

  it('accepts beam at floor level', () => {
    const beam: Beam = {
      id: createId(),
      layerId: createId(),
      startX: 0,
      startY: 0,
      endX: 3,
      endY: 4,
      width: 0.2,
      depth: 0.3,
      elevation: 0,
    };
    expect(beamSchema.parse(beam)).toEqual(beam);
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.beams).toBe(500);
  });
});

describe('P2.6 wiring polyline schema', () => {
  it('accepts a valid wiring polyline', () => {
    const polyline: WiringPolyline = {
      id: createId(),
      layerId: createId(),
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
      ],
      routed: true,
    };
    expect(wiringPolylineSchema.parse(polyline)).toEqual(polyline);
  });

  it('defaults routed to true', () => {
    const polyline = wiringPolylineSchema.parse({
      id: createId(),
      layerId: createId(),
      points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    });
    expect(polyline.routed).toBe(true);
  });

  it('rejects wiring polyline with fewer than 2 points', () => {
    expect(() => wiringPolylineSchema.parse({
      id: createId(),
      layerId: createId(),
      points: [{ x: 0, y: 0 }],
    })).toThrow();
  });

  it('rejects wiring polyline with more than 200 points', () => {
    const points = Array.from({ length: 201 }, (_, i) => ({ x: i, y: i }));
    expect(() => wiringPolylineSchema.parse({
      id: createId(),
      layerId: createId(),
      points,
    })).toThrow();
  });

  it('rejects wiring polyline with non-finite coordinates', () => {
    expect(() => wiringPolylineSchema.parse({
      id: createId(),
      layerId: createId(),
      points: [{ x: NaN, y: 0 }, { x: 1, y: 1 }],
    })).toThrow();
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.wiringPolylines).toBe(500);
  });
});

describe('P2.6 default project document includes empty new collections', () => {
  it('includes empty columns, beams, wiringPolylines', () => {
    const doc = createDefaultProject();
    expect(doc.columns).toEqual([]);
    expect(doc.beams).toEqual([]);
    expect(doc.wiringPolylines).toEqual([]);
  });
});

describe('P2.6 total entity count includes new collections', () => {
  it('counts columns, beams, and wiringPolylines in total entities', () => {
    const doc = createDefaultProject();
    const total = doc.layers.length + doc.vertices.length + doc.walls.length
      + doc.openings.length + doc.items.length + doc.customFurnitureDefinitions.length
      + doc.labels.length + doc.dimensions.length + doc.backgrounds.length
      + doc.assets.length + doc.rooms.length + doc.wallTypes.length
      + doc.guideLines.length + doc.guidePoints.length
      + doc.columns.length + doc.beams.length + doc.wiringPolylines.length;
    expect(total).toBeGreaterThanOrEqual(1); // At least the layer
  });
});
