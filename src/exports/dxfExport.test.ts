import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { exportToDxf } from './dxfExport';

describe('DXF export', () => {
  it('produces valid DXF headers', () => {
    const doc = createDefaultProject('Test');
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('SECTION\n2\nHEADER');
    expect(dxf).toContain('ENDSEC');
    expect(dxf).toContain('EOF');
  });

  it('includes layer table with standard layers', () => {
    const doc = createDefaultProject('Test');
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('TABLE\n2\nLAYER');
    expect(dxf).toContain('ENDTAB');
    expect(dxf).toContain('WALLS');
    expect(dxf).toContain('DOORS');
    expect(dxf).toContain('FURNITURE');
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
      thickness: 0.2, elevation: 0,
    });
    const dxf = exportToDxf(doc);
    expect(dxf).toContain('8\nSLABS');
    // 4 edges
    const slabLines = dxf.split('8\nSLABS').length - 1;
    expect(slabLines).toBe(4);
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
});
