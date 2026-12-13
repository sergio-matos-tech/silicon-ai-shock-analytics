import { useMemo, useRef } from 'react';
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
import {
  DARK_GEN_COLORS,
  SIM_ACCENT_COLOR,
  createHeatmapColorScale,
  formatUsd,
  getLegibleInkColor,
} from '../../viz/scales';
import { escapeHtml, hideTooltip, showHtmlTooltip } from '../../viz/tooltip';
import { useContainerSize } from '../../viz/useContainerSize';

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

const MARGIN = { top: 50, right: 18, bottom: 36, left: 118 };

const cellKey = (g: Generation, s: MarketSegment, sem: Semester): string =>
  `${g}|${s}|${sem}`;

export function HeatmapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const size = useContainerSize(containerRef);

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
        .range([0, Math.max(0, plotW - (showSimulation ? 10 : 0))])
        .padding(0.05),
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

  const simOffset = 10;

  return (
    <section data-testid="view-heatmap" className="studio-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-index">03</span>
          <h2>Impact Matrix</h2>
          <span className="panel-instruction">
            Median price / GB (log scale) · Select a cell to slice
          </span>
        </div>
      </div>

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
                    y={-10}
                    textAnchor="middle"
                    fill="#A1A1AA"
                    fontSize="11px"
                    fontFamily="'JetBrains Mono', monospace"
                  >
                    {sem.replace('20', '')}
                  </text>
                );
              })}

              {showSimulation && (
                <text
                  x={(xScale('SIM') ?? 0) + simOffset + xScale.bandwidth() / 2}
                  y={-10}
                  textAnchor="middle"
                  fill={SIM_ACCENT_COLOR}
                  fontSize="11px"
                  fontWeight="600"
                  fontFamily="'JetBrains Mono', monospace"
                >
                  SIM
                </text>
              )}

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
                      x={-68}
                      y={yTop + 2}
                      width={3.5}
                      height={Math.max(4, yBot - yTop - 4)}
                      rx={1.5}
                      fill={color}
                    />
                    <text
                      x={-76}
                      y={(yTop + yBot) / 2}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill={color}
                      fontSize="11px"
                      fontWeight="700"
                      fontFamily="'Inter', sans-serif"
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
                  x={-10}
                  y={(yScale(row.key) ?? 0) + yScale.bandwidth() / 2}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fill="#A1A1AA"
                  fontSize="11px"
                  fontFamily="'Inter', sans-serif"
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
                  const bg = stat ? colorScale(stat.medianPricePerGb) : '#18181C';
                  const ink = stat ? getLegibleInkColor(bg) : '#52525B';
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
                        opacity: isDimmed ? 0.28 : 1,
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
                          ? `<div class="studio-tt-rows">
                               <div class="studio-tt-row"><span>Median</span><strong>${formatUsd(stat.medianPricePerGb, 2)}/GB</strong></div>
                               <div class="studio-tt-row"><span>Kits</span><strong>${stat.count.toLocaleString('en-US')}</strong></div>
                             </div>`
                          : `<div class="studio-tt-meta">No kits match active filters</div>`;
                        showHtmlTooltip(
                          event.clientX,
                          event.clientY,
                          `<div class="studio-tt-title">${escapeHtml(title)}</div>${body}`,
                        );
                      }}
                      onMouseLeave={hideTooltip}
                    >
                      <rect
                        width={bw}
                        height={bh}
                        rx={3}
                        fill={bg}
                        stroke={isSelected ? '#F4F4F5' : '#131316'}
                        strokeWidth={isSelected ? 2 : 1.5}
                      />
                      <text
                        x={bw / 2}
                        y={bh / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={ink}
                        fontSize={bw < 44 ? '10px' : '11px'}
                        fontWeight="600"
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {stat ? `$${stat.medianPricePerGb.toFixed(0)}` : '—'}
                      </text>
                    </g>
                  );
                }),
              )}

              {/* Separated SIM Column */}
              {showSimulation && (
                <g data-testid="sim-heatmap-column" style={{ pointerEvents: 'none' }}>
                  <line
                    x1={(xScale('SIM') ?? 0) + 3}
                    x2={(xScale('SIM') ?? 0) + 3}
                    y1={-4}
                    y2={plotH}
                    stroke="#2E2E35"
                    strokeWidth={1}
                  />
                  {ROWS.map((row) => {
                    const prediction = predictions.find(
                      (p) =>
                        p.generation === row.generation &&
                        p.market_segment === row.market_segment,
                    );
                    if (!prediction) return null;
                    const bg = colorScale(prediction.price_per_gb);
                    const bw = xScale.bandwidth();
                    const bh = yScale.bandwidth();
                    return (
                      <g
                        key={row.key}
                        transform={`translate(${(xScale('SIM') ?? 0) + simOffset},${yScale(row.key) ?? 0})`}
                      >
                        <rect
                          width={bw}
                          height={bh}
                          rx={3}
                          fill={bg}
                          stroke={SIM_ACCENT_COLOR}
                          strokeWidth={1.25}
                        />
                        <text
                          x={bw / 2}
                          y={bh / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={getLegibleInkColor(bg)}
                          fontSize={bw < 44 ? '10px' : '11px'}
                          fontWeight="600"
                          fontFamily="'JetBrains Mono', monospace"
                        >
                          ${prediction.price_per_gb.toFixed(0)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* 2025-S2 Crisis Inflection Marker */}
              <line
                x1={splitX}
                x2={splitX}
                y1={-24}
                y2={plotH + 4}
                stroke="#F4F4F5"
                strokeOpacity={0.78}
                strokeWidth={1.3}
                strokeDasharray="4,3"
                style={{ pointerEvents: 'none' }}
              />
              <text
                x={splitX}
                y={-30}
                textAnchor="middle"
                fill="#A1A1AA"
                fontSize="10.5px"
                fontWeight="600"
                fontFamily="'Inter', sans-serif"
                style={{ pointerEvents: 'none' }}
              >
                2025-S2 Inflection
              </text>
            </g>

            {/* Footer Fixed-Domain Color Scale Legend */}
            <g transform={`translate(${size.width - 178},${size.height - 18})`}>
              <text
                x={-8}
                y={8}
                textAnchor="end"
                fill="#A1A1AA"
                fontSize="10.5px"
                fontFamily="'JetBrains Mono', monospace"
              >
                ${domLo.toFixed(0)}
              </text>
              <rect
                width={116}
                height={8}
                rx={2}
                fill="url(#heatmap-legend-grad)"
                stroke="#26262B"
                strokeWidth={0.8}
              />
              <text
                x={124}
                y={8}
                textAnchor="start"
                fill="#A1A1AA"
                fontSize="10.5px"
                fontFamily="'JetBrains Mono', monospace"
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
