import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { exportToIfc } from './ifcExport';
import { createId } from '../domain/defaults';

function dataLines(ifc: string): string {
  // Return everything between DATA; and ENDSEC;
  const m = ifc.match(/DATA;\n([\s\S]*?)\nENDSEC;/);
  return m ? m[1] : '';
}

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
    expect(result).toContain('IFCPROJECT(');
    expect(result).toContain("'My Building'");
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

  it('uses an arbitrary profile with declared inner curves for slab shaft voids', () => {
    const doc = createDefaultProject('Slab void');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }],
      openings: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]],
    });

    const result = exportToIfc(doc);
    const profile = result.match(/#\d+=IFCARBITRARYPROFILEDEFWITHVOIDS\(\.AREA\.,\$,(#\d+),\((#\d+)\)\);/);

    expect(profile).not.toBeNull();
    expect(result).toContain(`${profile![1]}=IFCPOLYLINE(`);
    expect(result).toContain(`${profile![2]}=IFCPOLYLINE(`);
    expect(result).not.toContain('IFCARBITRARYCLOSEDPROFILEDEF');
    expect(result).toContain('IFCEXTRUDEDAREASOLID(');
    expect(result).not.toContain('IFCEXTRIUDEDAREASOLID(');
    expect(result).toContain('IFCSLAB(');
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

  // ── Harden tests ──────────────────────────────────────────

  it('has no duplicate entity IDs in DATA', () => {
    const doc = createDefaultProject('DupCheck');
    // Add a wall so we have more entities
    const layerId = doc.layers[0].id;
    const v1 = createId(); const v2 = createId();
    doc.vertices.push({ id: v1, layerId, x: 0, y: 0 }, { id: v2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: createId(), layerId, startVertexId: v1, endVertexId: v2, thickness: 0.2, height: 2.7, phase: undefined, curve: undefined, typeId: undefined });

    const result = exportToIfc(doc);
    const data = dataLines(result);
    // Every entity declaration starts with #N= on its own line
    const ids = [...data.matchAll(/^#(\d+)=/gm)].map((m) => m[1]);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });

  it('has no double-hash (##) in DATA declarations', () => {
    const doc = createDefaultProject('DblHash');
    const result = exportToIfc(doc);
    const data = dataLines(result);
    expect(data).not.toMatch(/##/);
  });

  it('declares length units as metres without millimetre prefix', () => {
    const doc = createDefaultProject('UnitTest');
    const result = exportToIfc(doc);
    // Should have IFCSIUNIT with .METRE. but not .MILLI.
    expect(result).toContain('IFCSIUNIT(*,.LENGTHUNIT.,.METRE.)');
    expect(result).not.toContain('.MILLI.');
  });

  it('doubles apostrophes in string values', () => {
    // Use the project name (always emitted) with an apostrophe
    const doc = createDefaultProject("Room's End");
    const result = exportToIfc(doc);
    // The escaped apostrophe should appear as doubled: ''
    expect(result).toContain("IFCPROJECT('Room''s End'");
  });

  it('rejects strings containing newline characters', () => {
    // Use the project name (always emitted) containing a newline
    const doc = createDefaultProject('Line1\nLine2');
    expect(() => exportToIfc(doc)).toThrow('control character');
  });

  it('assigns each entity and relationship its own unique ID', () => {
    const doc = createDefaultProject('UniqueIds');
    const result = exportToIfc(doc);
    const data = dataLines(result);
    // Each declaration: #N=ENTITY(...)
    const declarations = data.match(/^#\d+=/gm) || [];
    expect(declarations.length).toBeGreaterThan(0);
    const ids = declarations.map((d) => d.replace('#', '').replace('=', ''));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does not emit unresolved forward references', () => {
    const doc = createDefaultProject('RefCheck');
    const result = exportToIfc(doc);
    const data = dataLines(result);
    // Collect all declared IDs (#N=)
    const declared = new Set(
      [...data.matchAll(/^#(\d+)=/gm)].map((m) => m[1]),
    );
    // Collect all references (#N) that are NOT declarations
    const allRefs = [...data.matchAll(/(?<!=)#(\d+)(?!\d)/gm)].map((m) => m[1]);
    for (const ref of allRefs) {
      expect(declared.has(ref)).toBe(true);
    }
  });

  // ── P5.3 repair cycle 2: IFC validity ───────────────────

  it('uses IFCAXIS2PLACEMENT3D (not IFCLOCALPLACEMENT) as the slab extruded solid Position', () => {
    const doc = createDefaultProject('SolidPos');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      openings: [],
    });
    const result = exportToIfc(doc);
    // Find the IFCEXTRUDEDAREASOLID line: IFCEXTRUDEDAREASOLID(Profile,Position,Direction,Depth)
    const solidMatch = result.match(/#(\d+)=IFCEXTRUDEDAREASOLID\((#\d+),(#\d+),(#\d+),([\d.]+)\);/);
    expect(solidMatch).not.toBeNull();
    const positionRef = solidMatch![3]; // 2nd arg = Position
    expect(result).toContain(`${positionRef}=IFCAXIS2PLACEMENT3D(`);
    expect(result).not.toContain(`${positionRef}=IFCLOCALPLACEMENT(`);
  });

  it('applies slab elevation once via product placement with the solid axis at origin Z=0', () => {
    const doc = createDefaultProject('ElevOnce');
    const layerId = doc.layers[0].id;
    doc.layers[0].elevation = 3.0;
    doc.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0.5,
      vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      openings: [],
    });
    const result = exportToIfc(doc);
    // The solid's IFCAXIS2PLACEMENT3D should reference a IFCCARTESIANPOINT at Z=0
    const solidMatch = result.match(/#(\d+)=IFCEXTRUDEDAREASOLID\((#\d+),(#\d+),(#\d+),/);
    expect(solidMatch).not.toBeNull();
    const axisRef = solidMatch![3]; // 2nd arg = Position
    // Extract the IFCCARTESIANPOINT ref from the axis placement
    const axisLine = result.match(new RegExp(`${axisRef.replace('#', '#')}=IFCAXIS2PLACEMENT3D\\((#\\d+)`));
    expect(axisLine).not.toBeNull();
    const pointRef = axisLine![1];
    expect(result).toContain(`${pointRef}=IFCCARTESIANPOINT((0.000000,0.000000,0.000000));`);
    // The product IFCSLAB should reference an IFCLOCALPLACEMENT whose point Z = 3.5
    const slabMatch = result.match(/#(\d+)=IFCSLAB\([^)]*,(#\d+),/);
    expect(slabMatch).not.toBeNull();
    const productPlacementRef = slabMatch![2];
    const placementLine = result.match(new RegExp(`${productPlacementRef}=IFCLOCALPLACEMENT\\((?:[^,]*,)?(#\\d+)\\);`));
    expect(placementLine).not.toBeNull();
    const placementPointRef = placementLine![1];
    expect(result).toContain(`${placementPointRef}=IFCCARTESIANPOINT((0.000000,0.000000,3.500000));`);
  });

  it('exports a second-layer slab at its owning layer elevation', () => {
    const doc = createDefaultProject('SecondLayer');
    doc.layers.push({ ...doc.layers[0], id: createId(), name: 'Upper', elevation: 5.0 });
    const upperLayerId = doc.layers[1].id;
    doc.slabs.push({
      id: createId(), layerId: upperLayerId, thickness: 0.2, elevation: 0.5,
      vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      openings: [],
    });
    const result = exportToIfc(doc);
    // The IFCSLAB product placement should have Z = 5.5
    expect(result).toContain('5.500000');
  });

  it('maps roof types to valid IFC2x3 roof enum values', () => {
    const baseDoc = createDefaultProject('RoofEnums');
    const layerId = baseDoc.layers[0].id;
    for (const roofType of ['flat', 'shed', 'gable', 'hip'] as const) {
      const doc = createDefaultProject(`Roof_${roofType}`);
      doc.layers[0].id = layerId;
      doc.roofs.push({
        id: createId(), layerId, roofType,
        vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }],
        pitch: 0, overhang: 0.3, fasciaDepth: 0.15, elevation: 0, thickness: 0.2, ridgeDirection: 0,
      });
      const result = exportToIfc(doc);
      const expectedEnum = roofType === 'flat' ? '.FLAT_ROOF.'
        : roofType === 'shed' ? '.SHED_ROOF.'
        : roofType === 'gable' ? '.GABLE_ROOF.'
        : '.HIP_ROOF.';
      expect(result).toContain(expectedEnum);
      expect(result).not.toMatch(/\.'[A-Z]+'\./);
    }
  });

  it('skips slabs with invalid outer rings from IFC export', () => {
    const doc = createDefaultProject('SkipBad');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], // collinear, zero area
      openings: [],
    });
    const result = exportToIfc(doc);
    expect(result).not.toContain('IFCSLAB(');
  });
});
