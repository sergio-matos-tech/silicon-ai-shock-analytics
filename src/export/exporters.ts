import { recordCache } from '../data/recordCache';
import type { FilterState, RamKit } from '../domain/types';

export const CSV_COLUMNS: readonly (keyof RamKit)[] = [
  'kit_id',
  'brand',
  'model_name',
  'timestamp',
  'year',
  'semester',
  'region',
  'generation',
  'market_segment',
  'recommended_usage',
  'die_manufacturer',
  'capacity_gb',
  'speed_mts',
  'true_latency_ns',
  'price_per_gb',
  'price_usd',
  'bandwidth_per_dollar',
  'speed_premium_ratio',
  'global_inventory_weeks',
  'fab_utilization_rate',
  'gpu_hbm_trend_gb',
  'price_status',
  'is_stratified_sample',
];

export function escapeCsv(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(rows: readonly RamKit[]): string {
  const lines = rows.map((row) => CSV_COLUMNS.map((key) => escapeCsv(row[key])).join(','));
  return [CSV_COLUMNS.join(','), ...lines].join('\r\n') + '\r\n';
}

export function selectedRows(filter: FilterState): RamKit[] {
  const { records, mask } = recordCache.evaluateMask(filter);
  return records.filter((_, i) => mask[i] === 1);
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCsv(filter: FilterState): void {
  const rows = selectedRows(filter);
  download(
    new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }),
    `silicon-ai-shock-${filter.datasetMode}-${rows.length}kits.csv`,
  );
}

export async function exportPng(element: HTMLElement): Promise<void> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(element, {
    pixelRatio: 2,
    backgroundColor: '#0C0C0E',
    skipFonts: true,
    filter: (node) =>
      !(node instanceof HTMLElement && node.hasAttribute('data-export-exclude')),
  });
  if (!blob) throw new Error('Unable to create the dashboard image.');
  download(blob, 'silicon-ai-shock-snapshot.png');
}
