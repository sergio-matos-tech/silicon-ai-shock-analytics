import { recordCache } from '../data/recordCache';
import { createDefaultFilterState } from '../domain/filterUtils';
import type { FilterState, RamKit } from '../domain/types';
import { useFilterStore } from './useFilterStore';
import { useSimulationStore } from './useSimulationStore';

export type StoryId = 'overview' | 'shortage' | 'inflection' | 'crunch';

export const STORIES: readonly { id: StoryId; label: string; caption: string }[] = [
  { id: 'overview', label: 'Overview', caption: 'Explore the full synthetic DRAM dataset.' },
  {
    id: 'shortage',
    label: 'Critical Shortage (≤ 8 wks)',
    caption: 'Kits at or below eight weeks of inventory.',
  },
  {
    id: 'inflection',
    label: 'DDR5 Enterprise · 2026-S2',
    caption: 'Inspect a late-crisis DDR5 enterprise slice.',
  },
  {
    id: 'crunch',
    label: 'Extreme AI Crunch (Simulated)',
    caption: 'Explore modeled outcomes under supply pressure.',
  },
];

export function storyState(
  id: StoryId,
  records: readonly RamKit[],
): { filter: FilterState; pin: string | null; simulation: boolean } {
  const filter = createDefaultFilterState();
  if (id === 'shortage') {
    return {
      filter: { ...filter, pcp: { global_inventory_weeks: [0, 8] } },
      pin: null,
      simulation: false,
    };
  }
  if (id === 'inflection') {
    const cell = {
      generation: 'DDR5',
      market_segment: 'Enterprise/AI',
      semester: '2026-S2',
    } as const;
    const candidates = records.filter(
      (r) =>
        r.generation === cell.generation &&
        r.market_segment === cell.market_segment &&
        r.semester === cell.semester,
    );
    const pin =
      candidates.reduce<RamKit | null>(
        (best, r) =>
          !best ||
          r.capacity_gb > best.capacity_gb ||
          (r.capacity_gb === best.capacity_gb && r.kit_id < best.kit_id)
            ? r
            : best,
        null,
      )?.kit_id ?? null;
    return { filter: { ...filter, cell }, pin, simulation: false };
  }
  return { filter, pin: null, simulation: id === 'crunch' };
}

let latestStory = 0;

export async function applyStory(id: StoryId): Promise<boolean> {
  const version = ++latestStory;
  const state = storyState(id, recordCache.getRecords('full'));
  useFilterStore.setState({
    ...state.filter,
    pinnedId: state.pin,
    hoverId: null,
    isInteracting: false,
  });
  const sim = useSimulationStore.getState();
  if (!state.simulation) {
    sim.setEnabled(false);
    sim.close();
    return true;
  }
  await sim.load();
  if (version !== latestStory) return false;
  const ready = useSimulationStore.getState();
  if (ready.model) {
    ready.setInputs([0.95, 4, ready.model.baselines['2026'][2]]);
    ready.open();
  }
  return !!ready.model;
}
