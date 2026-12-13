import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  FilterState,
  GenerationMedianMetric,
  GlyphMetric,
  HeatmapCellMetric,
  RamKit,
  ScatterTrajectoryMetric,
  SummaryMetrics,
  TimedQueryResult,
} from '../domain/types';
import type { AnalyticsSnapshot } from '../state/useAnalyticsStore';
import { AnalyticsCoordinator } from './analyticsCoordinator';
import type { RamRepository } from './ramRepository';

function makeSummary(filteredCount: number): SummaryMetrics {
  return {
    totalCount: 9787,
    filteredCount,
    medianPricePerGb: 20,
    medianInventoryWeeks: 9,
    medianFabUtilization: 0.72,
    medianBandwidthPerDollar: 50,
    medianPriceUsd: 500,
    medianGpuHbmTrendGb: 120,
    medianCapacityGb: 64,
    medianSpeedMts: 5600,
    medianTrueLatencyNs: 10,
    medianSpeedPremiumRatio: 2.5,
    shortageInflatedCount: Math.floor(filteredCount / 2),
    shortageInflatedRatio: 0.5,
    priceMultiplier2024To2026: 4.5,
    countByGeneration: { DDR4: 100, DDR5: 200, 'DDR6 (Preview)': 50 },
    countBySegment: { Consumer: 150, 'Enterprise/AI': 200 },
  };
}

function wrap<T>(data: T): TimedQueryResult<T> {
  return { data, latencyMs: 5, sql: 'SELECT 1' };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const BASE_FILTER: FilterState = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
};

describe('AnalyticsCoordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('discards stale out-of-order SQL responses using monotonic queryVersion', async () => {
    const slowFirst = createDeferred<TimedQueryResult<SummaryMetrics>>();
    const fastSecond = createDeferred<TimedQueryResult<SummaryMetrics>>();
    let callIdx = 0;

    const repo: RamRepository = {
      getSummaryMetrics: () => {
        callIdx += 1;
        return callIdx === 1 ? slowFirst.promise : fastSecond.promise;
      },
      getHeatmapMetrics: async () => wrap<HeatmapCellMetric[]>([]),
      getGlyphMetrics: async () => wrap<GlyphMetric[]>([]),
      getGenerationMedians: async () => wrap<GenerationMedianMetric[]>([]),
      getScatterTrajectories: async () => wrap<ScatterTrajectoryMetric[]>([]),
      getFilteredKits: async () => wrap<RamKit[]>([]),
      getKitById: async () => wrap<RamKit | null>(null),
    };

    const applied: AnalyticsSnapshot[] = [];
    const coordinator = new AnalyticsCoordinator({
      repository: repo,
      throttleMs: 80,
      onSnapshot: (snap) => applied.push(snap),
      onQueryStateChange: () => {},
      onError: () => {},
    });

    // Launch query #1 (slow) and query #2 (fast) concurrently.
    const p1 = coordinator.execute({ ...BASE_FILTER, gen: 'DDR4' });
    const p2 = coordinator.execute({ ...BASE_FILTER, gen: 'DDR5' });

    expect(coordinator.getCurrentVersion()).toBe(2);

    // Query #2 resolves FIRST.
    fastSecond.resolve(wrap(makeSummary(6885)));
    expect(await p2).toBe(true);
    expect(applied).toHaveLength(1);
    expect(applied[0]!.summary.filteredCount).toBe(6885);

    // Query #1 resolves LATER — must be discarded and NOT overwrite #2.
    slowFirst.resolve(wrap(makeSummary(2454)));
    expect(await p1).toBe(false);
    expect(applied).toHaveLength(1);
    expect(applied[0]!.summary.filteredCount).toBe(6885);
  });

  it('throttles rapid interacting drag events and fires immediately on drag end', async () => {
    const executedGens: Array<FilterState['gen']> = [];
    const repo: RamRepository = {
      getSummaryMetrics: async (f) => {
        executedGens.push(f.gen);
        return wrap(makeSummary(100));
      },
      getHeatmapMetrics: async () => wrap<HeatmapCellMetric[]>([]),
      getGlyphMetrics: async () => wrap<GlyphMetric[]>([]),
      getGenerationMedians: async () => wrap<GenerationMedianMetric[]>([]),
      getScatterTrajectories: async () => wrap<ScatterTrajectoryMetric[]>([]),
      getFilteredKits: async () => wrap<RamKit[]>([]),
      getKitById: async () => wrap<RamKit | null>(null),
    };

    const coordinator = new AnalyticsCoordinator({
      repository: repo,
      throttleMs: 80,
      onSnapshot: () => {},
      onQueryStateChange: () => {},
      onError: () => {},
    });

    // Initial discrete commit sets lastDispatchTime.
    coordinator.schedule({ ...BASE_FILTER, gen: null }, false);
    await Promise.resolve();
    expect(executedGens).toEqual([null]);

    // Rapid drag ticks within 80ms coalesce into one trailing execution.
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR4' }, true);
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR5' }, true);
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR6 (Preview)' }, true);
    expect(executedGens).toEqual([null]);

    vi.advanceTimersByTime(85);
    await Promise.resolve();
    expect(executedGens).toEqual([null, 'DDR6 (Preview)']);

    // Drag tick followed immediately by drag end cancels throttle and runs immediately.
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR4' }, true);
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR5' }, false);
    await Promise.resolve();
    expect(executedGens).toEqual([null, 'DDR6 (Preview)', 'DDR5']);

    vi.advanceTimersByTime(100);
    await Promise.resolve();
    expect(executedGens).toEqual([null, 'DDR6 (Preview)', 'DDR5']);
  });

  it('invalidates an in-flight result as soon as a newer drag is queued', async () => {
    const slow = createDeferred<TimedQueryResult<SummaryMetrics>>();
    const repo: RamRepository = {
      getSummaryMetrics: () => slow.promise,
      getHeatmapMetrics: async () => wrap([]),
      getGlyphMetrics: async () => wrap([]),
      getGenerationMedians: async () => wrap([]),
      getScatterTrajectories: async () => wrap([]),
      getFilteredKits: async () => wrap([]),
      getKitById: async () => wrap(null),
    };
    const applied: AnalyticsSnapshot[] = [];
    const coordinator = new AnalyticsCoordinator({
      repository: repo,
      onSnapshot: (snapshot) => applied.push(snapshot),
      onQueryStateChange: () => {},
      onError: () => {},
    });
    const first = coordinator.execute(BASE_FILTER);
    coordinator.schedule({ ...BASE_FILTER, gen: 'DDR5' }, true);
    slow.resolve(wrap(makeSummary(9787)));
    expect(await first).toBe(false);
    expect(applied).toHaveLength(0);
    coordinator.stop();
  });
});
