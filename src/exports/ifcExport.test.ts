import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { exportToIfc } from './ifcExport';
import { createId } from '../domain/defaults';

describe('exportToIfc', () => {
  it('produces valid IFC-SPF header', () => {
    const doc = createDefaultProject('Test Project');
    const result = exportToIfc(doc);
    expect(result).toContain('ISO-10303-21');
    expect(result).toContain('HEADER');
    expect(result).toContain('FILE_SCHEMA');
    expect(result).toContain('IFC2X3');
    expect(result).toContain('ENDSEC');
    expect(result).toContain('END-ISO-10303-21');
  });

  it('contains IFCPROJECT with the project name', () => {
    const doc = createDefaultProject('My Building');
    const result = exportToIfc(doc);
    expect(result).toContain("IFCPROJECT('My Building'");
  });

  it('contains IFCSITE and IFCBUILDING', () => {
    const doc = createDefaultProject('Test');
    const result = exportToIfc(doc);
    expect(result).toContain('IFCSITE(');
    expect(result).toContain('IFCBUILDING(');
  });

  it('contains IFCBUILDINGSTOREY for levels', () => {
    const doc = createDefaultProject('Test');
    const result = exportToIfc(doc);
    expect(result).toContain('IFCBUILDINGSTOREY(');
    expect(result).toContain('Ground floor');
  });

  it('includes walls when present', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    const vId1 = createId();
    const vId2 = createId();
    doc.vertices.push({ id: vId1, layerId, x: 0, y: 0 }, { id: vId2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: createId(), layerId, startVertexId: vId1, endVertexId: vId2, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined });
    const result = exportToIfc(doc);
    expect(result).toContain('IFCWALLSTANDARDCASE(');
  });

  it('includes spaces from rooms', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    // Create a simple room rectangle
    const va = createId(); const vb = createId(); const vc = createId(); const vd = createId();
    doc.vertices.push(
      { id: va, layerId, x: 0, y: 0 },
      { id: vb, layerId, x: 5, y: 0 },
      { id: vc, layerId, x: 5, y: 4 },
      { id: vd, layerId, x: 0, y: 4 },
    );
    const w1 = createId(); const w2 = createId(); const w3 = createId(); const w4 = createId();
    doc.walls.push(
      { id: w1, layerId, startVertexId: va, endVertexId: vb, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined },
      { id: w2, layerId, startVertexId: vb, endVertexId: vc, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined },
      { id: w3, layerId, startVertexId: vc, endVertexId: vd, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined },
      { id: w4, layerId, startVertexId: vd, endVertexId: va, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined },
    );
    doc.rooms.push({
      id: createId(), layerId, name: 'Living Room', wallIds: [w1, w2, w3, w4],
      fill: '#e8f0e8', materialTag: null,
      labelPosition: null,
      roomNumber: undefined, useTag: undefined,
      finishFloor: undefined, finishWall: undefined, finishCeiling: undefined,
      targetArea: undefined, zoneId: undefined, ceilingHeight: undefined,
      hatchPattern: 'none' as const, hatchScale: 1, hatchColor: null,
    });
    const result = exportToIfc(doc);
    expect(result).toContain('IFCSPACE(');
    expect(result).toContain('Living Room');
  });

  it('is deterministic with same input', () => {
    const doc = createDefaultProject('Deterministic');
    const result1 = exportToIfc(doc);
    const result2 = exportToIfc(doc);
    expect(result1).toEqual(result2);
  });

  it('produces a valid end marker', () => {
    const doc = createDefaultProject('Test');
    const result = exportToIfc(doc);
    expect(result.trim().endsWith('END-ISO-10303-21;')).toBe(true);
  });
});
