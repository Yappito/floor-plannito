import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { generatePlanSvg } from './planExport';

const createId = (): string => crypto.randomUUID();

describe('P2.6 SVG export includes new entity types', () => {
  it('includes a column in exported SVG', async () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.columns.push({
      id: createId(), layerId,
      shape: 'rectangular',
      x: 5, y: 3, rotation: 0,
      width: 0.4, depth: 0.4, height: 3.0,
    });
    const result = await generatePlanSvg(doc, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('class="column"');
    expect(result.svg).toContain('width="0.4"');
    expect(result.svg).toContain('height="0.4"');
  });

  it('includes a circular column in exported SVG', async () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.columns.push({
      id: createId(), layerId,
      shape: 'circular',
      x: 2, y: 4, radius: 0.25, height: 3.0,
    });
    const result = await generatePlanSvg(doc, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('class="column"');
    expect(result.svg).toContain('r="0.25"');
  });

  it('includes a beam in exported SVG', async () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.beams.push({
      id: createId(), layerId,
      startX: 0, startY: 0, endX: 5, endY: 0,
      width: 0.3, depth: 0.4, elevation: 2.4,
    });
    const result = await generatePlanSvg(doc, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('class="beam"');
    expect(result.svg).toContain('class="beam-overhead"');
  });

  it('includes a wiring polyline in exported SVG', async () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.wiringPolylines.push({
      id: createId(), layerId,
      points: [{ x: 0, y: 0 }, { x: 1, y: 0.5 }, { x: 2, y: 0 }],
      routed: true,
      counts: 1,
    });
    const result = await generatePlanSvg(doc, { layerMode: 'active', activeLayerId: layerId, includeBackground: false });
    expect(result.svg).toContain('class="wiring"');
    expect(result.svg).toContain('M 0 0');
    expect(result.svg).toContain('L 2 0');
  });

  it('includes export CSS rules for the new entity classes', async () => {
    const doc = createDefaultProject();
    const result = await generatePlanSvg(doc, { layerMode: 'active', activeLayerId: doc.layers[0].id, includeBackground: false });
    expect(result.svg).toContain('.column');
    expect(result.svg).toContain('.beam');
    expect(result.svg).toContain('.beam-overhead');
    expect(result.svg).toContain('.wiring');
  });
});
