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
  el.className = 'studio-tooltip';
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
    ? `<span class="studio-badge-shortage">Shortage-Inflated</span>`
    : `<span class="studio-badge-normal">Normal</span>`;

  const html = `
    <div class="studio-tt-title">
      <span style="background:${color}" class="studio-tt-dot"></span>
      <span class="truncate">${escapeHtml(kit.model_name)}</span>
    </div>
    <div class="studio-tt-meta">
      ${escapeHtml(genShort(kit.generation))} · ${escapeHtml(segShort(kit.market_segment))} · ${kit.capacity_gb} GB · ${escapeHtml(kit.timestamp)}
    </div>
    <div class="studio-tt-rows">
      <div class="studio-tt-row"><span>Price / GB</span><strong>${formatUsd(kit.price_per_gb, 2)}</strong></div>
      <div class="studio-tt-row"><span>Inventory</span><strong>${formatDecimal(kit.global_inventory_weeks, 1)} wks</strong></div>
      <div class="studio-tt-row"><span>Fab Util</span><strong>${formatPct(kit.fab_utilization_rate, 1)}</strong></div>
      <div class="studio-tt-row"><span>BW / $</span><strong>${formatDecimal(kit.bandwidth_per_dollar, 1)} MB/s/$</strong></div>
    </div>
    <div class="studio-tt-footer">
      ${badge}
      <span class="studio-tt-hint">Click to pin</span>
    </div>
  `;
  showHtmlTooltip(clientX, clientY, html);
}

export function hideTooltip(): void {
  if (!tooltipEl) return;
  tooltipEl.style.display = 'none';
}
