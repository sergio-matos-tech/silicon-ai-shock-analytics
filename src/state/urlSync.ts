import { recordCache } from '../data/recordCache';
import { GENERATIONS, PCP_AXES, SEGMENTS, SEMESTERS } from '../domain/constants';
import { createDefaultFilterState, hasFilterStateChanged } from '../domain/filterUtils';
import type {
  FilterState,
  Generation,
  HeatmapCellSelection,
  MarketSegment,
  NumericRange,
  PcpAxisKey,
  PcpRanges,
  Semester,
} from '../domain/types';
import type { Inputs } from '../simulation/shockModel';
import { selectFilterState, useFilterStore } from './useFilterStore';
import { useSimulationStore } from './useSimulationStore';

export interface ShareState {
  filter: FilterState;
  pin: string | null;
  sim: Inputs | null;
}

const NUM = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function parseRange(value: string, bounds: NumericRange): NumericRange | null {
  const parts = value.split('..');
  if (parts.length !== 2 || !parts.every((v) => NUM.test(v))) return null;
  const [a, b] = parts.map(Number) as [number, number];
  return Number.isFinite(a) && Number.isFinite(b) && a <= b && a >= bounds[0] && b <= bounds[1]
    ? [a, b]
    : null;
}

type Bounds = Partial<Record<PcpAxisKey, NumericRange>>;

export function parseShareState(
  search: string,
  bounds: Bounds,
  simBounds?: readonly NumericRange[],
): ShareState {
  const p = new URLSearchParams(search);
  const filter = createDefaultFilterState();
  const pcp: PcpRanges = {};
  const mode = p.get('mode') === 'stratified' ? 'stratified' : 'full';

  const rawCell = p.get('cell')?.split('|');
  let cell: HeatmapCellSelection | null = null;
  if (
    rawCell?.length === 3 &&
    GENERATIONS.includes(rawCell[0] as Generation) &&
    SEGMENTS.includes(rawCell[1] as MarketSegment) &&
    SEMESTERS.includes(rawCell[2] as Semester)
  ) {
    cell = {
      generation: rawCell[0] as Generation,
      market_segment: rawCell[1] as MarketSegment,
      semester: rawCell[2] as Semester,
    };
  }

  const gen = !cell && GENERATIONS.includes(p.get('gen') as Generation)
    ? (p.get('gen') as Generation)
    : null;
  const segment = !cell && SEGMENTS.includes(p.get('seg') as MarketSegment)
    ? (p.get('seg') as MarketSegment)
    : null;

  for (const entry of (p.get('pcp') ?? '').split(',')) {
    const [key, range, extra] = entry.split(':');
    const axisKey = key as PcpAxisKey;
    const axisBounds = bounds[axisKey];
    if (!extra && PCP_AXES.includes(axisKey) && axisBounds && range) {
      const parsed = parseRange(range, axisBounds);
      if (parsed) pcp[axisKey] = parsed;
    }
  }

  const scatter = p.get('scatter')?.split(',');
  const x =
    scatter?.length === 2 && bounds.global_inventory_weeks
      ? parseRange(scatter[0]!, bounds.global_inventory_weeks)
      : null;
  const y =
    scatter?.length === 2 && bounds.price_per_gb
      ? parseRange(scatter[1]!, bounds.price_per_gb)
      : null;
  const pin = /^MPN-\d{6}$/.test(p.get('pin') ?? '') ? p.get('pin') : null;

  const rawSim = p.get('sim')?.split(',');
  let sim: Inputs | null = null;
  if (
    rawSim?.length === 4 &&
    rawSim[0] === '1' &&
    simBounds?.length === 3 &&
    rawSim.slice(1).every((v) => NUM.test(v))
  ) {
    const values = rawSim.slice(1).map(Number);
    // New links express utilization as a percentage; accept older fractional links too.
    if (values[0]! > 1) values[0] = values[0]! / 100;
    if (
      values.every(
        (v, i) =>
          Number.isFinite(v) &&
          v >= simBounds[i]![0] - 0.000051 &&
          v <= simBounds[i]![1] + 0.000051,
      )
    ) {
      sim = values.map((v, i) =>
        Math.max(simBounds[i]![0], Math.min(simBounds[i]![1], v)),
      ) as Inputs;
    }
  }

  return {
    filter: { ...filter, datasetMode: mode, pcp, box: x && y ? { x, y } : null, cell, gen, segment },
    pin,
    sim,
  };
}

export function serializeShareState(state: ShareState): string {
  const p = new URLSearchParams();
  const f = state.filter;
  const fmt = (n: number) => String(Number(n.toFixed(2)));
  if (f.datasetMode !== 'full') p.set('mode', f.datasetMode);
  if (f.cell) {
    p.set('cell', [f.cell.generation, f.cell.market_segment, f.cell.semester].join('|'));
  } else {
    if (f.gen) p.set('gen', f.gen);
    if (f.segment) p.set('seg', f.segment);
  }
  const entries = PCP_AXES.flatMap((axis) => {
    const range = f.pcp[axis];
    return range ? [`${axis}:${fmt(range[0])}..${fmt(range[1])}`] : [];
  });
  if (entries.length) p.set('pcp', entries.join(','));
  if (f.box) {
    p.set('scatter', `${fmt(f.box.x[0])}..${fmt(f.box.x[1])},${fmt(f.box.y[0])}..${fmt(f.box.y[1])}`);
  }
  if (state.pin) p.set('pin', state.pin);
  if (state.sim) {
    p.set('sim', ['1', fmt(state.sim[0] * 100), fmt(state.sim[1]), fmt(state.sim[2])].join(','));
  }
  const result = p.toString();
  return result ? `?${result}` : '';
}

export function currentShareUrl(): string {
  const filter = useFilterStore.getState();
  const simulation = useSimulationStore.getState();
  const query = serializeShareState({
    filter: selectFilterState(filter),
    pin: filter.pinnedId,
    sim: simulation.enabled ? simulation.inputs : null,
  });
  return `${location.origin}${location.pathname}${query}${location.hash}`;
}

export async function hydrateShareState(search: string): Promise<void> {
  const extents = recordCache.getGlobalExtents();
  const bounds = Object.fromEntries(
    PCP_AXES.map((axis) => [axis, [Math.min(0, extents[axis].min), extents[axis].max * 1.25]]),
  ) as Bounds;
  const simStore = useSimulationStore.getState();
  if (new URLSearchParams(search).has('sim')) await simStore.load();
  const model = useSimulationStore.getState().model;
  const simBounds = model?.features.map((key) => model.bounds[key]);
  const restored = parseShareState(search, bounds, simBounds);
  useFilterStore.setState({
    ...restored.filter,
    pinnedId: recordCache.getById(restored.pin)?.kit_id ?? null,
    hoverId: null,
    isInteracting: false,
  });
  if (restored.sim && model) useSimulationStore.getState().setInputs(restored.sim);
}

export function startUrlSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => history.replaceState(history.state, '', currentShareUrl()), 250);
  };
  const stopFilters = useFilterStore.subscribe((s, p) => {
    if (hasFilterStateChanged(s, p) || s.pinnedId !== p.pinnedId) schedule();
  });
  const stopSimulation = useSimulationStore.subscribe((s, p) => {
    if (s.enabled !== p.enabled || s.inputs !== p.inputs) schedule();
  });
  return () => {
    clearTimeout(timer);
    stopFilters();
    stopSimulation();
  };
}
