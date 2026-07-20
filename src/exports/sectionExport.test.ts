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
