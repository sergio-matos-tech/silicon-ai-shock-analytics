import { describe, expect, it } from 'vitest';

import type { FilterState } from '../domain/types';
import {
  buildDatasetModePredicate,
  buildWhereClause,
  buildWherePredicates,
  hasRangeOrCellFilter,
  sanitizeKitId,
} from './sqlBuilder';

const BASE_FILTER: FilterState = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
};

describe('sqlBuilder', () => {
  it('returns 1 = 1 when no filters are active in full mode', () => {
    expect(buildWherePredicates(BASE_FILTER)).toEqual([]);
    expect(buildWhereClause(BASE_FILTER)).toBe('1 = 1');
  });

  it('adds is_stratified_sample = TRUE in stratified mode regardless of ignore flags', () => {
    const filter: FilterState = { ...BASE_FILTER, datasetMode: 'stratified' };
    expect(buildDatasetModePredicate('stratified')).toBe('is_stratified_sample = TRUE');
    expect(buildDatasetModePredicate('full')).toBeNull();
    expect(
      buildWhereClause(filter, {
        ignoreCell: true,
        ignoreSemester: true,
        ignoreGen: true,
        ignoreSegment: true,
      }),
    ).toBe('is_stratified_sample = TRUE');
  });

  it('composes all 5 v1 filters with AND in deterministic order', () => {
    const filter: FilterState = {
      datasetMode: 'stratified',
      pcp: {
        price_per_gb: [10, 50],
        global_inventory_weeks: [8, 2], // reversed bounds should be normalized
      },
      box: {
        x: [7.5, 2.5],
        y: [12, 80],
      },
      cell: {
        generation: 'DDR6 (Preview)',
        market_segment: 'Enterprise/AI',
        semester: '2026-S1',
      },
      gen: 'DDR5',
      segment: 'Consumer',
    };

    const sql = buildWhereClause(filter);
    expect(sql).toBe(
      [
        'is_stratified_sample = TRUE',
        'global_inventory_weeks BETWEEN 2 AND 8',
        'price_per_gb BETWEEN 10 AND 50',
        'global_inventory_weeks BETWEEN 2.5 AND 7.5',
        'price_per_gb BETWEEN 12 AND 80',
        "generation = 'DDR6 (Preview)'",
        "market_segment = 'Enterprise/AI'",
        "semester = '2026-S1'",
        "generation = 'DDR5'",
        "market_segment = 'Consumer'",
      ].join(' AND '),
    );
  });

  it('honors ignoreCell, ignoreSemester, ignoreGen, and ignoreSegment flags faithfully', () => {
    const filter: FilterState = {
      datasetMode: 'full',
      pcp: { fab_utilization_rate: [0.7, 0.95] },
      box: null,
      cell: {
        generation: 'DDR5',
        market_segment: 'Enterprise/AI',
        semester: '2025-S2',
      },
      gen: null,
      segment: null,
    };

    // Heatmap context: ignore cell/semester/gen/segment, keep PCP.
    expect(
      buildWhereClause(filter, {
        ignoreCell: true,
        ignoreSemester: true,
        ignoreGen: true,
        ignoreSegment: true,
      }),
    ).toBe('fab_utilization_rate BETWEEN 0.7 AND 0.95');

    // Scatter trajectory context: ignoreSemester only (keeps generation & segment from cell).
    expect(buildWhereClause(filter, { ignoreSemester: true })).toBe(
      "fab_utilization_rate BETWEEN 0.7 AND 0.95 AND generation = 'DDR5' AND market_segment = 'Enterprise/AI'",
    );

    // Glyph context: ignoreGen + ignoreSegment (keeps semester from cell + PCP).
    expect(
      buildWhereClause(filter, { ignoreGen: true, ignoreSegment: true }),
    ).toBe("fab_utilization_rate BETWEEN 0.7 AND 0.95 AND semester = '2025-S2'");
  });

  it('ignores gen and segment independently when ignoreGen or ignoreSegment is set', () => {
    const filter: FilterState = {
      ...BASE_FILTER,
      gen: 'DDR4',
      segment: 'Consumer',
    };

    expect(buildWhereClause(filter, { ignoreGen: true })).toBe(
      "market_segment = 'Consumer'",
    );
    expect(buildWhereClause(filter, { ignoreSegment: true })).toBe(
      "generation = 'DDR4'",
    );
    expect(
      buildWhereClause(filter, { ignoreGen: true, ignoreSegment: true }),
    ).toBe('1 = 1');
  });

  it('rejects unvalidated categorical values, PCP axes, and non-finite numbers', () => {
    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        gen: "DDR4' OR 1=1 --" as unknown as FilterState['gen'],
      }),
    ).toThrow(/Invalid generation/);

    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        segment: 'DROP TABLE dram_market' as unknown as FilterState['segment'],
      }),
    ).toThrow(/Invalid market_segment/);

    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        cell: {
          generation: 'DDR5',
          market_segment: 'Consumer',
          semester: '2027-S1' as unknown as '2026-S2',
        },
      }),
    ).toThrow(/Invalid cell\.semester/);

    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        pcp: {
          ['malicious_col; --' as unknown as 'price_per_gb']: [1, 2],
        },
      }),
    ).toThrow(/Invalid PCP axis/);

    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        pcp: { price_per_gb: [Number.NaN, 10] },
      }),
    ).toThrow(/non-finite/);

    expect(() =>
      buildWhereClause({
        ...BASE_FILTER,
        box: { x: [0, Number.POSITIVE_INFINITY], y: [1, 5] },
      }),
    ).toThrow(/non-finite/);
  });

  it('validates kit_id format strictly in sanitizeKitId', () => {
    expect(sanitizeKitId('MPN-004514')).toBe("'MPN-004514'");
    expect(() => sanitizeKitId("MPN-000001' OR '1'='1")).toThrow(/Invalid kit_id/);
    expect(() => sanitizeKitId('bad-id')).toThrow(/Invalid kit_id/);
  });

  it('detects range or cell filters accurately via hasRangeOrCellFilter', () => {
    expect(hasRangeOrCellFilter(BASE_FILTER)).toBe(false);
    expect(hasRangeOrCellFilter({ ...BASE_FILTER, gen: 'DDR5', segment: 'Consumer' })).toBe(
      false,
    );
    expect(
      hasRangeOrCellFilter({
        ...BASE_FILTER,
        pcp: { global_inventory_weeks: [0, 8] },
      }),
    ).toBe(true);
    expect(
      hasRangeOrCellFilter({
        ...BASE_FILTER,
        box: { x: [2, 8], y: [5, 50] },
      }),
    ).toBe(true);
    expect(
      hasRangeOrCellFilter({
        ...BASE_FILTER,
        cell: { generation: 'DDR4', market_segment: 'Consumer', semester: '2024-S1' },
      }),
    ).toBe(true);
  });
});
