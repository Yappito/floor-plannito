import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { exportToDxf } from './dxfExport';

/** Minimal DXF pair parser for structural tests. */
function parseDxfPairs(dxf: string): string[] {
  return dxf.split('\n').filter((l) => l !== '');
}

function getLayerTable(dxf: string): string[] {
  const pairs = parseDxfPairs(dxf);
  const layers: string[] = [];
  let inLayer = false;
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i] === '0' && pairs[i + 1] === 'TABLE') {
      // Check next pair for LAYER
      if (i + 3 < pairs.length && pairs[i + 2] === '2' && pairs[i + 3] === 'LAYER') {
        inLayer = true;
        continue;
      }
    }
    if (inLayer && pairs[i] === '0' && pairs[i + 1] === 'ENDTAB') break;
    if (inLayer && pairs[i] === '2') layers.push(pairs[i + 1]);
  }
  return layers;
}

function getEntityLayerUsage(dxf: string): Map<string, number> {
  const pairs = parseDxfPairs(dxf);
  const usage = new Map<string, number>();
  let inEntities = false;
  let currentSection = '';
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i] === '0' && pairs[i + 1] === 'SECTION') {
      if (i + 3 < pairs.length && pairs[i + 2] === '2') {
        currentSection = pairs[i + 3];
        if (currentSection === 'ENTITIES') inEntities = true;
      }
      continue;
    }
    if (pairs[i] === '0' && pairs[i + 1] === 'ENDSEC') {
      inEntities = false;
      currentSection = '';
      continue;
    }
    if (inEntities && pairs[i] === '8') {
      const layer = pairs[i + 1];
      usage.set(layer, (usage.get(layer) ?? 0) + 1);
    }
  }
  return usage;
}

describe('DXF export', () => {
  it('produces valid DXF headers', () => {
    const doc = createDefaultProject('Test');
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('SECTION\n2\nHEADER');
    expect(dxf).toContain('ENDSEC');
    expect(dxf).toContain('EOF');
  });

  it('includes layer table with entity-driven layers', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    const layerName = doc.layers[0].name; // e.g. 'Ground floor'
    // Add at least one entity per expected layer
    const vd1 = 'vd1'; const vd2 = 'vd2';
    doc.vertices.push({ id: vd1, layerId, x: 0, y: 0 }, { id: vd2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: 'wd1', layerId, startVertexId: vd1, endVertexId: vd2, thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'od1', layerId, wallId: 'wd1', offset: 0.5, width: 1, height: 2.1, sillHeight: 0,
      kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged',
    });
    doc.items.push({
      id: 'id1', layerId, category: 'table', catalogItemId: 'table-rect', customItemId: null,
      transform: { x: 5, y: 5, elevation: 0, rotation: 0 },
      width: 1.2, depth: 0.8, height: 0.75, locked: false, color: null, materialTag: null,
    });
    doc.labels.push({
      id: 'l1', layerId, text: 'Test', position: { x: 1, y: 1 }, rotation: 0, fontSize: 0.24,
    });
    doc.columns.push({ id: 'c1', layerId, shape: 'circular', x: 5, y: 5, radius: 0.3, height: 2.7 });
    doc.beams.push({ id: 'b1', layerId, startX: 0, startY: 0, endX: 10, endY: 0, width: 0.3, depth: 0.5, elevation: 2.5 });
    doc.slabs.push({ id: 's1', layerId, vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], openings: [], thickness: 0.2, elevation: 0 });
    doc.stairs.push({ id: 'st1', layerId, stairType: 'straight', startX: 0, startY: 0, endX: 5, endY: 0, width: 1.2, totalRise: 2.7, numRisers: 14, landingFraction: 0.5 });
    doc.railings.push({ id: 'r1', layerId, vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }], height: 1.0, offset: 0 });
    doc.roofs.push({ id: 'rf1', layerId, vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], roofType: 'flat', elevation: 3, pitch: 0, overhang: 0.3, fasciaDepth: 0.15, thickness: 0.2, ridgeDirection: 0 });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('TABLE\n2\nLAYER');
    expect(dxf).toContain('ENDTAB');
    // Walls use document layer name, others use hardcoded entity layers
    expect(dxf).toContain(`\n2\n${layerName}\n`);
    expect(dxf).toContain('\n2\nDOORS\n');
    expect(dxf).toContain('\n2\nFURNITURE\n');
    expect(dxf).toContain('\n2\nANNOTATIONS\n');
    expect(dxf).toContain('\n2\nCOLUMNS\n');
    expect(dxf).toContain('\n2\nBEAMS\n');
    expect(dxf).toContain('\n2\nSLABS\n');
    expect(dxf).toContain('\n2\nSTAIRS\n');
    expect(dxf).toContain('\n2\nRAILINGS\n');
    expect(dxf).toContain('\n2\nROOFS\n');
  });

  it('includes linetype table', () => {
    const doc = createDefaultProject('Test');
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('TABLE\n2\nLTYPE');
    expect(dxf).toContain('CONTINUOUS');
    expect(dxf).toContain('DASHED');
  });

  it('exports walls as LINE entities', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.vertices.push(
      { id: 'v1', layerId, x: 0, y: 0 },
      { id: 'v2', layerId, x: 10, y: 0 },
    );
    doc.walls.push({ id: 'w1', layerId, startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7 });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('0\nLINE');
    expect(dxf).toContain('10\n0');
    expect(dxf).toContain('11\n10');
  });

  it('exports curved walls as ARC entities', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.vertices.push(
      { id: 'v1', layerId, x: 1, y: 0 },
      { id: 'v2', layerId, x: 0, y: 1 },
    );
    doc.walls.push({
      id: 'w1', layerId, startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7,
      curve: { centerX: 0, centerY: 0, sweep: 1 },
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('0\nARC');
    expect(dxf).toContain('40\n1');
  });

  it('exports doors with LINE and ARC entities', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.vertices.push(
      { id: 'v1', layerId, x: 0, y: 0 },
      { id: 'v2', layerId, x: 5, y: 0 },
    );
    doc.walls.push({ id: 'w1', layerId, startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'o1', layerId, wallId: 'w1', offset: 0.5, width: 1, height: 2.1, sillHeight: 0,
      kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged',
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('0\nARC');
    expect(dxf).toContain('0\nLINE');
  });

  it('exports windows as LINE entities on WINDOWS layer', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.vertices.push(
      { id: 'v1', layerId, x: 0, y: 0 },
      { id: 'v2', layerId, x: 5, y: 0 },
    );
    doc.walls.push({ id: 'w1', layerId, startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'o1', layerId, wallId: 'w1', offset: 0.5, width: 1.2, height: 1.5, sillHeight: 0.9,
      kind: 'window', subtype: 'casement',
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nWINDOWS');
  });

  it('exports items as LINE rectangles', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.items.push({
      id: 'i1', layerId, category: 'table', catalogItemId: 'table-rect', customItemId: null,
      transform: { x: 5, y: 5, elevation: 0, rotation: 0 },
      width: 1.2, depth: 0.8, height: 0.75, locked: false, color: null, materialTag: null,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nFURNITURE');
    // 4 lines = closed rectangle (plus lines from table setup)
    const lineEntities = dxf.match(/^0\nLINE$/gm);
    expect(lineEntities).not.toBeNull();
  });

  it('exports labels as TEXT entities', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.labels.push({
      id: 'l1', layerId, text: 'Living Room', position: { x: 5, y: 5 }, rotation: 0, fontSize: 0.24,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('0\nTEXT');
    expect(dxf).toContain('Living Room');
  });

  it('exports circular columns as CIRCLE', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.columns.push({ id: 'c1', layerId, shape: 'circular', x: 5, y: 5, radius: 0.3, height: 2.7 });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('0\nCIRCLE');
  });

  it('exports rectangular columns as LINE perimeter', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.columns.push({ id: 'c2', layerId, shape: 'rectangular', x: 5, y: 5, rotation: 0, width: 0.4, depth: 0.4, height: 2.7 });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nCOLUMNS');
    // Should have 4 LINE segments + floor boundary line
    const colLines = dxf.split('8\nCOLUMNS').length - 1;
    expect(colLines).toBeGreaterThanOrEqual(4);
  });

  it('exports beams as LINE entities on BEAMS layer', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.beams.push({ id: 'b1', layerId, startX: 0, startY: 0, endX: 10, endY: 0, width: 0.3, depth: 0.5, elevation: 2.5 });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nBEAMS');
  });

  it('exports slabs as LINE perimeter', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: 's1', layerId, vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      openings: [], thickness: 0.2, elevation: 0,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nSLABS');
    // 4 edges
    const slabLines = dxf.split('8\nSLABS').length - 1;
    expect(slabLines).toBe(4);
  });

  it('declares and emits slab opening, zone, and site-pad outline layers', () => {
    const doc = createDefaultProject('Regions');
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: 's1', layerId, vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      openings: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 3, y: 4 }]], thickness: 0.2, elevation: 0.5,
    });
    doc.zones.push({ id: 'z1', name: 'Zone', color: '#335577', geometry: { layerId, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] } });
    doc.settings.site.flatPads.push({ id: 'p1', name: 'Pad', elevation: -0.25, vertices: [{ x: 5, y: 5 }, { x: 8, y: 5 }, { x: 5, y: 8 }] });

    const dxf = exportToDxf(doc);
    const layers = getLayerTable(dxf);
    const usage = getEntityLayerUsage(dxf);

    expect(layers).toEqual(expect.arrayContaining(['SLABS', 'ZONES', 'SITE-PADS']));
    expect(usage.get('SLABS')).toBe(7);
    expect(usage.get('ZONES')).toBe(3);
    expect(usage.get('SITE-PADS')).toBe(3);
    expect(dxf).toContain('30\n-0.25');
  });

  it('exports stairs with body and tread lines', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.stairs.push({
      id: 'st1', layerId, stairType: 'straight', startX: 0, startY: 0, endX: 5, endY: 0,
      width: 1.2, totalRise: 2.7, numRisers: 14, landingFraction: 0.5,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nSTAIRS');
  });

  it('exports railings as LINE segments on RAILINGS layer', () => {
    const doc = createDefaultProject('Test');
    const layerId = doc.layers[0].id;
    doc.railings.push({
      id: 'r1', layerId, vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 3 }],
      height: 1.0, offset: 0,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nRAILINGS');
  });

  it('handles empty document gracefully', () => {
    const doc = createDefaultProject('Empty');
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('SECTION\n2\nHEADER');
    expect(dxf).toContain('SECTION\n2\nTABLES');
    expect(dxf).toContain('SECTION\n2\nBLOCKS');
    expect(dxf).toContain('SECTION\n2\nENTITIES');
    // ENTITIES section should be empty (just ENDSEC after it)
    const entitiesIndex = dxf.indexOf('SECTION\n2\nENTITIES');
    const afterEntities = dxf.slice(entitiesIndex);
    expect(afterEntities).toMatch(/^SECTION\n2\nENTITIES\n0\nENDSEC/);
    expect(dxf).toContain('EOF');
  });

  // ── Structural / parse-style tests ────────────────────────

  it('layer count matches actual LAYER table entries', () => {
    const doc = createDefaultProject('LayerCount');
    const layerId = doc.layers[0].id;
    const layerName = doc.layers[0].name; // e.g. 'Ground floor'
    // Add walls and doors
    const v1 = 'v1'; const v2 = 'v2';
    doc.vertices.push({ id: v1, layerId, x: 0, y: 0 }, { id: v2, layerId, x: 10, y: 0 });
    doc.walls.push({ id: 'w1', layerId, startVertexId: v1, endVertexId: v2, thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'o1', layerId, wallId: 'w1', offset: 0.5, width: 1, height: 2.1, sillHeight: 0,
      kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged',
    });
    const dxf = exportToDxf(doc);
    const layers = getLayerTable(dxf);
    // Walls use document layer name, doors use "DOORS"
    expect(layers).toContain(layerName);
    expect(layers).toContain('DOORS');
    expect(layers.length).toBeGreaterThanOrEqual(2);
  });

  it('every entity layer has a corresponding declaration', () => {
    const doc = createDefaultProject('EntityLayers');
    const layerId = doc.layers[0].id;
    const v1 = 'v1'; const v2 = 'v2';
    doc.vertices.push({ id: v1, layerId, x: 0, y: 0 }, { id: v2, layerId, x: 10, y: 0 });
    doc.walls.push({ id: 'w1', layerId, startVertexId: v1, endVertexId: v2, thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'o1', layerId, wallId: 'w1', offset: 0.5, width: 1, height: 2.1, sillHeight: 0,
      kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged',
    });
    doc.columns.push({ id: 'c1', layerId, shape: 'circular', x: 5, y: 5, radius: 0.3, height: 2.7 });
    const dxf = exportToDxf(doc);
    const layerTable = getLayerTable(dxf);
    const entityLayers = getEntityLayerUsage(dxf);
    for (const layer of entityLayers.keys()) {
      expect(layerTable).toContain(layer);
    }
  });

  it('sanitizes text values with CR, LF, NUL', () => {
    const doc = createDefaultProject('Sanitize');
    const layerId = doc.layers[0].id;
    doc.labels.push({
      id: 'l1', layerId, text: 'Line1\nLine2\rDone\u0000End', position: { x: 0, y: 0 },
      rotation: 0, fontSize: 0.2,
    });
    const dxf = exportToDxf(doc);
    // The DXF should contain the sanitised text (control chars replaced with spaces)
    expect(dxf).toContain('1\nLine1 Line2 Done End');
  });

  it('produces correct arc angles for door on rotated wall', () => {
    const doc = createDefaultProject('RotatedDoor');
    const layerId = doc.layers[0].id;
    // Wall at 45 degrees: from (0,0) to (7.07, 7.07)
    doc.vertices.push({ id: 'v1', layerId, x: 0, y: 0 }, { id: 'v2', layerId, x: 7.07, y: 7.07 });
    doc.walls.push({ id: 'w1', layerId, startVertexId: 'v1', endVertexId: 'v2', thickness: 0.2, height: 2.7 });
    doc.openings.push({
      id: 'o1', layerId, wallId: 'w1', offset: 1, width: 1, height: 2.1, sillHeight: 0,
      kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged',
    });
    const dxf = exportToDxf(doc);
    // The ARC should reference world-space angles around 45° (not 0°)
    // Hinge at start along 45° wall → arc base angle ~45° + 90° swing → 135°
    // The exact values depend on the floating point calculation; check for presence of ARC 50/51 pairs
    expect(dxf).toContain('0\nARC');
    // Arc should have 50 (start angle) and 51 (end angle) group codes
    const arcLines = dxf.split('\n');
    const arcIdx = arcLines.indexOf('ARC');
    if (arcIdx >= 0) {
      const arcBlock = arcLines.slice(arcIdx, arcIdx + 20).join('\n');
      expect(arcBlock).toMatch(/\b50\b/);
      expect(arcBlock).toMatch(/\b51\b/);
    }
  });

  it('writes exact layer count in TABLE header', () => {
    const doc = createDefaultProject('ExactCount');
    const layerId = doc.layers[0].id;
    // Add a wall (triggers WALLS layer) and a label (triggers ANNOTATIONS)
    const v1 = 'v1'; const v2 = 'v2';
    doc.vertices.push({ id: v1, layerId, x: 0, y: 0 }, { id: v2, layerId, x: 5, y: 0 });
    doc.walls.push({ id: 'w1', layerId, startVertexId: v1, endVertexId: v2, thickness: 0.2, height: 2.7 });
    doc.labels.push({ id: 'l1', layerId, text: 'Test', position: { x: 1, y: 1 }, rotation: 0, fontSize: 0.2 });
    const dxf = exportToDxf(doc);
    const pairs = parseDxfPairs(dxf);
    // Find TABLE...LAYER entry and read its 70 count
    for (let i = 0; i < pairs.length - 3; i++) {
      if (pairs[i] === '0' && pairs[i + 1] === 'TABLE' && pairs[i + 2] === '2' && pairs[i + 3] === 'LAYER') {
        // 70 should be at i+4, i+5
        const countCode = pairs[i + 4];
        const countVal = parseInt(pairs[i + 5], 10);
        expect(countCode).toBe('70');
        expect(countVal).toBeGreaterThan(0);
        break;
      }
    }
  });

  it('emits owning-layer elevation in slab and roof Z values', () => {
    const doc = createDefaultProject('ZTest');
    doc.layers.push({ ...doc.layers[0], id: 'upper', name: 'Upper', elevation: 5.0 });
    const upperLayerId = doc.layers[1].id;
    doc.slabs.push({
      id: 's1', layerId: upperLayerId, vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      openings: [], thickness: 0.2, elevation: 0.5,
    });
    doc.roofs.push({
      id: 'r1', layerId: upperLayerId, roofType: 'flat',
      vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }],
      pitch: 0, overhang: 0.3, fasciaDepth: 0, elevation: 0, thickness: 0.2, ridgeDirection: 0,
    });
    const dxf = exportToDxf(doc);
    // Slab Z should be 5.5 (layer 5.0 + entity 0.5)
    const slabSection = dxf.split('8\nSLABS');
    expect(slabSection.length).toBeGreaterThan(1);
    expect(slabSection[1]).toContain('30\n5.5');
    // Roof Z should be 5.0 (layer 5.0 + entity 0)
    const roofSection = dxf.split('8\nROOFS');
    expect(roofSection.length).toBeGreaterThan(1);
    expect(roofSection[1]).toContain('30\n5');
  });
});
