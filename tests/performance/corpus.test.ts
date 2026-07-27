import { beforeAll, describe, expect, it } from 'vitest';
import { crc32 } from '../../src/checksum';
import { ORIGINAL_CATALOG } from '../../src/domain/catalog';
import { indexProjectDocument } from '../../src/domain/documentIndexes';
import { migrateProjectDocument } from '../../src/domain/migrations';
import { MAX_PROJECT_ENTITIES, PROJECT_COLLECTION_LIMITS } from '../../src/domain/model';
import { wallPlanSegments } from '../../src/editor2d/wallGeometry';
import { generatePlanSvg } from '../../src/exports/planExport';
import { deriveClosedRooms } from '../../src/geometry/rooms';
import { deriveWallSolidBlocks } from '../../src/geometry/walls';
import {
  generatePerformanceFixture,
  PERFORMANCE_CORPUS_VERSION,
  PERFORMANCE_FIXTURE_NAMES,
  type PerformanceFixture,
  type PerformanceFixtureName,
} from '../../src/performance/corpus';

const EXPECTED_COUNTS = {
  small: { layers: 1, vertices: 48, walls: 48, openings: 24, doors: 12, windows: 12, items: 12, customFurnitureDefinitions: 0, labels: 12, dimensions: 12, backgrounds: 0, assets: 0, rooms: 0, wallTypes: 0, guideLines: 0, guidePoints: 0, columns: 0, beams: 0, wiringPolylines: 0, slabs: 0, stairs: 0, railings: 0, roofs: 0, zones: 0, dimensionStyles: 0, leaders: 0, markers: 0, revisionClouds: 0, sheets: 0, levels: 1, designOptionSets: 0, designOptionEntities: 0, snapshots: 0, totalEntities: 158 },
  large: { layers: 1, vertices: 4_000, walls: 4_000, openings: 2_000, doors: 1_000, windows: 1_000, items: 1_000, customFurnitureDefinitions: 0, labels: 1_000, dimensions: 1_000, backgrounds: 0, assets: 0, rooms: 0, wallTypes: 0, guideLines: 0, guidePoints: 0, columns: 0, beams: 0, wiringPolylines: 0, slabs: 0, stairs: 0, railings: 0, roofs: 0, zones: 0, dimensionStyles: 0, leaders: 0, markers: 0, revisionClouds: 0, sheets: 0, levels: 1, designOptionSets: 0, designOptionEntities: 0, snapshots: 0, totalEntities: 13_002 },
  pro: { layers: 1, vertices: 8_016, walls: 8_016, openings: 4_008, doors: 2_004, windows: 2_004, items: 2_004, customFurnitureDefinitions: 0, labels: 2_004, dimensions: 2_004, backgrounds: 0, assets: 0, rooms: 0, wallTypes: 0, guideLines: 0, guidePoints: 0, columns: 0, beams: 0, wiringPolylines: 0, slabs: 0, stairs: 0, railings: 0, roofs: 0, zones: 0, dimensionStyles: 0, leaders: 0, markers: 0, revisionClouds: 0, sheets: 0, levels: 1, designOptionSets: 0, designOptionEntities: 0, snapshots: 0, totalEntities: 26_054 },
} as const;

// M1 (2026-07-26) rebaselined these for P6's dimension association fields
// (cdf602a) and the constraints collection (7dce758). The delta was proven
// to be explained entirely by those two schema changes — see
// tests/performance/corpus.m1.test.ts. Old → new:
//   small: 33_540 / '1e4a70bd' → 34_289 / '205c44e5'
//   large: 2_696_027 / '81f2f7da' → 2_757_044 / '7c02c5bc'
//   pro:   5_398_418 / '6a6b101c' → 5_520_679 / 'e271179a'
// Fix-forward (2026-07-27): the corpus fixture's layer levelId was orphaned
// (levels: [] with a layer referencing a non-existent level). The orphan-
// levelId migration fix added the level to document.levels, changing counts
// (levels: 0→1, totalEntities +1) and checksums again:
//   small: 34_289 / '205c44e5' → 34_455 / 'f98978c4'
//   large: 2_757_044 / '7c02c5bc' → 2_757_210 / '07f80657'
//   pro:   5_520_679 / 'e271179a' → 5_520_845 / '3e86cf8a'
const EXPECTED_JSON = {
  small: { bytes: 34_455, crc32: 'f98978c4' },
  large: { bytes: 2_757_210, crc32: '07f80657' },
  pro: { bytes: 5_520_845, crc32: '3e86cf8a' },
} as const;

const fixtures = new Map<PerformanceFixtureName, PerformanceFixture>();

beforeAll(() => {
  for (const name of PERFORMANCE_FIXTURE_NAMES) fixtures.set(name, generatePerformanceFixture(name));
});

function fixture(name: PerformanceFixtureName): PerformanceFixture {
  const value = fixtures.get(name);
  if (!value) throw new Error(`Missing fixture ${name}`);
  return value;
}

describe('P0.2 deterministic performance corpus', () => {
  it.each(PERFORMANCE_FIXTURE_NAMES)('keeps exact %s counts and serialized checksums', (name) => {
    const value = fixture(name);
    expect(value.manifest.corpusVersion).toBe(PERFORMANCE_CORPUS_VERSION);
    expect(value.manifest.counts).toEqual(EXPECTED_COUNTS[name]);
    expect({ bytes: value.manifest.jsonBytes, crc32: value.manifest.jsonCrc32 }).toEqual(EXPECTED_JSON[name]);
    const regenerated = generatePerformanceFixture(name);
    expect(regenerated.json).toBe(value.json);
    expect(regenerated.manifest).toEqual(value.manifest);
  });

  it.each(PERFORMANCE_FIXTURE_NAMES)('uses deterministic UUIDs and coherent references in %s', (name) => {
    const document = fixture(name).document;
    const entities = [
      ...document.layers, ...document.vertices, ...document.walls, ...document.openings, ...document.items,
      ...document.customFurnitureDefinitions, ...document.labels, ...document.dimensions, ...document.backgrounds, ...document.assets,
    ];
    const ids = entities.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([document.id, document.layers[0].levelId, ...ids].every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    const layers = new Set(document.layers.map((layer) => layer.id));
    const vertices = new Map(document.vertices.map((vertex) => [vertex.id, vertex]));
    const walls = new Map(document.walls.map((wall) => [wall.id, wall]));
    expect(document.walls.every((wall) => layers.has(wall.layerId) && vertices.get(wall.startVertexId)?.layerId === wall.layerId && vertices.get(wall.endVertexId)?.layerId === wall.layerId)).toBe(true);
    expect(document.openings.every((opening) => walls.get(opening.wallId)?.layerId === opening.layerId)).toBe(true);
    expect([...document.vertices, ...document.openings, ...document.items, ...document.labels, ...document.dimensions].every((entry) => layers.has(entry.layerId))).toBe(true);
  });

  it.each(PERFORMANCE_FIXTURE_NAMES)('resolves every non-null catalog reference in %s', (name) => {
    const catalogItemIds = new Set(ORIGINAL_CATALOG.map((item) => item.id));
    expect(fixture(name).document.items.every((item) => item.catalogItemId === null || catalogItemIds.has(item.catalogItemId))).toBe(true);
  });

  it.each(PERFORMANCE_FIXTURE_NAMES)('cycles all four door orientations in %s', (name) => {
    const doors = fixture(name).document.openings.filter((opening) => opening.kind === 'door');
    const orientations = doors.reduce<Record<string, number>>((counts, door) => {
      const orientation = `${door.hingeSide}/${door.swingSide}`;
      counts[orientation] = (counts[orientation] ?? 0) + 1;
      return counts;
    }, {});
    const expectedPerOrientation = EXPECTED_COUNTS[name].doors / 4;
    expect(orientations).toEqual({
      'start/positive': expectedPerOrientation,
      'start/negative': expectedPerOrientation,
      'end/positive': expectedPerOrientation,
      'end/negative': expectedPerOrientation,
    });
  });

  it('validates small and large while rejecting pro at the unchanged preflight limits', () => {
    // Fixtures are created at the current schema version. Validate round-trips.
    expect(migrateProjectDocument(JSON.parse(fixture('small').json))).toEqual(fixture('small').document);
    expect(migrateProjectDocument(JSON.parse(fixture('large').json))).toEqual(fixture('large').document);
    expect(PROJECT_COLLECTION_LIMITS).toMatchObject({ vertices: 8_000, walls: 5_000, labels: 2_000, dimensions: 2_000 });
    expect(MAX_PROJECT_ENTITIES).toBe(25_000);
    expect(() => migrateProjectDocument(JSON.parse(fixture('pro').json))).toThrow('8,000 vertices limit');
  });

  it.each(PERFORMANCE_FIXTURE_NAMES)('derives exact room and wall geometry counts for %s', (name) => {
    const document = fixture(name).document;
    const indexes = indexProjectDocument(document);
    let planSegments = 0;
    let solidBlocks = 0;
    for (const wall of document.walls) {
      const start = indexes.verticesById.get(wall.startVertexId)!;
      const end = indexes.verticesById.get(wall.endVertexId)!;
      const openings = indexes.openingsByWallId.get(wall.id) ?? [];
      planSegments += wallPlanSegments(wall, start, end, openings).length;
      solidBlocks += deriveWallSolidBlocks(wall, Math.hypot(end.x - start.x, end.y - start.y), openings).length;
    }
    const modules = fixture(name).manifest.moduleCount;
    expect(deriveClosedRooms(document, document.layers[0].id)).toHaveLength(modules);
    expect(planSegments).toBe(modules * 6);
    expect(solidBlocks).toBe(modules * 9);
  });

  it('generates a stable small-fixture SVG', async () => {
    const value = fixture('small');
    const first = await generatePlanSvg(value.document, { layerMode: 'active', activeLayerId: value.document.layers[0].id, includeBackground: false });
    const second = await generatePlanSvg(value.document, { layerMode: 'active', activeLayerId: value.document.layers[0].id, includeBackground: false });
    const bytes = new TextEncoder().encode(first.svg);
    expect(second).toEqual(first);
    expect({ bytes: bytes.length, crc32: crc32(bytes).toString(16).padStart(8, '0'), width: first.width, height: first.height }).toEqual({
      // Re-baselined when wall ends became butt-capped and mitred corner patches
      // were added to the export (`.wall-join` polygons).
      bytes: 20_324,
      crc32: '95a51075',
      width: 884,
      height: 596,
    });
  });

  it('keeps the large 1x export inside the raster safety dimensions', async () => {
    const value = fixture('large');
    const result = await generatePlanSvg(value.document, { layerMode: 'active', activeLayerId: value.document.layers[0].id, includeBackground: false });
    expect({ width: result.width, height: result.height, pixels: result.width * result.height }).toEqual({ width: 8_738, height: 4_522, pixels: 39_513_236 });
  });
});
