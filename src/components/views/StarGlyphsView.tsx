import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';

import { recordCache } from '../../data/recordCache';
import { hasRangeOrCellFilter } from '../../data/sqlBuilder';
import { genShort, segShort } from '../../domain/constants';
import type { GlyphAxisMetrics, GlyphMetric } from '../../domain/types';
import { useAnalyticsStore } from '../../state/useAnalyticsStore';
import { useSimulationStore } from '../../state/useSimulationStore';
import {
  selectActiveGeneration,
  selectActiveSegment,
  selectFilterState,
  useFilterStore,
} from '../../state/useFilterStore';
import { observeContainerSize } from '../../viz/canvasUtils';
import {
  DARK_GEN_COLORS,
  formatDecimal,
  formatPct,
  formatUsd,
} from '../../viz/scales';
import { escapeHtml, hideTooltip, showHtmlTooltip } from '../../viz/tooltip';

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
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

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

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    return observeContainerSize(el, (width, height) => {
      setSize({ width, height });
    });
  }, []);

  const scales = useMemo(() => {
    const extents = recordCache.getGlobalExtents();
    const map = {} as Record<GlyphAxisKey, (v: number) => number>;
    for (const axis of AXES) {
      const ext = extents[axis.key];
      const lo = axis.log ? Math.max(1e-6, ext.min) : ext.min;
      const hi = Math.max(lo + 1e-5, ext.max);
      const s = (axis.log ? d3.scaleLog() : d3.scaleLinear())
        .domain([lo, hi])
        .range([0.16, 1.0])
        .clamp(true);
      map[axis.key] = (v: number) => s(axis.log ? Math.max(lo, v) : v);
    }
    return map;
    // Re-evaluate once data cache boots
  }, [bootStatus]);

  const filterOverlayActive = useMemo(
    () =>
      hasRangeOrCellFilter(
        selectFilterState(useFilterStore.getState()),
      ),
    [datasetMode, pcp, box, cell],
  );

  const activeLegendLabel = cell
    ? `Slice (${cell.semester})`
    : filterOverlayActive
      ? 'Filtered Selection'
      : '2026 Peak';

  const topBarH = 22;
  const padX = 6;
  const padY = 4;
  const cols = 3;
  const rows = 2;
  const availW = Math.max(0, size.width - padX * 2);
  const availH = Math.max(0, size.height - topBarH - padY * 2);
  const cellW = availW / cols;
  const cellH = availH / rows;
  const maxR = Math.max(10, Math.min(cellW * 0.28, (cellH - 34) * 0.37) - 4);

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
    <section
      data-testid="view-glyphs"
      className="editorial-panel"
    >
      <div className="panel-heading"><div><span className="panel-index">04</span><h2>Star Glyphs</h2><span className="panel-instruction">2024 baseline vs. selection · Select a group</span></div></div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        {size.width > 120 && size.height > 110 && (
          <svg
            width={size.width}
            height={size.height}
            className="block select-none"
            onMouseLeave={hideTooltip}
          >
            {/* Top compact legend */}
            <g transform="translate(10, 5)">
              <line
                x1={0}
                x2={16}
                y1={7}
                y2={7}
                stroke="#52525B"
                strokeWidth={1.4}
                strokeDasharray="3,2"
              />
              <text x={21} y={10} fill="#52525B" fontSize="10px">
                2024 Baseline
              </text>

              <rect
                x={106}
                y={2}
                width={11}
                height={9}
                rx={2}
                fill="#0F766E"
                fillOpacity={0.35}
                stroke="#0F766E"
                strokeWidth={1.4}
              />
              <text x={122} y={10} fill="#52525B" fontSize="10px">
                {activeLegendLabel}
              </text>
              {simulationEnabled && predictions.length > 0 && <g transform="translate(220,0)"><line x1={0} x2={16} y1={7} y2={7} stroke="#4338CA" strokeWidth={1.75} strokeDasharray="4,2" /><text x={20} y={10} fill="#4338CA" fontSize="10px">Simulated</text></g>}
            </g>

            {/* 3x2 Small Multiples Grid */}
            <g transform={`translate(${padX},${topBarH + padY})`}>
              {glyphs.map((grp, index) => {
                const row = Math.floor(index / cols);
                const col = index % cols;
                const cx = col * cellW + cellW / 2;
                const cy = row * cellH + cellH / 2;
                const color = DARK_GEN_COLORS[grp.generation];
                const simulated = simulationEnabled ? predictions.find((p) => p.generation === grp.generation && p.market_segment === grp.market_segment) : undefined;
                const matched = isCardMatched(grp);
                const isSelected = hasSlice && matched;
                const isDimmed = hasSlice && !matched;
                const headY = -cellH / 2 + 13;
                const multText =
                  grp.priceMultiplier !== null ? `${grp.priceMultiplier.toFixed(1)}×` : '—';

                const testId = `glyph-card-${genShort(grp.generation).toLowerCase()}-${segShort(grp.market_segment).toLowerCase()}`;

                return (
                  <g
                    key={`${grp.generation}|${grp.market_segment}`}
                    data-testid={testId}
                    transform={`translate(${cx},${cy})`}
                    className="cursor-pointer"
                    style={{
                      opacity: isDimmed ? 0.34 : 1,
                      transition: 'opacity 120ms ease',
                    }}
                    onClick={() => toggleGroup(grp.generation, grp.market_segment)}
                    onMouseMove={(event) => {
                      const rowsHtml = AXES.map((a) => {
                        const bVal = grp.baseline2024 ? a.format(grp.baseline2024[a.key]) : '—';
                        const aVal = grp.active ? a.format(grp.active[a.key]) : '—';
                        return `<div class="flex justify-between gap-4"><span class="text-slate-400">${a.label}</span><span class="text-slate-200">${bVal} → <b>${aVal}</b></span></div>`;
                      }).join('');
                      showHtmlTooltip(
                        event.clientX,
                        event.clientY,
                        `<div class="font-semibold text-slate-50">${escapeHtml(grp.generation)} · ${escapeHtml(grp.market_segment)}</div>
                         <div class="mt-1 flex justify-between gap-4 font-mono text-[11px] text-cyan-300"><span>$/GB Jump</span><b>${multText}</b></div>
                         <div class="mt-1.5 space-y-0.5 border-t border-slate-800 pt-1.5 font-mono text-[11px]">${rowsHtml}</div>`,
                      );
                    }}
                    onMouseLeave={hideTooltip}
                  >
                    <rect
                      x={-cellW / 2 + 2}
                      y={-cellH / 2 + 1}
                      width={Math.max(4, cellW - 4)}
                      height={Math.max(4, cellH - 3)}
                      rx={4}
                      fill="#FAFAF8"
                      fillOpacity={1}
                      stroke={isSelected ? color : '#E6E4DC'}
                      strokeWidth={isSelected ? 1.5 : 1}
                    />

                    {/* Card title + multiplier badge */}
                    <text
                      x={-cellW / 2 + 7}
                      y={headY}
                      fill={color}
                      fontSize="9.5px"
                      fontWeight="700"
                    >
                      {genShort(grp.generation)} · {grp.market_segment === 'Enterprise/AI' ? 'Ent.' : 'Cons.'}
                    </text>
                    <text
                      x={cellW / 2 - 7}
                      y={headY}
                      textAnchor="end"
                      fill="#18181B"
                      fontSize="9.5px"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {multText}
                    </text>

                    {/* Radar Web */}
                    <g transform="translate(0, 10)">
                      {[0.5, 1.0].map((level) => (
                        <polygon
                          key={level}
                          points={AXES.map((_, i) => pointOf(i, level).join(',')).join(' ')}
                          fill="none"
                          stroke="#E6E4DC"
                          strokeWidth={0.9}
                        />
                      ))}

                      {AXES.map((axis, i) => {
                        const [sx, sy] = pointOf(i, 1.0);
                        const ang = angleOf(i);
                        const labelR = maxR + (i === 0 ? 7 : 6);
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
                              stroke="#E4E4E7"
                              strokeWidth={0.8}
                            />
                            <text
                              x={lx}
                              y={ly}
                              textAnchor={anchor}
                              dominantBaseline="middle"
                              fill="#52525B"
                              fontSize="8px"
                              fontFamily="IBM Plex Mono, monospace"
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
                          stroke="#52525B"
                          strokeWidth={1.2}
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
                                r={2.1}
                                fill={color}
                                stroke="#FAFAF8"
                                strokeWidth={0.9}
                              />
                            );
                          })}
                        </>
                      )}
                      {simulated && <polygon data-testid="sim-glyph-polygon" points={polyPoints({ count: 1, price_per_gb: simulated.price_per_gb, speed_premium_ratio: simulated.speed_premium_ratio, bandwidth_per_dollar: simulated.bandwidth_per_dollar, fab_utilization_rate: simulated.inputs[0], global_inventory_weeks: simulated.inputs[1] })} fill="#4338CA" fillOpacity={0.08} stroke="#4338CA" strokeWidth={1.75} strokeDasharray="4,2" />}
                    </g>
                    {simulated && <text x={cellW / 2 - 7} y={headY + 11} textAnchor="end" fill="#4338CA" fontSize="8px">Sim {simulated.multiplier2024.toFixed(1)}×</text>}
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
