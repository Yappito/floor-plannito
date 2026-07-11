import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { generatePlanSvg } from './planExport';

function plan() {
  const document = createDefaultProject('A & <plan>'); const layer = document.layers[0];
  const start = { id: createId(), layerId: layer.id, x: 0, y: 0 }; const end = { id: createId(), layerId: layer.id, x: 4, y: 0 }; const wallId = createId();
  document.vertices.push(start, end); document.walls.push({ id: wallId, layerId: layer.id, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
  document.openings.push({ id: createId(), layerId: layer.id, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1 });
  document.labels.push({ id: createId(), layerId: layer.id, text: '<script>& room', position: { x: 1, y: 1 }, rotation: 0, fontSize: .2 });
  return document;
}

describe('clean plan SVG export', () => {
  it('escapes labels and exports walls, openings, measured bounds, and no editor UI', async () => {
    const document = plan(); const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: document.layers[0].id, includeBackground: false });
    expect(result.svg).toContain('&lt;script&gt;&amp; room'); expect(result.svg).toContain('<line class="wall"'); expect(result.svg).toContain('class="opening door"'); expect(result.svg).toContain('viewBox="'); expect(result.svg).not.toContain('entity-handle'); expect(result.svg).not.toContain('tool-rail'); expect(result.viewBox[2]).toBeGreaterThan(4);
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
    document.dimensions.push({ id: createId(), layerId, start: { x: 10, y: 0 }, end: { x: 10.1, y: 0 }, offset: 0, labelOverride: 'A very long dimension override' });
    const result = await generatePlanSvg(document, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('text-anchor="middle"');
    expect(result.viewBox[0]).toBeLessThan(0);
    expect(result.viewBox[0] + result.viewBox[2]).toBeGreaterThan(12);
  });
});
