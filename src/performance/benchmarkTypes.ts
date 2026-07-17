import type { PerformanceMetric } from './budgets';
import type { PerformanceFixtureManifest, PerformanceFixtureName } from './corpus';

export type TimingStatus = 'measured' | 'expected-rejection' | 'blocked-preflight';
export type BudgetOutcome = 'pass' | 'fail' | 'not-applicable';

export interface TimingEvidence {
  metric: PerformanceMetric;
  unit: 'ms' | 'ms/event';
  status: TimingStatus;
  warmupSamples: number[];
  rawSamples: number[];
  median: number | null;
  p95: number | null;
  budgetP95: number | null;
  budgetOutcome: BudgetOutcome;
  details: Record<string, string | number | boolean | null>;
}

export interface PerformanceFixtureEvidence {
  fixture: PerformanceFixtureName;
  manifest: PerformanceFixtureManifest;
  parsing: {
    jsonParse: TimingEvidence;
    parseMigrate: TimingEvidence;
  };
  persistence: {
    coldLoad: TimingEvidence;
    warmLoad: TimingEvidence;
    coldSave: TimingEvidence;
    warmSave: TimingEvidence;
  };
  viewport: TimingEvidence;
  queries: {
    elementFromPoint: TimingEvidence;
    pointerSnap: TimingEvidence;
  };
  geometry: {
    indexing: TimingEvidence;
    bounds: TimingEvidence;
    rooms: TimingEvidence;
    wallPlan: TimingEvidence;
    wallSolid: TimingEvidence;
  };
  export: {
    svg: TimingEvidence;
    png: TimingEvidence;
  };
}

export interface PerformanceHarnessApi {
  readonly harnessVersion: 'p0.2-harness-v2';
  metadata(): {
    corpus: PerformanceFixtureManifest[];
    budgets: unknown;
    samplePolicy: unknown;
  };
  runFixture(name: PerformanceFixtureName): Promise<PerformanceFixtureEvidence>;
  clear(): Promise<void>;
}

declare global {
  interface Window {
    __floorPlannitoPerformance?: PerformanceHarnessApi;
  }
}
