import { describe, expect, it } from 'vitest';
import {
  slabSchema,
  stairSchema,
  railingSchema,
  PROJECT_COLLECTION_LIMITS,
  validateProjectDocument,
  type Slab,
  type Stair,
  type Railing,
  type Room,
} from './model';
import { createDefaultProject } from './defaults';

const createId = (): string => crypto.randomUUID();

describe('P2.7 slab schema', () => {
  it('accepts a valid slab', () => {
    const slab: Slab = {
      id: createId(),
      layerId: createId(),
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 4 },
        { x: 0, y: 4 },
      ],
      thickness: 0.2,
      elevation: 0,
    };
    expect(slabSchema.parse(slab)).toEqual(slab);
  });

  it('rejects slab with fewer than 3 vertices', () => {
    expect(() => slabSchema.parse({
      id: createId(),
      layerId: createId(),
      vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }],
      thickness: 0.2,
      elevation: 0,
    })).toThrow();
  });

  it('rejects slab with zero thickness', () => {
    expect(() => slabSchema.parse({
      id: createId(),
      layerId: createId(),
      vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }],
      thickness: 0,
      elevation: 0,
    })).toThrow();
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.slabs).toBe(200);
  });
});

describe('P2.7 stair schema', () => {
  it('accepts a valid straight stair', () => {
    const stair: Stair = {
      id: createId(),
      layerId: createId(),
      stairType: 'straight',
      startX: 0, startY: 0,
      endX: 3, endY: 0,
      width: 1.0,
      totalRise: 2.7,
      numRisers: 15,
      landingFraction: 0.5,
    };
    expect(stairSchema.parse(stair)).toEqual(stair);
  });

  it('accepts L-shaped stair', () => {
    const stair: Stair = {
      id: createId(),
      layerId: createId(),
      stairType: 'l-shaped',
      startX: 0, startY: 0,
      endX: 2, endY: 2,
      width: 0.9,
      totalRise: 2.7,
      numRisers: 14,
      landingFraction: 0.5,
    };
    expect(stairSchema.parse(stair)).toEqual(stair);
  });

  it('rejects stair with zero risers', () => {
    expect(() => stairSchema.parse({
      id: createId(),
      layerId: createId(),
      stairType: 'straight',
      startX: 0, startY: 0,
      endX: 3, endY: 0,
      width: 1.0,
      totalRise: 2.7,
      numRisers: 0,
    })).toThrow();
  });

  it('defaults landingFraction to 0.5', () => {
    const stair = stairSchema.parse({
      id: createId(),
      layerId: createId(),
      stairType: 'straight',
      startX: 0, startY: 0,
      endX: 3, endY: 0,
      width: 1.0,
      totalRise: 2.7,
      numRisers: 15,
    });
    expect(stair.landingFraction).toBe(0.5);
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.stairs).toBe(200);
  });
});

describe('P2.7 railing schema', () => {
  it('accepts a valid railing', () => {
    const railing: Railing = {
      id: createId(),
      layerId: createId(),
      vertices: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 3 },
      ],
      height: 1.0,
      offset: 0,
    };
    expect(railingSchema.parse(railing)).toEqual(railing);
  });

  it('defaults offset to 0', () => {
    const railing = railingSchema.parse({
      id: createId(),
      layerId: createId(),
      vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }],
      height: 0.9,
    });
    expect(railing.offset).toBe(0);
  });

  it('rejects railing with single vertex', () => {
    expect(() => railingSchema.parse({
      id: createId(),
      layerId: createId(),
      vertices: [{ x: 0, y: 0 }],
      height: 1.0,
    })).toThrow();
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.railings).toBe(500);
  });
});

describe('P2.7 default project includes new collections', () => {
  it('includes empty slabs, stairs, railings', () => {
    const doc = createDefaultProject();
    expect(doc.slabs).toEqual([]);
    expect(doc.stairs).toEqual([]);
    expect(doc.railings).toEqual([]);
  });
});

describe('P2.7 room ceiling height', () => {
  it('validateProjectDocument accepts rooms with ceilingHeight', () => {
    const doc = createDefaultProject();
    const room: Room = {
      id: createId(),
      layerId: doc.layers[0].id,
      name: 'Test Room',
      fill: null,
      materialTag: null,
      ceilingHeight: null,
      wallIds: [],
      labelPosition: null,
      hatchPattern: 'none' as const,
      hatchScale: 1,
      hatchColor: null,
    };
    doc.rooms.push(room);
    const validated = validateProjectDocument(doc);
    expect(validated.rooms[0].ceilingHeight).toBeNull();
  });
});
