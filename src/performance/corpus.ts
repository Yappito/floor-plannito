import { crc32 } from '../checksum';
import type { ProjectDocument } from '../domain/model';

// v4 (2026-07-26, M1): rebaselined for P6's dimension association fields
// (cdf602a: removed vertex/chainGroupId/chainType; added refStartId/refEndId/
// refStartKind/refEndKind/refStartParam/refEndParam) and the constraints collection
// (7dce758: added constraints: []). Precedent: P3.1 bumped v2→v3 for sheets: [].
// The delta was proven to be explained entirely by those two changes — see
// tests/performance/corpus.m1.test.ts and the M1 verification-log entry.
export const PERFORMANCE_CORPUS_VERSION = 'p0.2-corpus-v4';
export const PERFORMANCE_FIXTURE_NAMES = ['small', 'large', 'pro'] as const;
export type PerformanceFixtureName = (typeof PERFORMANCE_FIXTURE_NAMES)[number];

const FIXED_TIMESTAMP = '2026-01-01T00:00:00.000Z';
const ROOM_WIDTH = 2;
const ROOM_HEIGHT = 1.5;
const COLUMN_STEP = 2.02;
const ROW_STEP = 1.52;

const FIXTURE_DEFINITIONS: Record<PerformanceFixtureName, { modules: number; columns: number; idStart: number }> = {
  small: { modules: 12, columns: 4, idStart: 1 },
  large: { modules: 1_000, columns: 40, idStart: 1_000_001 },
  pro: { modules: 2_004, columns: 48, idStart: 10_000_001 },
};

export interface PerformanceCorpusCounts {
  layers: number;
  vertices: number;
  walls: number;
  openings: number;
  doors: number;
  windows: number;
  items: number;
  customFurnitureDefinitions: number;
  labels: number;
  dimensions: number;
  backgrounds: number;
  assets: number;
  rooms: number;
  wallTypes: number;
  guideLines: number;
  guidePoints: number;
  columns: number;
  beams: number;
  wiringPolylines: number;
  slabs: number;
  stairs: number;
  railings: number;
    zones: number;
    dimensionStyles: number;
    leaders: number;
    markers: number;
    revisionClouds: number;
    sheets: number;
    levels: number;
    designOptionSets: number;
    designOptionEntities: number;
    snapshots: number;
  totalEntities: number;
}

export interface PerformanceFixtureManifest {
  corpusVersion: typeof PERFORMANCE_CORPUS_VERSION;
  name: PerformanceFixtureName;
  moduleCount: number;
  columns: number;
  fixedTimestamp: typeof FIXED_TIMESTAMP;
  counts: PerformanceCorpusCounts;
  jsonBytes: number;
  jsonCrc32: string;
}

export interface PerformanceFixture {
  document: ProjectDocument;
  json: string;
  manifest: PerformanceFixtureManifest;
}

function idFactory(start: number): () => string {
  let counter = start;
  return () => {
    const suffix = counter.toString(16).padStart(12, '0');
    counter += 1;
    return `00000000-0000-4000-8000-${suffix}`;
  };
}

function checksum(bytes: Uint8Array): string {
  return crc32(bytes).toString(16).padStart(8, '0');
}

function countsFor(document: ProjectDocument): PerformanceCorpusCounts {
  const doors = document.openings.filter((opening) => opening.kind === 'door').length;
  const windows = document.openings.length - doors;
  const counts = {
    layers: document.layers.length,
    vertices: document.vertices.length,
    walls: document.walls.length,
    openings: document.openings.length,
    doors,
    windows,
    items: document.items.length,
    customFurnitureDefinitions: document.customFurnitureDefinitions.length,
    labels: document.labels.length,
    dimensions: document.dimensions.length,
    backgrounds: document.backgrounds.length,
    assets: document.assets.length,
    rooms: document.rooms.length,
    wallTypes: document.wallTypes.length,
    guideLines: document.guideLines.length,
    guidePoints: document.guidePoints.length,
    columns: document.columns.length,
    beams: document.beams.length,
    wiringPolylines: document.wiringPolylines.length,
    slabs: document.slabs.length,
    stairs: document.stairs.length,
    railings: document.railings.length,
    roofs: document.roofs.length,
    zones: document.zones.length,
    dimensionStyles: document.dimensionStyles.length,
    leaders: document.leaders.length,
    markers: document.markers.length,
    revisionClouds: document.revisionClouds.length,
    sheets: document.sheets.length,
    levels: document.levels.length,
    designOptionSets: document.designOptionSets.length,
    designOptionEntities: document.designOptionEntities.length,
    snapshots: document.snapshots.length,
  };
  return {
    ...counts,
    totalEntities: counts.layers + counts.vertices + counts.walls + counts.openings + counts.items
      + counts.customFurnitureDefinitions + counts.labels + counts.dimensions + counts.backgrounds + counts.assets + counts.rooms
      + counts.wallTypes + counts.guideLines + counts.guidePoints + counts.columns + counts.beams + counts.wiringPolylines
      + counts.slabs + counts.stairs + counts.railings + counts.roofs + counts.zones + counts.dimensionStyles + counts.leaders + counts.markers + counts.revisionClouds + counts.sheets + counts.levels
      + counts.designOptionSets + counts.designOptionEntities + counts.snapshots,
  };
}

export function generatePerformanceFixture(name: PerformanceFixtureName): PerformanceFixture {
  const definition = FIXTURE_DEFINITIONS[name];
  const nextId = idFactory(definition.idStart);
  const projectId = nextId();
  const layerId = nextId();
  const levelId = nextId();
  const document: ProjectDocument = {
    schemaVersion: 2,
    id: projectId,
    metadata: {
      name: `P0.2 ${name} performance fixture`,
      description: `${definition.modules} deterministic isolated rectangular room modules`,
      createdAt: FIXED_TIMESTAMP,
      updatedAt: FIXED_TIMESTAMP,
    },
    settings: {
      displayUnit: 'metric',
      displayPrecision: { metricDecimals: 2, imperialDenominator: 16 },
      grid: { enabled: true, spacing: .5, subdivisions: 5, rotation: 0, originX: 0, originY: 0, showAxes: false, axesLabels: true },
      snap: { enabled: true, grid: true, vertices: true, walls: true, tolerance: .12 },
      plotPreview: false,
      phaseFilter: 'all',
      lineWeights: { wall: 0.02, dimension: 0.015, leader: 0.015, hatch: 0.01, marker: 0.02, revisionCloud: 0.015, annotation: 0.015 },
      site: { boundary: [], setbackDistances: { front: 0, back: 0, left: 0, right: 0 }, flatPads: [] },
    },
    layers: [{ id: layerId, levelId, name: 'Benchmark active layer', elevation: 0, height: 2.7, visible: true, locked: false }],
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
    dimensionStyles: [],
    leaders: [],
    markers: [],
    revisionClouds: [],
    sheets: [],
    levels: [{ id: levelId, name: 'Ground floor', datumElevation: 0, type: 'floor', aboveLevelId: null, backgroundColor: null, underlayOpacity: 0.2 }],
    sectionLines: [],
    elevations: [],
    designOptionSets: [],
    designOptionEntities: [],
    snapshots: [],
    constraints: [],
  };
  const doorOrientations = [
    { hingeSide: 'start' as const, swingSide: 'positive' as const },
    { hingeSide: 'start' as const, swingSide: 'negative' as const },
    { hingeSide: 'end' as const, swingSide: 'positive' as const },
    { hingeSide: 'end' as const, swingSide: 'negative' as const },
  ];

  for (let moduleIndex = 0; moduleIndex < definition.modules; moduleIndex += 1) {
    const column = moduleIndex % definition.columns;
    const row = Math.floor(moduleIndex / definition.columns);
    const x = column * COLUMN_STEP;
    const y = row * ROW_STEP;
    const vertices = [
      { id: nextId(), layerId, x, y },
      { id: nextId(), layerId, x: x + ROOM_WIDTH, y },
      { id: nextId(), layerId, x: x + ROOM_WIDTH, y: y + ROOM_HEIGHT },
      { id: nextId(), layerId, x, y: y + ROOM_HEIGHT },
    ];
    document.vertices.push(...vertices);
    const walls = vertices.map((vertex, wallIndex) => ({
      id: nextId(),
      layerId,
      startVertexId: vertex.id,
      endVertexId: vertices[(wallIndex + 1) % vertices.length].id,
      thickness: .12,
      height: 2.7,
    }));
    document.walls.push(...walls);
    document.openings.push({
      id: nextId(), layerId, wallId: walls[0].id, kind: 'door', offset: .25, width: .7,
      sillHeight: 0, height: 2.1, subtype: 'hinged' as const, ...doorOrientations[moduleIndex % doorOrientations.length],
    });
    document.openings.push({
      id: nextId(), layerId, wallId: walls[1].id, kind: 'window', offset: .4, width: .7,
      sillHeight: .9, height: 1.2, subtype: 'fixed' as const,
    });
    document.items.push({
      id: nextId(), layerId, category: 'table', catalogItemId: 'table-dining-4', customItemId: null,
      transform: { x: x + 1, y: y + .8, elevation: 0, rotation: moduleIndex % 4 * Math.PI / 2 },
      width: .6, depth: .45, height: .75, locked: false, color: null, materialTag: null,
    });
    document.labels.push({
      id: nextId(), layerId, text: `Room ${String(moduleIndex + 1).padStart(4, '0')}`,
      position: { x: x + .2, y: y + 1.3 }, rotation: 0, fontSize: .12,
    });
    document.dimensions.push({
      id: nextId(), layerId, start: { x, y }, end: { x: x + ROOM_WIDTH, y }, offset: -.18, labelOverride: null,
      kind: 'linear', refStartId: null, refEndId: null, refStartKind: null, refEndKind: null, refStartParam: null, refEndParam: null, styleId: null,
    });
  }

  const json = JSON.stringify(document);
  const bytes = new TextEncoder().encode(json);
  return {
    document,
    json,
    manifest: {
      corpusVersion: PERFORMANCE_CORPUS_VERSION,
      name,
      moduleCount: definition.modules,
      columns: definition.columns,
      fixedTimestamp: FIXED_TIMESTAMP,
      counts: countsFor(document),
      jsonBytes: bytes.length,
      jsonCrc32: checksum(bytes),
    },
  };
}
