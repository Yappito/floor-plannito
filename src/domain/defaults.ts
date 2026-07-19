import { CURRENT_PROJECT_SCHEMA_VERSION, type DisplayUnit, type ProjectDocument } from './model';

export const createId = (): string => crypto.randomUUID();

export function createDefaultProject(name = 'Untitled plan', displayUnit: DisplayUnit = 'metric'): ProjectDocument {
  const now = new Date().toISOString();
  const layerId = createId();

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
    },
    layers: [
      { id: layerId, levelId: createId(), name: 'Ground floor', elevation: 0, height: 2.7, visible: true, locked: false },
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
    guideLines: [],
    guidePoints: [],
  };
}
