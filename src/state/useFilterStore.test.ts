import { beforeEach, describe, expect, it } from 'vitest';

import {
  INITIAL_FILTER_SLICE,
  selectActiveGeneration,
  selectActiveSegment,
  selectFilterState,
  selectHasActiveFilters,
  selectInspectedId,
  useFilterStore,
} from './useFilterStore';

describe('useFilterStore', () => {
  beforeEach(() => {
    useFilterStore.setState(INITIAL_FILTER_SLICE);
  });

  it('starts in full dataset mode with no active filters', () => {
    const state = useFilterStore.getState();
    expect(state.datasetMode).toBe('full');
    expect(selectHasActiveFilters(state)).toBe(false);
    expect(selectInspectedId(state)).toBeNull();
    expect(selectFilterState(state)).toEqual({
      datasetMode: 'full',
      pcp: {},
      box: null,
      cell: null,
      gen: null,
      segment: null,
    });
  });

  it('enforces v1 mutual exclusion between cell and gen/segment', () => {
    const store = useFilterStore.getState();

    // Select gen + segment, then click a heatmap cell -> clears gen & segment.
    store.toggleGroup('DDR4', 'Consumer');
    expect(useFilterStore.getState().gen).toBe('DDR4');
    expect(useFilterStore.getState().segment).toBe('Consumer');

    const cell = {
      generation: 'DDR5' as const,
      market_segment: 'Enterprise/AI' as const,
      semester: '2026-S1' as const,
    };
    useFilterStore.getState().toggleCell(cell);
    expect(useFilterStore.getState().cell).toEqual(cell);
    expect(useFilterStore.getState().gen).toBeNull();
    expect(useFilterStore.getState().segment).toBeNull();
    expect(selectActiveGeneration(useFilterStore.getState())).toBe('DDR5');
    expect(selectActiveSegment(useFilterStore.getState())).toBe('Enterprise/AI');

    // Clicking the same generation as the active cell clears the cell and does not re-select gen.
    useFilterStore.getState().toggleGen('DDR5');
    expect(useFilterStore.getState().cell).toBeNull();
    expect(useFilterStore.getState().gen).toBeNull();

    // Selecting cell again, then clicking a DIFFERENT generation clears cell and sets that gen.
    useFilterStore.getState().toggleCell(cell);
    useFilterStore.getState().toggleGen('DDR6 (Preview)');
    expect(useFilterStore.getState().cell).toBeNull();
    expect(useFilterStore.getState().gen).toBe('DDR6 (Preview)');
  });

  it('toggles heatmap cell off when clicked twice', () => {
    const cell = {
      generation: 'DDR4' as const,
      market_segment: 'Consumer' as const,
      semester: '2024-S2' as const,
    };
    useFilterStore.getState().toggleCell(cell);
    expect(useFilterStore.getState().cell).toEqual(cell);

    useFilterStore.getState().toggleCell(cell);
    expect(useFilterStore.getState().cell).toBeNull();
  });

  it('toggles group off when matching active cell generation & segment', () => {
    const cell = {
      generation: 'DDR5' as const,
      market_segment: 'Consumer' as const,
      semester: '2025-S1' as const,
    };
    useFilterStore.getState().toggleCell(cell);
    useFilterStore.getState().toggleGroup('DDR5', 'Consumer');
    expect(useFilterStore.getState().cell).toBeNull();
    expect(useFilterStore.getState().gen).toBeNull();
    expect(useFilterStore.getState().segment).toBeNull();
  });

  it('manages PCP axis ranges and normalizes inverted bounds', () => {
    useFilterStore.getState().setPcp('global_inventory_weeks', [8, 2]);
    expect(useFilterStore.getState().pcp.global_inventory_weeks).toEqual([2, 8]);
    expect(selectHasActiveFilters(useFilterStore.getState())).toBe(true);

    useFilterStore.getState().setPcp('price_per_gb', [15, 90]);
    expect(Object.keys(useFilterStore.getState().pcp)).toHaveLength(2);

    useFilterStore.getState().setPcp('global_inventory_weeks', null);
    expect(useFilterStore.getState().pcp.global_inventory_weeks).toBeUndefined();
    expect(useFilterStore.getState().pcp.price_per_gb).toEqual([15, 90]);

    useFilterStore.getState().clearPcp();
    expect(useFilterStore.getState().pcp).toEqual({});
  });

  it('prioritizes pinnedId over hoverId for inspector selection', () => {
    useFilterStore.getState().setHover('MPN-000001');
    expect(selectInspectedId(useFilterStore.getState())).toBe('MPN-000001');

    useFilterStore.getState().togglePin('MPN-000042');
    expect(selectInspectedId(useFilterStore.getState())).toBe('MPN-000042');

    useFilterStore.getState().setHover('MPN-000099');
    expect(selectInspectedId(useFilterStore.getState())).toBe('MPN-000042');

    // Unpinning falls back to current hoverId.
    useFilterStore.getState().togglePin('MPN-000042');
    expect(selectInspectedId(useFilterStore.getState())).toBe('MPN-000099');
  });

  it('preserves datasetMode on resetFilters and clears hover/pin on datasetMode change', () => {
    useFilterStore.getState().setDatasetMode('stratified');
    useFilterStore.getState().toggleGen('DDR5');
    useFilterStore.getState().setPcp('global_inventory_weeks', [0, 8]);
    useFilterStore.getState().togglePin('MPN-004514');

    useFilterStore.getState().resetFilters();
    const afterReset = useFilterStore.getState();
    expect(afterReset.datasetMode).toBe('stratified');
    expect(afterReset.gen).toBeNull();
    expect(afterReset.pcp).toEqual({});
    expect(afterReset.pinnedId).toBeNull();
    expect(selectHasActiveFilters(afterReset)).toBe(false);

    useFilterStore.getState().togglePin('MPN-004514');
    useFilterStore.getState().setHover('MPN-000001');
    useFilterStore.getState().setDatasetMode('full');
    expect(useFilterStore.getState().pinnedId).toBeNull();
    expect(useFilterStore.getState().hoverId).toBeNull();
  });
});
