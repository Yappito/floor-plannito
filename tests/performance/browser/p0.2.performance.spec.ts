import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const BASELINE_APPLICATION_COMMIT = 'ff17d0b764a7cdefcbfcdcf59c813acb1a7767f6';
const BASELINE_APPLICATION_LABEL = 'ff17d0b';
const ARTIFACT_VERSION = 'p0.2-baseline-v2';
const BASELINE_ARTIFACT_RELATIVE_PATH = 'performance/baselines/P0.2-ff17d0b.json';
const ORDINARY_ARTIFACT_RELATIVE_PATH = 'test-results/performance/P0.2-current.json';
const PERFORMANCE_BASE_URL = process.env.PLAYWRIGHT_PERFORMANCE_BASE_URL ?? 'http://127.0.0.1:4174';
const ALLOWED_ORIGIN = new URL(PERFORMANCE_BASE_URL).origin;
const CAPTURE_BASELINE = process.env.PLAYWRIGHT_PERFORMANCE_CAPTURE_BASELINE === '1';
const FIXTURES = ['small', 'large', 'pro'] as const;
const ALLOWED_STATIC_RESOURCE_TYPES = new Set(['document', 'script', 'stylesheet', 'image', 'font']);
const CONNECT_LIKE_RESOURCE_TYPES = new Set(['xhr', 'fetch', 'eventsource', 'ping', 'websocket']);
const execFileAsync = promisify(execFile);

async function gitHead(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' });
  return stdout.trim();
}

async function gitLines(args: string[]): Promise<string[]> {
  const { stdout } = await execFileAsync('git', args, { cwd: process.cwd(), encoding: 'utf8' });
  return stdout.split('\n').map((line) => line.trim()).filter(Boolean);
}

async function assertBaselineProvenance(): Promise<void> {
  if (process.env.PLAYWRIGHT_PERFORMANCE_BASE_URL) {
    throw new Error('Historical P0.2 baseline capture must use the freshly built local preview server.');
  }
  const changedSource = [
    ...await gitLines(['diff', '--name-only', 'HEAD', '--', 'src']),
    ...await gitLines(['ls-files', '--others', '--exclude-standard', '--', 'src']),
  ];
  const unexpected = changedSource.filter((file) => file !== 'src/main.tsx' && !file.startsWith('src/performance/'));
  if (unexpected.length > 0) {
    throw new Error(`Historical P0.2 baseline capture found changed measured source outside the harness allowlist: ${unexpected.join(', ')}`);
  }
}

function reportUrl(value: string): string {
  const url = new URL(value);
  return `${url.protocol}//${url.host}${url.pathname}`;
}

async function memorySnapshot(session: CDPSession, stage: string) {
  await session.send('HeapProfiler.collectGarbage');
  const [performanceMetrics, dom] = await Promise.all([
    session.send('Performance.getMetrics'),
    session.send('Memory.getDOMCounters'),
  ]);
  const metrics = Object.fromEntries(performanceMetrics.metrics.map((metric) => [metric.name, metric.value]));
  return {
    stage,
    jsHeapUsedBytes: metrics.JSHeapUsedSize ?? null,
    jsHeapTotalBytes: metrics.JSHeapTotalSize ?? null,
    documents: dom.documents,
    nodes: dom.nodes,
    jsEventListeners: dom.jsEventListeners,
  };
}

test('runs the versioned P0.2 browser-local performance harness', async ({ page, context, browser }) => {
  const applicationCommit = await gitHead();
  if (CAPTURE_BASELINE && applicationCommit !== BASELINE_APPLICATION_COMMIT) {
    throw new Error(`Historical P0.2 baseline capture requires HEAD ${BASELINE_APPLICATION_COMMIT}, found ${applicationCommit}.`);
  }
  if (CAPTURE_BASELINE) await assertBaselineProvenance();

  const allowedStaticRequests: Array<{ method: string; resourceType: string; url: string }> = [];
  const unexpectedRequests: Array<{ method: string; resourceType: string; url: string; classification: string; reason: string }> = [];
  const routedWebSockets: string[] = [];
  const observedWebSockets: Array<{ pageUrl: string; url: string }> = [];
  const unexpectedPages: Array<{ initialUrl: string; navigations: string[] }> = [];
  const consoleErrors: Array<{ pageUrl: string; message: string }> = [];
  const pageErrors: Array<{ pageUrl: string; message: string }> = [];
  const monitoredPages = new Set<Page>();
  const unexpectedPageRecords = new Map<Page, { initialUrl: string; navigations: string[] }>();

  const monitorPage = (candidate: Page) => {
    if (monitoredPages.has(candidate)) return;
    monitoredPages.add(candidate);
    if (candidate !== page) {
      const record = { initialUrl: candidate.url() || 'about:blank', navigations: [] as string[] };
      unexpectedPages.push(record);
      unexpectedPageRecords.set(candidate, record);
    }
    candidate.on('framenavigated', (frame) => {
      const record = unexpectedPageRecords.get(candidate);
      if (record && frame === candidate.mainFrame()) record.navigations.push(reportUrl(frame.url()));
    });
    candidate.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push({ pageUrl: candidate.url(), message: message.text() });
    });
    candidate.on('pageerror', (error) => pageErrors.push({ pageUrl: candidate.url(), message: error.message }));
    candidate.on('websocket', (webSocket) => observedWebSockets.push({ pageUrl: candidate.url(), url: reportUrl(webSocket.url()) }));
    candidate.on('popup', monitorPage);
  };

  context.on('page', monitorPage);
  context.pages().forEach(monitorPage);
  await context.routeWebSocket('**/*', async (webSocket) => {
    routedWebSockets.push(reportUrl(webSocket.url()));
    await webSocket.close({ code: 1008, reason: 'Performance harness network policy' });
  });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const resourceType = request.resourceType();
    const reasons: string[] = [];
    if (url.origin !== ALLOWED_ORIGIN) reasons.push(`origin is not ${ALLOWED_ORIGIN}`);
    if (method !== 'GET') reasons.push('method is not GET');
    if (!ALLOWED_STATIC_RESOURCE_TYPES.has(resourceType)) reasons.push('resource type is not allowlisted static content');
    if (reasons.length > 0) {
      unexpectedRequests.push({
        method,
        resourceType,
        url: reportUrl(request.url()),
        classification: CONNECT_LIKE_RESOURCE_TYPES.has(resourceType) ? 'runtime-connect-like' : 'non-allowlisted',
        reason: reasons.join('; '),
      });
      await route.abort('blockedbyclient');
      return;
    }
    allowedStaticRequests.push({ method, resourceType, url: reportUrl(request.url()) });
    await route.continue();
  });

  const memory = [];
  let session: CDPSession | null = null;
  const { metadata, results } = await (async () => {
    try {
      await page.goto(PERFORMANCE_BASE_URL);
      await page.waitForFunction(() => document.documentElement.dataset.performanceHarness === 'ready');
      session = await context.newCDPSession(page);
      await session.send('Performance.enable');
      memory.push(await memorySnapshot(session, 'harness-ready'));
      const runMetadata = await page.evaluate(() => {
        const api = window.__floorPlannitoPerformance;
        if (!api) throw new Error('Performance harness API is unavailable.');
        return { harnessVersion: api.harnessVersion, ...api.metadata() };
      });
      const runResults = [];
      for (const fixture of FIXTURES) {
        const result = await page.evaluate(async (name) => {
          const api = window.__floorPlannitoPerformance;
          if (!api) throw new Error('Performance harness API is unavailable.');
          return api.runFixture(name);
        }, fixture);
        runResults.push(result);
        memory.push(await memorySnapshot(session, `after-${fixture}`));
      }
      return { metadata: runMetadata, results: runResults };
    } finally {
      try {
        await page.evaluate(async () => window.__floorPlannitoPerformance?.clear());
      } finally {
        if (session) memory.push(await memorySnapshot(session, 'after-cleanup'));
      }
    }
  })();

  const memoryBudgets = (metadata.budgets as { memory: { jsHeapUsed: Record<string, number> } }).memory.jsHeapUsed;
  const memoryOutcomes = Object.fromEntries(FIXTURES.map((fixture) => {
    const snapshot = memory.find((entry) => entry.stage === `after-${fixture}`)!;
    const budget = memoryBudgets[fixture];
    return [fixture, {
      budgetJsHeapUsedBytes: budget,
      outcome: snapshot.jsHeapUsedBytes === null ? 'unsupported' : snapshot.jsHeapUsedBytes <= budget ? 'pass' : 'fail',
    }];
  }));
  const artifact = {
    artifactVersion: ARTIFACT_VERSION,
    captureMode: CAPTURE_BASELINE ? 'historical-baseline' : 'ordinary-verification',
    applicationCommit,
    ...(CAPTURE_BASELINE ? { baselineApplicationCommit: BASELINE_APPLICATION_LABEL } : {}),
    capturedAt: new Date().toISOString(),
    environment: {
      operatingSystem: process.platform,
      architecture: process.arch,
      node: process.version,
      browser: `Chromium ${browser.version()}`,
      headless: true,
      viewport: { width: 1_440, height: 900 },
      deviceScaleFactor: 1,
      workers: 1,
      chromiumFlags: ['--enable-precise-memory-info'],
      serverMode: 'Vite production build and preview',
    },
    network: {
      allowedOrigin: ALLOWED_ORIGIN,
      serviceWorkers: 'blocked by the Playwright browser context',
      policy: 'Browser-context routing allows only same-origin GET document, script, stylesheet, image, and font resources. Every other routed request is aborted and reported; every routed WebSocket is closed and reported.',
      connectLikeCoverage: 'XHR, fetch, EventSource, beacon/ping-equivalent, non-GET, cross-origin, and other non-static requests visible to Playwright routing are blocked. WebSockets are routed at context level and observed on every page.',
      cspCoverage: 'Not exercised: this run uses Vite preview and makes no claim about deployed CSP headers.',
      allowedStaticRequests,
      unexpectedRequests,
      routedWebSockets,
      observedWebSockets,
      unexpectedPages,
    },
    memoryCoverage: {
      jsHeapUsed: 'supported via CDP Performance.getMetrics JSHeapUsedSize',
      jsHeapTotal: 'supported via CDP Performance.getMetrics JSHeapTotalSize (allocated V8 heap, not system RAM)',
      domCounters: 'supported via CDP Memory.getDOMCounters',
      processTotalMemory: { status: 'unsupported', reason: 'Portable total process memory is not exposed by the selected CDP counters.' },
      gpuMemory: { status: 'unsupported', reason: 'Chromium does not expose a stable per-page GPU-memory counter through this harness.' },
    },
    metadata,
    results,
    memory: { stages: memory, outcomes: memoryOutcomes },
    diagnostics: { consoleErrors, pageErrors },
  };

  expect(unexpectedRequests).toEqual([]);
  expect(routedWebSockets).toEqual([]);
  expect(observedWebSockets).toEqual([]);
  expect(unexpectedPages).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(results.map((result) => result.fixture)).toEqual(FIXTURES);
  expect(results[0].persistence.coldSave.status).toBe('measured');
  expect(results[1].export.png.status).toBe('measured');
  expect(results[2].parsing.parseMigrate.status).toBe('expected-rejection');
  expect(results[2].parsing.parseMigrate.details.rejection).toBe('Project collection exceeds the 8,000 vertices limit.');
  expect(results[2].persistence.coldSave.status).toBe('blocked-preflight');
  expect(results[2].export.png.status).toBe('expected-rejection');
  expect(results[2].export.png.details.rejection).toBe('The requested PNG exceeds the safe 40 megapixel limit.');
  expect(Object.values(memoryOutcomes).map((outcome) => outcome.outcome)).not.toContain('fail');
  for (const result of results) {
    expect(result.viewport.rawSamples.length).toBeGreaterThan(0);
    expect(result.queries.elementFromPoint.rawSamples.length).toBeGreaterThan(0);
    expect(result.queries.elementFromPoint.details.entityHits).toBe(result.queries.elementFromPoint.details.eventsPerSample);
    expect(result.queries.pointerSnap.rawSamples.length).toBeGreaterThan(0);
    expect(result.queries.pointerSnap.details.delivered).toBe(result.queries.pointerSnap.details.eventsPerSample);
    expect(result.queries.pointerSnap.details.productionPointerMoveObserved).toBe(true);
    expect(result.queries.pointerSnap.details.activeVerticesScannedPerEvent).toBe(result.manifest.counts.vertices);
    expect(result.queries.pointerSnap.details.activeWallsScannedPerEvent).toBe(result.manifest.counts.walls);
    expect(result.geometry.indexing.rawSamples.length).toBeGreaterThan(0);
    expect(result.geometry.bounds.rawSamples.length).toBeGreaterThan(0);
    expect(result.geometry.rooms.rawSamples.length).toBeGreaterThan(0);
    expect(result.geometry.wallPlan.rawSamples.length).toBeGreaterThan(0);
    expect(result.geometry.wallSolid.rawSamples.length).toBeGreaterThan(0);
    expect(result.export.svg.rawSamples.length).toBeGreaterThan(0);
  }

  if (CAPTURE_BASELINE && await gitHead() !== BASELINE_APPLICATION_COMMIT) {
    throw new Error(`HEAD changed during historical P0.2 baseline capture; refusing to write ${BASELINE_ARTIFACT_RELATIVE_PATH}.`);
  }
  if (CAPTURE_BASELINE) await assertBaselineProvenance();
  const artifactRelativePath = CAPTURE_BASELINE ? BASELINE_ARTIFACT_RELATIVE_PATH : ORDINARY_ARTIFACT_RELATIVE_PATH;
  const artifactPath = path.resolve(process.cwd(), artifactRelativePath);
  await mkdir(path.dirname(artifactPath), { recursive: true });
  await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
});
