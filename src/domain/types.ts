export type Generation = 'DDR4' | 'DDR5' | 'DDR6 (Preview)';

export type MarketSegment = 'Consumer' | 'Enterprise/AI';

export type PriceStatus = 'Normal' | 'Shortage-Inflated';

export type Semester =
  | '2024-S1'
  | '2024-S2'
  | '2025-S1'
  | '2025-S2'
  | '2026-S1'
  | '2026-S2';

export type DatasetMode = 'full' | 'stratified';

export type PcpAxisKey =
  | 'fab_utilization_rate'
  | 'global_inventory_weeks'
  | 'speed_mts'
  | 'true_latency_ns'
  | 'price_per_gb'
  | 'bandwidth_per_dollar';

export type NumericRange = readonly [number, number];

export type PcpRanges = Partial<Record<PcpAxisKey, NumericRange>>;

export interface ScatterBox {
  /** Global inventory weeks range [min, max]. */
  readonly x: NumericRange;
  /** Price per GB (USD) range [min, max]. */
  readonly y: NumericRange;
}

export interface HeatmapCellSelection {
  readonly generation: Generation;
  readonly market_segment: MarketSegment;
  readonly semester: Semester;
}

export interface RamKit {
  readonly kit_id: string;
  readonly brand: string;
  readonly model_name: string;
  readonly timestamp: string;
  readonly year: number;
  readonly semester: Semester;
  readonly region: string;
  readonly generation: Generation;
  readonly market_segment: MarketSegment;
  readonly recommended_usage: string;
  readonly die_manufacturer: string;
  readonly capacity_gb: number;
  readonly speed_mts: number;
  readonly true_latency_ns: number;
  readonly price_per_gb: number;
  readonly price_usd: number;
  readonly bandwidth_per_dollar: number;
  readonly speed_premium_ratio: number;
  readonly global_inventory_weeks: number;
  readonly fab_utilization_rate: number;
  readonly gpu_hbm_trend_gb: number;
  readonly price_status: PriceStatus;
  readonly is_stratified_sample: boolean;
}

export interface FilterState {
  readonly datasetMode: DatasetMode;
  readonly pcp: PcpRanges;
  readonly box: ScatterBox | null;
  readonly cell: HeatmapCellSelection | null;
  readonly gen: Generation | null;
  readonly segment: MarketSegment | null;
}

export interface FilterContextOptions {
  readonly ignoreCell?: boolean;
  readonly ignoreSemester?: boolean;
  readonly ignoreGen?: boolean;
  readonly ignoreSegment?: boolean;
}

export interface SummaryMetrics {
  readonly totalCount: number;
  readonly filteredCount: number;
  readonly medianPricePerGb: number | null;
  readonly medianInventoryWeeks: number | null;
  readonly medianFabUtilization: number | null;
  readonly medianBandwidthPerDollar: number | null;
  readonly medianPriceUsd: number | null;
  readonly medianGpuHbmTrendGb: number | null;
  readonly medianCapacityGb: number | null;
  readonly medianSpeedMts: number | null;
  readonly medianTrueLatencyNs: number | null;
  readonly medianSpeedPremiumRatio: number | null;
  readonly shortageInflatedCount: number;
  readonly shortageInflatedRatio: number;
  readonly priceMultiplier2024To2026: number | null;
  readonly countByGeneration: Readonly<Record<Generation, number>>;
  readonly countBySegment: Readonly<Record<MarketSegment, number>>;
}

export interface HeatmapCellMetric {
  readonly generation: Generation;
  readonly market_segment: MarketSegment;
  readonly semester: Semester;
  readonly count: number;
  readonly medianPricePerGb: number;
}

export interface GlyphAxisMetrics {
  readonly count: number;
  readonly price_per_gb: number;
  readonly speed_premium_ratio: number;
  readonly fab_utilization_rate: number;
  readonly global_inventory_weeks: number;
  readonly bandwidth_per_dollar: number;
}

export interface GlyphMetric {
  readonly generation: Generation;
  readonly market_segment: MarketSegment;
  readonly baseline2024: GlyphAxisMetrics | null;
  readonly active: GlyphAxisMetrics | null;
  readonly priceMultiplier: number | null;
}

export interface GenerationMedianMetric {
  readonly generation: Generation;
  readonly count: number;
  readonly fab_utilization_rate: number;
  readonly global_inventory_weeks: number;
  readonly speed_mts: number;
  readonly true_latency_ns: number;
  readonly price_per_gb: number;
  readonly bandwidth_per_dollar: number;
}

export interface ScatterTrajectoryMetric {
  readonly generation: Generation;
  readonly count2024: number;
  readonly count2026: number;
  readonly inv2024: number;
  readonly price2024: number;
  readonly inv2026: number;
  readonly price2026: number;
}

export interface NumericBounds {
  readonly min: number;
  readonly max: number;
}

export interface DatasetManifest {
  readonly schema_version: string;
  readonly build_timestamp: string;
  readonly source_file: string;
  readonly parquet_file: string;
  readonly parquet_size_bytes: number;
  readonly raw_row_count: number;
  readonly dropped: {
    readonly listing_error: number;
    readonly post_2026: number;
    readonly overlap: number;
    readonly total: number;
  };
  readonly clean_row_count: number;
  readonly stratified_sample_count: number;
  readonly generations: Readonly<Record<string, number>>;
  readonly market_segments: Readonly<Record<string, number>>;
  readonly strata_breakdown: {
    readonly full: Readonly<Record<string, number>>;
    readonly stratified: Readonly<Record<string, number>>;
  };
  readonly semesters: readonly Semester[];
  readonly date_bounds: {
    readonly min: string;
    readonly max: string;
  };
  readonly numeric_bounds: Readonly<Record<string, NumericBounds>>;
}

export interface TimedQueryResult<T> {
  readonly data: T;
  readonly latencyMs: number;
  readonly sql: string;
}
