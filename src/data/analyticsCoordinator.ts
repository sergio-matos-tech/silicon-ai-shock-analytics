import type { FilterState } from '../domain/types';
import {
  useAnalyticsStore,
  type AnalyticsSnapshot,
} from '../state/useAnalyticsStore';
import { selectFilterState, useFilterStore } from '../state/useFilterStore';
import { ramRepository, type RamRepository } from './ramRepository';

export interface AnalyticsCoordinatorOptions {
  readonly repository?: RamRepository;
  readonly throttleMs?: number;
  readonly onSnapshot?: (snapshot: AnalyticsSnapshot) => void;
  readonly onQueryStateChange?: (isQuerying: boolean) => void;
  readonly onError?: (message: string) => void;
}

const DEFAULT_THROTTLE_MS = 80;
const HUD_UPDATE_MIN_INTERVAL_MS = 100;

/**
 * Coordinates race-safe DuckDB-WASM analytical queries with trailing throttling
 * during continuous brush drags and immediate execution on drag end / discrete clicks.
 *
 * Every changed filter invalidates older batches through a monotonic `queryVersion` so
 * out-of-order or superseded async SQL responses are silently discarded.
 */
export class AnalyticsCoordinator {
  private readonly repository: RamRepository;
  private readonly throttleMs: number;
  private readonly onSnapshot: (snapshot: AnalyticsSnapshot) => void;
  private readonly onQueryStateChange: (isQuerying: boolean) => void;
  private readonly onError: (message: string) => void;

  private queryVersion = 0;
  private throttleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDispatchTime = 0;
  private pendingFilter: FilterState | null = null;
  private unsubscribeFilter: (() => void) | null = null;
  private started = false;

  // Rolling Canvas render & FPS tracker
  private frameTimestamps: number[] = [];
  private lastHudPushTime = 0;
  private latestRenderMs = 0;

  constructor(options: AnalyticsCoordinatorOptions = {}) {
    this.repository = options.repository ?? ramRepository;
    this.throttleMs = options.throttleMs ?? DEFAULT_THROTTLE_MS;
    this.onSnapshot =
      options.onSnapshot ??
      ((snapshot) => useAnalyticsStore.getState().applyAnalyticsSnapshot(snapshot));
    this.onQueryStateChange =
      options.onQueryStateChange ??
      ((isQuerying) => useAnalyticsStore.getState().setQuerying(isQuerying));
    this.onError =
      options.onError ??
      ((message) => useAnalyticsStore.getState().setQueryError(message));
  }

  getCurrentVersion(): number {
    return this.queryVersion;
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this.unsubscribeFilter = useFilterStore.subscribe((state, prev) => {
      const filterChanged =
        state.datasetMode !== prev.datasetMode ||
        state.pcp !== prev.pcp ||
        state.box !== prev.box ||
        state.cell !== prev.cell ||
        state.gen !== prev.gen ||
        state.segment !== prev.segment ||
        (prev.isInteracting && !state.isInteracting);

      if (!filterChanged) return;
      this.schedule(selectFilterState(state), state.isInteracting);
    });

    // Run initial query immediately for the current filter state.
    const initial = useFilterStore.getState();
    this.schedule(selectFilterState(initial), false);
  }

  stop(): void {
    this.started = false;
    if (this.unsubscribeFilter) {
      this.unsubscribeFilter();
      this.unsubscribeFilter = null;
    }
    if (this.throttleTimer !== null) {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }
    this.pendingFilter = null;
    // Invalidate any in-flight queries.
    this.queryVersion += 1;
  }

  /**
   * Schedules a DuckDB-WASM analytical batch.
   * - `isInteracting = true`: ~80ms trailing throttle during drag.
   * - `isInteracting = false`: immediate execution (canceling pending timer).
   */
  schedule(filter: FilterState, isInteracting: boolean): void {
    // Invalidate in-flight work immediately, including while a new drag is
    // waiting for the trailing timer. Dispatch alone is too late.
    this.queryVersion += 1;
    if (!isInteracting) {
      if (this.throttleTimer !== null) {
        clearTimeout(this.throttleTimer);
        this.throttleTimer = null;
      }
      this.pendingFilter = null;
      void this.execute(filter);
      return;
    }

    const now = performance.now();
    const elapsed = now - this.lastDispatchTime;

    if (elapsed >= this.throttleMs && this.throttleTimer === null) {
      void this.execute(filter);
      return;
    }

    this.pendingFilter = filter;
    if (this.throttleTimer === null) {
      const delay = Math.max(0, this.throttleMs - elapsed);
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        const queued = this.pendingFilter;
        this.pendingFilter = null;
        if (queued) {
          void this.execute(queued);
        }
      }, delay);
    }
  }

  async execute(filter: FilterState): Promise<boolean> {
    const version = ++this.queryVersion;
    this.lastDispatchTime = performance.now();
    this.onQueryStateChange(true);

    try {
      const start = performance.now();
      const [summaryRes, heatmapRes, glyphRes, mediansRes, trajectoriesRes] =
        await Promise.all([
          this.repository.getSummaryMetrics(filter),
          this.repository.getHeatmapMetrics(filter),
          this.repository.getGlyphMetrics(filter),
          this.repository.getGenerationMedians(filter),
          this.repository.getScatterTrajectories(filter),
        ]);

      // Race-safety guard: discard stale out-of-order response.
      if (version !== this.queryVersion) {
        return false;
      }

      const sqlLatencyMs = Math.max(
        performance.now() - start,
        summaryRes.latencyMs,
      );

      this.onSnapshot({
        summary: summaryRes.data,
        heatmapCells: heatmapRes.data,
        glyphs: glyphRes.data,
        generationMedians: mediansRes.data,
        scatterTrajectories: trajectoriesRes.data,
        sqlLatencyMs,
        sqlBreakdown: {
          summaryMs: summaryRes.latencyMs,
          heatmapMs: heatmapRes.latencyMs,
          glyphsMs: glyphRes.latencyMs,
          mediansMs: mediansRes.latencyMs,
          trajectoriesMs: trajectoriesRes.latencyMs,
        },
      });
      if (new URLSearchParams(globalThis.location?.search ?? '').has('diagnostics')) {
        globalThis.dispatchEvent(new CustomEvent('silicon-sql', { detail: { sqlLatencyMs } }));
      }
      return true;
    } catch (err) {
      if (version !== this.queryVersion) {
        return false;
      }
      this.onError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  /**
   * Records a Canvas frame render duration and updates rolling FPS telemetry
   * without spamming React re-renders on every frame.
   */
  recordCanvasFrame(
    renderMs: number,
    maskMs: number,
    activeCount?: number,
    totalCount?: number,
    forceFlush = false,
  ): void {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('diagnostics')) {
      globalThis.dispatchEvent(new CustomEvent('silicon-frame', { detail: { maskMs, renderMs } }));
    }
    const now = performance.now();
    this.latestRenderMs = renderMs;
    this.frameTimestamps.push(now);

    // Keep rolling 1-second window for FPS calculation.
    const cutoff = now - 1000;
    while (this.frameTimestamps.length > 0 && this.frameTimestamps[0]! < cutoff) {
      this.frameTimestamps.shift();
    }

    if (!forceFlush && now - this.lastHudPushTime < HUD_UPDATE_MIN_INTERVAL_MS) {
      return;
    }
    this.lastHudPushTime = now;

    let fps: number | null = null;
    if (this.frameTimestamps.length >= 2) {
      const span =
        this.frameTimestamps[this.frameTimestamps.length - 1]! -
        this.frameTimestamps[0]!;
      if (span > 0) {
        fps = Math.min(120, Math.round(((this.frameTimestamps.length - 1) * 1000) / span));
      }
    }

    useAnalyticsStore.getState().setRenderTelemetry({
      canvasRenderMs: this.latestRenderMs,
      maskMs,
      fps,
      activeCount,
      totalCount,
    });
  }
}

export const analyticsCoordinator = new AnalyticsCoordinator();
