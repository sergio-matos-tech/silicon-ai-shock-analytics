import type { ReactNode } from 'react';
import { recordCache } from '../data/recordCache';
import { CRITICAL_INVENTORY_WEEKS, GEN_COLORS, SHORTAGE_INFLATED_STATUS, genShort } from '../domain/constants';
import { useAnalyticsStore } from '../state/useAnalyticsStore';
import { selectInspectedId, useFilterStore } from '../state/useFilterStore';
import { formatDecimal, formatPct, formatUsd } from '../viz/scales';

function Row({ label, children, note, alert }: { label: string; children: ReactNode; note?: string; alert?: boolean }) {
  return <div className="spec-row"><div><dt>{label}</dt>{note && <small>{note}</small>}</div><dd className={alert ? 'critical-ink' : ''}>{children}</dd></div>;
}

interface MixItem { label: string; count: number; color: string }

function SelectionMix({ title, items, total }: { title: string; items: MixItem[]; total: number }) {
  const share = (count: number) => (total > 0 ? (count / total) * 100 : 0);
  return (
    <div className="selection-mix-group">
      <div className="selection-mix-title">{title}</div>
      <div className="selection-mix-bar" aria-hidden="true">
        {items.map((item) => <span key={item.label} style={{ width: `${share(item.count)}%`, backgroundColor: item.color }} />)}
      </div>
      <ul className="selection-mix-legend">
        {items.map((item) => <li key={item.label}>
          <span className="selection-mix-label"><i style={{ backgroundColor: item.color }} />{item.label}</span>
          <span>{item.count.toLocaleString('en-US')} <span className="selection-mix-percent">· {share(item.count).toFixed(1)}%</span></span>
        </li>)}
      </ul>
    </div>
  );
}

export function InspectorPanel() {
  const id = useFilterStore(selectInspectedId);
  const pinnedId = useFilterStore((s) => s.pinnedId);
  const togglePin = useFilterStore((s) => s.togglePin);
  const summary = useAnalyticsStore((s) => s.summary);
  const bootStatus = useAnalyticsStore((s) => s.bootStatus);
  const kit = id ? recordCache.getById(id) : undefined;
  return (
    <aside data-testid="inspector-panel" className="editorial-panel inspector">
      <div className="panel-heading"><div><span className="panel-index">05</span><h2>{kit ? 'Kit Inspector' : 'Selection'}</h2></div>
        {kit && pinnedId === kit.kit_id && <button type="button" data-testid="unpin-kit" className="unpin" onClick={() => togglePin(kit.kit_id)}>Unpin</button>}
      </div>
      <div className="inspector-body">
        {kit ? <>
          <div className="selection-meta"><strong style={{ color: GEN_COLORS[kit.generation] }}>{genShort(kit.generation)}</strong><span>{kit.market_segment}</span><span>{kit.timestamp}</span></div>
          <h3 className="kit-name">{kit.model_name}</h3>
          {kit.price_status === SHORTAGE_INFLATED_STATUS && <span className="shortage-tag">Shortage-inflated</span>}
          <div className="hero-metric"><div className="eyebrow">Price / GB</div><strong>{formatUsd(kit.price_per_gb)}</strong><p>Kit price {formatUsd(kit.price_usd)} · {formatDecimal(kit.speed_premium_ratio)}× premium</p></div>
          <dl className="spec-list">
            <Row label="Global Inventory" alert={kit.global_inventory_weeks <= CRITICAL_INVENTORY_WEEKS}>{formatDecimal(kit.global_inventory_weeks, 2)} wks</Row>
            <Row label="Fab Utilization" note={`${formatDecimal(kit.gpu_hbm_trend_gb, 0)} GB HBM/GPU`}>{formatPct(kit.fab_utilization_rate)}</Row>
            <Row label="Bandwidth / $">{formatDecimal(kit.bandwidth_per_dollar, 1)} MB/s/$</Row>
          </dl>
          <h3 className="section-label">Kit details</h3>
          <dl className="spec-list compact"><Row label="Kit / Brand">{kit.kit_id} · {kit.brand}</Row><Row label="Capacity / Speed">{kit.capacity_gb} GB · {kit.speed_mts.toLocaleString('en-US')} MT/s</Row><Row label="Latency / Die">{formatDecimal(kit.true_latency_ns, 1)} ns · {kit.die_manufacturer}</Row><Row label="Segment / Region">{kit.market_segment} · {kit.region}</Row><Row label="Usage">{kit.recommended_usage}</Row></dl>
        </> : !summary || bootStatus !== 'ready' ? <p className="empty-state">Loading analytical selection…</p> : summary.filteredCount === 0 ? <p className="empty-state">No kits match the active filters.</p> : <>
          <div className="selection-meta"><strong data-testid="inspector-selection-count">{summary.filteredCount.toLocaleString('en-US')} Selected Kits</strong><span data-testid="inspector-shortage-badge" className="shortage-tag">{formatPct(summary.shortageInflatedRatio)} shortage-inflated</span></div>
          <p className="inspector-hint">Hover or click a kit to inspect its details.</p>
          <div className="hero-metric"><div className="eyebrow">Median Price / GB</div><div className="hero-line"><strong>{formatUsd(summary.medianPricePerGb)}</strong><span data-testid="inspector-multiplier">{summary.priceMultiplier2024To2026 === null ? '—' : `${formatDecimal(summary.priceMultiplier2024To2026, 1)}× vs 2024`}</span></div><p>Median kit {formatUsd(summary.medianPriceUsd, 0)}</p></div>
          <dl className="spec-list">
            <Row label="Global Inventory" alert={summary.medianInventoryWeeks !== null && summary.medianInventoryWeeks <= CRITICAL_INVENTORY_WEEKS}>{summary.medianInventoryWeeks === null ? '—' : `${formatDecimal(summary.medianInventoryWeeks, 2)} wks`}</Row>
            <Row label="Fab Utilization" note={`${formatDecimal(summary.medianGpuHbmTrendGb, 0)} GB HBM/GPU`}>{formatPct(summary.medianFabUtilization)}</Row>
            <Row label="Bandwidth / $">{summary.medianBandwidthPerDollar === null ? '—' : `${formatDecimal(summary.medianBandwidthPerDollar, 1)} MB/s/$`}</Row>
          </dl>
          <h3 className="section-label">Selection breakdown</h3>
          <dl className="spec-list compact">
            <Row label="Median capacity">{formatDecimal(summary.medianCapacityGb, 0)} GB</Row><Row label="Speed / Latency">{formatDecimal(summary.medianSpeedMts, 0)} MT/s · {formatDecimal(summary.medianTrueLatencyNs, 1)} ns</Row><Row label="Speed premium">{formatDecimal(summary.medianSpeedPremiumRatio, 2)}×</Row>
          </dl>
          <section className="selection-composition" aria-label="Selection composition">
            <div className="composition-heading"><h3>Selection composition</h3><span>Share of kits</span></div>
            <SelectionMix title="Generation" total={summary.filteredCount} items={[
              { label: 'DDR4', count: summary.countByGeneration.DDR4, color: GEN_COLORS.DDR4 },
              { label: 'DDR5', count: summary.countByGeneration.DDR5, color: GEN_COLORS.DDR5 },
              { label: 'DDR6', count: summary.countByGeneration['DDR6 (Preview)'], color: GEN_COLORS['DDR6 (Preview)'] },
            ]} />
            <SelectionMix title="Market segment" total={summary.filteredCount} items={[
              { label: 'Consumer', count: summary.countBySegment.Consumer, color: '#52525B' },
              { label: 'Enterprise / AI', count: summary.countBySegment['Enterprise/AI'], color: '#B4B2AA' },
            ]} />
          </section>
        </>}
      </div>
    </aside>
  );
}
