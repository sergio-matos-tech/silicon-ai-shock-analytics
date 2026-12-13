import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';

import {
  GENERATIONS,
  SEGMENTS,
  SEMESTERS,
  genShort,
  segShort,
} from '../../domain/constants';
import type {
  Generation,
  HeatmapCellMetric,
  MarketSegment,
  Semester,
} from '../../domain/types';
import { useAnalyticsStore } from '../../state/useAnalyticsStore';
import { useFilterStore } from '../../state/useFilterStore';
import { useSimulationStore } from '../../state/useSimulationStore';
import { observeContainerSize } from '../../viz/canvasUtils';
import {
  DARK_GEN_COLORS,
  createHeatmapColorScale,
  formatUsd,
  getLegibleInkColor,
} from '../../viz/scales';
import { escapeHtml, hideTooltip, showHtmlTooltip } from '../../viz/tooltip';

interface HeatmapRow {
  readonly generation: Generation;
  readonly market_segment: MarketSegment;
  readonly key: string;
  readonly shortSeg: string;
}

const ROWS: readonly HeatmapRow[] = GENERATIONS.flatMap((generation) =>
  SEGMENTS.map((market_segment) => ({
    generation,
    market_segment,
    key: `${generation}|${market_segment}`,
    shortSeg: segShort(market_segment),
  })),
);

const MARGIN = { top: 44, right: 14, bottom: 32, left: 108 };

const cellKey = (g: Generation, s: MarketSegment, sem: Semester): string =>
  `${g}|${s}|${sem}`;

export function HeatmapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const heatmapCells = useAnalyticsStore((s) => s.heatmapCells);
  const globalHeatmapDomain = useAnalyticsStore((s) => s.globalHeatmapDomain);
  const activeCell = useFilterStore((s) => s.cell);
  const activeGen = useFilterStore((s) => s.gen);
  const activeSeg = useFilterStore((s) => s.segment);
  const toggleCell = useFilterStore((s) => s.toggleCell);
  const toggleGen = useFilterStore((s) => s.toggleGen);
  const simulationEnabled = useSimulationStore((s) => s.enabled);
  const predictions = useSimulationStore((s) => s.predictions);
  const showSimulation = simulationEnabled && predictions.length > 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    return observeContainerSize(el, (width, height) => {
      setSize({ width, height });
    });
  }, []);

  const statsMap = useMemo(() => {
    const m = new Map<string, HeatmapCellMetric>();
    for (const c of heatmapCells) {
      m.set(cellKey(c.generation, c.market_segment, c.semester), c);
    }
    return m;
  }, [heatmapCells]);

  const colorScale = useMemo(() => {
    const domain = globalHeatmapDomain ?? [4, 200];
    return createHeatmapColorScale(domain);
  }, [globalHeatmapDomain]);

  const plotW = Math.max(0, size.width - MARGIN.left - MARGIN.right);
  const plotH = Math.max(0, size.height - MARGIN.top - MARGIN.bottom);

  const xScale = useMemo(
    () =>
      d3
        .scaleBand<Semester | 'SIM'>()
        .domain(showSimulation ? [...SEMESTERS, 'SIM'] : [...SEMESTERS])
        .range([0, Math.max(0, plotW - (showSimulation ? 6 : 0))])
        .padding(0.06),
    [plotW, showSimulation],
  );

  const yScale = useMemo(
    () =>
      d3
        .scaleBand<string>()
        .domain(ROWS.map((r) => r.key))
        .range([0, plotH])
        .padding(0.06),
    [plotH],
  );

  const activeKey = activeCell
    ? cellKey(activeCell.generation, activeCell.market_segment, activeCell.semester)
    : null;
  const hasSlice = activeKey !== null || activeGen !== null || activeSeg !== null;

  const matchesSlice = (g: Generation, s: MarketSegment, sem: Semester): boolean => {
    if (activeKey) return cellKey(g, s, sem) === activeKey;
    if (activeGen && g !== activeGen) return false;
    if (activeSeg && s !== activeSeg) return false;
    return true;
  };

  const splitX =
    plotW > 0
      ? ((xScale('2025-S1') ?? 0) + xScale.bandwidth() + (xScale('2025-S2') ?? 0)) / 2
      : 0;

  const [domLo, domHi] = globalHeatmapDomain ?? [4, 200];
  const legendStops = useMemo(() => {
    return d3.range(0, 1.01, 0.1).map((t) => ({
      offset: `${Math.round(t * 100)}%`,
      color: colorScale(domLo * Math.pow(domHi / Math.max(1e-3, domLo), t)),
    }));
  }, [colorScale, domLo, domHi]);

  return (
    <section
      data-testid="view-heatmap"
      className="editorial-panel"
    >
      <div className="panel-heading"><div><span className="panel-index">03</span><h2>Impact Matrix</h2><span className="panel-instruction">Median price / GB · Select a cell</span></div></div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        {plotW > 40 && plotH > 40 && (
          <svg
            width={size.width}
            height={size.height}
            className="block select-none"
            onMouseLeave={hideTooltip}
          >
            <defs>
              <linearGradient id="heatmap-legend-grad">
                {legendStops.map((s) => (
                  <stop key={s.offset} offset={s.offset} stopColor={s.color} />
                ))}
              </linearGradient>
            </defs>

            <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
              {/* Semester column headers */}
              {SEMESTERS.map((sem) => {
                const cx = (xScale(sem) ?? 0) + xScale.bandwidth() / 2;
                return (
                  <text
                    key={sem}
                    x={cx}
                    y={-8}
                    textAnchor="middle"
                    fill="#71717A"
                    fontSize="10px"
                    textLength={showSimulation && xScale.bandwidth() < 40 ? Math.max(1, xScale.bandwidth() - 3) : undefined}
                    lengthAdjust="spacingAndGlyphs"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {sem.replace('20', '')}
                  </text>
                );
              })}

              {showSimulation && <text x={(xScale('SIM') ?? 0) + 6 + xScale.bandwidth() / 2} y={-8} textAnchor="middle" fill="#4338CA" fontSize="10px" fontWeight="600">SIM</text>}
              {/* Left generation groupers (clickable) */}
              {GENERATIONS.map((gen) => {
                const genRows = ROWS.filter((r) => r.generation === gen);
                const yTop = yScale(genRows[0]!.key) ?? 0;
                const yBot =
                  (yScale(genRows[genRows.length - 1]!.key) ?? 0) + yScale.bandwidth();
                const color = DARK_GEN_COLORS[gen];
                return (
                  <g
                    key={gen}
                    className="cursor-pointer"
                    onClick={() => toggleGen(gen)}
                  >
                    <rect
                      x={-62}
                      y={yTop + 1}
                      width={3.5}
                      height={Math.max(4, yBot - yTop - 2)}
                      rx={2}
                      fill={color}
                    />
                    <text
                      x={-68}
                      y={(yTop + yBot) / 2}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill={color}
                      fontSize="10.5px"
                      fontWeight="700"
                    >
                      {genShort(gen)}
                    </text>
                  </g>
                );
              })}

              {/* Segment row labels */}
              {ROWS.map((row) => (
                <text
                  key={row.key}
                  x={-6}
                  y={(yScale(row.key) ?? 0) + yScale.bandwidth() / 2}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fill="#71717A"
                  fontSize="9.5px"
                >
                  {row.market_segment === 'Enterprise/AI' ? 'Ent.' : row.shortSeg}
                </text>
              ))}

              {/* 36 Cells */}
              {ROWS.flatMap((row) =>
                SEMESTERS.map((semester) => {
                  const key = cellKey(row.generation, row.market_segment, semester);
                  const stat = statsMap.get(key);
                  const isMatch = matchesSlice(row.generation, row.market_segment, semester);
                  const isSelected = key === activeKey;
                  const isDimmed = hasSlice && !isMatch;
                  const bg = stat ? colorScale(stat.medianPricePerGb) : '#FAFAF8';
                  const ink = stat ? getLegibleInkColor(bg) : '#71717A';
                  const bw = xScale.bandwidth();
                  const bh = yScale.bandwidth();
                  const testId = `heatmap-cell-${genShort(row.generation).toLowerCase()}-${segShort(row.market_segment).toLowerCase()}-${semester.toLowerCase()}`;

                  return (
                    <g
                      key={key}
                      data-testid={testId}
                      transform={`translate(${xScale(semester) ?? 0},${yScale(row.key) ?? 0})`}
                      style={{
                        cursor: stat ? 'pointer' : 'default',
                        opacity: isDimmed ? 0.32 : 1,
                        transition: 'opacity 120ms ease',
                      }}
                      onClick={() => {
                        if (!stat) return;
                        toggleCell({
                          generation: row.generation,
                          market_segment: row.market_segment,
                          semester,
                        });
                      }}
                      onMouseMove={(event) => {
                        const title = `${genShort(row.generation)} · ${row.market_segment} · ${semester}`;
                        const body = stat
                          ? `<div class="mt-1.5 space-y-1 font-mono text-[11px]">
                               <div class="flex justify-between gap-4"><span class="text-slate-400">Median</span><span class="text-slate-100">${formatUsd(stat.medianPricePerGb, 2)}/GB</span></div>
                               <div class="flex justify-between gap-4"><span class="text-slate-400">Kits</span><span class="text-slate-100">${stat.count.toLocaleString('en-US')}</span></div>
                             </div>`
                          : `<div class="mt-1 text-[11px] text-slate-400">No kits match active filters</div>`;
                        showHtmlTooltip(
                          event.clientX,
                          event.clientY,
                          `<div class="font-semibold text-slate-50">${escapeHtml(title)}</div>${body}`,
                        );
                      }}
                      onMouseLeave={hideTooltip}
                    >
                      <rect
                        width={bw}
                        height={bh}
                        rx={3}
                        fill={bg}
                        stroke={
                          isSelected
                            ? '#18181B'
                            : stat
                              ? '#FFFFFF'
                              : '#FFFFFF'
                        }
                        strokeWidth={isSelected ? 2 : 1}
                      />
                      <text
                        x={bw / 2}
                        y={bh / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={ink}
                        fontSize={bw < 40 ? '9px' : '10px'}
                        fontWeight="600"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {stat ? `$${stat.medianPricePerGb.toFixed(0)}` : '—'}
                      </text>
                    </g>
                  );
                }),
              )}

              {showSimulation && <g data-testid="sim-heatmap-column" style={{ pointerEvents: 'none' }}>
                <line x1={(xScale('SIM') ?? 0) + 2} x2={(xScale('SIM') ?? 0) + 2} y1={-3} y2={plotH} stroke="#D1CEC4" />
                {ROWS.map((row) => {
                  const prediction = predictions.find((p) => p.generation === row.generation && p.market_segment === row.market_segment);
                  if (!prediction) return null;
                  const bg = colorScale(prediction.price_per_gb);
                  return <g key={row.key} transform={`translate(${(xScale('SIM') ?? 0) + 6},${yScale(row.key) ?? 0})`}>
                    <rect width={xScale.bandwidth()} height={yScale.bandwidth()} rx={3} fill={bg} stroke="#4338CA" strokeWidth={1} />
                    <text x={xScale.bandwidth() / 2} y={yScale.bandwidth() / 2} textAnchor="middle" dominantBaseline="middle" fill={getLegibleInkColor(bg)} fontSize="9px" fontWeight="600">${prediction.price_per_gb.toFixed(0)}</text>
                  </g>;
                })}
              </g>}
              {/* 2025-S2 crisis inflection line */}
              <line
                x1={splitX}
                x2={splitX}
                y1={-20}
                y2={plotH + 3}
                stroke="#18181B"
                strokeWidth={1.3}
                strokeDasharray="4,3"
                style={{ pointerEvents: 'none' }}
              />
              <text
                x={splitX - 4}
                y={-26}
                textAnchor="end"
                fill="#52525B"
                fontSize="9.5px"
                fontWeight="600"
                style={{ pointerEvents: 'none' }}
              >
                2025-S2 inflection
              </text>
            </g>

            {/* Footer fixed-domain color scale legend */}
            <g transform={`translate(${size.width - 156},${size.height - 16})`}>
              <text
                x={-6}
                y={8}
                textAnchor="end"
                fill="#71717A"
                fontSize="9.5px"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                ${domLo.toFixed(0)}
              </text>
              <rect
                width={108}
                height={8}
                rx={2}
                fill="url(#heatmap-legend-grad)"
                stroke="#D1CEC4"
                strokeWidth={0.6}
              />
              <text
                x={114}
                y={8}
                textAnchor="start"
                fill="#71717A"
                fontSize="9.5px"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                ${domHi.toFixed(0)}/GB
              </text>
            </g>
          </svg>
        )}
      </div>
    </section>
  );
}
