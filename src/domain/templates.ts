import { createId } from './defaults';
import type { ProjectDocument } from './model';

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  category: 'residential' | 'commercial';
  suggestedName: string;
}

/**
 * Built-in project templates. Each template represents a pre-defined
 * starting point with suggested layers and settings.
 */
export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: 'empty',
    name: 'Blank plan',
    description: 'Start from scratch with a single empty ground-floor layer.',
    category: 'residential',
    suggestedName: 'Untitled plan',
  },
  {
    id: 'studio',
    name: 'Studio apartment',
    description: 'One open living/sleeping area with kitchen corner and bathroom.',
    category: 'residential',
    suggestedName: 'Studio apartment',
  },
  {
    id: 'one-bed',
    name: 'One-bedroom flat',
    description: 'Separate bedroom, living room, kitchen, and bathroom.',
    category: 'residential',
    suggestedName: 'One-bedroom flat',
  },
  {
    id: 'two-bed',
    name: 'Two-bedroom house',
    description: 'Two bedrooms, living/dining room, kitchen, bathroom, and hallway.',
    category: 'residential',
    suggestedName: 'Two-bedroom house',
  },
  {
    id: 'office-suite',
    name: 'Office suite',
    description: 'Open-plan office with meeting room, kitchenette, and WC.',
    category: 'commercial',
    suggestedName: 'Office suite',
  },
  {
    id: 'retail',
    name: 'Retail space',
    description: 'Sales floor, back office, storage, and customer WC.',
    category: 'commercial',
    suggestedName: 'Retail space',
  },
  {
    id: 'demo-apartment',
    name: 'Demo Apartment',
    description: 'A pre-furnished sample one-bedroom apartment to explore the editor.',
    category: 'residential',
    suggestedName: 'Demo Apartment',
  },
] as const;

/** Create a suggested layer structure for a template. */
export function templateLayerNames(templateId: string): string[] {
  switch (templateId) {
    case 'demo-apartment':
    case 'studio':
    case 'one-bed':
    case 'two-bed':
      return ['Ground floor'];
    case 'office-suite':
      return ['Main floor'];
    case 'retail':
      return ['Sales floor'];
    default:
      return ['Ground floor'];
  }
}

/** Generate a fully furnished one-bedroom apartment document for the demo template. */
export function createDemoApartmentDocument(displayUnit: 'metric' | 'imperial'): ProjectDocument {
  const now = new Date().toISOString();
  const layerId = createId();
  const levelId = createId();

  // Outer rectangle: 8m × 6m with a 2m × 2m bathroom alcove in the bottom-left corner.
  const v1 = { id: createId(), layerId, x: 0, y: 0 };
  const v2 = { id: createId(), layerId, x: 8, y: 0 };
  const v3 = { id: createId(), layerId, x: 8, y: 6 };
  const v4 = { id: createId(), layerId, x: 0, y: 6 };
  const v5 = { id: createId(), layerId, x: 0, y: 2 };
  const v6 = { id: createId(), layerId, x: 2, y: 2 };
  const v7 = { id: createId(), layerId, x: 2, y: 0 };
  const vertices = [v1, v2, v3, v4, v5, v6, v7];

  // Outer walls and bathroom partition.
  const wall = (s: typeof v1, e: typeof v1): import('./model').Wall => ({
    id: createId(), layerId, startVertexId: s.id, endVertexId: e.id,
    thickness: 0.15, height: 2.7,
  });
  const w1 = wall(v1, v7);   // bottom-left (entry wall)
  const w2 = wall(v7, v2);   // bottom-right
  const w3 = wall(v2, v3);   // right
  const w4 = wall(v3, v4);   // top
  const w5 = wall(v4, v5);   // left upper
  const w6 = wall(v5, v6);   // bathroom left
  const w7 = wall(v6, v7);   // bathroom bottom
  const walls = [w1, w2, w3, w4, w5, w6, w7];

  // Rooms defined by their bounding walls.
  const rooms = [
    {
      id: createId(), layerId,
      name: 'Living / Bedroom',
      fill: '#b4c8aa' as const,
      materialTag: null,
    ceilingHeight: null,
      wallIds: [w1.id, w2.id, w3.id, w4.id, w5.id],
      labelPosition: { x: 5, y: 4 },
      hatchPattern: 'none' as const,
      hatchScale: 1,
      hatchColor: null,
    },
    {
      id: createId(), layerId,
      name: 'Bathroom',
      fill: '#c8d2dc' as const,
      materialTag: null,
    ceilingHeight: null,
      wallIds: [w6.id, w7.id],
      labelPosition: { x: 0.8, y: 1.2 },
      hatchPattern: 'none' as const,
      hatchScale: 1,
      hatchColor: null,
    },
  ];

  // Door on the entry wall (w1), window on the right wall (w3).
  const openings = [
    {
      id: createId(), layerId, wallId: w1.id,
      kind: 'door' as const,
      offset: 0.3, width: 0.9, height: 2.0, sillHeight: 0,
      hingeSide: 'end' as const, swingSide: 'positive' as const,
      subtype: 'hinged' as const,
    },
    {
      id: createId(), layerId, wallId: w3.id,
      kind: 'window' as const,
      offset: 2.0, width: 1.5, height: 1.2, sillHeight: 0.9,
      subtype: 'fixed' as const,
    },
  ];

  // Pre-placed furniture items.
  const item = (
    catalogItemId: string, category: string,
    x: number, y: number, rotation: number,
    w: number, d: number, h: number,
  ) => ({
    id: createId(), layerId,
    catalogItemId, customItemId: null,
    category: category as 'bed' | 'sofa' | 'table' | 'chair' | 'electronics' | 'kitchen' | 'plant' | 'storage',
    transform: { x, y, rotation, elevation: 0 },
    width: w, depth: d, height: h,
    locked: false, color: null, materialTag: null,
  });
  const items = [
    item('bed-double', 'bed', 6, 4.5, 0, 2.0, 1.6, 0.5),
    item('sofa-3-seat', 'sofa', 1.5, 4.5, 0, 2.4, 0.9, 0.8),
    item('table-dining-4', 'table', 4, 3, 0, 1.2, 0.8, 0.75),
    item('chair-office', 'chair', 4, 2.5, 0, 0.45, 0.45, 0.45),
    item('electronics-tv-55', 'electronics', 6.5, 3, 0, 1.2, 0.05, 0.75),
    item('counter-base', 'kitchen', 1.2, 2.8, 0, 2.0, 0.6, 0.9),
    item('plant-floor', 'plant', 7.5, 0.8, 0, 0.4, 0.4, 0.6),
    item('chest-drawers', 'storage', 3.5, 4, 0, 1.5, 2.0, 0.02),
  ];

  return {
    schemaVersion: 2,
    id: createId(),
    metadata: {
      name: 'Demo Apartment',
      description: '',
      createdAt: now,
      updatedAt: now,
    },
    settings: {
      displayUnit,
      displayPrecision: { metricDecimals: 2, imperialDenominator: 16 },
      grid: { enabled: true, spacing: 1, subdivisions: 5, rotation: 0, originX: 0, originY: 0, showAxes: false, axesLabels: true },
      snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: 0.12 },
      plotPreview: false,
      phaseFilter: 'all',
      lineWeights: { wall: 0.02, dimension: 0.015, leader: 0.015, hatch: 0.01, marker: 0.02, revisionCloud: 0.015, annotation: 0.015 },
      site: { boundary: [], setbackDistances: { front: 0, back: 0, left: 0, right: 0 }, flatPads: [] },
    },
    layers: [
      { id: layerId, levelId, name: 'Ground floor', elevation: 0, height: 2.7, visible: true, locked: false },
    ],
    vertices,
    walls,
    openings,
    items,
    customFurnitureDefinitions: [],
    labels: [],
    dimensions: [],
    rooms,
    backgrounds: [],
    assets: [],
    wallTypes: [],
    guideLines: [],
    guidePoints: [],
    columns: [],
    beams: [],
    wiringPolylines: [],
    slabs: [],
    stairs: [],
    railings: [],
    roofs: [],
    zones: [],
    levels: [{ id: levelId, name: 'Ground floor', datumElevation: 0, type: 'floor' as const, aboveLevelId: null, backgroundColor: null, underlayOpacity: 0.2 }],
    dimensionStyles: [],
    leaders: [],
    markers: [],
    revisionClouds: [],
    sheets: [],
    sectionLines: [],
    elevations: [],
    designOptionSets: [],
    designOptionEntities: [],
    snapshots: [],
    constraints: [],
  };
}
