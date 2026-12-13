import {
  GENERATIONS,
  SEGMENTS,
  SHORTAGE_INFLATED_STATUS,
} from '../domain/constants';
import type {
  FilterState,
  Generation,
  GenerationMedianMetric,
  GlyphAxisMetrics,
  GlyphMetric,
  HeatmapCellMetric,
  MarketSegment,
  RamKit,
  ScatterTrajectoryMetric,
  Semester,
  SummaryMetrics,
  TimedQueryResult,
} from '../domain/types';
import {
  DRAM_TABLE_NAME,
  duckdbClient,
  type DuckDbQueryExecutor,
  type QueryOptions,
} from './duckdbClient';
import {
  buildDatasetModePredicate,
  buildWhereClause,
  hasRangeOrCellFilter,
  sanitizeKitId,
} from './sqlBuilder';

export type KitSortColumn = 'timestamp' | 'price_per_gb' | 'global_inventory_weeks';

export interface FetchKitsOptions {
  readonly limit?: number;
  readonly offset?: number;
  readonly orderBy?: KitSortColumn;
  readonly orderDir?: 'ASC' | 'DESC';
}

export interface RamRepository {
  getSummaryMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<SummaryMetrics>>;
  getHeatmapMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<HeatmapCellMetric[]>>;
  getGlyphMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<GlyphMetric[]>>;
  getGenerationMedians(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<GenerationMedianMetric[]>>;
  getScatterTrajectories(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<ScatterTrajectoryMetric[]>>;
  getFilteredKits(
    filter: FilterState,
    options?: FetchKitsOptions,
  ): Promise<TimedQueryResult<RamKit[]>>;
  getKitById(kitId: string): Promise<TimedQueryResult<RamKit | null>>;
}

const ALLOWED_SORT_COLUMNS = new Set<KitSortColumn>([
  'timestamp',
  'price_per_gb',
  'global_inventory_weeks',
]);

function nullableNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function requiredNumber(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export class DuckDbRamRepository implements RamRepository {
  private readonly executor: DuckDbQueryExecutor;

  constructor(executor: DuckDbQueryExecutor = duckdbClient) {
    this.executor = executor;
  }

  async getSummaryMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<SummaryMetrics>> {
    const modeWhere = buildDatasetModePredicate(filter.datasetMode) ?? '1 = 1';
    const activeWhere = buildWhereClause(filter);

    const sql = `
      WITH tot AS (
        SELECT COUNT(*) AS total_count FROM ${DRAM_TABLE_NAME} WHERE ${modeWhere}
      ),
      agg AS (
        SELECT
          COUNT(*) AS filtered_count,
          MEDIAN(price_per_gb) AS median_price_per_gb,
          MEDIAN(global_inventory_weeks) AS median_inventory_weeks,
          MEDIAN(fab_utilization_rate) AS median_fab_utilization,
          MEDIAN(bandwidth_per_dollar) AS median_bandwidth_per_dollar,
          MEDIAN(price_usd) AS median_price_usd,
          MEDIAN(gpu_hbm_trend_gb) AS median_gpu_hbm_trend_gb,
          MEDIAN(capacity_gb) AS median_capacity_gb,
          MEDIAN(speed_mts) AS median_speed_mts,
          MEDIAN(true_latency_ns) AS median_true_latency_ns,
          MEDIAN(speed_premium_ratio) AS median_speed_premium_ratio,
          COUNT(*) FILTER (WHERE price_status = '${SHORTAGE_INFLATED_STATUS}') AS shortage_inflated_count,
          MEDIAN(price_per_gb) FILTER (WHERE year = 2024) AS median_price_2024,
          MEDIAN(price_per_gb) FILTER (WHERE year = 2026) AS median_price_2026,
          COUNT(*) FILTER (WHERE generation = 'DDR4') AS count_ddr4,
          COUNT(*) FILTER (WHERE generation = 'DDR5') AS count_ddr5,
          COUNT(*) FILTER (WHERE generation = 'DDR6 (Preview)') AS count_ddr6,
          COUNT(*) FILTER (WHERE market_segment = 'Consumer') AS count_consumer,
          COUNT(*) FILTER (WHERE market_segment = 'Enterprise/AI') AS count_enterprise
        FROM ${DRAM_TABLE_NAME}
        WHERE ${activeWhere}
      )
      SELECT tot.total_count, agg.*
      FROM agg CROSS JOIN tot
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql, options);
    const row = result.data[0] ?? {};

    const totalCount = requiredNumber(row.total_count);
    const filteredCount = requiredNumber(row.filtered_count);
    const shortageInflatedCount = requiredNumber(row.shortage_inflated_count);
    const med2024 = nullableNumber(row.median_price_2024);
    const med2026 = nullableNumber(row.median_price_2026);
    const priceMultiplier2024To2026 =
      med2024 !== null && med2024 > 0 && med2026 !== null ? med2026 / med2024 : null;

    const metrics: SummaryMetrics = {
      totalCount,
      filteredCount,
      medianPricePerGb: nullableNumber(row.median_price_per_gb),
      medianInventoryWeeks: nullableNumber(row.median_inventory_weeks),
      medianFabUtilization: nullableNumber(row.median_fab_utilization),
      medianBandwidthPerDollar: nullableNumber(row.median_bandwidth_per_dollar),
      medianPriceUsd: nullableNumber(row.median_price_usd),
      medianGpuHbmTrendGb: nullableNumber(row.median_gpu_hbm_trend_gb),
      medianCapacityGb: nullableNumber(row.median_capacity_gb),
      medianSpeedMts: nullableNumber(row.median_speed_mts),
      medianTrueLatencyNs: nullableNumber(row.median_true_latency_ns),
      medianSpeedPremiumRatio: nullableNumber(row.median_speed_premium_ratio),
      shortageInflatedCount,
      shortageInflatedRatio: filteredCount > 0 ? shortageInflatedCount / filteredCount : 0,
      priceMultiplier2024To2026,
      countByGeneration: {
        DDR4: requiredNumber(row.count_ddr4),
        DDR5: requiredNumber(row.count_ddr5),
        'DDR6 (Preview)': requiredNumber(row.count_ddr6),
      },
      countBySegment: {
        Consumer: requiredNumber(row.count_consumer),
        'Enterprise/AI': requiredNumber(row.count_enterprise),
      },
    };

    return {
      data: metrics,
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getHeatmapMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<HeatmapCellMetric[]>> {
    // Matches v1 heatmap.js: ignores cell/semester/gen/segment while keeping pcp, box, datasetMode.
    const whereClause = buildWhereClause(filter, {
      ignoreCell: true,
      ignoreSemester: true,
      ignoreGen: true,
      ignoreSegment: true,
    });

    const sql = `
      SELECT
        generation,
        market_segment,
        semester,
        COUNT(*) AS count,
        MEDIAN(price_per_gb) AS median_price_per_gb
      FROM ${DRAM_TABLE_NAME}
      WHERE ${whereClause}
      GROUP BY generation, market_segment, semester
      ORDER BY generation, market_segment, semester
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql, options);
    const cells: HeatmapCellMetric[] = result.data.map((row) => ({
      generation: String(row.generation) as Generation,
      market_segment: String(row.market_segment) as MarketSegment,
      semester: String(row.semester) as Semester,
      count: requiredNumber(row.count),
      medianPricePerGb: requiredNumber(row.median_price_per_gb),
    }));

    return {
      data: cells,
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getGlyphMetrics(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<GlyphMetric[]>> {
    const modeWhere = buildDatasetModePredicate(filter.datasetMode) ?? '1 = 1';
    const useFilteredOverlay = hasRangeOrCellFilter(filter);
    const activeWhere = useFilteredOverlay
      ? buildWhereClause(filter, { ignoreGen: true, ignoreSegment: true })
      : `${modeWhere} AND year = 2026`;

    const sql = `
      SELECT
        generation, market_segment,
        COUNT(*) FILTER (WHERE year = 2024) AS b_count,
        MEDIAN(price_per_gb) FILTER (WHERE year = 2024) AS b_price_per_gb,
        MEDIAN(speed_premium_ratio) FILTER (WHERE year = 2024) AS b_speed_premium_ratio,
        MEDIAN(fab_utilization_rate) FILTER (WHERE year = 2024) AS b_fab_utilization_rate,
        MEDIAN(global_inventory_weeks) FILTER (WHERE year = 2024) AS b_global_inventory_weeks,
        MEDIAN(bandwidth_per_dollar) FILTER (WHERE year = 2024) AS b_bandwidth_per_dollar,
        COUNT(*) FILTER (WHERE ${activeWhere}) AS a_count,
        MEDIAN(price_per_gb) FILTER (WHERE ${activeWhere}) AS a_price_per_gb,
        MEDIAN(speed_premium_ratio) FILTER (WHERE ${activeWhere}) AS a_speed_premium_ratio,
        MEDIAN(fab_utilization_rate) FILTER (WHERE ${activeWhere}) AS a_fab_utilization_rate,
        MEDIAN(global_inventory_weeks) FILTER (WHERE ${activeWhere}) AS a_global_inventory_weeks,
        MEDIAN(bandwidth_per_dollar) FILTER (WHERE ${activeWhere}) AS a_bandwidth_per_dollar
      FROM ${DRAM_TABLE_NAME}
      WHERE ${modeWhere} AND (year = 2024 OR (${activeWhere}))
      GROUP BY generation, market_segment
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql, options);
    const byKey = new Map<string, Record<string, unknown>>();
    for (const row of result.data) {
      byKey.set(`${String(row.generation)}|${String(row.market_segment)}`, row);
    }

    const extractAxes = (
      row: Record<string, unknown> | undefined,
      prefix: 'b_' | 'a_',
    ): GlyphAxisMetrics | null => {
      if (!row) return null;
      const count = nullableNumber(row[`${prefix}count`]);
      if (count === null || count <= 0) return null;
      return {
        count,
        price_per_gb: requiredNumber(row[`${prefix}price_per_gb`]),
        speed_premium_ratio: requiredNumber(row[`${prefix}speed_premium_ratio`]),
        fab_utilization_rate: requiredNumber(row[`${prefix}fab_utilization_rate`]),
        global_inventory_weeks: requiredNumber(row[`${prefix}global_inventory_weeks`]),
        bandwidth_per_dollar: requiredNumber(row[`${prefix}bandwidth_per_dollar`]),
      };
    };

    const metrics: GlyphMetric[] = [];
    for (const segment of SEGMENTS) {
      for (const generation of GENERATIONS) {
        const row = byKey.get(`${generation}|${segment}`);
        const baseline2024 = extractAxes(row, 'b_');
        const active = extractAxes(row, 'a_');
        const priceMultiplier =
          baseline2024 && active && baseline2024.price_per_gb > 0
            ? active.price_per_gb / baseline2024.price_per_gb
            : null;
        metrics.push({
          generation,
          market_segment: segment,
          baseline2024,
          active,
          priceMultiplier,
        });
      }
    }

    return {
      data: metrics,
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getGenerationMedians(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<GenerationMedianMetric[]>> {
    const whereClause = buildWhereClause(filter);
    const sql = `
      SELECT
        generation,
        COUNT(*) AS count,
        MEDIAN(fab_utilization_rate) AS fab_utilization_rate,
        MEDIAN(global_inventory_weeks) AS global_inventory_weeks,
        MEDIAN(speed_mts) AS speed_mts,
        MEDIAN(true_latency_ns) AS true_latency_ns,
        MEDIAN(price_per_gb) AS price_per_gb,
        MEDIAN(bandwidth_per_dollar) AS bandwidth_per_dollar
      FROM ${DRAM_TABLE_NAME}
      WHERE ${whereClause}
      GROUP BY generation
      ORDER BY generation
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql, options);
    const rows: GenerationMedianMetric[] = result.data.map((row) => ({
      generation: String(row.generation) as Generation,
      count: requiredNumber(row.count),
      fab_utilization_rate: requiredNumber(row.fab_utilization_rate),
      global_inventory_weeks: requiredNumber(row.global_inventory_weeks),
      speed_mts: requiredNumber(row.speed_mts),
      true_latency_ns: requiredNumber(row.true_latency_ns),
      price_per_gb: requiredNumber(row.price_per_gb),
      bandwidth_per_dollar: requiredNumber(row.bandwidth_per_dollar),
    }));

    return {
      data: rows,
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getScatterTrajectories(
    filter: FilterState,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<ScatterTrajectoryMetric[]>> {
    // Exact v1 scatter.js semantics: ignoreSemester so 2024->2026 trajectories stay visible when a cell is clicked.
    const whereClause = buildWhereClause(filter, { ignoreSemester: true });
    const sql = `
      SELECT
        generation,
        COUNT(*) FILTER (WHERE year = 2024) AS count_2024,
        COUNT(*) FILTER (WHERE year = 2026) AS count_2026,
        MEDIAN(global_inventory_weeks) FILTER (WHERE year = 2024) AS inv_2024,
        MEDIAN(price_per_gb) FILTER (WHERE year = 2024) AS price_2024,
        MEDIAN(global_inventory_weeks) FILTER (WHERE year = 2026) AS inv_2026,
        MEDIAN(price_per_gb) FILTER (WHERE year = 2026) AS price_2026
      FROM ${DRAM_TABLE_NAME}
      WHERE ${whereClause}
      GROUP BY generation
      ORDER BY generation
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql, options);
    const trajectories: ScatterTrajectoryMetric[] = [];
    for (const row of result.data) {
      const count2024 = requiredNumber(row.count_2024);
      const count2026 = requiredNumber(row.count_2026);
      if (count2024 <= 0 || count2026 <= 0) continue;
      trajectories.push({
        generation: String(row.generation) as Generation,
        count2024,
        count2026,
        inv2024: requiredNumber(row.inv_2024),
        price2024: requiredNumber(row.price_2024),
        inv2026: requiredNumber(row.inv_2026),
        price2026: requiredNumber(row.price_2026),
      });
    }

    return {
      data: trajectories,
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getFilteredKits(
    filter: FilterState,
    options: FetchKitsOptions = {},
  ): Promise<TimedQueryResult<RamKit[]>> {
    const whereClause = buildWhereClause(filter);
    const orderBy = options.orderBy ?? 'timestamp';
    if (!ALLOWED_SORT_COLUMNS.has(orderBy)) {
      throw new Error(`Invalid orderBy column: "${String(orderBy)}"`);
    }
    const orderDir = options.orderDir === 'DESC' ? 'DESC' : 'ASC';

    const limitClause =
      options.limit !== undefined
        ? `LIMIT ${Math.max(0, Math.floor(options.limit))}`
        : '';
    const offsetClause =
      options.offset !== undefined
        ? `OFFSET ${Math.max(0, Math.floor(options.offset))}`
        : '';

    const sql = `
      SELECT
        kit_id,
        brand,
        model_name,
        timestamp,
        year,
        semester,
        region,
        generation,
        market_segment,
        recommended_usage,
        die_manufacturer,
        capacity_gb,
        speed_mts,
        true_latency_ns,
        price_per_gb,
        price_usd,
        bandwidth_per_dollar,
        speed_premium_ratio,
        global_inventory_weeks,
        fab_utilization_rate,
        gpu_hbm_trend_gb,
        price_status,
        is_stratified_sample
      FROM ${DRAM_TABLE_NAME}
      WHERE ${whereClause}
      ORDER BY ${orderBy} ${orderDir}, kit_id ASC
      ${limitClause}
      ${offsetClause}
    `.trim();

    const result = await this.executor.query<Record<string, unknown>>(sql);
    return {
      data: result.data as unknown as RamKit[],
      latencyMs: result.latencyMs,
      sql,
    };
  }

  async getKitById(kitId: string): Promise<TimedQueryResult<RamKit | null>> {
    const sanitized = sanitizeKitId(kitId);
    const sql = `
      SELECT * FROM ${DRAM_TABLE_NAME}
      WHERE kit_id = ${sanitized}
      LIMIT 1
    `.trim();
    const result = await this.executor.query<Record<string, unknown>>(sql);
    return {
      data: (result.data[0] as unknown as RamKit | undefined) ?? null,
      latencyMs: result.latencyMs,
      sql,
    };
  }
}

export const ramRepository = new DuckDbRamRepository();
