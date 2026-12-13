import { useMemo, useRef } from 'react';
import * as d3 from 'd3';

import { recordCache } from '../../data/recordCache';
import { genShort, segShort } from '../../domain/constants';
import { hasRangeOrCellFilter } from '../../domain/filterUtils';
import type { GlyphAxisMetrics, GlyphMetric } from '../../domain/types';
import { useAnalyticsStore } from '../../state/useAnalyticsStore';
import {
  selectActiveGeneration,
  selectActiveSegment,
  selectFilterState,
  useFilterStore,
} from '../../state/useFilterStore';
import { useSimulationStore } from '../../state/useSimulationStore';
import {
  DARK_GEN_COLORS,
  SIM_ACCENT_COLOR,
  formatDecimal,
  formatPct,
  formatUsd,
} from '../../viz/scales';
import { escapeHtml, hideTooltip, showHtmlTooltip } from '../../viz/tooltip';
import { useContainerSize } from '../../viz/useContainerSize';

type GlyphAxisKey = keyof Omit<GlyphAxisMetrics, 'count'>;

interface GlyphAxisConfig {
  readonly key: GlyphAxisKey;
  readonly short: string;
  readonly label: string;
  readonly log?: boolean;
  readonly format: (v: number) => string;
}

const AXES: readonly GlyphAxisConfig[] = [
  {
    key: 'price_per_gb',
    short: '$/GB',
    label: 'Price / GB',
    log: true,
    format: (v) => formatUsd(v, 2),
  },
  {
    key: 'speed_premium_ratio',
    short: 'Prem',
    label: 'Speed Premium',
    format: (v) => `${formatDecimal(v, 1)}×`,
  },
  {
    key: 'fab_utilization_rate',
    short: 'Fabs',
    label: 'Fab Util',
    format: (v) => formatPct(v, 0),
  },
  {
    key: 'global_inventory_weeks',
    short: 'Inv',
    label: 'Inventory',
    format: (v) => `${formatDecimal(v, 1)}w`,
  },
  {
    key: 'bandwidth_per_dollar',
    short: 'BW/$',
    label: 'BW / $',
    log: true,
    format: (v) => `${formatDecimal(v, 1)} MB/s/$`,
  },
];

export function StarGlyphsView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const size = useContainerSize(containerRef);

  const glyphs = useAnalyticsStore((s) => s.glyphs);
  const bootStatus = useAnalyticsStore((s) => s.bootStatus);
  const simulationEnabled = useSimulationStore((s) => s.enabled);
  const predictions = useSimulationStore((s) => s.predictions);

  const datasetMode = useFilterStore((s) => s.datasetMode);
  const pcp = useFilterStore((s) => s.pcp);
  const box = useFilterStore((s) => s.box);
  const cell = useFilterStore((s) => s.cell);
  const activeGen = useFilterStore(selectActiveGeneration);
  const activeSeg = useFilterStore(selectActiveSegment);
  const toggleGroup = useFilterStore((s) => s.toggleGroup);

  const scales = useMemo(() => {
    const extents = recordCache.getGlobalExtents();
    const map = {} as Record<GlyphAxisKey, (v: number) => number>;
    for (const axis of AXES) {
      const ext = extents[axis.key];
      const lo = axis.log ? Math.max(1e-6, ext.min) : ext.min;
      const hi = Math.max(lo + 1e-5, ext.max);
      const s = (axis.log ? d3.scaleLog() : d3.scaleLinear())
        .domain([lo, hi])
        .range([0.18, 1.0])
        .clamp(true);
      map[axis.key] = (v: number) => s(axis.log ? Math.max(lo, v) : v);
    }
    return map;
    // Re-evaluate once data cache boots
  }, [bootStatus]);

  const filterOverlayActive = useMemo(
    () => hasRangeOrCellFilter(selectFilterState(useFilterStore.getState())),
    [datasetMode, pcp, box, cell],
  );

  const activeLegendLabel = cell
    ? `Slice (${cell.semester})`
    : filterOverlayActive
      ? 'Filtered Selection'
      : '2026 Peak';

  // Responsive studio strip: 6-across on xl (>= 960px container), 3x2 on medium, 2x3 on narrow
  const cols = size.width >= 960 ? 6 : size.width >= 560 ? 3 : 2;
  const rows = Math.ceil(6 / cols);
  const topBarH = 26;
  const padX = 12;
  const padY = 8;
  const gapX = 10;
  const gapY = 10;
  const availW = Math.max(0, size.width - padX * 2);
  const availH = Math.max(0, size.height - topBarH - padY * 2);
  const cardW = Math.max(10, (availW - gapX * (cols - 1)) / cols);
  const cardH = Math.max(10, (availH - gapY * (rows - 1)) / rows);
  const maxR = Math.max(16, Math.min(cardW * 0.24, (cardH - 58) * 0.42));

  // Axis 0 ($/GB) points straight up (12 o'clock): x = r * sin(theta), y = -r * cos(theta).
  const angleOf = (i: number) => (i * Math.PI * 2) / AXES.length;
  const pointOf = (i: number, normRadius: number): [number, number] => {
    const ang = angleOf(i);
    const r = normRadius * maxR;
    return [Math.sin(ang) * r, -Math.cos(ang) * r];
  };

  const polyPoints = (metrics: GlyphAxisMetrics | null): string => {
    if (!metrics) return '';
    return AXES.map((axis, i) => pointOf(i, scales[axis.key](metrics[axis.key])).join(',')).join(
      ' ',
    );
  };

  const hasSlice = activeGen !== null || activeSeg !== null;

  const isCardMatched = (g: GlyphMetric): boolean => {
    const gOk = !activeGen || g.generation === activeGen;
    const sOk = !activeSeg || g.market_segment === activeSeg;
    return gOk && sOk;
  };

  return (
    <section data-testid="view-glyphs" className="studio-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-index">04</span>
          <h2>Star Glyphs</h2>
          <span className="panel-instruction">
            2024 baseline vs. active profile across 6 generation × segment strata · Click any card to
            filter
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        {size.width > 120 && size.height > 110 && (
          <svg
            width={size.width}
            height={size.height}
            className="block select-none"
            onMouseLeave={hideTooltip}
          >
            {/* Top compact legend */}
            <g transform="translate(14, 8)">
              <line
                x1={0}
                x2={18}
                y1={7}
                y2={7}
                stroke="#71717A"
                strokeWidth={1.5}
                strokeDasharray="3,2"
              />
              <text
                x={24}
                y={10.5}
                fill="#A1A1AA"
                fontSize="11px"
                fontFamily="'Inter', sans-serif"
              >
                2024 Baseline
              </text>

              <rect
                x={126}
                y={2}
                width={11}
                height={10}
                rx={2}
                fill="#34D399"
                fillOpacity={0.25}
                stroke="#34D399"
                strokeWidth={1.5}
              />
              <text
                x={143}
                y={10.5}
                fill="#A1A1AA"
                fontSize="11px"
                fontFamily="'Inter', sans-serif"
              >
                {activeLegendLabel}
              </text>

              {simulationEnabled && predictions.length > 0 && (
                <g transform="translate(268, 0)">
                  <line
                    x1={0}
                    x2={18}
                    y1={7}
                    y2={7}
                    stroke={SIM_ACCENT_COLOR}
                    strokeWidth={1.75}
                    strokeDasharray="4,2"
                  />
                  <text
                    x={24}
                    y={10.5}
                    fill={SIM_ACCENT_COLOR}
                    fontSize="11px"
                    fontWeight="500"
                    fontFamily="'Inter', sans-serif"
                  >
                    Simulated Shock
                  </text>
                </g>
              )}
            </g>

            {/* 6-Card Studio Grid */}
            <g transform={`translate(${padX},${topBarH + padY})`}>
              {glyphs.map((grp, index) => {
                const row = Math.floor(index / cols);
                const col = index % cols;
                const cx = col * (cardW + gapX) + cardW / 2;
                const cy = row * (cardH + gapY) + cardH / 2;
                const color = DARK_GEN_COLORS[grp.generation];
                const simulated = simulationEnabled
                  ? predictions.find(
                      (p) =>
                        p.generation === grp.generation &&
                        p.market_segment === grp.market_segment,
                    )
                  : undefined;
                const matched = isCardMatched(grp);
                const isSelected = hasSlice && matched;
                const isDimmed = hasSlice && !matched;
                const headY = -cardH / 2 + 18;
                const multText =
                  grp.priceMultiplier !== null ? `${grp.priceMultiplier.toFixed(1)}×` : '—';

                const testId = `glyph-card-${genShort(grp.generation).toLowerCase()}-${segShort(grp.market_segment).toLowerCase()}`;

                return (
                  <g
                    key={`${grp.generation}|${grp.market_segment}`}
                    data-testid={testId}
                    transform={`translate(${cx},${cy})`}
                    className="glyph-card cursor-pointer"
                    style={{
                      opacity: isDimmed ? 0.3 : 1,
                      transition: 'opacity 120ms ease',
                    }}
                    onClick={() => toggleGroup(grp.generation, grp.market_segment)}
                    onMouseMove={(event) => {
                      const rowsHtml = AXES.map((a) => {
                        const bVal = grp.baseline2024 ? a.format(grp.baseline2024[a.key]) : '—';
                        const aVal = grp.active ? a.format(grp.active[a.key]) : '—';
                        return `<div class="studio-tt-row"><span>${a.label}</span><strong>${bVal} → ${aVal}</strong></div>`;
                      }).join('');
                      showHtmlTooltip(
                        event.clientX,
                        event.clientY,
                        `<div class="studio-tt-title"><span class="studio-tt-dot" style="background:${color}"></span><span>${escapeHtml(grp.generation)} · ${escapeHtml(grp.market_segment)}</span></div>
                         <div class="studio-tt-accent"><span>$/GB Jump</span><b>${multText}</b></div>
                         <div class="studio-tt-rows">${rowsHtml}</div>`,
                      );
                    }}
                    onMouseLeave={hideTooltip}
                  >
                    <rect
                      className="glyph-card-bg"
                      x={-cardW / 2}
                      y={-cardH / 2}
                      width={cardW}
                      height={cardH}
                      rx={6}
                      fill="#18181C"
                      stroke={isSelected ? color : '#26262B'}
                      strokeWidth={isSelected ? 1.75 : 1}
                    />

                    {/* Card Header: Generation · Segment + Multiplier */}
                    <text
                      x={-cardW / 2 + 10}
                      y={headY}
                      fill={color}
                      fontSize="11px"
                      fontWeight="700"
                      fontFamily="'Inter', sans-serif"
                    >
                      {genShort(grp.generation)} ·{' '}
                      {grp.market_segment === 'Enterprise/AI' ? 'Ent.' : 'Cons.'}
                    </text>
                    <text
                      x={cardW / 2 - 10}
                      y={headY}
                      textAnchor="end"
                      fill="#F4F4F5"
                      fontSize="11px"
                      fontWeight="600"
                      fontFamily="'JetBrains Mono', monospace"
                    >
                      {multText}
                    </text>

                    {/* Radar Web */}
                    <g transform="translate(0, 14)">
                      {[0.5, 1.0].map((level) => (
                        <polygon
                          key={level}
                          points={AXES.map((_, i) => pointOf(i, level).join(',')).join(' ')}
                          fill="none"
                          stroke="#2A2A32"
                          strokeWidth={0.9}
                        />
                      ))}

                      {AXES.map((axis, i) => {
                        const [sx, sy] = pointOf(i, 1.0);
                        const ang = angleOf(i);
                        const labelR = maxR + (i === 0 ? 11 : 10);
                        const lx = Math.sin(ang) * labelR;
                        const ly = -Math.cos(ang) * labelR;
                        const anchor = i === 0 ? 'middle' : i <= 2 ? 'start' : 'end';
                        return (
                          <g key={axis.key}>
                            <line
                              x1={0}
                              y1={0}
                              x2={sx}
                              y2={sy}
                              stroke="#2A2A32"
                              strokeWidth={0.85}
                            />
                            <text
                              x={lx}
                              y={ly}
                              textAnchor={anchor}
                              dominantBaseline="middle"
                              fill="#A1A1AA"
                              fontSize="10.5px"
                              fontFamily="'JetBrains Mono', monospace"
                            >
                              {axis.short}
                            </text>
                          </g>
                        );
                      })}

                      {/* Dashed 2024 baseline polygon */}
                      {grp.baseline2024 && (
                        <polygon
                          points={polyPoints(grp.baseline2024)}
                          fill="none"
                          stroke="#71717A"
                          strokeWidth={1.3}
                          strokeDasharray="3,2"
                        />
                      )}

                      {/* Active filled polygon */}
                      {grp.active && (
                        <>
                          <polygon
                            points={polyPoints(grp.active)}
                            fill={color}
                            fillOpacity={0.22}
                            stroke={color}
                            strokeWidth={1.75}
                          />
                          {AXES.map((axis, i) => {
                            const [vx, vy] = pointOf(i, scales[axis.key](grp.active![axis.key]));
                            return (
                              <circle
                                key={axis.key}
                                cx={vx}
                                cy={vy}
                                r={2.3}
                                fill={color}
                                stroke="#18181C"
                                strokeWidth={1}
                              />
                            );
                          })}
                        </>
                      )}

                      {/* Simulated Shock Ghost Polygon */}
                      {simulated && (
                        <polygon
                          data-testid="sim-glyph-polygon"
                          points={polyPoints({
                            count: 1,
                            price_per_gb: simulated.price_per_gb,
                            speed_premium_ratio: simulated.speed_premium_ratio,
                            bandwidth_per_dollar: simulated.bandwidth_per_dollar,
                            fab_utilization_rate: simulated.inputs[0],
                            global_inventory_weeks: simulated.inputs[1],
                          })}
                          fill={SIM_ACCENT_COLOR}
                          fillOpacity={0.1}
                          stroke={SIM_ACCENT_COLOR}
                          strokeWidth={1.75}
                          strokeDasharray="4,2"
                        />
                      )}
                    </g>

                    {simulated && (
                      <text
                        x={cardW / 2 - 10}
                        y={headY + 14}
                        textAnchor="end"
                        fill={SIM_ACCENT_COLOR}
                        fontSize="10px"
                        fontWeight="500"
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        Sim {simulated.multiplier2024.toFixed(1)}×
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
    </section>
  );
}
