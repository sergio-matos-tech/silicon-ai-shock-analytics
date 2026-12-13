import { useEffect, useRef } from 'react';
import * as d3 from 'd3';

import { analyticsCoordinator } from '../../data/analyticsCoordinator';
import { recordCache } from '../../data/recordCache';
import { GENERATIONS, PCP_AXES } from '../../domain/constants';
import type {
  DatasetMode,
  Generation,
  GenerationMedianMetric,
  PcpAxisKey,
  RamKit,
} from '../../domain/types';
import { useAnalyticsStore } from '../../state/useAnalyticsStore';
import {
  selectFilterState,
  selectInspectedId,
  useFilterStore,
} from '../../state/useFilterStore';
import {
  computeAdaptiveAlpha,
  observeContainerSize,
  resetAndClearCanvas,
  setupHiDpiCanvas,
} from '../../viz/canvasUtils';
import {
  DARK_GEN_COLORS,
  DARK_HALO_STROKE,
  PCP_INACTIVE_STROKE,
  PCP_INACTIVE_STROKE_STRATIFIED,
  createSafeLogScale,
  formatLogTick,
} from '../../viz/scales';
import { hideTooltip, showKitTooltip } from '../../viz/tooltip';

interface PcpAxisConfig {
  readonly key: PcpAxisKey;
  readonly label: string;
  readonly log?: boolean;
  readonly format?: (v: number) => string;
}

const AXIS_CONFIGS: readonly PcpAxisConfig[] = [
  {
    key: 'fab_utilization_rate',
    label: 'Fab Util (%)',
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'global_inventory_weeks',
    label: 'Inventory (wks)',
    format: (v) => `${Math.round(v)}`,
  },
  {
    key: 'speed_mts',
    label: 'Speed (MT/s)',
    format: (v) => `${Math.round(v / 1000)}k`,
  },
  {
    key: 'true_latency_ns',
    label: 'Latency (ns)',
    format: (v) => `${Math.round(v)}`,
  },
  {
    key: 'price_per_gb',
    label: 'Price ($/GB)',
    log: true,
  },
  {
    key: 'bandwidth_per_dollar',
    label: 'BW / $ (MB/s)',
    log: true,
  },
];

const MARGIN = { top: 30, right: 44, bottom: 14, left: 52 };
const NUM_AXES = AXIS_CONFIGS.length;

type VerticalScale =
  | d3.ScaleLinear<number, number>
  | d3.ScaleLogarithmic<number, number>;

export function ParallelCoordinatesView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const svgNode = svgRef.current;
    if (!container || !canvas || !svgNode) return;

    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let ctx: CanvasRenderingContext2D | null = null;
    let plotW = 0;
    let plotH = 0;

    let xPositions: number[] = [];
    let yScales: Record<PcpAxisKey, VerticalScale> | null = null;
    let brushes: Partial<Record<PcpAxisKey, d3.BrushBehavior<unknown>>> = {};
    let brushGroups: Partial<Record<PcpAxisKey, SVGGElement>> = {};

    // Cached typed geometry + static inactive offscreen canvas
    let cachedMode: DatasetMode | null = null;
    let cachedRecords: readonly RamKit[] = [];
    let yCoords = new Float32Array(0);
    let genCodes = new Uint8Array(0); // 0=DDR4, 1=DDR5, 2=DDR6
    let lastMask: Uint8Array = new Uint8Array(0);
    let bgCanvas: HTMLCanvasElement | null = null;
    let bgCanvasDirty = true;

    let rafId: number | null = null;
    let hoverRafId: number | null = null;
    let isBrushDragging = false;

    const svg = d3.select(svgNode);
    let backboneHaloSel: d3.Selection<SVGPathElement, Generation, SVGGElement, unknown> | null =
      null;
    let backboneLineSel: d3.Selection<SVGPathElement, Generation, SVGGElement, unknown> | null =
      null;
    let focusHaloPath: d3.Selection<SVGPathElement, unknown, null, undefined> | null = null;
    let focusLinePath: d3.Selection<SVGPathElement, unknown, null, undefined> | null = null;

    const genToCode = (g: Generation): number =>
      g === 'DDR4' ? 0 : g === 'DDR5' ? 1 : 2;

    const buildGeometryCache = (mode: DatasetMode) => {
      if (!yScales || plotW <= 0 || plotH <= 0) return;
      const records = recordCache.getRecords(mode);
      cachedMode = mode;
      cachedRecords = records;

      const n = records.length;
      yCoords = new Float32Array(n * NUM_AXES);
      genCodes = new Uint8Array(n);

      for (let i = 0; i < n; i += 1) {
        const kit = records[i]!;
        genCodes[i] = genToCode(kit.generation);
        const offset = i * NUM_AXES;
        for (let a = 0; a < NUM_AXES; a += 1) {
          const key = PCP_AXES[a]!;
          yCoords[offset + a] = yScales[key](kit[key]);
        }
      }

      // Mark offscreen inactive canvas dirty; bake lazily only when rows are filtered out.
      bgCanvasDirty = true;
    };

    const ensureBackgroundCanvas = () => {
      if (!bgCanvasDirty || !cachedMode || cachedRecords.length === 0) return;
      bgCanvasDirty = false;
      if (!bgCanvas) {
        bgCanvas = document.createElement('canvas');
      }
      const bgSurface = setupHiDpiCanvas(bgCanvas, cssW, cssH);
      if (!bgSurface) return;
      const bctx = bgSurface.ctx;
      const n = cachedRecords.length;
      bctx.save();
      bctx.translate(MARGIN.left, MARGIN.top);
      bctx.strokeStyle =
        cachedMode === 'stratified' ? PCP_INACTIVE_STROKE_STRATIFIED : PCP_INACTIVE_STROKE;
      bctx.lineWidth = cachedMode === 'stratified' ? 1.0 : 0.75;
      bctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const offset = i * NUM_AXES;
        bctx.moveTo(xPositions[0]!, yCoords[offset]!);
        for (let a = 1; a < NUM_AXES; a += 1) {
          bctx.lineTo(xPositions[a]!, yCoords[offset + a]!);
        }
      }
      bctx.stroke();
      bctx.restore();
    };

    const drawCanvas = () => {
      rafId = null;
      if (!ctx || !yScales || plotW <= 0 || plotH <= 0 || !recordCache.isLoaded()) return;

      const filter = selectFilterState(useFilterStore.getState());
      if (cachedMode !== filter.datasetMode || cachedRecords.length === 0) {
        buildGeometryCache(filter.datasetMode);
      }

      const start = performance.now();
      const { mask, activeCount, totalCount } = recordCache.evaluateMask(filter);
      const maskMs = performance.now() - start;
      lastMask = mask;

      resetAndClearCanvas(ctx, cssW, cssH, dpr);

      // Lazily bake and draw inactive background only when rows are filtered out.
      if (activeCount < totalCount) {
        ensureBackgroundCanvas();
        if (bgCanvas) {
          ctx.drawImage(bgCanvas, 0, 0, cssW, cssH);
        }
      }

      // Draw active filtered lines batched into 3 generation paths.
      if (activeCount > 0) {
        const alpha = computeAdaptiveAlpha(activeCount);
        const lineWidth = activeCount <= 350 ? 1.2 : activeCount <= 1500 ? 1.0 : 0.85;

        ctx.save();
        ctx.translate(MARGIN.left, MARGIN.top);
        ctx.lineWidth = lineWidth;
        ctx.globalAlpha = alpha;
        ctx.lineJoin = 'bevel';

        for (let gCode = 0; gCode < GENERATIONS.length; gCode += 1) {
          const gen = GENERATIONS[gCode]!;
          ctx.strokeStyle = DARK_GEN_COLORS[gen];
          ctx.beginPath();
          let hasAny = false;
          for (let i = 0; i < totalCount; i += 1) {
            if (mask[i] !== 1 || genCodes[i] !== gCode) continue;
            hasAny = true;
            const offset = i * NUM_AXES;
            ctx.moveTo(xPositions[0]!, yCoords[offset]!);
            for (let a = 1; a < NUM_AXES; a += 1) {
              ctx.lineTo(xPositions[a]!, yCoords[offset + a]!);
            }
          }
          if (hasAny) ctx.stroke();
        }

        ctx.restore();
      }

      const renderMs = performance.now() - start;
      analyticsCoordinator.recordCanvasFrame(
        renderMs,
        maskMs,
        activeCount,
        totalCount,
        !useFilterStore.getState().isInteracting,
      );
    };

    const scheduleCanvasDraw = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(drawCanvas);
    };

    const updateMediansOverlay = (medians: readonly GenerationMedianMetric[]) => {
      if (!backboneHaloSel || !backboneLineSel || !yScales) return;
      const byGen = new Map<Generation, GenerationMedianMetric>();
      for (const m of medians) {
        if (m.count > 0) byGen.set(m.generation, m);
      }

      const lineGen = d3.line<[number, number]>();
      const buildPath = (gen: Generation): string | null => {
        const m = byGen.get(gen);
        if (!m || !yScales) return null;
        const pts: [number, number][] = AXIS_CONFIGS.map((axis, idx) => [
          xPositions[idx]!,
          yScales![axis.key](m[axis.key]),
        ]);
        return lineGen(pts);
      };

      backboneHaloSel
        .attr('display', (gen) => (byGen.has(gen) ? null : 'none'))
        .attr('d', (gen) => buildPath(gen) ?? '');

      backboneLineSel
        .attr('display', (gen) => (byGen.has(gen) ? null : 'none'))
        .attr('d', (gen) => buildPath(gen) ?? '');
    };

    const updateFocusPolyline = () => {
      if (!focusHaloPath || !focusLinePath || !yScales) return;
      const inspectedId = selectInspectedId(useFilterStore.getState());
      const kit = recordCache.getById(inspectedId);
      if (!kit) {
        focusHaloPath.attr('display', 'none');
        focusLinePath.attr('display', 'none');
        return;
      }

      const lineGen = d3.line<[number, number]>();
      const pts: [number, number][] = AXIS_CONFIGS.map((axis, idx) => [
        xPositions[idx]!,
        yScales![axis.key](kit[axis.key]),
      ]);
      const d = lineGen(pts) ?? '';
      const color = DARK_GEN_COLORS[kit.generation];

      focusHaloPath.attr('display', null).attr('d', d);
      focusLinePath.attr('display', null).attr('d', d).attr('stroke', color);
    };

    const syncBrushesFromStore = () => {
      if (!yScales) return;
      const pcp = useFilterStore.getState().pcp;
      for (const axis of AXIS_CONFIGS) {
        const groupEl = brushGroups[axis.key];
        const brush = brushes[axis.key];
        if (!groupEl || !brush) continue;

        const range = pcp[axis.key];
        const currentSel = d3.brushSelection(groupEl) as [number, number] | null;

        if (!range) {
          if (currentSel) {
            d3.select(groupEl).call(brush.move, null);
          }
        } else {
          const scale = yScales[axis.key];
          const target: [number, number] = [scale(range[1]), scale(range[0])];
          const differs =
            !currentSel ||
            Math.abs(currentSel[0] - target[0]) > 0.75 ||
            Math.abs(currentSel[1] - target[1]) > 0.75;
          if (differs) {
            d3.select(groupEl).call(brush.move, target);
          }
        }
      }
    };

    const hitTestNearestLine = (mx: number, my: number): RamKit | null => {
      if (mx < 0 || mx > plotW || my < 0 || my > plotH || cachedRecords.length === 0) {
        return null;
      }
      // Locate segment [segIdx, segIdx + 1] containing mx.
      let segIdx = 0;
      for (let a = 0; a < NUM_AXES - 1; a += 1) {
        if (mx >= xPositions[a]! && mx <= xPositions[a + 1]!) {
          segIdx = a;
          break;
        }
      }
      const x0 = xPositions[segIdx]!;
      const x1 = xPositions[segIdx + 1]!;
      const t = x1 > x0 ? (mx - x0) / (x1 - x0) : 0;

      let bestIdx = -1;
      let bestDist = 11; // 11px vertical tolerance
      const n = cachedRecords.length;

      for (let i = 0; i < n; i += 1) {
        if (lastMask[i] !== 1) continue;
        const offset = i * NUM_AXES;
        const y0 = yCoords[offset + segIdx]!;
        const y1 = yCoords[offset + segIdx + 1]!;
        const lineY = y0 + t * (y1 - y0);
        const dist = Math.abs(my - lineY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      return bestIdx >= 0 ? cachedRecords[bestIdx]! : null;
    };

    const rebuildScene = (width: number, height: number) => {
      cssW = width;
      cssH = height;
      plotW = width - MARGIN.left - MARGIN.right;
      plotH = height - MARGIN.top - MARGIN.bottom;

      const surface = setupHiDpiCanvas(canvas, width, height);
      if (!surface || plotW <= 60 || plotH <= 40) return;
      ctx = surface.ctx;
      dpr = surface.dpr;

      const extents = recordCache.getGlobalExtents();
      const xScale = d3
        .scalePoint<PcpAxisKey>()
        .domain(AXIS_CONFIGS.map((a) => a.key))
        .range([0, plotW]);

      xPositions = AXIS_CONFIGS.map((a) => xScale(a.key) ?? 0);

      const nextScales = {} as Record<PcpAxisKey, VerticalScale>;
      for (const axis of AXIS_CONFIGS) {
        const ext = extents[axis.key];
        if (axis.log) {
          nextScales[axis.key] = createSafeLogScale([ext.min, ext.max], [plotH, 0]);
        } else {
          nextScales[axis.key] = d3
            .scaleLinear<number, number>()
            .domain([ext.min, ext.max])
            .range([plotH, 0])
            .nice();
        }
      }
      yScales = nextScales;

      // Rebuild SVG overlay cleanly
      svg.attr('width', width).attr('height', height).selectAll('*').remove();

      const rootG = svg
        .append('g')
        .attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

      // Invisible hit-plane behind brushes for closest-segment hover & click-to-pin.
      rootG
        .append('rect')
        .attr('class', 'pcp-hit-plane')
        .attr('width', plotW)
        .attr('height', plotH)
        .attr('fill', 'transparent')
        .style('cursor', 'crosshair')
        .on('mousemove', (event: MouseEvent) => {
          if (isBrushDragging) return;
          const [mx, my] = d3.pointer(event, rootG.node());
          if (hoverRafId !== null) return;
          hoverRafId = requestAnimationFrame(() => {
            hoverRafId = null;
            const hit = hitTestNearestLine(mx, my);
            useFilterStore.getState().setHover(hit ? hit.kit_id : null);
            if (hit) {
              showKitTooltip(event.clientX, event.clientY, hit);
            } else {
              hideTooltip();
            }
          });
        })
        .on('mouseleave', () => {
          if (hoverRafId !== null) {
            cancelAnimationFrame(hoverRafId);
            hoverRafId = null;
          }
          useFilterStore.getState().setHover(null);
          hideTooltip();
        })
        .on('click', (event: MouseEvent) => {
          if (isBrushDragging) return;
          const [mx, my] = d3.pointer(event, rootG.node());
          const hit = hitTestNearestLine(mx, my);
          if (hit) {
            useFilterStore.getState().togglePin(hit.kit_id);
          }
        });

      // Dynamic generation median backbones (with dark halo)
      const backboneG = rootG.append('g').style('pointer-events', 'none');
      backboneHaloSel = backboneG
        .selectAll<SVGPathElement, Generation>('path.pcp-median-halo')
        .data([...GENERATIONS])
        .join('path')
        .attr('class', 'pcp-median-halo')
        .attr('fill', 'none')
        .attr('stroke', DARK_HALO_STROKE)
        .attr('stroke-width', 4)
        .attr('stroke-linecap', 'round')
        .attr('stroke-linejoin', 'round')
        .attr('stroke-opacity', 0.9);

      backboneLineSel = backboneG
        .selectAll<SVGPathElement, Generation>('path.pcp-median-line')
        .data([...GENERATIONS])
        .join('path')
        .attr('class', 'pcp-median-line')
        .attr('fill', 'none')
        .attr('stroke', (gen) => DARK_GEN_COLORS[gen])
        .attr('stroke-width', 2.4)
        .attr('stroke-linecap', 'round')
        .attr('stroke-linejoin', 'round');

      // Highlighted polyline for pinnedId ?? hoverId
      const focusG = rootG.append('g').style('pointer-events', 'none');
      focusHaloPath = focusG
        .append('path')
        .attr('fill', 'none')
        .attr('stroke', '#f8fafc')
        .attr('stroke-width', 4.6)
        .attr('stroke-opacity', 0.85)
        .attr('stroke-linecap', 'round')
        .attr('stroke-linejoin', 'round')
        .attr('display', 'none');

      focusLinePath = focusG
        .append('path')
        .attr('fill', 'none')
        .attr('stroke-width', 2.4)
        .attr('stroke-linecap', 'round')
        .attr('stroke-linejoin', 'round')
        .attr('display', 'none');

      // Axes + constrained 24px brushY tracks
      brushes = {};
      brushGroups = {};

      const axisG = rootG
        .selectAll<SVGGElement, PcpAxisConfig>('g.pcp-axis')
        .data([...AXIS_CONFIGS])
        .join('g')
        .attr('class', 'pcp-axis')
        .attr('transform', (a) => `translate(${xScale(a.key) ?? 0},0)`);

      axisG.each(function (axis) {
        const scale = nextScales[axis.key];
        const d3Axis = d3.axisLeft(scale);
        if (axis.log) {
          const filterFmt = scale.tickFormat(5, '~g');
          d3Axis
            .ticks(5)
            .tickFormat((d) => (filterFmt(Number(d)) ? formatLogTick(Number(d)) : ''));
        } else {
          d3Axis.ticks(5).tickFormat((d) => (axis.format ? axis.format(Number(d)) : String(d)));
        }

        const sel = d3.select(this);
        sel.call(d3Axis);
        sel.selectAll('.domain').attr('stroke', '#D4D4D8').attr('stroke-width', 1.2);
        sel.selectAll('.tick line').attr('stroke', '#D4D4D8');
        sel
          .selectAll('.tick text')
          .attr('fill', '#3F3F46')
          .attr('font-size', '10px')
          .attr('font-family', 'IBM Plex Mono, monospace')
          .style('paint-order', 'stroke')
          .style('stroke', '#FFFFFF')
          .style('stroke-width', '3px')
          .style('stroke-linejoin', 'round');

        sel
          .append('text')
          .attr('y', -12)
          .attr('text-anchor', 'middle')
          .attr('fill', '#18181B')
          .attr('font-size', '11px')
          .attr('font-weight', '600')
          .text(axis.label);

        const brush = d3
          .brushY()
          .extent([
            [-12, 0],
            [12, plotH],
          ])
          .on('start', (event: d3.D3BrushEvent<unknown>) => {
            if (!event.sourceEvent) return;
            isBrushDragging = true;
            hideTooltip();
          })
          .on('brush', (event: d3.D3BrushEvent<unknown>) => {
            if (!event.sourceEvent) return;
            const selection = event.selection as [number, number] | null;
            if (!selection) {
              useFilterStore.getState().setPcp(axis.key, null, true);
            } else {
              useFilterStore
                .getState()
                .setPcp(axis.key, [scale.invert(selection[1]), scale.invert(selection[0])], true);
            }
          })
          .on('end', (event: d3.D3BrushEvent<unknown>) => {
            if (!event.sourceEvent) return;
            isBrushDragging = false;
            const selection = event.selection as [number, number] | null;
            if (!selection) {
              useFilterStore.getState().setPcp(axis.key, null, false);
            } else {
              useFilterStore
                .getState()
                .setPcp(axis.key, [scale.invert(selection[1]), scale.invert(selection[0])], false);
            }
          });

        const brushG = sel.append('g').attr('class', 'pcp-brush').call(brush);
        brushes[axis.key] = brush;
        brushGroups[axis.key] = brushG.node()!;
      });

      buildGeometryCache(useFilterStore.getState().datasetMode);
      syncBrushesFromStore();
      drawCanvas();
      updateMediansOverlay(useAnalyticsStore.getState().generationMedians);
      updateFocusPolyline();
    };

    const stopResize = observeContainerSize(container, rebuildScene);

    const unsubFilter = useFilterStore.subscribe((state, prev) => {
      const filterChanged =
        state.datasetMode !== prev.datasetMode ||
        state.pcp !== prev.pcp ||
        state.box !== prev.box ||
        state.cell !== prev.cell ||
        state.gen !== prev.gen ||
        state.segment !== prev.segment;

      if (filterChanged) {
        if (state.pcp !== prev.pcp) {
          syncBrushesFromStore();
        }
        scheduleCanvasDraw();
      }

      if (state.hoverId !== prev.hoverId || state.pinnedId !== prev.pinnedId) {
        updateFocusPolyline();
      }
    });

    const unsubAnalytics = useAnalyticsStore.subscribe((state, prev) => {
      if (state.bootStatus === 'ready' && prev.bootStatus !== 'ready' && cssW > 0 && cssH > 0) {
        rebuildScene(cssW, cssH);
      }
      if (state.generationMedians !== prev.generationMedians) {
        updateMediansOverlay(state.generationMedians);
      }
    });

    return () => {
      stopResize();
      unsubFilter();
      unsubAnalytics();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (hoverRafId !== null) cancelAnimationFrame(hoverRafId);
      hideTooltip();
    };
  }, []);

  return (
    <section
      data-testid="view-pcp"
      className="editorial-panel"
    >
      <div className="panel-heading"><div><span className="panel-index">01</span><h2>Parallel Coordinates</h2><span className="panel-instruction">Drag an axis to filter · Bold lines show generation medians</span></div></div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={canvasRef} className="absolute inset-0 block" />
        <svg ref={svgRef} className="absolute inset-0 block select-none" />
      </div>
    </section>
  );
}
