import { useEffect, useMemo, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { crc32 } from '../checksum';
import { indexProjectDocument } from '../domain/documentIndexes';
import { migrateProjectDocument } from '../domain/migrations';
import { assertProjectCollectionLimits, type ProjectDocument } from '../domain/model';
import { boundsForDocument } from '../editor2d/documentBounds';
import { PlanEditor, setCanvasViewportThresholdOverride } from '../editor2d/PlanEditor';
import { wallPlanSegments } from '../editor2d/wallGeometry';
import { generatePlanSvg, rasterizePlanSvg } from '../exports/planExport';
import { deriveClosedRooms } from '../geometry/rooms';
import { deriveWallSolidBlocks } from '../geometry/walls';
import { FloorPlanDatabase, loadProject, saveProject, type ProjectRow } from '../persistence/database';
import { createDocumentStore } from '../state/documentStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import {
  PERFORMANCE_BUDGET_VERSION,
  PERFORMANCE_MEMORY_BUDGETS,
  PERFORMANCE_SAMPLE_POLICY,
  PERFORMANCE_TIMING_BUDGETS,
  type PerformanceMetric,
} from './budgets';
import {
  generatePerformanceFixture,
  PERFORMANCE_FIXTURE_NAMES,
  type PerformanceFixture,
  type PerformanceFixtureName,
} from './corpus';
import type { PerformanceFixtureEvidence, PerformanceHarnessApi, TimingEvidence } from './benchmarkTypes';
import { CommandProvider, useCommandRegistrations } from '../commands/CommandProvider';

interface ActiveMount {
  root: Root;
  container: HTMLDivElement;
  database: FloorPlanDatabase;
  svg: SVGSVGElement;
}

function PerformanceEditor({ database, document }: { database: FloorPlanDatabase; document: ProjectDocument }) {
  const store = useMemo(() => createDocumentStore(document), [document]);
  useCommandRegistrations([['project.save', { handler: async () => undefined }]]);
  return <PlanEditor db={database} store={store} />;
}

const round = (value: number): number => Number(value.toFixed(6));

function percentile(samples: readonly number[], percentileValue: number): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(percentileValue * sorted.length) - 1)];
}

function summarize(
  fixture: PerformanceFixtureName,
  metric: PerformanceMetric,
  unit: TimingEvidence['unit'],
  warmupSamples: number[],
  rawSamples: number[],
  details: TimingEvidence['details'],
  status: TimingEvidence['status'] = 'measured',
): TimingEvidence {
  const median = percentile(rawSamples, .5);
  const p95 = percentile(rawSamples, .95);
  const configuredBudget = PERFORMANCE_TIMING_BUDGETS[fixture][metric];
  const budgetP95 = status === 'measured' && configuredBudget > 0 ? configuredBudget : null;
  return {
    metric,
    unit,
    status,
    warmupSamples,
    rawSamples,
    median,
    p95,
    budgetP95,
    budgetOutcome: budgetP95 === null || p95 === null ? 'not-applicable' : p95 <= budgetP95 ? 'pass' : 'fail',
    details,
  };
}

function sampleCount(fixture: PerformanceFixtureName): number {
  return PERFORMANCE_SAMPLE_POLICY.measuredSamples[fixture];
}

async function measure<Value>(
  fixture: PerformanceFixtureName,
  metric: PerformanceMetric,
  operation: () => Value | Promise<Value>,
  detailsFor: (value: Value) => TimingEvidence['details'],
  options: { samples?: number; divisor?: number; unit?: TimingEvidence['unit'] } = {},
): Promise<TimingEvidence> {
  const warmupSamples: number[] = [];
  const rawSamples: number[] = [];
  let latest: Value | undefined;
  const divisor = options.divisor ?? 1;
  for (let index = 0; index < PERFORMANCE_SAMPLE_POLICY.warmups[fixture]; index += 1) {
    const started = performance.now();
    latest = await operation();
    warmupSamples.push(round((performance.now() - started) / divisor));
  }
  for (let index = 0; index < (options.samples ?? sampleCount(fixture)); index += 1) {
    const started = performance.now();
    latest = await operation();
    rawSamples.push(round((performance.now() - started) / divisor));
  }
  if (latest === undefined) throw new Error(`No measured output was produced for ${metric}.`);
  return summarize(fixture, metric, options.unit ?? 'ms', warmupSamples, rawSamples, detailsFor(latest));
}

async function measureExpectedRejection(
  fixture: PerformanceFixtureName,
  metric: PerformanceMetric,
  operation: () => unknown | Promise<unknown>,
  expectedMessage: string,
  samples = sampleCount(fixture),
): Promise<TimingEvidence> {
  const warmupSamples: number[] = [];
  const rawSamples: number[] = [];
  let message = '';
  const attempt = async () => {
    const started = performance.now();
    try {
      await operation();
      throw new Error(`${metric} unexpectedly succeeded.`);
    } catch (error) {
      if (error instanceof Error && error.message === `${metric} unexpectedly succeeded.`) throw error;
      message = error instanceof Error ? error.message : String(error);
      if (message !== expectedMessage) {
        throw new Error(`${metric} rejected with an unexpected error: ${message}`, { cause: error });
      }
      return round(performance.now() - started);
    }
  };
  for (let index = 0; index < PERFORMANCE_SAMPLE_POLICY.warmups[fixture]; index += 1) warmupSamples.push(await attempt());
  for (let index = 0; index < samples; index += 1) rawSamples.push(await attempt());
  return summarize(fixture, metric, 'ms', warmupSamples, rawSamples, { rejection: message }, 'expected-rejection');
}

function blockedPersistence(fixture: PerformanceFixtureName, metric: PerformanceMetric, rejection: string): TimingEvidence {
  return summarize(fixture, metric, 'ms', [], [], {
    rejection,
    persisted: false,
    reason: 'The benchmark-only pro fixture is never inserted into production persistence.',
  }, 'blocked-preflight');
}

async function deleteDatabase(name: string): Promise<void> {
  const database = new FloorPlanDatabase(name);
  try {
    await database.delete();
  } finally {
    database.close();
  }
}

function rowFor(document: ProjectDocument, persistedRevision = 0): ProjectRow {
  return {
    id: document.id,
    name: document.metadata.name,
    createdAt: document.metadata.createdAt,
    updatedAt: document.metadata.updatedAt,
    persistedRevision,
    document,
  };
}

async function measurePersistence(fixture: PerformanceFixtureName, value: PerformanceFixture): Promise<PerformanceFixtureEvidence['persistence']> {
  if (fixture === 'pro') {
    let rejection = '';
    try { assertProjectCollectionLimits(value.document); } catch (error) { rejection = error instanceof Error ? error.message : String(error); }
    if (!rejection) throw new Error('The pro fixture unexpectedly passed the unchanged project limit preflight.');
    if (rejection !== 'Project collection exceeds the 8,000 vertices limit.') throw new Error(`The pro fixture failed an unexpected preflight: ${rejection}`);
    return {
      coldLoad: blockedPersistence(fixture, 'indexedDbColdLoad', rejection),
      warmLoad: blockedPersistence(fixture, 'indexedDbWarmLoad', rejection),
      coldSave: blockedPersistence(fixture, 'indexedDbColdSave', rejection),
      warmSave: blockedPersistence(fixture, 'indexedDbWarmSave', rejection),
    };
  }

  const name = `floor-plannito-p0-2-${fixture}`;
  await deleteDatabase(name);
  try {
    const validated = migrateProjectDocument(JSON.parse(value.json));
    const seed = new FloorPlanDatabase(name);
    try {
      await seed.projects.put(rowFor(validated));
    } finally {
      seed.close();
    }

    const coldLoad = await measure(fixture, 'indexedDbColdLoad', async () => {
      const database = new FloorPlanDatabase(name);
      try {
        const loaded = await loadProject(database, validated.id);
        if (!loaded) throw new Error('The seeded performance project was not found.');
        return loaded;
      } finally { database.close(); }
    }, (loaded) => ({ persistedRevision: loaded.persistedRevision, entityCount: value.manifest.counts.totalEntities }));

    const warmLoadDatabase = new FloorPlanDatabase(name);
    let warmLoad: TimingEvidence;
    try {
      await warmLoadDatabase.open();
      warmLoad = await measure(fixture, 'indexedDbWarmLoad', async () => {
        const loaded = await loadProject(warmLoadDatabase, validated.id);
        if (!loaded) throw new Error('The seeded performance project was not found.');
        return loaded;
      }, (loaded) => ({ persistedRevision: loaded.persistedRevision, entityCount: value.manifest.counts.totalEntities }));
    } finally {
      warmLoadDatabase.close();
    }

    let revision = 0;
    const coldSave = await measure(fixture, 'indexedDbColdSave', async () => {
      const database = new FloorPlanDatabase(name);
      try {
        const saved = await saveProject(database, validated, revision);
        revision = saved.persistedRevision;
        return saved;
      } finally { database.close(); }
    }, (saved) => ({ finalPersistedRevision: saved.persistedRevision, committed: true }));

    const warmSaveDatabase = new FloorPlanDatabase(name);
    let warmSave: TimingEvidence;
    try {
      await warmSaveDatabase.open();
      warmSave = await measure(fixture, 'indexedDbWarmSave', async () => {
        const saved = await saveProject(warmSaveDatabase, validated, revision);
        revision = saved.persistedRevision;
        return saved;
      }, (saved) => ({ finalPersistedRevision: saved.persistedRevision, committed: true }));
    } finally {
      warmSaveDatabase.close();
    }
    return { coldLoad, warmLoad, coldSave, warmSave };
  } finally {
    await deleteDatabase(name);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function mountEditor(host: HTMLDivElement, fixture: PerformanceFixtureName, document: ProjectDocument): Promise<ActiveMount> {
  useWorkspaceStore.getState().reset();
  useWorkspaceStore.getState().setActiveLayer(document.layers[0].id);
  // The P0.2 baseline records SVG-renderer characteristics (element counts, `.entity-hit`
  // queries, `.measure-line` overlays). Force the SVG path for every fixture so the canvas
  // viewport threshold (P0.5) does not change what is being measured. The canvas path is
  // exercised by the interactive editor, not by this benchmark.
  setCanvasViewportThresholdOverride(Number.POSITIVE_INFINITY);
  const databaseName = `floor-plannito-p0-2-render-${fixture}`;
  await deleteDatabase(databaseName);
  const container = globalThis.document.createElement('div');
  container.dataset.performanceViewport = fixture;
  container.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
  host.replaceChildren(container);
  const database = new FloorPlanDatabase(databaseName);
  let root: Root | null = null;
  try {
    root = createRoot(container);
    root.render(<CommandProvider><PerformanceEditor database={database} document={document} /></CommandProvider>);
    let svg: SVGSVGElement | null = null;
    for (let frame = 0; frame < 120 && !svg; frame += 1) {
      await nextFrame();
      svg = container.querySelector<SVGSVGElement>('.plan-svg');
    }
    if (!svg) throw new Error(`PlanEditor did not mount the ${fixture} fixture.`);
    svg.getBoundingClientRect();
    svg.getBBox();
    await nextFrame();
    await nextFrame();
    svg.getBoundingClientRect();
    return { root, container, database, svg };
  } catch (error) {
    try {
      await disposeEditor(root, container, database);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], `Failed to mount and clean up the ${fixture} editor.`);
    }
    throw error;
  }
}

async function disposeEditor(root: Root | null, container: HTMLDivElement, database: FloorPlanDatabase): Promise<void> {
  const errors: unknown[] = [];
  try { root?.unmount(); } catch (error) { errors.push(error); }
  try { await database.delete(); } catch (error) { errors.push(error); }
  try { database.close(); } catch (error) { errors.push(error); }
  try { container.remove(); } catch (error) { errors.push(error); }
  try { await nextFrame(); } catch (error) { errors.push(error); }
  if (errors.length > 0) throw new AggregateError(errors, 'Failed to completely dispose a performance editor mount.');
}

async function unmountEditor(mount: ActiveMount | null): Promise<void> {
  if (mount) await disposeEditor(mount.root, mount.container, mount.database);
}

function viewportDetails(mount: ActiveMount): TimingEvidence['details'] {
  const rect = mount.svg.getBoundingClientRect();
  return {
    viewportWidth: round(rect.width),
    viewportHeight: round(rect.height),
    domElements: mount.container.querySelectorAll('*').length,
    svgElements: mount.svg.querySelectorAll('*').length,
    svgGroups: mount.svg.querySelectorAll('g').length,
    svgLines: mount.svg.querySelectorAll('line').length,
    accessibleEntityButtons: mount.container.querySelectorAll('.entity-list button').length,
  };
}

async function measureViewport(
  host: HTMLDivElement,
  fixture: PerformanceFixtureName,
  document: ProjectDocument,
  previous: ActiveMount | null,
): Promise<{ evidence: TimingEvidence; mount: ActiveMount }> {
  await unmountEditor(previous);
  const warmupSamples: number[] = [];
  const rawSamples: number[] = [];
  let active: ActiveMount | null = null;
  const run = async () => {
    const previousActive = active;
    active = null;
    await unmountEditor(previousActive);
    const started = performance.now();
    active = await mountEditor(host, fixture, document);
    return round(performance.now() - started);
  };
  try {
    for (let index = 0; index < PERFORMANCE_SAMPLE_POLICY.warmups[fixture]; index += 1) warmupSamples.push(await run());
    for (let index = 0; index < PERFORMANCE_SAMPLE_POLICY.viewportSamples[fixture]; index += 1) rawSamples.push(await run());
    if (!active) throw new Error('No viewport mount was retained.');
    return {
      evidence: summarize(fixture, 'viewportMount', 'ms', warmupSamples, rawSamples, viewportDetails(active)),
      mount: active,
    };
  } catch (error) {
    try {
      await unmountEditor(active);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], `Failed to measure and clean up the ${fixture} viewport.`);
    }
    throw error;
  }
}

async function observeProductionPointerMove(mount: ActiveMount, clientX: number, clientY: number): Promise<{ before: string; after: string }> {
  const measureButton = Array.from(mount.container.querySelectorAll<HTMLButtonElement>('.tool-rail button'))
    .find((button) => button.textContent?.includes('Measure'));
  if (!measureButton) throw new Error('The mounted fixture has no Measure tool for the pointermove probe.');
  measureButton.click();
  await nextFrame();
  mount.svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX, clientY, pointerId: 1, pointerType: 'mouse' }));
  await nextFrame();
  const initialLine = mount.svg.querySelector<SVGLineElement>('.measure-line line');
  if (!initialLine) throw new Error('The production pointer probe did not create a measure overlay.');
  const before = `${initialLine.getAttribute('x2')},${initialLine.getAttribute('y2')}`;
  const rect = mount.svg.getBoundingClientRect();
  const probeX = Math.max(rect.left + 1, Math.min(rect.right - 1, clientX + 64));
  mount.svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: probeX, clientY, pointerId: 1, pointerType: 'mouse' }));
  await nextFrame();
  const movedLine = mount.svg.querySelector<SVGLineElement>('.measure-line line');
  const after = movedLine ? `${movedLine.getAttribute('x2')},${movedLine.getAttribute('y2')}` : before;
  if (after === before) throw new Error('The production pointermove handler did not update the measure overlay endpoint.');
  return { before, after };
}

async function measureQueries(fixture: PerformanceFixtureName, mount: ActiveMount, value: PerformanceFixture): Promise<PerformanceFixtureEvidence['queries']> {
  const hitTargets = mount.svg.querySelectorAll<SVGGraphicsElement>('.entity-hit');
  if (hitTargets.length === 0) throw new Error('The mounted fixture has no pointer-query target.');
  let clientX = 0;
  let clientY = 0;
  let resolvedHitTarget: Element | null = null;
  for (const hitTarget of hitTargets) {
    const rect = hitTarget.getBoundingClientRect();
    for (const ratio of [.85, .1, .5]) {
      const candidateX = rect.left + rect.width * ratio;
      const candidateY = rect.top + rect.height * ratio;
      const candidate = globalThis.document.elementFromPoint(candidateX, candidateY);
      if (candidate?.closest('.entity-hit')) {
        clientX = candidateX;
        clientY = candidateY;
        resolvedHitTarget = candidate;
        break;
      }
    }
    if (resolvedHitTarget) break;
  }
  if (!resolvedHitTarget) throw new Error('elementFromPoint did not resolve any mounted entity-hit target.');
  const events = PERFORMANCE_SAMPLE_POLICY.queryEventsPerSample[fixture];
  const elementFromPoint = await measure(fixture, 'elementFromPointPerEvent', () => {
    let entityHits = 0;
    for (let index = 0; index < events; index += 1) {
      if (globalThis.document.elementFromPoint(clientX, clientY)?.closest('.entity-hit')) entityHits += 1;
    }
    return entityHits;
  }, (entityHits) => ({ eventsPerSample: events, entityHits, clientX: round(clientX), clientY: round(clientY) }), {
    divisor: events,
    unit: 'ms/event',
  });

  const productionPointerMoveProbe = await observeProductionPointerMove(mount, clientX, clientY);
  const pointerSnap = await measure(fixture, 'pointerSnapPerEvent', () => {
    let delivered = 0;
    const count = () => { delivered += 1; };
    mount.svg.addEventListener('pointermove', count);
    try {
      for (let index = 0; index < events; index += 1) {
        mount.svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX, clientY, pointerId: 1, pointerType: 'mouse' }));
      }
    } finally {
      mount.svg.removeEventListener('pointermove', count);
    }
    return delivered;
  }, (delivered) => ({
    eventsPerSample: events,
    delivered,
    activeVerticesScannedPerEvent: value.manifest.counts.vertices,
    activeWallsScannedPerEvent: value.manifest.counts.walls,
    productionPointerMoveObserved: true,
    productionPointerMoveProbe: `measure overlay endpoint changed from ${productionPointerMoveProbe.before} to ${productionPointerMoveProbe.after}`,
    path: 'PlanEditor pointermove -> worldPoint -> snapPoint (vertices, then walls)',
  }), { divisor: events, unit: 'ms/event' });
  return { elementFromPoint, pointerSnap };
}

async function measureGeometry(fixture: PerformanceFixtureName, value: PerformanceFixture): Promise<PerformanceFixtureEvidence['geometry']> {
  const document = value.document;
  const indexing = await measure(fixture, 'indexing', () => indexProjectDocument(document), (indexes) => ({
    verticesIndexed: indexes.verticesById.size,
    wallsIndexed: indexes.wallsById.size,
    wallsWithOpenings: indexes.openingsByWallId.size,
  }));
  const bounds = await measure(fixture, 'bounds', () => boundsForDocument(document), (result) => ({
    minX: round(result.minX), minY: round(result.minY), maxX: round(result.maxX), maxY: round(result.maxY),
  }));
  const rooms = await measure(fixture, 'roomDerivation', () => deriveClosedRooms(document, document.layers[0].id), (result) => ({ rooms: result.length }));
  const indexes = indexProjectDocument(document);
  const wallPlan = await measure(fixture, 'wallPlanDerivation', () => {
    let segments = 0;
    for (const wall of document.walls) {
      const start = indexes.verticesById.get(wall.startVertexId)!;
      const end = indexes.verticesById.get(wall.endVertexId)!;
      segments += wallPlanSegments(wall, start, end, indexes.openingsByWallId.get(wall.id) ?? []).length;
    }
    return segments;
  }, (segments) => ({ walls: document.walls.length, planSegments: segments }));
  const wallSolid = await measure(fixture, 'wallSolidDerivation', () => {
    let blocks = 0;
    for (const wall of document.walls) {
      const start = indexes.verticesById.get(wall.startVertexId)!;
      const end = indexes.verticesById.get(wall.endVertexId)!;
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      blocks += deriveWallSolidBlocks(wall, length, indexes.openingsByWallId.get(wall.id) ?? []).length;
    }
    return blocks;
  }, (blocks) => ({ walls: document.walls.length, solidBlocks: blocks }));
  return { indexing, bounds, rooms, wallPlan, wallSolid };
}

async function measureExport(fixture: PerformanceFixtureName, value: PerformanceFixture): Promise<PerformanceFixtureEvidence['export']> {
  const options = { layerMode: 'active' as const, activeLayerId: value.document.layers[0].id, includeBackground: false };
  const svg = await measure(fixture, 'svgGeneration', () => generatePlanSvg(value.document, options), (result) => {
    const bytes = new TextEncoder().encode(result.svg);
    return {
      bytes: bytes.length,
      crc32: crc32(bytes).toString(16).padStart(8, '0'),
      width: result.width,
      height: result.height,
      viewBox: result.viewBox.map(round).join(','),
    };
  });
  const svgResult = await generatePlanSvg(value.document, options);
  let png: TimingEvidence;
  if (fixture === 'pro') {
    png = await measureExpectedRejection(fixture, 'pngRasterization', () => rasterizePlanSvg(svgResult, 1, 'white'), 'The requested PNG exceeds the safe 40 megapixel limit.', PERFORMANCE_SAMPLE_POLICY.rasterSamples[fixture]);
    png.details = { ...png.details, width: svgResult.width, height: svgResult.height, scale: 1, background: 'white' };
  } else {
    png = await measure(fixture, 'pngRasterization', async () => {
      return rasterizePlanSvg(svgResult, 1, 'white');
    }, (blob) => ({ bytes: blob.size, width: svgResult.width, height: svgResult.height, scale: 1, background: 'white' }), {
      samples: PERFORMANCE_SAMPLE_POLICY.rasterSamples[fixture],
    });
    const checksumBlob = await rasterizePlanSvg(svgResult, 1, 'white');
    const bytes = new Uint8Array(await checksumBlob.arrayBuffer());
    png.details.crc32 = crc32(bytes).toString(16).padStart(8, '0');
  }
  return { svg, png };
}

function createHarnessApi(host: HTMLDivElement): PerformanceHarnessApi {
  const fixtures = new Map(PERFORMANCE_FIXTURE_NAMES.map((name) => [name, generatePerformanceFixture(name)]));
  let activeMount: ActiveMount | null = null;
  return {
    harnessVersion: 'p0.2-harness-v2',
    metadata: () => ({
      corpus: PERFORMANCE_FIXTURE_NAMES.map((name) => fixtures.get(name)!.manifest),
      budgets: {
        version: PERFORMANCE_BUDGET_VERSION,
        timingP95Ms: PERFORMANCE_TIMING_BUDGETS,
        memory: PERFORMANCE_MEMORY_BUDGETS,
      },
      samplePolicy: PERFORMANCE_SAMPLE_POLICY,
    }),
    runFixture: async (name) => {
      const value = fixtures.get(name);
      if (!value) throw new Error(`Unknown performance fixture: ${name}`);
      const jsonParse = await measure(name, 'jsonParse', () => JSON.parse(value.json) as ProjectDocument, (parsed) => ({
        schemaVersion: parsed.schemaVersion,
        entityCount: value.manifest.counts.totalEntities,
        jsonBytes: value.manifest.jsonBytes,
      }));
      const parseMigrate = name === 'pro'
        ? await measureExpectedRejection(name, 'parseMigrate', () => migrateProjectDocument(JSON.parse(value.json)), 'Project collection exceeds the 8,000 vertices limit.')
        : await measure(name, 'parseMigrate', () => migrateProjectDocument(JSON.parse(value.json)), (parsed) => ({
          schemaVersion: parsed.schemaVersion,
          validated: true,
          entityCount: value.manifest.counts.totalEntities,
        }));
      const persistence = await measurePersistence(name, value);
      const geometry = await measureGeometry(name, value);
      const previousMount = activeMount;
      activeMount = null;
      const viewportResult = await measureViewport(host, name, value.document, previousMount);
      activeMount = viewportResult.mount;
      const queries = await measureQueries(name, activeMount, value);
      const exported = await measureExport(name, value);
      return {
        fixture: name,
        manifest: value.manifest,
        parsing: { jsonParse, parseMigrate },
        persistence,
        viewport: viewportResult.evidence,
        queries,
        geometry,
        export: exported,
      };
    },
    clear: async () => {
      const mount = activeMount;
      activeMount = null;
      try {
        await unmountEditor(mount);
      } finally {
        host.replaceChildren();
      }
    },
  };
}

export function PerformanceHarness() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const api = createHarnessApi(host);
    window.__floorPlannitoPerformance = api;
    document.documentElement.dataset.performanceHarness = 'ready';
    return () => {
      delete window.__floorPlannitoPerformance;
      delete document.documentElement.dataset.performanceHarness;
      void api.clear();
    };
  }, []);
  return <main aria-label="P0.2 production performance harness" style={{ position: 'fixed', inset: 0, overflow: 'hidden' }}>
    <span id="performance-harness-ready" hidden>ready</span>
    <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
  </main>;
}
