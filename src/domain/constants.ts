import type {
  DatasetMode,
  Generation,
  MarketSegment,
  PcpAxisKey,
  PriceStatus,
  Semester,
} from './types';

export const GENERATIONS: readonly Generation[] = [
  'DDR4',
  'DDR5',
  'DDR6 (Preview)',
] as const;

export const SEGMENTS: readonly MarketSegment[] = [
  'Consumer',
  'Enterprise/AI',
] as const;

export const SEMESTERS: readonly Semester[] = [
  '2024-S1',
  '2024-S2',
  '2025-S1',
  '2025-S2',
  '2026-S1',
  '2026-S2',
] as const;

export const PCP_AXES: readonly PcpAxisKey[] = [
  'fab_utilization_rate',
  'global_inventory_weeks',
  'speed_mts',
  'true_latency_ns',
  'price_per_gb',
  'bandwidth_per_dollar',
] as const;

export const DATASET_MODES: readonly DatasetMode[] = ['full', 'stratified'] as const;

export const CRITICAL_INVENTORY_WEEKS = 8;
export const SHORTAGE_INFLATED_STATUS: PriceStatus = 'Shortage-Inflated';

export const GEN_COLORS: Readonly<Record<Generation, string>> = {
  DDR4: '#1D5B9B',
  DDR5: '#0F766E',
  'DDR6 (Preview)': '#C2410C',
};

export function genShort(gen: Generation): string {
  return gen.replace(' (Preview)', '');
}

export function segShort(segment: MarketSegment): string {
  return segment === 'Enterprise/AI' ? 'Enterprise' : segment;
}
