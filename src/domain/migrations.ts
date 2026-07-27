import { CURRENT_PROJECT_SCHEMA_VERSION, validateProjectDocument, validateProjectDocumentV1, type ProjectDocument, type Layer, type Level } from './model';

/**
 * Reassign layer levelIds that reference non-existent levels.
 *
 * Pre-P5.12 multi-page PDF imports created layers with `levelId: createId()` for a
 * level never added to `document.levels`. The schema has no referential-integrity
 * check on `levelId`, so such documents validate but the P3.4 level manager never
 * shows those layers. This normalization reassigns orphan layer levelIds to the
 * first existing level, or creates a default level if `document.levels` is empty.
 * Idempotent: documents with no orphans are returned unchanged.
 */
function normalizeLayerLevelIds(document: ProjectDocument): ProjectDocument {
  if (document.layers.length === 0) return document;
  const levelIds = new Set(document.levels.map((level) => level.id));
  const hasOrphan = document.layers.some((layer) => !levelIds.has(layer.levelId));
  if (!hasOrphan) return document;
  let fallbackLevel: Level;
  if (document.levels.length > 0) {
    fallbackLevel = document.levels[0];
  } else {
    const defaultLevelId = crypto.randomUUID();
    fallbackLevel = {
      id: defaultLevelId,
      name: document.layers[0]?.name ?? 'Ground floor',
      datumElevation: document.layers[0]?.elevation ?? 0,
      type: 'floor' as const,
      aboveLevelId: null,
      backgroundColor: null,
      underlayOpacity: 0.2,
    };
    return {
      ...document,
      levels: [fallbackLevel],
      layers: document.layers.map((layer): Layer => levelIds.has(layer.levelId) ? layer : { ...layer, levelId: fallbackLevel.id }),
    };
  }
  return {
    ...document,
    layers: document.layers.map((layer): Layer => levelIds.has(layer.levelId) ? layer : { ...layer, levelId: fallbackLevel.id }),
  };
}

export function migrateProjectDocument(input: unknown): ProjectDocument {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('Project schemaVersion is missing or invalid.');
  }
  const schemaVersion = (input as Record<string, unknown>).schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    throw new Error('Project schemaVersion must be an integer.');
  }
  if (schemaVersion === CURRENT_PROJECT_SCHEMA_VERSION) {
    return normalizeLayerLevelIds(validateProjectDocument(input));
  }
  if (schemaVersion !== 1) throw new Error(`Project schema version ${schemaVersion} is not supported.`);

  const source = validateProjectDocumentV1(input);

  // V1 had layers without levelId and no levels collection; create a default level.
  const defaultLevelId = crypto.randomUUID();
  const defaultLevelName = source.layers[0]?.name ?? 'Ground floor';
  const defaultElevation = source.layers[0]?.elevation ?? 0;

  const migrated: ProjectDocument = {
    ...source,
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    settings: {
      ...source.settings,
      displayPrecision: { metricDecimals: 2, imperialDenominator: 16 },
      grid: {
        ...source.settings.grid,
        rotation: 0, originX: 0, originY: 0, showAxes: false, axesLabels: true,
      },
      plotPreview: false,
      phaseFilter: 'all',
      site: { boundary: [], setbackDistances: { front: 0, back: 0, left: 0, right: 0 }, flatPads: [] },
      lineWeights: { wall: 0.02, dimension: 0.015, leader: 0.015, hatch: 0.01, marker: 0.02, revisionCloud: 0.015, annotation: 0.015 },
    },
    layers: source.layers.map((layer) => ({
      ...layer,
      levelId: defaultLevelId,
    })),
    levels: [{
      id: defaultLevelId,
      name: defaultLevelName,
      datumElevation: defaultElevation,
      type: 'floor' as const,
      aboveLevelId: null,
      backgroundColor: null,
      underlayOpacity: 0.2,
    }],
    items: source.items.map((item) => ({
      ...item,
      locked: false, color: null, materialTag: null,
    })),
    openings: source.openings.map((opening) => opening.kind === 'door'
      ? { ...opening, kind: 'door' as const, hingeSide: 'start' as const, swingSide: 'positive' as const, subtype: 'hinged' as const }
      : { ...opening, kind: 'window' as const, subtype: 'fixed' as const }),
    // Add default empty collections that V2 requires but V1 lacked
    rooms: [], wallTypes: [], guideLines: [], guidePoints: [],
    columns: [], beams: [], wiringPolylines: [], slabs: [], stairs: [], railings: [],
    zones: [], dimensionStyles: [], leaders: [], markers: [], revisionClouds: [],
    sheets: [], sectionLines: [], elevations: [], roofs: [],
    designOptionSets: [], designOptionEntities: [], snapshots: [], constraints: [],
  };
  return normalizeLayerLevelIds(validateProjectDocument(migrated));
}
