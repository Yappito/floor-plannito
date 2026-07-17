import type { PerformanceFixtureName } from './corpus';

export const PERFORMANCE_BUDGET_VERSION = 'p0.2-budgets-v1';
export const PERFORMANCE_SAMPLE_POLICY_VERSION = 'p0.2-samples-v1';

export type PerformanceMetric =
  | 'jsonParse'
  | 'parseMigrate'
  | 'indexedDbColdLoad'
  | 'indexedDbWarmLoad'
  | 'indexedDbColdSave'
  | 'indexedDbWarmSave'
  | 'viewportMount'
  | 'elementFromPointPerEvent'
  | 'pointerSnapPerEvent'
  | 'indexing'
  | 'bounds'
  | 'roomDerivation'
  | 'wallPlanDerivation'
  | 'wallSolidDerivation'
  | 'svgGeneration'
  | 'pngRasterization';

export const PERFORMANCE_SAMPLE_POLICY = {
  version: PERFORMANCE_SAMPLE_POLICY_VERSION,
  percentileMethod: 'nearest-rank on ascending measured samples',
  clock: 'browser performance.now()',
  timingAssertionPolicy: 'Decision evidence only; benchmark budgets are never test assertions.',
  warmups: { small: 1, large: 1, pro: 1 },
  measuredSamples: { small: 7, large: 5, pro: 3 },
  viewportSamples: { small: 5, large: 3, pro: 3 },
  rasterSamples: { small: 3, large: 3, pro: 1 },
  queryEventsPerSample: { small: 1_000, large: 200, pro: 100 },
} as const;

const small = {
  jsonParse: 5,
  parseMigrate: 20,
  indexedDbColdLoad: 30,
  indexedDbWarmLoad: 15,
  indexedDbColdSave: 30,
  indexedDbWarmSave: 20,
  viewportMount: 300,
  elementFromPointPerEvent: .1,
  pointerSnapPerEvent: .1,
  indexing: 3,
  bounds: 5,
  roomDerivation: 5,
  wallPlanDerivation: 5,
  wallSolidDerivation: 5,
  svgGeneration: 20,
  pngRasterization: 300,
} satisfies Record<PerformanceMetric, number>;

const large = {
  jsonParse: 80,
  parseMigrate: 800,
  indexedDbColdLoad: 900,
  indexedDbWarmLoad: 750,
  indexedDbColdSave: 900,
  indexedDbWarmSave: 800,
  viewportMount: 4_000,
  elementFromPointPerEvent: .15,
  pointerSnapPerEvent: 4,
  indexing: 30,
  bounds: 120,
  roomDerivation: 150,
  wallPlanDerivation: 120,
  wallSolidDerivation: 120,
  svgGeneration: 1_500,
  pngRasterization: 5_000,
} satisfies Record<PerformanceMetric, number>;

const pro = {
  jsonParse: 160,
  parseMigrate: 20,
  indexedDbColdLoad: 0,
  indexedDbWarmLoad: 0,
  indexedDbColdSave: 0,
  indexedDbWarmSave: 0,
  viewportMount: 8_000,
  elementFromPointPerEvent: .2,
  pointerSnapPerEvent: 8,
  indexing: 60,
  bounds: 250,
  roomDerivation: 300,
  wallPlanDerivation: 250,
  wallSolidDerivation: 250,
  svgGeneration: 3_000,
  pngRasterization: 0,
} satisfies Record<PerformanceMetric, number>;

export const PERFORMANCE_TIMING_BUDGETS: Record<PerformanceFixtureName, Record<PerformanceMetric, number>> = { small, large, pro };

export const PERFORMANCE_MEMORY_BUDGETS = {
  unit: 'bytes',
  stage: 'after the fixture viewport is mounted and export operations have completed',
  jsHeapUsed: {
    small: 128 * 1024 * 1024,
    large: 512 * 1024 * 1024,
    pro: 768 * 1024 * 1024,
  },
} as const;
