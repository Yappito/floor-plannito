import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createId } from '../domain/defaults';
import { deriveSectionCut, renderSectionToSvg, deriveElevationView } from './sectionExport';
import type { ProjectDocument } from '../domain/model';

// Helper to create a simple document with walls
function makeTestDocument(): ProjectDocument {
  const doc = createDefaultProject('Test', 'metric');
  const layerId = doc.layers[0].id;

  // Add a simple rectangular room wall vertices
  const v1 = { id: createId(), layerId, x: 0, y: 0 };
  const v2 = { id: createId(), layerId, x: 5, y: 0 };
  const v3 = { id: createId(), layerId, x: 5, y: 4 };
  const v4 = { id: createId(), layerId, x: 0, y: 4 };

  // Walls
  const wallBottom = { id: createId(), layerId, startVertexId: v1.id, endVertexId: v2.id, thickness: 0.2, height: 3 };
  const wallRight = { id: createId(), layerId, startVertexId: v2.id, endVertexId: v3.id, thickness: 0.2, height: 3 };
  const wallTop = { id: createId(), layerId, startVertexId: v3.id, endVertexId: v4.id, thickness: 0.2, height: 3 };
  const wallLeft = { id: createId(), layerId, startVertexId: v4.id, endVertexId: v1.id, thickness: 0.2, height: 3 };

  return {
    ...doc,
    vertices: [v1, v2, v3, v4],
    walls: [wallBottom, wallRight, wallTop, wallLeft],
    openings: [],
    slabs: [],
    stairs: [],
    columns: [],
    beams: [],
    levels: [
      { id: createId(), name: 'Ground', datumElevation: 0, type: 'floor', aboveLevelId: null, backgroundColor: null, underlayOpacity: 0.2 },
    ],
    sectionLines: [],
    elevations: [],
  };
}

describe('deriveSectionCut', () => {
  it('returns empty result for zero-length section line', () => {
    const doc = makeTestDocument();
    const sectionLine = {
      id: createId(),
      name: 'Empty',
      startX: 0, startY: 0,
      endX: 0, endY: 0,
      cutDepth: 5,
      showBackground: true,
    };
    const result = deriveSectionCut(doc, sectionLine);
    expect(result.elements).toHaveLength(0);
    expect(result.totalWidth).toBe(0);
  });

  it('cuts through horizontal wall on bottom edge', () => {
    const doc = makeTestDocument();
    const sectionLine = {
      id: createId(),
      name: 'Section A',
      startX: -1, startY: 0,
      endX: 6, endY: 0,
      cutDepth: 5,
      showBackground: true,
    };
    const result = deriveSectionCut(doc, sectionLine);
    expect(result.totalWidth).toBeCloseTo(7, 3);
    // Should find at least the bottom wall cut
    const wallCuts = result.elements.filter((e) => e.kind === 'wall-cut');
    expect(wallCuts.length).toBeGreaterThan(0);
    expect(wallCuts[0].height).toBeCloseTo(3, 1);
    expect(wallCuts[0].width).toBeCloseTo(0.2, 1);
  });

  it('produces level datums from document levels', () => {
    const doc = makeTestDocument();
    const sectionLine = {
      id: createId(), name: 'Test',
      startX: 0, startY: 2,
      endX: 5, endY: 2,
      cutDepth: 5, showBackground: true,
    };
    const result = deriveSectionCut(doc, sectionLine);
    expect(result.levelDatums.length).toBeGreaterThan(0);
    expect(result.levelDatums[0].label).toBe('Ground');
  });

  it('splits arbitrarily oriented slab cuts around shaft opening intervals', () => {
    const doc = createDefaultProject();
    const layerId = doc.layers[0].id;
    doc.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      openings: [[{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }]],
    });
    const result = deriveSectionCut(doc, {
      id: createId(), name: 'Diagonal', startX: -1, startY: -1, endX: 11, endY: 11,
      cutDepth: 5, showBackground: false,
    });
    const slabCuts = result.elements.filter((element) => element.kind === 'slab-cut');
    const openingCenterOffset = 6 * Math.SQRT2;

    expect(slabCuts).toHaveLength(2);
    expect(slabCuts.reduce((total, cut) => total + cut.width, 0)).toBeCloseTo(8 * Math.SQRT2);
    for (const cut of slabCuts) {
      expect(Math.abs(cut.offsetX - openingCenterOffset)).toBeGreaterThanOrEqual(cut.width / 2 - 1e-9);
    }
  });

  it('places a roof cut at owning layer elevation when only the layer elevation changes', () => {
    const doc = createDefaultProject();
    doc.layers[0].elevation = 4.2;
    doc.levels[0].datumElevation = 0;
    doc.roofs.push({
      id: createId(), layerId: doc.layers[0].id, roofType: 'flat',
      vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }],
      pitch: 0, overhang: 0.3, fasciaDepth: 0, elevation: 0, thickness: 0.2, ridgeDirection: 0,
    });
    const result = deriveSectionCut(doc, {
      id: createId(), name: 'Upper roof', startX: -1, startY: 1, endX: 4, endY: 1,
      cutDepth: 5, showBackground: false,
    });
    const roofCuts = result.elements.filter((element) => element.kind === 'roof-cut');
    expect(roofCuts).toHaveLength(2);
    expect(roofCuts.every((cut) => cut.baseElevation === 4.2)).toBe(true);
  });

  it('adds layer elevation and entity relative elevation exactly once for slabs', () => {
    const doc = createDefaultProject();
    doc.layers[0].elevation = 3.5;
    doc.levels[0].datumElevation = 0;
    doc.slabs.push({
      id: createId(), layerId: doc.layers[0].id, thickness: 0.2, elevation: 0.5,
      vertices: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
      openings: [],
    });
    const result = deriveSectionCut(doc, {
      id: createId(), name: 'Slab section', startX: -1, startY: 3, endX: 7, endY: 3,
      cutDepth: 5, showBackground: false,
    });
    const slabCuts = result.elements.filter((element) => element.kind === 'slab-cut');
    expect(slabCuts.length).toBeGreaterThan(0);
    expect(slabCuts.every((cut) => cut.baseElevation === 4)).toBe(true);
  });
});

describe('renderSectionToSvg', () => {
  it('returns error SVG for empty result', () => {
    const svg = renderSectionToSvg({
      elements: [],
      levelDatums: [],
      label: 'Empty',
      totalWidth: 0,
      maxElevation: 0,
      minElevation: 0,
    });
    expect(svg).toContain('No section cut data');
  });

  it('produces valid SVG with wall cut elements', () => {
    const doc = makeTestDocument();
    const sectionLine = {
      id: createId(), name: 'Section B',
      startX: -1, startY: 0,
      endX: 6, endY: 0,
      cutDepth: 5, showBackground: true,
    };
    const result = deriveSectionCut(doc, sectionLine);
    const svg = renderSectionToSvg(result);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('Section B');
    // Should have cut wall rects
    expect(svg).toContain('rect');
  });
});

describe('deriveElevationView', () => {
  it('produces elevation SVG from a viewpoint', () => {
    const doc = makeTestDocument();
    const elevation = {
      id: createId(),
      name: 'South Elevation',
      viewpointX: 2.5,
      viewpointY: -5,
      direction: 90,  // looking north
      viewWidth: 20,
      viewHeight: 5,
    };
    const result = deriveElevationView(doc, elevation);
    expect(result.svg).toContain('<svg');
    expect(result.svg).toContain('</svg>');
    expect(result.svg).toContain('South Elevation');
  });
});
