import { useEffect, useRef } from 'react';
import * as d3 from 'd3';

import { analyticsCoordinator } from '../../application/analyticsCoordinator';
import { recordCache } from '../../data/recordCache';
import { CRITICAL_INVENTORY_WEEKS, GENERATIONS } from '../../domain/constants';
import { hasFilterStateChanged } from '../../domain/filterUtils';
import type {
  DatasetMode,
  Generation,
  RamKit,
  ScatterTrajectoryMetric,
} from '../../domain/types';
import { useAnalyticsStore } from '../../state/useAnalyticsStore';
import {
  selectFilterState,
  selectInspectedId,
  useFilterStore,
} from '../../state/useFilterStore';
import {
  computeScatterAlpha,
  observeContainerSize,
  resetAndClearCanvas,
  setupHiDpiCanvas,
} from '../../viz/canvasUtils';
import {
  DARK_GEN_COLORS,
  DARK_HALO_STROKE,
  SCATTER_INACTIVE_FILL,
  SHORTAGE_STROKE,
  SHORTAGE_TINT,
  createCapacityRadiusScale,
  createSafeLogScale,
  formatLogTick,
} from '../../viz/scales';
import { hideTooltip, showKitTooltip } from '../../viz/tooltip';

const MARGIN = { top: 28, right: 18, bottom: 38, left: 54 };
const MAX_INVENTORY_WEEKS = 16.5;

interface ScatterQuadNode {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly kit: RamKit;
}

export function ScatterView() {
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

    let xScale: d3.ScaleLinear<number, number> | null = null;
    let yScale: d3.ScaleLogarithmic<number, number> | null = null;
    const rScale = createCapacityRadiusScale([2.4, 9.2]);

    let brushBehavior: d3.BrushBehavior<unknown> | null = null;
    let brushGroupEl: SVGGElement | null = null;

    // Geometry cache (never mutates RecordCache arrays!)
    let cachedMode: DatasetMode | null = null;
    let cachedRecords: readonly RamKit[] = [];
    let sortedIndices = new Int32Array(0);
    let px = new Float32Array(0);
    let py = new Float32Array(0);
    let pr = new Float32Array(0);
    let bgCanvas: HTMLCanvasElement | null = null;
    let bgCanvasDirty = true;
    let quadtree: d3.Quadtree<ScatterQuadNode> | null = null;

    // Pre-rendered offscreen circle sprites (eliminates 9,787 per-frame path tessellations
    // while preserving exact descending capacity_gb z-order).
    const createCircleSprite = (fill: string, stroke?: string): HTMLCanvasElement => {
      const s = 32;
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const sctx = c.getContext('2d');
      if (sctx) {
        sctx.beginPath();
        sctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
        sctx.fillStyle = fill;
        sctx.fill();
        if (stroke) {
          sctx.strokeStyle = stroke;
          sctx.lineWidth = 2;
          sctx.stroke();
        }
      }
      return c;
    };

    const sprites: Record<Generation, HTMLCanvasElement> = {
      DDR4: createCircleSprite(DARK_GEN_COLORS.DDR4, 'rgba(19, 19, 22, 0.65)'),
      DDR5: createCircleSprite(DARK_GEN_COLORS.DDR5, 'rgba(19, 19, 22, 0.65)'),
      'DDR6 (Preview)': createCircleSprite(
        DARK_GEN_COLORS['DDR6 (Preview)'],
        'rgba(19, 19, 22, 0.65)',
      ),
    };
    const inactiveSprite = createCircleSprite(SCATTER_INACTIVE_FILL);

    let rafId: number | null = null;
    let hoverRafId: number | null = null;
    let isBrushing = false;
    let pointerDownPt: [number, number] | null = null;

    const svg = d3.select(svgNode);
    let trajHaloSel: d3.Selection<SVGPathElement, Generation, SVGGElement, unknown> | null = null;
    let trajLineSel: d3.Selection<SVGPathElement, Generation, SVGGElement, unknown> | null = null;
    let focusRing: d3.Selection<SVGCircleElement, unknown, null, undefined> | null = null;

    const buildGeometryCache = (mode: DatasetMode) => {
      if (!xScale || !yScale || plotW <= 0 || plotH <= 0) return;
      const records = recordCache.getRecords(mode);
      cachedMode = mode;
      cachedRecords = records;

      const n = records.length;
      px = new Float32Array(n);
      py = new Float32Array(n);
      pr = new Float32Array(n);

      // Shallow index sort descending by capacity_gb so 512 GB kits never occlude 8 GB kits.
      const order = Array.from({ length: n }, (_, i) => i);
      order.sort((a, b) => records[b]!.capacity_gb - records[a]!.capacity_gb);
      sortedIndices = Int32Array.from(order);

      for (let i = 0; i < n; i += 1) {
        const kit = records[i]!;
        px[i] = xScale(kit.global_inventory_weeks);
        py[i] = yScale(kit.price_per_gb);
        pr[i] = rScale(kit.capacity_gb);
      }

      // Mark offscreen inactive layer dirty; bake lazily only when filtered.
      bgCanvasDirty = true;
    };

    const ensureBackgroundCanvas = () => {
      if (!bgCanvasDirty || cachedRecords.length === 0) return;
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
      for (let k = 0; k < n; k += 1) {
        const i = sortedIndices[k]!;
        const cr = pr[i]!;
        const d = cr * 2;
        bctx.drawImage(inactiveSprite, px[i]! - cr, py[i]! - cr, d, d);
      }
      bctx.restore();
    };

    const drawCanvas = (frameTime?: number) => {
      rafId = null;
      if (!ctx || !xScale || !yScale || plotW <= 0 || plotH <= 0 || !recordCache.isLoaded()) return;

      const filter = selectFilterState(useFilterStore.getState());
      if (cachedMode !== filter.datasetMode || cachedRecords.length === 0) {
        buildGeometryCache(filter.datasetMode);
      }

      const start = performance.now();
      const { mask, activeCount, totalCount } = recordCache.evaluateMask(filter);
      const maskMs = performance.now() - start;

      resetAndClearCanvas(ctx, cssW, cssH, dpr);

      if (activeCount < totalCount) {
        ensureBackgroundCanvas();
        if (bgCanvas) {
          ctx.drawImage(bgCanvas, 0, 0, cssW, cssH);
        }
      }

      const activeNodes: ScatterQuadNode[] = [];
      if (activeCount > 0) {
        const alpha = computeScatterAlpha(activeCount);

        ctx.save();
        ctx.translate(MARGIN.left, MARGIN.top);
        ctx.globalAlpha = alpha;

        for (let k = 0; k < totalCount; k += 1) {
          const i = sortedIndices[k]!;
          if (mask[i] !== 1) continue;
          const kit = cachedRecords[i]!;
          const cx = px[i]!;
          const cy = py[i]!;
          const cr = pr[i]!;
          const d = cr * 2;

          ctx.drawImage(sprites[kit.generation], cx - cr, cy - cr, d, d);
          activeNodes.push({ index: i, x: cx, y: cy, r: cr, kit });
        }
        ctx.restore();
      }

      // Build O(log n) screen-space quadtree over active visible points.
      quadtree = d3
        .quadtree<ScatterQuadNode>()
        .x((d) => d.x)
        .y((d) => d.y)
        .addAll(activeNodes);

      const renderMs = performance.now() - start;
      analyticsCoordinator.recordCanvasFrame(
        renderMs,
        maskMs,
        activeCount,
        totalCount,
        !useFilterStore.getState().isInteracting,
        frameTime,
      );
    };

    const scheduleCanvasDraw = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(drawCanvas);
    };

    const updateTrajectories = (trajectories: readonly ScatterTrajectoryMetric[]) => {
      if (!trajHaloSel || !trajLineSel || !xScale || !yScale) return;
      const byGen = new Map<Generation, ScatterTrajectoryMetric>();
      for (const t of trajectories) {
        byGen.set(t.generation, t);
      }

      const pathFor = (gen: Generation): string | null => {
        const t = byGen.get(gen);
        if (!t || !xScale || !yScale) return null;
        const x1 = xScale(t.inv2024);
        const y1 = yScale(t.price2024);
        const x2 = xScale(t.inv2026);
        const y2 = yScale(t.price2026);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 - 14;
        return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
      };

      trajHaloSel
        .attr('display', (gen) => (byGen.has(gen) ? null : 'none'))
        .attr('d', (gen) => pathFor(gen) ?? '');

      trajLineSel
        .attr('display', (gen) => (byGen.has(gen) ? null : 'none'))
        .attr('d', (gen) => pathFor(gen) ?? '');
    };

    const updateFocusRing = () => {
      if (!focusRing || !xScale || !yScale) return;
      const inspectedId = selectInspectedId(useFilterStore.getState());
      const kit = recordCache.getById(inspectedId);
      if (!kit) {
        focusRing.attr('display', 'none');
        return;
      }

      focusRing
        .attr('display', null)
        .attr('cx', xScale(kit.global_inventory_weeks))
        .attr('cy', yScale(kit.price_per_gb))
        .attr('r', rScale(kit.capacity_gb) + 3.5)
        .attr('fill', DARK_GEN_COLORS[kit.generation]);
    };

    const syncBrushFromStore = () => {
      if (!brushBehavior || !brushGroupEl || !xScale || !yScale) return;
      const box = useFilterStore.getState().box;
      const currentSel = d3.brushSelection(brushGroupEl) as
        | [[number, number], [number, number]]
        | null;

      if (!box) {
        if (currentSel) {
          d3.select(brushGroupEl).call(brushBehavior.move, null);
        }
        return;
      }

      const target: [[number, number], [number, number]] = [
        [xScale(box.x[1]), yScale(box.y[1])],
        [xScale(box.x[0]), yScale(box.y[0])],
      ];
      const differs =
        !currentSel ||
        Math.abs(currentSel[0][0] - target[0][0]) > 0.75 ||
        Math.abs(currentSel[0][1] - target[0][1]) > 0.75 ||
        Math.abs(currentSel[1][0] - target[1][0]) > 0.75 ||
        Math.abs(currentSel[1][1] - target[1][1]) > 0.75;

      if (differs) {
        d3.select(brushGroupEl).call(brushBehavior.move, target);
      }
    };

    const findHitPoint = (mx: number, my: number): ScatterQuadNode | null => {
      if (!quadtree || mx < 0 || mx > plotW || my < 0 || my > plotH) return null;
      const candidate = quadtree.find(mx, my, 14);
      if (!candidate) return null;
      const dist = Math.hypot(candidate.x - mx, candidate.y - my);
      return dist <= Math.max(6, candidate.r + 3.5) ? candidate : null;
    };

    const rebuildScene = (width: number, height: number) => {
      cssW = width;
      cssH = height;
      plotW = width - MARGIN.left - MARGIN.right;
      plotH = height - MARGIN.top - MARGIN.bottom;

      const surface = setupHiDpiCanvas(canvas, width, height);
      if (!surface || plotW <= 50 || plotH <= 40) return;
      ctx = surface.ctx;
      dpr = surface.dpr;

      const extents = recordCache.getGlobalExtents();
      const priceExt = extents.price_per_gb;
      xScale = d3.scaleLinear<number, number>().domain([MAX_INVENTORY_WEEKS, 0]).range([0, plotW]);
      yScale = createSafeLogScale([priceExt.min * 0.8, priceExt.max * 1.25], [plotH, 0]);

      svg.attr('width', width).attr('height', height).selectAll('*').remove();

      const defs = svg.append('defs');
      GENERATIONS.forEach((gen, idx) => {
        defs
          .append('marker')
          .attr('id', `scatter-arrow-${idx}`)
          .attr('viewBox', '0 -4 8 8')
          .attr('refX', 6)
          .attr('refY', 0)
          .attr('markerWidth', 5.5)
          .attr('markerHeight', 5.5)
          .attr('orient', 'auto')
          .append('path')
          .attr('d', 'M0,-3.5L7,0L0,3.5Z')
          .attr('fill', DARK_GEN_COLORS[gen]);
      });

      const rootG = svg
        .append('g')
        .attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

      // Critical Zone (<= 8 weeks) on the right side of the inverted X axis.
      const critX = xScale(CRITICAL_INVENTORY_WEEKS);
      rootG
        .append('rect')
        .attr('x', critX)
        .attr('y', 0)
        .attr('width', Math.max(0, plotW - critX))
        .attr('height', plotH)
        .attr('fill', SHORTAGE_TINT)
        .style('pointer-events', 'none');

      rootG
        .append('line')
        .attr('x1', critX)
        .attr('x2', critX)
        .attr('y1', -4)
        .attr('y2', plotH)
        .attr('stroke', SHORTAGE_STROKE)
        .attr('stroke-width', 1.25)
        .attr('stroke-dasharray', '4,3')
        .style('pointer-events', 'none');

      rootG
        .append('text')
        .attr('x', (critX + plotW) / 2)
        .attr('y', -10)
        .attr('text-anchor', 'middle')
        .attr('fill', SHORTAGE_STROKE)
        .attr('font-size', '11px')
        .attr('font-weight', '600')
        .attr('font-family', "'Inter', sans-serif")
        .style('pointer-events', 'none')
        .text('Critical Shortage (≤ 8 wks)');

      rootG
        .append('text')
        .attr('x', 4)
        .attr('y', -10)
        .attr('text-anchor', 'start')
        .attr('fill', '#A1A1AA')
        .attr('font-size', '11px')
        .attr('font-family', "'JetBrains Mono', monospace")
        .style('pointer-events', 'none')
        .text('2024 → 2026');

      // Subtle Graphite Gridlines
      rootG
        .append('g')
        .attr('class', 'scatter-grid')
        .attr('transform', `translate(0,${plotH})`)
        .call(
          d3
            .axisBottom(xScale)
            .ticks(6)
            .tickSize(-plotH)
            .tickFormat(() => ''),
        )
        .call((g) => {
          g.select('.domain').remove();
          g.selectAll('.tick line').attr('stroke', '#1F1F24');
        })
        .style('pointer-events', 'none');

      rootG
        .append('g')
        .attr('class', 'scatter-grid-y')
        .call(
          d3
            .axisLeft(yScale)
            .ticks(5)
            .tickSize(-plotW)
            .tickFormat(() => ''),
        )
        .call((g) => {
          g.select('.domain').remove();
          g.selectAll('.tick line').attr('stroke', '#1F1F24');
        })
        .style('pointer-events', 'none');

      const xAxisG = rootG
        .append('g')
        .attr('transform', `translate(0,${plotH})`)
        .call(d3.axisBottom(xScale).ticks(6))
        .style('pointer-events', 'none');

      const logFilterY = yScale.tickFormat(5, '~g');
      const yAxisG = rootG
        .append('g')
        .call(
          d3
            .axisLeft(yScale)
            .ticks(5)
            .tickFormat((d) => (logFilterY(Number(d)) ? `$${formatLogTick(Number(d))}` : '')),
        )
        .style('pointer-events', 'none');

      for (const ag of [xAxisG, yAxisG]) {
        ag.selectAll('.domain').attr('stroke', '#2E2E35');
        ag.selectAll('.tick line').attr('stroke', '#2E2E35');
        ag.selectAll('.tick text')
          .attr('fill', '#A1A1AA')
          .attr('font-size', '11px')
          .attr('font-family', "'JetBrains Mono', monospace");
      }

      rootG
        .append('text')
        .attr('x', plotW / 2)
        .attr('y', plotH + 31)
        .attr('text-anchor', 'middle')
        .attr('fill', '#A1A1AA')
        .attr('font-size', '11px')
        .attr('font-family', "'Inter', sans-serif")
        .style('pointer-events', 'none')
        .text('Global Inventory Weeks (stock depletion →)');

      rootG
        .append('text')
        .attr('transform', 'rotate(-90)')
        .attr('x', -plotH / 2)
        .attr('y', -40)
        .attr('text-anchor', 'middle')
        .attr('fill', '#A1A1AA')
        .attr('font-size', '11px')
        .attr('font-family', "'Inter', sans-serif")
        .style('pointer-events', 'none')
        .text('Price / GB (USD, log)');

      // 2D Brush (supports both drag-box and click-to-pin via quadtree)
      brushBehavior = d3
        .brush()
        .extent([
          [0, 0],
          [plotW, plotH],
        ])
        .on('start', (event: d3.D3BrushEvent<unknown>) => {
          if (!event.sourceEvent) return;
          isBrushing = true;
          const src = event.sourceEvent as MouseEvent;
          pointerDownPt = [src.clientX, src.clientY];
          hideTooltip();
        })
        .on('brush', (event: d3.D3BrushEvent<unknown>) => {
          if (!event.sourceEvent || !xScale || !yScale) return;
          const sel = event.selection as [[number, number], [number, number]] | null;
          if (!sel) {
            useFilterStore.getState().setBox(null, true);
            return;
          }
          const [[x0, y0], [x1, y1]] = sel;
          useFilterStore.getState().setBox(
            {
              x: [xScale.invert(x1), xScale.invert(x0)],
              y: [yScale.invert(y1), yScale.invert(y0)],
            },
            true,
          );
        })
        .on('end', (event: d3.D3BrushEvent<unknown>) => {
          if (!event.sourceEvent || !xScale || !yScale) return;
          isBrushing = false;
          const sel = event.selection as [[number, number], [number, number]] | null;
          const src = event.sourceEvent as MouseEvent;
          const moved =
            pointerDownPt !== null
              ? Math.hypot(src.clientX - pointerDownPt[0], src.clientY - pointerDownPt[1])
              : 999;
          pointerDownPt = null;

          if (!sel) {
            // Check if this was a crisp click on a circle (pin) vs empty-space brush clear.
            if (moved < 4) {
              const [mx, my] = d3.pointer(src, rootG.node());
              const hit = findHitPoint(mx, my);
              if (hit) {
                useFilterStore.getState().togglePin(hit.kit.kit_id);
                // Re-sync existing box if there was one so clicking a dot doesn't wipe the box.
                syncBrushFromStore();
                return;
              }
            }
            useFilterStore.getState().setBox(null, false);
            return;
          }

          const [[x0, y0], [x1, y1]] = sel;
          useFilterStore.getState().setBox(
            {
              x: [xScale.invert(x1), xScale.invert(x0)],
              y: [yScale.invert(y1), yScale.invert(y0)],
            },
            false,
          );
        });

      const brushG = rootG
        .append('g')
        .attr('class', 'scatter-brush')
        .call(brushBehavior);

      brushGroupEl = brushG.node();

      // Quadtree hover on the brush overlay
      brushG
        .on('mousemove', (event: MouseEvent) => {
          if (isBrushing) return;
          const [mx, my] = d3.pointer(event, rootG.node());
          if (hoverRafId !== null) return;
          hoverRafId = requestAnimationFrame(() => {
            hoverRafId = null;
            const hit = findHitPoint(mx, my);
            useFilterStore.getState().setHover(hit ? hit.kit.kit_id : null);
            if (hit) {
              showKitTooltip(event.clientX, event.clientY, hit.kit);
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
        });

      // 2024 -> 2026 trajectory arrows (pointer-events: none so brush/hover work seamlessly)
      const trajG = rootG.append('g').style('pointer-events', 'none');
      trajHaloSel = trajG
        .selectAll<SVGPathElement, Generation>('path.scatter-traj-halo')
        .data([...GENERATIONS])
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', DARK_HALO_STROKE)
        .attr('stroke-width', 4.8)
        .attr('stroke-opacity', 0.9)
        .attr('stroke-linecap', 'round');

      trajLineSel = trajG
        .selectAll<SVGPathElement, Generation>('path.scatter-traj')
        .data([...GENERATIONS])
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', (gen) => DARK_GEN_COLORS[gen])
        .attr('stroke-width', 2.4)
        .attr('stroke-linecap', 'round')
        .attr('marker-end', (_, idx) => `url(#scatter-arrow-${idx})`);

      // Highlight ring for pinnedId ?? hoverId
      focusRing = rootG
        .append('circle')
        .attr('stroke', '#F4F4F5')
        .attr('stroke-width', 2.5)
        .attr('fill-opacity', 0.95)
        .attr('display', 'none')
        .style('pointer-events', 'none');

      buildGeometryCache(useFilterStore.getState().datasetMode);
      syncBrushFromStore();
      drawCanvas();
      updateTrajectories(useAnalyticsStore.getState().scatterTrajectories);
      updateFocusRing();
    };

    const stopResize = observeContainerSize(container, rebuildScene);

    const unsubFilter = useFilterStore.subscribe((state, prev) => {
      const filterChanged = hasFilterStateChanged(state, prev);

      if (filterChanged) {
        if (state.box !== prev.box) {
          syncBrushFromStore();
        }
        scheduleCanvasDraw();
      }

      if (state.hoverId !== prev.hoverId || state.pinnedId !== prev.pinnedId) {
        updateFocusRing();
      }
    });

    const unsubAnalytics = useAnalyticsStore.subscribe((state, prev) => {
      if (state.bootStatus === 'ready' && prev.bootStatus !== 'ready' && cssW > 0 && cssH > 0) {
        rebuildScene(cssW, cssH);
      }
      if (state.scatterTrajectories !== prev.scatterTrajectories) {
        updateTrajectories(state.scatterTrajectories);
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
    <section data-testid="view-scatter" className="studio-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-index">02</span>
          <h2>Inventory × Price</h2>
          <span className="panel-instruction">
            Brush to filter · Circle size shows capacity
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={canvasRef} className="absolute inset-0 block" />
        <svg ref={svgRef} className="absolute inset-0 block select-none" />
      </div>
    </section>
  );
}
