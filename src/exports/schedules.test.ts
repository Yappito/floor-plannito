import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import type { ProjectDocument } from '../domain/model';
import {
  doorSchedule,
  windowSchedule,
  furnitureSchedule,
  quantityTakeoff,
  scheduleToCsv,
  generateAllSchedules,
  scheduleToSvg,
} from './schedules';

function docWithOpenings(): ProjectDocument {
  const doc = createDefaultProject('Test');
  const layerId = doc.layers[0].id;
  // Add walls so openings have walls to reference
  const v1 = { id: 'v1', layerId, x: 0, y: 0 };
  const v2 = { id: 'v2', layerId, x: 10, y: 0 };
  const wall = { id: 'w1', layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 2.7 };
  doc.vertices.push(v1, v2);
  doc.walls.push(wall);
  doc.openings.push(
    { id: 'd1', layerId, wallId: 'w1', offset: 0.5, width: 0.8, height: 2.1, sillHeight: 0, kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' },
    { id: 'd2', layerId, wallId: 'w1', offset: 2.0, width: 0.9, height: 2.1, sillHeight: 0, kind: 'door', hingeSide: 'end', swingSide: 'negative', subtype: 'double' },
    { id: 'w01', layerId, wallId: 'w1', offset: 4.0, width: 1.2, height: 1.5, sillHeight: 0.9, kind: 'window', subtype: 'casement' },
    { id: 'w02', layerId, wallId: 'w1', offset: 6.0, width: 0.8, height: 1.2, sillHeight: 1.0, kind: 'window', subtype: 'fixed' },
  );
  return doc;
}

function docWithFurniture(): ProjectDocument {
  const doc = createDefaultProject('Test');
  const layerId = doc.layers[0].id;
  doc.items.push(
    { id: 'i1', layerId, category: 'chair', catalogItemId: 'chair-desk', customItemId: null, transform: { x: 0, y: 0, elevation: 0, rotation: 0 }, width: 0.5, depth: 0.5, height: 0.8, locked: false, color: null, materialTag: null },
    { id: 'i2', layerId, category: 'table', catalogItemId: 'table-rect', customItemId: null, transform: { x: 2, y: 2, elevation: 0, rotation: 0 }, width: 1.2, depth: 0.8, height: 0.75, locked: false, color: null, materialTag: null },
    { id: 'i3', layerId, category: 'chair', catalogItemId: 'chair-desk', customItemId: null, transform: { x: 1, y: 1, elevation: 0, rotation: 0 }, width: 0.5, depth: 0.5, height: 0.8, locked: false, color: null, materialTag: null },
  );
  return doc;
}

describe('Door schedule', () => {
  it('generates door schedule with grouped entries', () => {
    const doc = docWithOpenings();
    const schedule = doorSchedule(doc);
    expect(schedule.name).toBe('Door Schedule');
    expect(schedule.rows).toHaveLength(2);
    expect(schedule.rows[0].mark).toBe('D01');
    expect(schedule.rows[1].mark).toBe('D02');
  });

  it('includes type, width, height, count columns', () => {
    const doc = docWithOpenings();
    const schedule = doorSchedule(doc);
    expect(schedule.columns.map((c) => c.key)).toContain('type');
    expect(schedule.columns.map((c) => c.key)).toContain('width');
    expect(schedule.columns.map((c) => c.key)).toContain('height');
    expect(schedule.columns.map((c) => c.key)).toContain('count');
  });

  it('returns empty rows for no doors', () => {
    const doc = createDefaultProject('Test');
    const schedule = doorSchedule(doc);
    expect(schedule.rows).toHaveLength(0);
  });
});

describe('Window schedule', () => {
  it('generates window schedule with grouped entries', () => {
    const doc = docWithOpenings();
    const schedule = windowSchedule(doc);
    expect(schedule.name).toBe('Window Schedule');
    expect(schedule.rows).toHaveLength(2);
  });

  it('includes type, width, height, sillHeight, count', () => {
    const doc = docWithOpenings();
    const schedule = windowSchedule(doc);
    expect(schedule.columns.map((c) => c.key)).toContain('sillHeight');
  });

  it('returns empty for no windows', () => {
    const doc = createDefaultProject('Test');
    const schedule = windowSchedule(doc);
    expect(schedule.rows).toHaveLength(0);
  });
});

describe('Furniture schedule', () => {
  it('generates furniture schedule with grouped counts', () => {
    const doc = docWithFurniture();
    const schedule = furnitureSchedule(doc);
    expect(schedule.name).toBe('Furniture Schedule');
    // Two chairs (same dimensions) should be grouped, one table
    expect(schedule.rows).toHaveLength(2);
    const chairRow = schedule.rows.find((r) => r.name === 'Chair');
    expect(chairRow).toBeDefined();
    expect(chairRow!.count).toBe(2);
  });

  it('returns empty for no furniture', () => {
    const doc = createDefaultProject('Test');
    const schedule = furnitureSchedule(doc);
    expect(schedule.rows).toHaveLength(0);
  });
});

describe('Quantity takeoff', () => {
  it('generates wall takeoff', () => {
    const doc = docWithOpenings();
    const schedules = quantityTakeoff(doc);
    const wallSched = schedules.find((s) => s.name === 'Wall Takeoff');
    expect(wallSched).toBeDefined();
    expect(wallSched!.rows).toHaveLength(1);
    expect(wallSched!.rows[0].type).toBe('Generic');
  });

  it('generates room finishes for rooms with targetArea', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.rooms.push({
      id: 'r1', layerId, name: 'Living Room', wallIds: [], labelPosition: null,
      fill: null, materialTag: null, targetArea: 20, ceilingHeight: null,
      hatchPattern: 'none', hatchScale: 1, hatchColor: null,
    });
    const schedules = quantityTakeoff(doc);
    const finishSched = schedules.find((s) => s.name === 'Room Finishes');
    expect(finishSched).toBeDefined();
  });

  it('reports net slab area after subtracting shaft openings', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: 'slab-1', layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      openings: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]],
    });

    const slabSchedule = quantityTakeoff(doc).find((schedule) => schedule.name === 'Slab Takeoff');

    expect(slabSchedule?.rows).toEqual([{ totalArea: '96 m²', count: 1 }]);
  });
});

describe('CSV export', () => {
  it('produces valid CSV with header and rows', () => {
    const doc = docWithOpenings();
    const schedule = doorSchedule(doc);
    const csv = scheduleToCsv(schedule);
    expect(csv).toContain('Mark,Type,Width,Height,Count');
    expect(csv).toContain('D01');
  });

  it('escapes commas in values', () => {
    const csv = scheduleToCsv({ name: 'Test', columns: [{ key: 'v', label: 'Value' }], rows: [{ v: 'a,b' }] });
    expect(csv).toContain('"a,b"');
  });

  it('neutralizes formula injection in cells', () => {
    const injectionValues = ['=SUM(A1:A10)', '+1+1', '-1+1', '@SUM', '\t=cmd', '\r=cmd', '\n=cmd', '=HYPERLINK("http://bad")'];
    for (const val of injectionValues) {
      const csv = scheduleToCsv({ name: 'Test', columns: [{ key: 'v', label: 'Value' }], rows: [{ v: val }] });
      // The csv should have a single-quote prefix neutralizing the formula
      expect(csv, `value "${val}" should be neutralized`).toContain("'");
    }
  });

  it('preserves genuinely numeric cells', () => {
    const numericValues = ['42', '3.14', '-5', '0'];
    for (const val of numericValues) {
      const csv = scheduleToCsv({ name: 'Test', columns: [{ key: 'v', label: 'Value' }], rows: [{ v: val }] });
      // Numeric values should appear as-is, without a leading single-quote
      const lines = csv.split('\n');
      const dataLine = lines[1]; // second line = first data row
      expect(dataLine, `value "${val}" should preserve numeric form`).toBe(val);
    }
  });
});

describe('SVG rendering', () => {
  it('renders schedule name and data', () => {
    const doc = docWithOpenings();
    const schedule = doorSchedule(doc);
    const svg = scheduleToSvg(schedule, 10, 10);
    expect(svg).toContain('Door Schedule');
    expect(svg).toContain('D01');
    expect(svg).toContain('<line');
  });
});

describe('generateAllSchedules', () => {
  it('returns all schedules for a document', () => {
    const doc = docWithOpenings();
    const all = generateAllSchedules(doc);
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.find((s) => s.name === 'Door Schedule')).toBeDefined();
    expect(all.find((s) => s.name === 'Window Schedule')).toBeDefined();
  });
});
