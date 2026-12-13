import type { FilterState } from './types';

export const DEFAULT_FILTER_STATE: FilterState = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
};

export function createDefaultFilterState(): FilterState {
  return { ...DEFAULT_FILTER_STATE, pcp: {} };
}

export function hasFilterStateChanged(a: FilterState, b: FilterState): boolean {
  return (
    a.datasetMode !== b.datasetMode ||
    a.pcp !== b.pcp ||
    a.box !== b.box ||
    a.cell !== b.cell ||
    a.gen !== b.gen ||
    a.segment !== b.segment
  );
}

/**
 * Returns true if any range (PCP/Scatter) or heatmap cell filter is active
 * (used to determine whether Star Glyphs show the filtered selection or 2026 baseline).
 */
export function hasRangeOrCellFilter(filter: FilterState): boolean {
  return (
    Object.values(filter.pcp).some((r) => r !== undefined) ||
    filter.box !== null ||
    filter.cell !== null
  );
}
