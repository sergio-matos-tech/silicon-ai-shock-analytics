import { describe, expect, it } from 'vitest';

import type { FilterContextOptions, FilterState, RamKit } from '../domain/types';
import { RecordCache, matchesRecord } from './recordCache';
import { buildWherePredicates } from './sqlBuilder';

const SAMPLE_KITS: readonly RamKit[] = [
  {
    kit_id: 'MPN-000001',
    brand: 'G.Skill',
    model_name: 'G.Skill DDR4 3600',
    timestamp: '2024-03-10',
    year: 2024,
    semester: '2024-S1',
    region: 'North America',
    generation: 'DDR4',
    market_segment: 'Consumer',
    recommended_usage: 'Gaming (AAA)',
    die_manufacturer: 'Samsung',
    capacity_gb: 32,
    speed_mts: 3600,
    true_latency_ns: 8.9,
    price_per_gb: 4.2,
    price_usd: 134.4,
    bandwidth_per_dollar: 320.5,
    speed_premium_ratio: 1.1,
    global_inventory_weeks: 13.5,
    fab_utilization_rate: 0.56,
    gpu_hbm_trend_gb: 60,
    price_status: 'Normal',
    is_stratified_sample: true,
  },
  {
    kit_id: 'MPN-000002',
    brand: 'Micron',
    model_name: 'Micron DDR5 6400 ECC',
    timestamp: '2026-08-14',
    year: 2026,
    semester: '2026-S2',
    region: 'EMEA',
    generation: 'DDR5',
    market_segment: 'Enterprise/AI',
    recommended_usage: 'AI / Data Science',
    die_manufacturer: 'Micron',
    capacity_gb: 256,
    speed_mts: 6400,
    true_latency_ns: 12.5,
    price_per_gb: 68.5,
    price_usd: 17536,
    bandwidth_per_dollar: 3.1,
    speed_premium_ratio: 7.4,
    global_inventory_weeks: 4.2,
    fab_utilization_rate: 0.91,
    gpu_hbm_trend_gb: 260,
    price_status: 'Shortage-Inflated',
    is_stratified_sample: true,
  },
  {
    kit_id: 'MPN-000003',
    brand: 'Hynix',
    model_name: 'Hynix DDR6 Preview 16000',
    timestamp: '2026-09-22',
    year: 2026,
    semester: '2026-S2',
    region: 'APAC',
    generation: 'DDR6 (Preview)',
    market_segment: 'Enterprise/AI',
    recommended_usage: 'AI / Data Science',
    die_manufacturer: 'SK Hynix',
    capacity_gb: 512,
    speed_mts: 16000,
    true_latency_ns: 10.2,
    price_per_gb: 190.0,
    price_usd: 97280,
    bandwidth_per_dollar: 1.8,
    speed_premium_ratio: 10.1,
    global_inventory_weeks: 3.1,
    fab_utilization_rate: 0.94,
    gpu_hbm_trend_gb: 285,
    price_status: 'Shortage-Inflated',
    is_stratified_sample: false,
  },
  {
    kit_id: 'MPN-000004',
    brand: 'Corsair',
    model_name: 'Corsair DDR5 6000',
    timestamp: '2025-11-01',
    year: 2025,
    semester: '2025-S2',
    region: 'North America',
    generation: 'DDR5',
    market_segment: 'Consumer',
    recommended_usage: 'Gaming (AAA)',
    die_manufacturer: 'SK Hynix',
    capacity_gb: 64,
    speed_mts: 6000,
    true_latency_ns: 10.0,
    price_per_gb: 28.0,
    price_usd: 1792,
    bandwidth_per_dollar: 25.0,
    speed_premium_ratio: 3.4,
    global_inventory_weeks: 7.0,
    fab_utilization_rate: 0.82,
    gpu_hbm_trend_gb: 190,
    price_status: 'Shortage-Inflated',
    is_stratified_sample: false,
  },
];

/**
 * Reference evaluator that parses the exact SQL predicates emitted by `sqlBuilder`
 * to prove 100% behavioral parity between `recordCache` and `sqlBuilder`.
 */
function evaluateSqlPredicates(kit: RamKit, predicates: readonly string[]): boolean {
  for (const pred of predicates) {
    if (pred === 'is_stratified_sample = TRUE') {
      if (!kit.is_stratified_sample) return false;
      continue;
    }
    const betweenMatch = /^([a-z_]+) BETWEEN (-?\d+(?:\.\d+)?) AND (-?\d+(?:\.\d+)?)$/.exec(
      pred,
    );
    if (betweenMatch) {
      const col = betweenMatch[1] as keyof RamKit;
      const lo = Number(betweenMatch[2]);
      const hi = Number(betweenMatch[3]);
      const val = Number(kit[col]);
      if (val < lo || val > hi) return false;
      continue;
    }
    const eqMatch = /^([a-z_]+) = '([^']*)'$/.exec(pred);
    if (eqMatch) {
      const col = eqMatch[1] as keyof RamKit;
      const expected = eqMatch[2];
      if (String(kit[col]) !== expected) return false;
      continue;
    }
    throw new Error(`Unhandled SQL predicate in parity test: ${pred}`);
  }
  return true;
}

describe('recordCache & sqlBuilder predicate parity', () => {
  const scenarios: ReadonlyArray<{
    readonly name: string;
    readonly filter: FilterState;
    readonly options?: FilterContextOptions;
  }> = [
    {
      name: 'unfiltered full',
      filter: {
        datasetMode: 'full',
        pcp: {},
        box: null,
        cell: null,
        gen: null,
        segment: null,
      },
    },
    {
      name: 'stratified mode',
      filter: {
        datasetMode: 'stratified',
        pcp: {},
        box: null,
        cell: null,
        gen: null,
        segment: null,
      },
    },
    {
      name: 'inverted PCP + 2D box bounds',
      filter: {
        datasetMode: 'full',
        pcp: {
          fab_utilization_rate: [0.95, 0.8],
          price_per_gb: [25, 100],
        },
        box: {
          x: [8, 3],
          y: [20, 80],
        },
        cell: null,
        gen: null,
        segment: null,
      },
    },
    {
      name: 'heatmap cell exact match',
      filter: {
        datasetMode: 'full',
        pcp: {},
        box: null,
        cell: {
          generation: 'DDR5',
          market_segment: 'Enterprise/AI',
          semester: '2026-S2',
        },
        gen: null,
        segment: null,
      },
    },
    {
      name: 'heatmap cell with ignoreSemester (scatter trajectory context)',
      filter: {
        datasetMode: 'full',
        pcp: {},
        box: null,
        cell: {
          generation: 'DDR5',
          market_segment: 'Enterprise/AI',
          semester: '2026-S2',
        },
        gen: null,
        segment: null,
      },
      options: { ignoreSemester: true },
    },
    {
      name: 'heatmap cell with ignoreGen + ignoreSegment (glyph context)',
      filter: {
        datasetMode: 'full',
        pcp: {},
        box: null,
        cell: {
          generation: 'DDR5',
          market_segment: 'Enterprise/AI',
          semester: '2026-S2',
        },
        gen: null,
        segment: null,
      },
      options: { ignoreGen: true, ignoreSegment: true },
    },
    {
      name: 'heatmap cell with ignoreCell (heatmap neighbor context)',
      filter: {
        datasetMode: 'full',
        pcp: { global_inventory_weeks: [0, 8] },
        box: null,
        cell: {
          generation: 'DDR5',
          market_segment: 'Enterprise/AI',
          semester: '2026-S2',
        },
        gen: null,
        segment: null,
      },
      options: { ignoreCell: true, ignoreSemester: true, ignoreGen: true, ignoreSegment: true },
    },
    {
      name: 'generation + segment combined with stratified',
      filter: {
        datasetMode: 'stratified',
        pcp: {},
        box: null,
        cell: null,
        gen: 'DDR4',
        segment: 'Consumer',
      },
    },
  ];

  for (const scenario of scenarios) {
    it(`matches sqlBuilder predicates 100% for: ${scenario.name}`, () => {
      const predicates = buildWherePredicates(scenario.filter, scenario.options);
      const cache = new RecordCache();
      cache.load(SAMPLE_KITS);
      const evaluated = cache.evaluateMask(scenario.filter, scenario.options);
      for (const kit of SAMPLE_KITS) {
        const expected = evaluateSqlPredicates(kit, predicates);
        const actual = matchesRecord(kit, scenario.filter, scenario.options);
        expect(actual).toBe(expected);
      }
      expect(Array.from(evaluated.mask)).toEqual(
        evaluated.records.map((kit) => Number(evaluateSqlPredicates(kit, predicates))),
      );
    });
  }

  it('builds Uint8Array masks, global extents, and O(1) kit lookups accurately', () => {
    const cache = new RecordCache();
    cache.load(SAMPLE_KITS);

    expect(cache.isLoaded()).toBe(true);
    expect(cache.getRecords('full')).toHaveLength(4);
    expect(cache.getRecords('stratified')).toHaveLength(2);
    expect(cache.getById('MPN-000002')?.generation).toBe('DDR5');
    expect(cache.getById('MPN-999999')).toBeUndefined();

    const extents = cache.getGlobalExtents();
    expect(extents.price_per_gb).toEqual({ min: 4.2, max: 190 });
    expect(extents.capacity_gb).toEqual({ min: 32, max: 512 });

    const res = cache.evaluateMask({
      datasetMode: 'full',
      pcp: { global_inventory_weeks: [0, 8] },
      box: null,
      cell: null,
      gen: 'DDR5',
      segment: null,
    });
    expect(res.totalCount).toBe(4);
    expect(res.activeCount).toBe(2);
    expect(Array.from(res.mask)).toEqual([0, 1, 0, 1]);
  });
});
