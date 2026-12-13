import type { ReactNode } from 'react';
import { recordCache } from '../data/recordCache';
import {
  CRITICAL_INVENTORY_WEEKS,
  GEN_COLORS,
  SHORTAGE_INFLATED_STATUS,
  genShort,
} from '../domain/constants';
import { selectInspectedId, useFilterStore } from '../state/useFilterStore';
import { formatDecimal, formatPct, formatUsd } from '../viz/scales';

function Row({
  label,
  children,
  note,
  alert,
}: {
  label: string;
  children: ReactNode;
  note?: string;
  alert?: boolean;
}) {
  return (
    <div className="spec-row">
      <div>
        <dt>{label}</dt>
        {note && <small>{note}</small>}
      </div>
      <dd className={alert ? 'critical-ink' : ''}>{children}</dd>
    </div>
  );
}

/**
 * Contextual Floating Kit Inspector: docks cleanly at the bottom-right only when
 * a kit is hovered or pinned (pinnedId ?? hoverId), without shifting chart layout.
 */
export function InspectorPanel() {
  const id = useFilterStore(selectInspectedId);
  const pinnedId = useFilterStore((s) => s.pinnedId);
  const togglePin = useFilterStore((s) => s.togglePin);
  const kit = id ? recordCache.getById(id) : undefined;

  if (!kit) return null;

  const isPinned = pinnedId === kit.kit_id;

  return (
    <aside
      data-testid="inspector-panel"
      className="floating-inspector"
      aria-label="Kit Inspector"
    >
      <div className="panel-heading">
        <div>
          <span className="panel-index">KIT</span>
          <h2>{isPinned ? 'Pinned Inspector' : 'Live Preview'}</h2>
        </div>
        {isPinned && (
          <button
            type="button"
            data-testid="unpin-kit"
            className="unpin"
            onClick={() => togglePin(kit.kit_id)}
          >
            Unpin
          </button>
        )}
      </div>

      <div className="floating-inspector-body">
        <div className="selection-meta">
          <strong style={{ color: GEN_COLORS[kit.generation] }}>
            {genShort(kit.generation)}
          </strong>
          <span>{kit.market_segment}</span>
          <span className="font-mono">{kit.timestamp}</span>
        </div>

        <h3 className="kit-name">{kit.model_name}</h3>

        {kit.price_status === SHORTAGE_INFLATED_STATUS && (
          <span className="shortage-badge">Shortage-inflated</span>
        )}

        <div className="inspector-hero">
          <div className="eyebrow">Price / GB</div>
          <strong>{formatUsd(kit.price_per_gb)}</strong>
          <p>
            Kit {formatUsd(kit.price_usd)} · {formatDecimal(kit.speed_premium_ratio)}× premium
          </p>
        </div>

        <dl className="spec-list">
          <Row
            label="Global Inventory"
            alert={kit.global_inventory_weeks <= CRITICAL_INVENTORY_WEEKS}
          >
            {formatDecimal(kit.global_inventory_weeks, 2)} wks
          </Row>
          <Row
            label="Fab Utilization"
            note={`${formatDecimal(kit.gpu_hbm_trend_gb, 0)} GB HBM/GPU`}
          >
            {formatPct(kit.fab_utilization_rate)}
          </Row>
          <Row label="Bandwidth / $">
            {formatDecimal(kit.bandwidth_per_dollar, 1)} MB/s/$
          </Row>
        </dl>

        <h4 className="section-label">Kit Telemetry</h4>
        <dl className="spec-list compact">
          <Row label="Kit / Brand">
            {kit.kit_id} · {kit.brand}
          </Row>
          <Row label="Capacity / Speed">
            {kit.capacity_gb} GB · {kit.speed_mts.toLocaleString('en-US')} MT/s
          </Row>
          <Row label="Latency / Die">
            {formatDecimal(kit.true_latency_ns, 1)} ns · {kit.die_manufacturer}
          </Row>
          <Row label="Region">{kit.region}</Row>
          <Row label="Usage">{kit.recommended_usage}</Row>
        </dl>
      </div>
    </aside>
  );
}
