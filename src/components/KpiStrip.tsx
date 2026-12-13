import { CRITICAL_INVENTORY_WEEKS } from '../domain/constants';
import { useAnalyticsStore } from '../state/useAnalyticsStore';
import { formatDecimal, formatPct, formatUsd } from '../viz/scales';

export function KpiStrip() {
  const summary = useAnalyticsStore((s) => s.summary);
  const bootStatus = useAnalyticsStore((s) => s.bootStatus);

  const ready = bootStatus === 'ready' && summary !== null;
  const isEmpty = ready && summary.filteredCount === 0;
  const consumerShare =
    ready && summary.filteredCount > 0
      ? (summary.countBySegment.Consumer / summary.filteredCount) * 100
      : 0;
  const enterpriseShare =
    ready && summary.filteredCount > 0
      ? (summary.countBySegment['Enterprise/AI'] / summary.filteredCount) * 100
      : 0;
  const isCriticalInventory =
    ready &&
    summary.medianInventoryWeeks !== null &&
    summary.medianInventoryWeeks <= CRITICAL_INVENTORY_WEEKS;

  return (
    <section
      data-testid="kpi-strip"
      className="kpi-strip"
      aria-label="Selection KPI summary"
    >
      {/* Tile 1: Active Selection */}
      <div className="kpi-tile">
        <div className="kpi-eyebrow">Active Selection</div>
        <div className="kpi-value-row">
          <strong className="kpi-figure" data-testid="inspector-selection-count">
            {ready ? summary.filteredCount.toLocaleString('en-US') : '—'}
          </strong>
          {ready && !isEmpty && (
            <span className="shortage-badge" data-testid="inspector-shortage-badge">
              {formatPct(summary.shortageInflatedRatio)} shortage-inflated
            </span>
          )}
        </div>
        <div className="kpi-sub">
          {!ready ? (
            <span className="kpi-sub-muted">Loading analytical selection…</span>
          ) : isEmpty ? (
            <span className="kpi-sub-muted">No kits match the active filters</span>
          ) : (
            <>
              Consumer {consumerShare.toFixed(0)}% · Enterprise {enterpriseShare.toFixed(0)}%
              <span className="kpi-sub-muted">
                {' '}
                / {summary.totalCount.toLocaleString('en-US')}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Tile 2: Median Price / GB */}
      <div className="kpi-tile">
        <div className="kpi-eyebrow">Median Price / GB</div>
        <div className="kpi-value-row">
          <strong className="kpi-figure">
            {ready ? formatUsd(summary.medianPricePerGb) : '—'}
          </strong>
          {ready && summary.priceMultiplier2024To2026 !== null && (
            <span className="delta-badge" data-testid="inspector-multiplier">
              {formatDecimal(summary.priceMultiplier2024To2026, 1)}× vs 2024
            </span>
          )}
        </div>
        <div className="kpi-sub">
          {ready && !isEmpty
            ? `Median kit ${formatUsd(summary.medianPriceUsd, 0)}`
            : 'Median kit —'}
        </div>
      </div>

      {/* Tile 3: Global Inventory */}
      <div className="kpi-tile">
        <div className="kpi-eyebrow">Global Inventory</div>
        <div className="kpi-value-row">
          <strong className={`kpi-figure ${isCriticalInventory ? 'critical-ink' : ''}`}>
            {ready && summary.medianInventoryWeeks !== null ? (
              <>
                {formatDecimal(summary.medianInventoryWeeks, 2)}
                <span className="kpi-unit">wks</span>
              </>
            ) : (
              '—'
            )}
          </strong>
        </div>
        <div className="kpi-sub">
          Critical threshold ≤ {CRITICAL_INVENTORY_WEEKS} wks
        </div>
      </div>

      {/* Tile 4: Fab Utilization */}
      <div className="kpi-tile">
        <div className="kpi-eyebrow">Fab Utilization</div>
        <div className="kpi-value-row">
          <strong className="kpi-figure">
            {ready ? formatPct(summary.medianFabUtilization) : '—'}
          </strong>
        </div>
        <div className="kpi-sub">
          {ready && !isEmpty
            ? `${formatDecimal(summary.medianGpuHbmTrendGb, 0)} GB median HBM/GPU`
            : 'Median HBM/GPU —'}
        </div>
      </div>

      {/* Tile 5: Bandwidth / $ & Specs */}
      <div className="kpi-tile col-span-2 lg:col-span-1">
        <div className="kpi-eyebrow">Bandwidth / $ &amp; Specs</div>
        <div className="kpi-value-row">
          <strong className="kpi-figure">
            {ready && summary.medianBandwidthPerDollar !== null ? (
              <>
                {formatDecimal(summary.medianBandwidthPerDollar, 1)}
                <span className="kpi-unit">MB/s/$</span>
              </>
            ) : (
              '—'
            )}
          </strong>
        </div>
        <div
          className="kpi-sub"
          title={
            ready && !isEmpty
              ? `${formatDecimal(summary.medianCapacityGb, 0)} GB · ${formatDecimal(summary.medianSpeedMts, 0)} MT/s · ${formatDecimal(summary.medianTrueLatencyNs, 1)} ns · ${formatDecimal(summary.medianSpeedPremiumRatio, 2)}× prem`
              : undefined
          }
        >
          {ready && !isEmpty
            ? `${formatDecimal(summary.medianCapacityGb, 0)} GB · ${formatDecimal(summary.medianSpeedMts, 0)} MT/s · ${formatDecimal(summary.medianTrueLatencyNs, 1)} ns · ${formatDecimal(summary.medianSpeedPremiumRatio, 2)}× prem`
            : 'Capacity · Speed · Latency · Premium'}
        </div>
      </div>
    </section>
  );
}
