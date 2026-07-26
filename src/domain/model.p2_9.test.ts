import { describe, expect, it } from 'vitest';
import { zoneSchema, PROJECT_COLLECTION_LIMITS, validateProjectDocument, type Zone, type Room } from './model';
import { createDefaultProject } from './defaults';

const createId = (): string => crypto.randomUUID();

describe('P2.9 zone schema', () => {
  it('accepts a valid zone', () => {
    const zone: Zone = { id: createId(), name: 'Fire Compartment A', color: '#ff4444', geometry: null };
    expect(zoneSchema.parse(zone)).toEqual(zone);
  });

  it('rejects zone without color', () => {
    expect(() => zoneSchema.parse({ id: createId(), name: 'Test' })).toThrow();
  });

  it('defaults compatible v2 metadata zones to unplaced geometry', () => {
    const zone = zoneSchema.parse({ id: createId(), name: 'Legacy zone', color: '#ff4444' });
    expect(zone.geometry).toBeNull();
  });

  it('is included in PROJECT_COLLECTION_LIMITS', () => {
    expect(PROJECT_COLLECTION_LIMITS.zones).toBe(50);
  });
});

describe('P2.9 room extended fields', () => {
  it('accepts room with optional fields', () => {
    const doc = createDefaultProject();
    const room: Room = {
      id: createId(), layerId: doc.layers[0].id, name: 'Office',
      fill: null, materialTag: null, wallIds: [], labelPosition: null,
      hatchPattern: 'none' as const, hatchScale: 1, hatchColor: null,
    };
    doc.rooms.push(room);
    expect(() => validateProjectDocument(doc)).not.toThrow();
  });

  it('accepts room with all fields', () => {
    const doc = createDefaultProject();
    const zone: Zone = { id: createId(), name: 'Thermal Zone', color: '#44aaff', geometry: null };
    doc.zones.push(zone);
    const room: Room = {
      id: createId(), layerId: doc.layers[0].id, name: 'Meeting Room',
      roomNumber: '101', fill: null, materialTag: null,
      useTag: 'office', finishFloor: 'carpet', finishWall: 'paint', finishCeiling: 'suspended',
      targetArea: 20, wallIds: [], labelPosition: null,
      zoneId: zone.id,
      hatchPattern: 'none' as const, hatchScale: 1, hatchColor: null,
    };
    doc.rooms.push(room);
    const validated = validateProjectDocument(doc);
    expect(validated.rooms[0].roomNumber).toBe('101');
    expect(validated.rooms[0].useTag).toBe('office');
    expect(validated.rooms[0].finishFloor).toBe('carpet');
    expect(validated.rooms[0].targetArea).toBe(20);
  });
});

describe('P2.9 default project includes zones', () => {
  it('includes empty zones array', () => {
    const doc = createDefaultProject();
    expect(doc.zones).toEqual([]);
  });
});
