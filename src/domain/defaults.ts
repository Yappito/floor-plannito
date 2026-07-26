import { CURRENT_PROJECT_SCHEMA_VERSION, type DisplayUnit, type ProjectDocument, type WallType } from './model';

export const createId = (): string => crypto.randomUUID();

export function createDefaultWallTypes(): WallType[] {
  return [
    {
      id: createId(),
      name: 'Standard stud wall',
      layers: [
        { thickness: 0.013, material: 'Plasterboard', hatchPattern: 'none', hatchScale: 1 },
        { thickness: 0.09, material: 'Timber stud', hatchPattern: 'diagonal', hatchScale: 1 },
        { thickness: 0.013, material: 'Plasterboard', hatchPattern: 'none', hatchScale: 1 },
      ],
      priority: 0,
    },
    {
      id: createId(),
      name: 'Solid brick wall',
      layers: [
        { thickness: 0.215, material: 'Brick', hatchPattern: 'brick', hatchScale: 1 },
      ],
      priority: 1,
    },
  ];
}

export function createDefaultProject(name = 'Untitled plan', displayUnit: DisplayUnit = 'metric'): ProjectDocument {
  const now = new Date().toISOString();
  const layerId = createId();
  const levelId = createId();

  return {
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: createId(),
    metadata: { name, description: '', createdAt: now, updatedAt: now },
    settings: {
      displayUnit,
      displayPrecision: { metricDecimals: 2, imperialDenominator: 16 },
      grid: { enabled: true, spacing: 0.5, subdivisions: 5, rotation: 0, originX: 0, originY: 0, showAxes: false, axesLabels: true },
      snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: 0.12 },
      plotPreview: false,
      phaseFilter: 'all',
      lineWeights: { wall: 0.02, dimension: 0.015, leader: 0.015, hatch: 0.01, marker: 0.02, revisionCloud: 0.015, annotation: 0.015 },
      site: { boundary: [], setbackDistances: { front: 0, back: 0, left: 0, right: 0 }, flatPads: [] },
    },
    layers: [
      { id: layerId, levelId, name: 'Ground floor', elevation: 0, height: 2.7, visible: true, locked: false },
    ],
    levels: [
      { id: levelId, name: 'Ground floor', datumElevation: 0, type: 'floor' as const, aboveLevelId: null, backgroundColor: null, underlayOpacity: 0.2 },
    ],
    vertices: [],
    walls: [],
    openings: [],
    items: [],
    customFurnitureDefinitions: [],
    labels: [],
    dimensions: [],
    backgrounds: [],
    assets: [],
    rooms: [],
    wallTypes: createDefaultWallTypes(),
    guideLines: [],
    guidePoints: [],
    columns: [],
    beams: [],
    wiringPolylines: [],
    slabs: [],
    stairs: [],
    railings: [],
    zones: [],
    dimensionStyles: [],
    leaders: [],
    markers: [],
    revisionClouds: [],
    sheets: [],
    sectionLines: [],
    elevations: [],
    roofs: [],
    designOptionSets: [],
    designOptionEntities: [],
    snapshots: [],
    constraints: [],
  };
}
