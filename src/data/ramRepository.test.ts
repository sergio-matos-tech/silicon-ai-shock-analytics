import { describe, expect, it } from 'vitest';

import type { FilterState } from '../domain/types';
import type { DuckDbQueryExecutor, QueryOptions } from './duckdbClient';
import { DuckDbRamRepository } from './ramRepository';

const BASE_FILTER: FilterState = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
};

function createMockExecutor(rows: Record<string, unknown>[]) {
  const calls: Array<{ sql: string; options?: QueryOptions }> = [];
  const executor: DuckDbQueryExecutor = {
    async query<T extends Record<string, unknown>>(sql: string, options?: QueryOptions) {
      calls.push({ sql, options });
      return { data: rows as T[], latencyMs: 3.5, sql };
    },
  };
  return { executor, calls };
}

describe('DuckDbRamRepository', () => {
  it('maps SummaryMetrics including 2024->2026 multiplier and empty-selection nulls', async () => {
    const { executor: populatedExec } = createMockExecutor([
      {
        total_count: 9787,
        filtered_count: 500,
        median_price_per_gb: 24.5,
        median_inventory_weeks: 6.2,
        median_fab_utilization: 0.91,
        median_bandwidth_per_dollar: 42.1,
        median_price_usd: 780,
        median_gpu_hbm_trend_gb: 141,
        median_capacity_gb: 32,
        median_speed_mts: 6400,
        median_true_latency_ns: 9.8,
        median_speed_premium_ratio: 2.1,
        shortage_inflated_count: 400,
        median_price_2024: 10,
        median_price_2026: 45,
        count_ddr4: 100,
        count_ddr5: 350,
        count_ddr6: 50,
        count_consumer: 150,
        count_enterprise: 350,
      },
    ]);
    const repo = new DuckDbRamRepository(populatedExec);
    const res = await repo.getSummaryMetrics(BASE_FILTER);
    expect(res.data.filteredCount).toBe(500);
    expect(res.data.shortageInflatedRatio).toBeCloseTo(0.8);
    expect(res.data.priceMultiplier2024To2026).toBeCloseTo(4.5);
    expect(res.data.countByGeneration['DDR6 (Preview)']).toBe(50);

    // Empty selection: all medians null, shortageInflatedRatio = 0 (no NaN).
    const { executor: emptyExec } = createMockExecutor([
      {
        total_count: 9787,
        filtered_count: 0,
        median_price_per_gb: null,
        median_inventory_weeks: null,
        median_fab_utilization: null,
        median_bandwidth_per_dollar: null,
        median_price_usd: null,
        median_gpu_hbm_trend_gb: null,
        median_capacity_gb: null,
        median_speed_mts: null,
        median_true_latency_ns: null,
        median_speed_premium_ratio: null,
        shortage_inflated_count: 0,
        median_price_2024: null,
        median_price_2026: null,
        count_ddr4: 0,
        count_ddr5: 0,
        count_ddr6: 0,
        count_consumer: 0,
        count_enterprise: 0,
      },
    ]);
    const emptyRes = await new DuckDbRamRepository(emptyExec).getSummaryMetrics(BASE_FILTER);
    expect(emptyRes.data.filteredCount).toBe(0);
    expect(emptyRes.data.shortageInflatedRatio).toBe(0);
    expect(emptyRes.data.medianPricePerGb).toBeNull();
    expect(emptyRes.data.priceMultiplier2024To2026).toBeNull();
  });

  it('ignores cell/gen/segment in getHeatmapMetrics while forwarding QueryOptions', async () => {
    const { executor, calls } = createMockExecutor([
      {
        generation: 'DDR5',
        market_segment: 'Enterprise/AI',
        semester: '2026-S2',
        count: 789,
        median_price_per_gb: 65.4,
      },
    ]);
    const repo = new DuckDbRamRepository(executor);
    const shouldRun = () => true;
    const res = await repo.getHeatmapMetrics(
      {
        ...BASE_FILTER,
        datasetMode: 'stratified',
        gen: 'DDR5',
        segment: 'Enterprise/AI',
        pcp: { global_inventory_weeks: [0, 8] },
      },
      { shouldRun },
    );
    expect(res.data).toHaveLength(1);
    expect(calls[0]!.options?.shouldRun).toBe(shouldRun);
    expect(calls[0]!.sql).toContain('is_stratified_sample = TRUE');
    expect(calls[0]!.sql).toContain('global_inventory_weeks BETWEEN 0 AND 8');
    expect(calls[0]!.sql).not.toContain("generation = 'DDR5'");
  });

  it('returns all 6 deterministic strata in getGlyphMetrics and skips incomplete trajectories', async () => {
    const { executor: glyphExec } = createMockExecutor([
      {
        generation: 'DDR5',
        market_segment: 'Enterprise/AI',
        b_count: 100,
        b_price_per_gb: 10,
        b_speed_premium_ratio: 1.5,
        b_fab_utilization_rate: 0.7,
        b_global_inventory_weeks: 12,
        b_bandwidth_per_dollar: 80,
        a_count: 200,
        a_price_per_gb: 50,
        a_speed_premium_ratio: 2.5,
        a_fab_utilization_rate: 0.92,
        a_global_inventory_weeks: 4,
        a_bandwidth_per_dollar: 20,
      },
    ]);
    const glyphs = await new DuckDbRamRepository(glyphExec).getGlyphMetrics(BASE_FILTER);
    expect(glyphs.data).toHaveLength(6);
    const ddr5Ent = glyphs.data.find(
      (g) => g.generation === 'DDR5' && g.market_segment === 'Enterprise/AI',
    );
    expect(ddr5Ent?.priceMultiplier).toBeCloseTo(5);

    const { executor: trajExec } = createMockExecutor([
      {
        generation: 'DDR4',
        count_2024: 100,
        count_2026: 0,
        inv_2024: 12,
        price_2024: 8,
        inv_2026: null,
        price_2026: null,
      },
      {
        generation: 'DDR5',
        count_2024: 200,
        count_2026: 300,
        inv_2024: 11,
        price_2024: 12,
        inv_2026: 5,
        price_2026: 48,
      },
    ]);
    const traj = await new DuckDbRamRepository(trajExec).getScatterTrajectories(BASE_FILTER);
    expect(traj.data).toHaveLength(1);
    expect(traj.data[0]!.generation).toBe('DDR5');
  });
});
