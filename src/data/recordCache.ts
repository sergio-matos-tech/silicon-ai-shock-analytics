import { PCP_AXES } from '../domain/constants';
import type {
  DatasetMode,
  FilterContextOptions,
  FilterState,
  NumericBounds,
  PcpAxisKey,
  RamKit,
} from '../domain/types';

export type GlobalNumericExtents = Readonly<
  Record<PcpAxisKey | 'speed_premium_ratio' | 'capacity_gb', NumericBounds>
>;

export interface MaskEvaluationResult {
  readonly records: readonly RamKit[];
  readonly mask: Uint8Array;
  readonly activeCount: number;
  readonly totalCount: number;
}

/**
 * Pure record-level predicate mirroring `src/data/sqlBuilder.ts` semantics
 * (inclusive BETWEEN bounds, allowlisted filter composition, ignore* flags).
 */
export function matchesRecord(
  kit: RamKit,
  filter: FilterState,
  options: FilterContextOptions = {},
): boolean {
  const {
    ignoreCell = false,
    ignoreSemester = false,
    ignoreGen = false,
    ignoreSegment = false,
  } = options;

  if (filter.datasetMode === 'stratified' && !kit.is_stratified_sample) {
    return false;
  }

  for (const axis of PCP_AXES) {
    const range = filter.pcp[axis];
    if (!range) continue;
    const lo = Math.min(range[0], range[1]);
    const hi = Math.max(range[0], range[1]);
    const val = kit[axis];
    if (val < lo || val > hi) return false;
  }

  if (filter.box !== null) {
    const xLo = Math.min(filter.box.x[0], filter.box.x[1]);
    const xHi = Math.max(filter.box.x[0], filter.box.x[1]);
    if (kit.global_inventory_weeks < xLo || kit.global_inventory_weeks > xHi) {
      return false;
    }
    const yLo = Math.min(filter.box.y[0], filter.box.y[1]);
    const yHi = Math.max(filter.box.y[0], filter.box.y[1]);
    if (kit.price_per_gb < yLo || kit.price_per_gb > yHi) {
      return false;
    }
  }

  if (filter.cell !== null && !ignoreCell) {
    if (!ignoreGen && kit.generation !== filter.cell.generation) return false;
    if (!ignoreSegment && kit.market_segment !== filter.cell.market_segment) return false;
    if (!ignoreSemester && kit.semester !== filter.cell.semester) return false;
  }

  if (filter.gen !== null && !ignoreGen && kit.generation !== filter.gen) {
    return false;
  }

  if (filter.segment !== null && !ignoreSegment && kit.market_segment !== filter.segment) {
    return false;
  }

  return true;
}

function computeExtents(records: readonly RamKit[]): GlobalNumericExtents {
  const keys = [
    ...PCP_AXES,
    'speed_premium_ratio',
    'capacity_gb',
  ] as const;

  const result = {} as Record<(typeof keys)[number], NumericBounds>;
  for (const key of keys) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < records.length; i += 1) {
      const val = records[i]![key];
      if (val < min) min = val;
      if (val > max) max = val;
    }
    result[key] =
      records.length > 0 ? { min, max } : { min: 0, max: 1 };
  }
  return result;
}

/**
 * In-memory typed record cache for the 60 FPS Canvas hot path.
 * Populated once after DuckDB-WASM loads `dram_market.parquet`.
 */
export class RecordCache {
  private fullRecords: readonly RamKit[] = [];
  private stratifiedRecords: readonly RamKit[] = [];
  private byIdMap: Map<string, RamKit> = new Map();
  private extents: GlobalNumericExtents | null = null;
  private fullMaskBuffer = new Uint8Array(0);
  private stratifiedMaskBuffer = new Uint8Array(0);

  load(records: readonly RamKit[]): void {
    this.fullRecords = records;
    const strat: RamKit[] = [];
    const map = new Map<string, RamKit>();

    for (let i = 0; i < records.length; i += 1) {
      const kit = records[i]!;
      map.set(kit.kit_id, kit);
      if (kit.is_stratified_sample) {
        strat.push(kit);
      }
    }

    this.stratifiedRecords = strat;
    this.byIdMap = map;
    this.extents = computeExtents(records);
    this.fullMaskBuffer = new Uint8Array(records.length);
    this.stratifiedMaskBuffer = new Uint8Array(strat.length);
  }

  isLoaded(): boolean {
    return this.fullRecords.length > 0;
  }

  getRecords(mode: DatasetMode): readonly RamKit[] {
    return mode === 'stratified' ? this.stratifiedRecords : this.fullRecords;
  }

  getById(kitId: string | null): RamKit | undefined {
    if (!kitId) return undefined;
    return this.byIdMap.get(kitId);
  }

  getGlobalExtents(): GlobalNumericExtents {
    if (!this.extents) {
      return computeExtents([]);
    }
    return this.extents;
  }

  /**
   * Evaluates active filter predicates synchronously into a compact Uint8Array mask.
   * Reuses pre-allocated typed buffers to avoid GC pressure during 60 FPS brush drags.
   */
  evaluateMask(
    filter: FilterState,
    options: FilterContextOptions = {},
  ): MaskEvaluationResult {
    const records = this.getRecords(filter.datasetMode);
    const mask =
      filter.datasetMode === 'stratified'
        ? this.stratifiedMaskBuffer
        : this.fullMaskBuffer;

    // Compile bounds and categorical context once per evaluation rather than
    // reconstructing them for every row on each animation frame.
    const ranges = PCP_AXES.flatMap((axis) => {
      const range = filter.pcp[axis];
      return range ? [{ axis, lo: Math.min(...range), hi: Math.max(...range) }] : [];
    });
    const box = filter.box;
    const xLo = box ? Math.min(...box.x) : 0;
    const xHi = box ? Math.max(...box.x) : 0;
    const yLo = box ? Math.min(...box.y) : 0;
    const yHi = box ? Math.max(...box.y) : 0;
    const cell = options.ignoreCell ? null : filter.cell;
    const gen = options.ignoreGen ? null : filter.gen;
    const segment = options.ignoreSegment ? null : filter.segment;
    let activeCount = 0;
    for (let i = 0; i < records.length; i += 1) {
      const kit = records[i]!;
      let ok = true;
      for (let j = 0; j < ranges.length; j += 1) {
        const { axis, lo, hi } = ranges[j]!;
        if (kit[axis] < lo || kit[axis] > hi) { ok = false; break; }
      }
      if (ok && box && (kit.global_inventory_weeks < xLo || kit.global_inventory_weeks > xHi || kit.price_per_gb < yLo || kit.price_per_gb > yHi)) ok = false;
      if (ok && cell && ((!options.ignoreGen && kit.generation !== cell.generation) || (!options.ignoreSegment && kit.market_segment !== cell.market_segment) || (!options.ignoreSemester && kit.semester !== cell.semester))) ok = false;
      if (ok && gen && kit.generation !== gen) ok = false;
      if (ok && segment && kit.market_segment !== segment) ok = false;
      mask[i] = ok ? 1 : 0;
      if (ok) activeCount += 1;
    }

    return {
      records,
      mask,
      activeCount,
      totalCount: records.length,
    };
  }
}

export const recordCache = new RecordCache();
