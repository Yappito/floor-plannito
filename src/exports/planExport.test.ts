import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { generatePlanSvg } from './planExport';

function plan() {
  const document = createDefaultProject('A & <plan>'); const layer = document.layers[0];
  const start = { id: createId(), layerId: layer.id, x: 0, y: 0 }; const end = { id: createId(), layerId: layer.id, x: 4, y: 0 }; const wallId = createId();
  document.vertices.push(start, end); document.walls.push({ id: wallId, layerId: layer.id, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
  document.openings.push({ id: createId(), layerId: layer.id, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const });
  document.labels.push({ id: createId(), layerId: layer.id, text: '<script>& room', position: { x: 1, y: 1 }, rotation: 0, fontSize: .2 });
  return document;
}

describe('clean plan SVG export', () => {
  it('escapes labels and exports walls, openings, measured bounds, and no editor UI', async () => {
    const document = plan(); const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false });
    expect(result.svg).toContain('&lt;script&gt;&amp; room'); expect(result.svg).toContain('<line class="wall"'); expect(result.svg).toContain('class="opening door"'); expect(result.svg).toContain('viewBox="'); expect(result.svg).not.toContain('entity-handle'); expect(result.svg).not.toContain('tool-rail'); expect(result.viewBox[2]).toBeGreaterThan(4);
    expect(result.svg).not.toContain('.site-pad{');
    expect(result.svg).not.toContain('.zone{');
  });

  it('filters hidden layers and rejects unsafe bounds', async () => {
    const document = plan(); const hidden = { ...document.layers[0], id: createId(), levelId: createId(), name: 'Hidden', visible: false }; document.layers.push(hidden); document.labels.push({ id: createId(), layerId: hidden.id, text: 'DO NOT EXPORT', position: { x: 2, y: 2 }, rotation: 0, fontSize: .2 });
    const result = await generatePlanSvg(document, { layerMode: 'visible', activeLayerId: document.layers[0].id, includeBackground: false }); expect(result.svg).not.toContain('DO NOT EXPORT');
    document.vertices[1].x = 1_000_001; await expect(generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false })).rejects.toThrow(/too large/);
  });

  it('allows for rotated wide labels when computing export bounds', async () => {
    const document = createDefaultProject();
    document.labels.push({ id: createId(), layerId: document.layers[0].id, text: 'WWW', position: { x: 0, y: 0 }, rotation: Math.PI / 2, fontSize: .2 });
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false });
    const [, minY, , height] = result.viewBox;
    expect(minY).toBeLessThan(-.25);
    expect(minY + height).toBeGreaterThan(.7);
  });

  it('includes centered dimension text and both sides of reversed thick walls in bounds', async () => {
    const document = createDefaultProject(); const layerId = document.layers[0].id;
    const start = { id: createId(), layerId, x: 5, y: 3 }; const end = { id: createId(), layerId, x: 1, y: 3 };
    document.vertices.push(start, end); document.walls.push({ id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: 2, height: 2.7 });
    document.dimensions.push({ id: createId(), layerId, start: { x: 10, y: 0 }, end: { x: 10.1, y: 0 }, offset: 0, labelOverride: 'A very long dimension override', kind: 'linear', refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null });
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('text-anchor="middle"');
    expect(result.viewBox[0]).toBeLessThan(0);
    expect(result.viewBox[0] + result.viewBox[2]).toBeGreaterThan(12);
  });

  it.each([
    ['start', 'positive', 'M 1.9 0 A 0.9 0.9 0 0 1 1 0.9'],
    ['start', 'negative', 'M 1.9 0 A 0.9 0.9 0 0 0 1 -0.9'],
    ['end', 'positive', 'M 1 0 A 0.9 0.9 0 0 0 1.9 0.9'],
    ['end', 'negative', 'M 1 0 A 0.9 0.9 0 0 1 1.9 -0.9'],
  ] as const)('exports the exact %s/%s door swing path', async (hingeSide, swingSide, path) => {
    const document = plan();
    const opening = document.openings[0];
    if (opening.kind !== 'door') throw new Error('Expected a door fixture');
    opening.hingeSide = hingeSide;
    opening.swingSide = swingSide;
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false });
    expect(result.svg).toContain(`<path d="${path}"/>`);
  });

  it('includes positive and negative oriented swing points in export bounds', async () => {
    const positiveDocument = plan();
    positiveDocument.labels = [];
    const positive = await generatePlanSvg(positiveDocument, { layerMode: 'active', activeLayerId: positiveDocument.layers[0].id, includeBackground: false });
    expect(positive.viewBox[1] + positive.viewBox[3]).toBeGreaterThan(.9);

    const negativeDocument = plan();
    negativeDocument.labels = [];
    const negativeDoor = negativeDocument.openings[0];
    if (negativeDoor.kind !== 'door') throw new Error('Expected a door fixture');
    negativeDoor.swingSide = 'negative';
    const negative = await generatePlanSvg(negativeDocument, { layerMode: 'active', activeLayerId: negativeDocument.layers[0].id, includeBackground: false });
    expect(negative.viewBox[1]).toBeLessThan(-.9);
  });

  it('includes a rotated door swing arc interior extremum and margin in export bounds', async () => {
    const document = createDefaultProject(); const layerId = document.layers[0].id;
    const start = { id: createId(), layerId, x: 0, y: 0 }; const end = { id: createId(), layerId, x: Math.sqrt(50), y: Math.sqrt(50) }; const wallId = createId();
    document.vertices.push(start, end); document.walls.push({ id: wallId, layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
    document.openings.push({ id: createId(), layerId, wallId, kind: 'door', offset: 1, width: 9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const });
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    const rawMinX = Math.SQRT1_2 - 9 * Math.SQRT1_2;
    const rawMaxX = Math.sqrt(50) + .1;
    const margin = (rawMaxX - rawMinX) * .04;
    expect(result.viewBox[1] + result.viewBox[3]).toBeCloseTo(Math.SQRT1_2 + 9 + margin);
  });

  it('exports slab voids, layer-filtered translucent zones, and project-global site pads', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const hiddenLayerId = createId();
    document.layers.push({ ...document.layers[0], id: hiddenLayerId, name: 'Hidden', visible: false });
    document.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
      openings: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]],
    });
    const zoneId = createId();
    const hiddenZoneId = createId();
    document.zones.push(
      { id: zoneId, name: 'Visible zone', color: '#336699', geometry: { layerId, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] } },
      { id: hiddenZoneId, name: 'Hidden zone', color: '#993366', geometry: { layerId: hiddenLayerId, vertices: [{ x: 10, y: 10 }, { x: 12, y: 10 }, { x: 10, y: 12 }] } },
    );
    const padId = createId();
    document.settings.site.flatPads.push({ id: padId, name: 'Pad', elevation: 0, vertices: [{ x: 20, y: 0 }, { x: 22, y: 0 }, { x: 20, y: 2 }] });

    const result = await generatePlanSvg(document, { layerMode: 'visible', activeLayerId: layerId, includeBackground: false });

    expect(result.svg).toMatch(/<path class="slab" d="M 0 0 L 8 0 L 8 8 L 0 8 Z M 2 2 L 4 2 L 4 4 L 2 4 Z" fill-rule="evenodd"\/>/);
    expect(result.svg).toContain(`class="zone" data-zone="${zoneId}"`);
    expect(result.svg).toContain('fill="#336699"');
    expect(result.svg).toContain('.zone{fill-opacity:.2;');
    expect(result.svg).not.toContain(hiddenZoneId);
    expect(result.svg).toContain(`class="site-pad" data-pad="${padId}"`);
    expect(result.viewBox[0] + result.viewBox[2]).toBeGreaterThan(22);
  });

  it('preserves malformed legacy site-pad coordinates but exports outline-only geometry', async () => {
    const document = createDefaultProject();
    const padId = createId();
    document.settings.site.flatPads.push({
      id: padId, name: 'Legacy bow tie', elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 }],
    });
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false });
    expect(result.svg).toContain(`class="site-pad site-pad-invalid" data-pad="${padId}"`);
    expect(result.svg).toContain('d="M 0 0 L 2 2 L 0 2 L 2 0 Z" fill="none"');
    expect(result.svg).toContain('.site-pad-invalid{fill:none}');
  });
});
