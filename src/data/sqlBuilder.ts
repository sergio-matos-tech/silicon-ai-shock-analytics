import {
  DATASET_MODES,
  GENERATIONS,
  PCP_AXES,
  SEGMENTS,
  SEMESTERS,
} from '../domain/constants';
import type {
  DatasetMode,
  FilterContextOptions,
  FilterState,
  Generation,
  MarketSegment,
  NumericRange,
  PcpAxisKey,
  Semester,
} from '../domain/types';

const ALLOWED_GENERATIONS = new Set<string>(GENERATIONS);
const ALLOWED_SEGMENTS = new Set<string>(SEGMENTS);
const ALLOWED_SEMESTERS = new Set<string>(SEMESTERS);
const ALLOWED_PCP_AXES = new Set<string>(PCP_AXES);
const ALLOWED_DATASET_MODES = new Set<string>(DATASET_MODES);

const KIT_ID_PATTERN = /^MPN-\d{6}$/;

function assertAllowed<T extends string>(
  value: string,
  allowlist: ReadonlySet<string>,
  label: string,
): T {
  if (!allowlist.has(value)) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
  return value as T;
}

function sqlStringLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function formatFiniteNumber(value: number, label: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid non-finite numeric bound for ${label}: ${String(value)}`);
  }
  return Object.is(value, -0) ? '0' : String(value);
}

function formatBetween(column: string, range: NumericRange, label: string): string {
  const [rawLo, rawHi] = range;
  const loNum = Number(formatFiniteNumber(rawLo, `${label}.min`));
  const hiNum = Number(formatFiniteNumber(rawHi, `${label}.max`));
  const lo = Math.min(loNum, hiNum);
  const hi = Math.max(loNum, hiNum);
  return `${column} BETWEEN ${formatFiniteNumber(lo, label)} AND ${formatFiniteNumber(hi, label)}`;
}

export function sanitizeKitId(kitId: string): string {
  if (!KIT_ID_PATTERN.test(kitId)) {
    throw new Error(`Invalid kit_id format: "${kitId}"`);
  }
  return sqlStringLiteral(kitId);
}

export function buildDatasetModePredicate(datasetMode: DatasetMode): string | null {
  const mode = assertAllowed<DatasetMode>(datasetMode, ALLOWED_DATASET_MODES, 'datasetMode');
  return mode === 'stratified' ? 'is_stratified_sample = TRUE' : null;
}

export function hasRangeOrCellFilter(filter: FilterState): boolean {
  return (
    filter.cell !== null ||
    filter.box !== null ||
    Object.keys(filter.pcp).length > 0
  );
}

/**
 * Builds deterministic, sanitized SQL WHERE predicates implementing the exact
 * v1 5-filter AND composition (pcp, box, cell, gen, segment) plus datasetMode.
 */
export function buildWherePredicates(
  filter: FilterState,
  options: FilterContextOptions = {},
): string[] {
  const {
    ignoreCell = false,
    ignoreSemester = false,
    ignoreGen = false,
    ignoreSegment = false,
  } = options;

  const predicates: string[] = [];

  const modePredicate = buildDatasetModePredicate(filter.datasetMode);
  if (modePredicate) {
    predicates.push(modePredicate);
  }

  // 1. 1D Parallel Coordinates ranges (sorted deterministically by axis order).
  const pcpKeys = Object.keys(filter.pcp).sort();
  for (const rawKey of pcpKeys) {
    const axis = assertAllowed<PcpAxisKey>(rawKey, ALLOWED_PCP_AXES, 'PCP axis');
    const range = filter.pcp[axis];
    if (!range) continue;
    predicates.push(formatBetween(axis, range, `pcp.${axis}`));
  }

  // 2. 2D Scatter brush box (inventory weeks x price per GB).
  if (filter.box !== null) {
    predicates.push(
      formatBetween('global_inventory_weeks', filter.box.x, 'box.x'),
    );
    predicates.push(
      formatBetween('price_per_gb', filter.box.y, 'box.y'),
    );
  }

  // 3. Heatmap cell selection (generation + market_segment + semester).
  if (filter.cell !== null && !ignoreCell) {
    const cellGen = assertAllowed<Generation>(
      filter.cell.generation,
      ALLOWED_GENERATIONS,
      'cell.generation',
    );
    const cellSeg = assertAllowed<MarketSegment>(
      filter.cell.market_segment,
      ALLOWED_SEGMENTS,
      'cell.market_segment',
    );
    const cellSem = assertAllowed<Semester>(
      filter.cell.semester,
      ALLOWED_SEMESTERS,
      'cell.semester',
    );

    if (!ignoreGen) {
      predicates.push(`generation = ${sqlStringLiteral(cellGen)}`);
    }
    if (!ignoreSegment) {
      predicates.push(`market_segment = ${sqlStringLiteral(cellSeg)}`);
    }
    if (!ignoreSemester) {
      predicates.push(`semester = ${sqlStringLiteral(cellSem)}`);
    }
  }

  // 4. Generation filter.
  if (filter.gen !== null && !ignoreGen) {
    const gen = assertAllowed<Generation>(filter.gen, ALLOWED_GENERATIONS, 'generation');
    predicates.push(`generation = ${sqlStringLiteral(gen)}`);
  }

  // 5. Market segment filter.
  if (filter.segment !== null && !ignoreSegment) {
    const segment = assertAllowed<MarketSegment>(
      filter.segment,
      ALLOWED_SEGMENTS,
      'market_segment',
    );
    predicates.push(`market_segment = ${sqlStringLiteral(segment)}`);
  }

  return predicates;
}

/**
 * Returns a complete SQL predicate expression safe to place after `WHERE`.
 * Returns `1 = 1` when no filters are active.
 */
export function buildWhereClause(
  filter: FilterState,
  options: FilterContextOptions = {},
): string {
  const predicates = buildWherePredicates(filter, options);
  return predicates.length > 0 ? predicates.join(' AND ') : '1 = 1';
}
