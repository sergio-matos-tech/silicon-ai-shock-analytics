import {
  GEN_COLORS,
  SHORTAGE_INFLATED_STATUS,
  genShort,
  segShort,
} from '../domain/constants';
import type { RamKit } from '../domain/types';
import { formatDecimal, formatPct, formatUsd } from './scales';

let tooltipEl: HTMLDivElement | null = null;

function ensureTooltipElement(): HTMLDivElement | null {
  if (typeof document === 'undefined') return null;
  if (tooltipEl && document.body.contains(tooltipEl)) {
    return tooltipEl;
  }
  const el = document.createElement('div');
  el.id = 'silicon-tooltip';
  el.style.position = 'fixed';
  el.style.zIndex = '60';
  el.style.pointerEvents = 'none';
  el.style.display = 'none';
  el.style.maxWidth = '280px';
  el.className =
    'editorial-tooltip';
  document.body.appendChild(el);
  tooltipEl = el;
  return el;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function showHtmlTooltip(clientX: number, clientY: number, html: string): void {
  const el = ensureTooltipElement();
  if (!el) return;
  el.innerHTML = html;
  el.style.display = 'block';

  const rect = el.getBoundingClientRect();
  const pad = 14;
  const x =
    clientX + pad + rect.width > window.innerWidth
      ? Math.max(8, clientX - rect.width - pad)
      : clientX + pad;
  const y =
    clientY + pad + rect.height > window.innerHeight
      ? Math.max(8, clientY - rect.height - pad)
      : clientY + pad;

  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

export function showKitTooltip(clientX: number, clientY: number, kit: RamKit): void {
  const color = GEN_COLORS[kit.generation];
  const isInflated = kit.price_status === SHORTAGE_INFLATED_STATUS;
  const badge = isInflated
    ? `<span class="inline-block rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-300 border border-rose-500/30">Shortage-Inflated</span>`
    : `<span class="inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-300 border border-emerald-500/30">Normal</span>`;

  const html = `
    <div class="flex items-center gap-1.5 font-semibold text-slate-50">
      <span style="background:${color}" class="inline-block h-2 w-2 shrink-0 rounded-full"></span>
      <span class="truncate">${escapeHtml(kit.model_name)}</span>
    </div>
    <div class="mt-0.5 font-mono text-[10px] text-slate-400">
      ${escapeHtml(genShort(kit.generation))} · ${escapeHtml(segShort(kit.market_segment))} · ${kit.capacity_gb} GB · ${escapeHtml(kit.timestamp)}
    </div>
    <div class="mt-2 space-y-1 border-t border-slate-800 pt-1.5 font-mono text-[11px]">
      <div class="flex justify-between gap-4"><span class="text-slate-400">Price / GB</span><span class="text-slate-100">${formatUsd(kit.price_per_gb, 2)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">Inventory</span><span class="text-slate-100">${formatDecimal(kit.global_inventory_weeks, 1)} wks</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">Fab Util</span><span class="text-slate-100">${formatPct(kit.fab_utilization_rate, 1)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">BW / $</span><span class="text-slate-100">${formatDecimal(kit.bandwidth_per_dollar, 1)} MB/s/$</span></div>
    </div>
    <div class="mt-2 flex items-center justify-between border-t border-slate-800 pt-1.5">
      ${badge}
      <span class="text-[10px] text-slate-500">Click to pin</span>
    </div>
  `;
  showHtmlTooltip(clientX, clientY, html);
}

export function hideTooltip(): void {
  if (!tooltipEl) return;
  tooltipEl.style.display = 'none';
}
