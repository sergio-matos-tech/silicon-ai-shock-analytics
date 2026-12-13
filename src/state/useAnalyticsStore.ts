import { create } from 'zustand';

import type { DuckDbBootTelemetry } from '../data/duckdbClient';
import type {
  DatasetManifest,
  GenerationMedianMetric,
  GlyphMetric,
  HeatmapCellMetric,
  NumericRange,
  ScatterTrajectoryMetric,
  SummaryMetrics,
} from '../domain/types';

export type BootStatus = 'booting' | 'ready' | 'error';

export interface SqlQueryBreakdown {
  readonly summaryMs: number;
  readonly heatmapMs: number;
  readonly glyphsMs: number;
  readonly mediansMs: number;
  readonly trajectoriesMs: number;
}

export interface AnalyticsSnapshot {
  readonly summary: SummaryMetrics;
  readonly heatmapCells: readonly HeatmapCellMetric[];
  readonly glyphs: readonly GlyphMetric[];
  readonly generationMedians: readonly GenerationMedianMetric[];
  readonly scatterTrajectories: readonly ScatterTrajectoryMetric[];
  readonly sqlLatencyMs: number;
  readonly sqlBreakdown?: SqlQueryBreakdown;
}

export interface AnalyticsStoreState {
  readonly bootStatus: BootStatus;
  readonly bootError: string | null;
  readonly bootTelemetry: DuckDbBootTelemetry | null;
  readonly manifest: DatasetManifest | null;
  readonly globalHeatmapDomain: NumericRange | null;

  readonly summary: SummaryMetrics | null;
  readonly heatmapCells: readonly HeatmapCellMetric[];
  readonly glyphs: readonly GlyphMetric[];
  readonly generationMedians: readonly GenerationMedianMetric[];
  readonly scatterTrajectories: readonly ScatterTrajectoryMetric[];

  readonly isQuerying: boolean;
  readonly queryError: string | null;
  readonly sqlLatencyMs: number | null;
  readonly sqlBreakdown: SqlQueryBreakdown | null;
  readonly canvasRenderMs: number | null;
  readonly maskMs: number | null;
  readonly fps: number | null;
  readonly activeCount: number;
  readonly totalCount: number;

  setBootReady: (payload: {
    telemetry: DuckDbBootTelemetry;
    manifest: DatasetManifest | null;
    globalHeatmapDomain: NumericRange;
    totalCount: number;
  }) => void;
  setBootError: (message: string) => void;
  setQuerying: (isQuerying: boolean) => void;
  setQueryError: (message: string | null) => void;
  applyAnalyticsSnapshot: (snapshot: AnalyticsSnapshot) => void;
  setRenderTelemetry: (payload: {
    canvasRenderMs: number;
    maskMs: number;
    fps: number | null;
    activeCount?: number;
    totalCount?: number;
  }) => void;
}

export const useAnalyticsStore = create<AnalyticsStoreState>((set) => ({
  bootStatus: 'booting',
  bootError: null,
  bootTelemetry: null,
  manifest: null,
  globalHeatmapDomain: null,

  summary: null,
  heatmapCells: [],
  glyphs: [],
  generationMedians: [],
  scatterTrajectories: [],

  isQuerying: false,
  queryError: null,
  sqlLatencyMs: null,
  sqlBreakdown: null,
  canvasRenderMs: null,
  maskMs: null,
  fps: null,
  activeCount: 0,
  totalCount: 0,

  setBootReady: ({ telemetry, manifest, globalHeatmapDomain, totalCount }) =>
    set({
      bootStatus: 'ready',
      bootError: null,
      bootTelemetry: telemetry,
      manifest,
      globalHeatmapDomain,
      activeCount: totalCount,
      totalCount,
    }),

  setBootError: (bootError) =>
    set({
      bootStatus: 'error',
      bootError,
      isQuerying: false,
    }),

  setQuerying: (isQuerying) => set({ isQuerying }),

  setQueryError: (queryError) => set({ queryError, isQuerying: false }),

  applyAnalyticsSnapshot: (snapshot) =>
    set({
      summary: snapshot.summary,
      heatmapCells: snapshot.heatmapCells,
      glyphs: snapshot.glyphs,
      generationMedians: snapshot.generationMedians,
      scatterTrajectories: snapshot.scatterTrajectories,
      sqlLatencyMs: snapshot.sqlLatencyMs,
      sqlBreakdown: snapshot.sqlBreakdown ?? null,
      activeCount: snapshot.summary.filteredCount,
      totalCount: snapshot.summary.totalCount,
      isQuerying: false,
      queryError: null,
    }),

  setRenderTelemetry: ({ canvasRenderMs, maskMs, fps, activeCount, totalCount }) =>
    set((state) => ({
      canvasRenderMs,
      maskMs,
      fps: fps ?? state.fps,
      activeCount: activeCount ?? state.activeCount,
      totalCount: totalCount ?? state.totalCount,
    })),
}));
