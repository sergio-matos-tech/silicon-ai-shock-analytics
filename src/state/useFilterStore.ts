import { create } from 'zustand';

import type {
  DatasetMode,
  FilterState,
  Generation,
  HeatmapCellSelection,
  MarketSegment,
  NumericRange,
  PcpAxisKey,
  PcpRanges,
  ScatterBox,
} from '../domain/types';

export interface FilterStoreState extends FilterState {
  readonly hoverId: string | null;
  readonly pinnedId: string | null;
  readonly isInteracting: boolean;

  setDatasetMode: (mode: DatasetMode) => void;
  setPcp: (axis: PcpAxisKey, range: NumericRange | null, interacting?: boolean) => void;
  clearPcp: () => void;
  setBox: (box: ScatterBox | null, interacting?: boolean) => void;
  setInteracting: (interacting: boolean) => void;
  toggleCell: (cell: HeatmapCellSelection) => void;
  toggleGen: (gen: Generation) => void;
  toggleSegment: (segment: MarketSegment) => void;
  toggleGroup: (gen: Generation, segment: MarketSegment) => void;
  setHover: (id: string | null) => void;
  togglePin: (id: string) => void;
  resetFilters: () => void;
}

export const INITIAL_FILTER_SLICE: Omit<FilterStoreState,
  | 'setDatasetMode'
  | 'setPcp'
  | 'clearPcp'
  | 'setBox'
  | 'setInteracting'
  | 'toggleCell'
  | 'toggleGen'
  | 'toggleSegment'
  | 'toggleGroup'
  | 'setHover'
  | 'togglePin'
  | 'resetFilters'
> = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
  hoverId: null,
  pinnedId: null,
  isInteracting: false,
};

function isSameCell(
  a: HeatmapCellSelection | null,
  b: HeatmapCellSelection,
): boolean {
  return (
    a !== null &&
    a.generation === b.generation &&
    a.market_segment === b.market_segment &&
    a.semester === b.semester
  );
}

export const useFilterStore = create<FilterStoreState>((set) => ({
  ...INITIAL_FILTER_SLICE,

  setDatasetMode: (datasetMode) =>
    set({
      datasetMode,
      hoverId: null,
      pinnedId: null,
      isInteracting: false,
    }),

  setPcp: (axis, range, interacting = false) =>
    set((state) => {
      const nextPcp: PcpRanges = { ...state.pcp };
      if (range === null) {
        delete nextPcp[axis];
      } else {
        nextPcp[axis] = [Math.min(range[0], range[1]), Math.max(range[0], range[1])];
      }
      return { pcp: nextPcp, isInteracting: interacting };
    }),

  clearPcp: () => set({ pcp: {}, isInteracting: false }),

  setBox: (box, interacting = false) => set({ box, isInteracting: interacting }),

  setInteracting: (isInteracting) => set({ isInteracting }),

  toggleCell: (cell) =>
    set((state) => {
      const same = isSameCell(state.cell, cell);
      return {
        gen: null,
        segment: null,
        cell: same ? null : cell,
        isInteracting: false,
      };
    }),

  toggleGen: (gen) =>
    set((state) => {
      const same =
        state.gen === gen ||
        (state.gen === null && state.cell?.generation === gen);
      return {
        cell: null,
        gen: same ? null : gen,
        isInteracting: false,
      };
    }),

  toggleSegment: (segment) =>
    set((state) => {
      const same =
        state.segment === segment ||
        (state.segment === null && state.cell?.market_segment === segment);
      return {
        cell: null,
        segment: same ? null : segment,
        isInteracting: false,
      };
    }),

  toggleGroup: (gen, segment) =>
    set((state) => {
      const same =
        (state.gen === gen && state.segment === segment) ||
        (state.gen === null &&
          state.cell?.generation === gen &&
          state.cell?.market_segment === segment);
      return {
        cell: null,
        gen: same ? null : gen,
        segment: same ? null : segment,
        isInteracting: false,
      };
    }),

  setHover: (hoverId) =>
    set((state) => (state.hoverId === hoverId ? state : { hoverId })),

  togglePin: (id) =>
    set((state) => ({
      pinnedId: state.pinnedId === id ? null : id,
    })),

  resetFilters: () =>
    set({
      pcp: {},
      box: null,
      cell: null,
      gen: null,
      segment: null,
      pinnedId: null,
      isInteracting: false,
    }),
}));

export function selectFilterState(state: FilterStoreState): FilterState {
  return {
    datasetMode: state.datasetMode,
    pcp: state.pcp,
    box: state.box,
    cell: state.cell,
    gen: state.gen,
    segment: state.segment,
  };
}

export function selectHasActiveFilters(state: FilterStoreState): boolean {
  return (
    Object.keys(state.pcp).length > 0 ||
    state.box !== null ||
    state.cell !== null ||
    state.gen !== null ||
    state.segment !== null
  );
}

export function selectInspectedId(state: FilterStoreState): string | null {
  return state.pinnedId ?? state.hoverId;
}

export function selectActiveGeneration(state: FilterStoreState): Generation | null {
  return state.gen ?? state.cell?.generation ?? null;
}

export function selectActiveSegment(state: FilterStoreState): MarketSegment | null {
  return state.segment ?? state.cell?.market_segment ?? null;
}
