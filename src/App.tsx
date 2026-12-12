import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Database,
  Filter,
  Gauge,
  Layers,
  RotateCcw,
  Timer,
} from 'lucide-react';

import { duckdbClient, type DuckDbBootTelemetry } from './data/duckdbClient';
import { ramRepository } from './data/ramRepository';
import { buildWhereClause } from './data/sqlBuilder';
import {
  CRITICAL_INVENTORY_WEEKS,
  GEN_COLORS,
  GENERATIONS,
  genShort,
  segShort,
} from './domain/constants';
import type {
  DatasetManifest,
  DatasetMode,
  Generation,
  GlyphMetric,
  HeatmapCellMetric,
  RamKit,
  SummaryMetrics,
} from './domain/types';
import {
  selectActiveGeneration,
  selectHasActiveFilters,
  selectInspectedId,
  useFilterStore,
} from './state/useFilterStore';

interface QueryDiagnostics {
  readonly summaryLatencyMs: number;
  readonly heatmapLatencyMs: number;
  readonly glyphLatencyMs: number;
  readonly sampleLatencyMs: number;
  readonly totalLatencyMs: number;
}

function formatNumber(value: number | null, digits: number): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatPercent(ratio: number | null, digits: number = 1): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

function formatMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  return `${ms.toFixed(1)} ms`;
}

export default function App() {
  const datasetMode = useFilterStore((s) => s.datasetMode);
  const pcp = useFilterStore((s) => s.pcp);
  const box = useFilterStore((s) => s.box);
  const cell = useFilterStore((s) => s.cell);
  const gen = useFilterStore((s) => s.gen);
  const segment = useFilterStore((s) => s.segment);
  const pinnedId = useFilterStore((s) => s.pinnedId);
  const activeGen = useFilterStore(selectActiveGeneration);
  const hasFilters = useFilterStore(selectHasActiveFilters);
  const inspectedId = useFilterStore(selectInspectedId);

  const setDatasetMode = useFilterStore((s) => s.setDatasetMode);
  const toggleGen = useFilterStore((s) => s.toggleGen);
  const setPcp = useFilterStore((s) => s.setPcp);
  const togglePin = useFilterStore((s) => s.togglePin);
  const resetFilters = useFilterStore((s) => s.resetFilters);

  const [bootStatus, setBootStatus] = useState<'booting' | 'ready' | 'error'>('booting');
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootTelemetry, setBootTelemetry] = useState<DuckDbBootTelemetry | null>(null);
  const [manifest, setManifest] = useState<DatasetManifest | null>(null);

  const [summary, setSummary] = useState<SummaryMetrics | null>(null);
  const [heatmapCells, setHeatmapCells] = useState<HeatmapCellMetric[]>([]);
  const [glyphs, setGlyphs] = useState<GlyphMetric[]>([]);
  const [sampleKits, setSampleKits] = useState<RamKit[]>([]);
  const [diagnostics, setDiagnostics] = useState<QueryDiagnostics | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [isQuerying, setIsQuerying] = useState(false);

  const filterState = useMemo(
    () => ({ datasetMode, pcp, box, cell, gen, segment }),
    [datasetMode, pcp, box, cell, gen, segment],
  );

  const activeWhereSql = useMemo(() => buildWhereClause(filterState), [filterState]);

  const inventoryShortageActive =
    pcp.global_inventory_weeks !== undefined &&
    pcp.global_inventory_weeks[0] === 0 &&
    pcp.global_inventory_weeks[1] === CRITICAL_INVENTORY_WEEKS;

  // Boot DuckDB-WASM and load dataset manifest once on mount.
  useEffect(() => {
    let cancelled = false;

    async function bootEngine() {
      try {
        const [telemetry, manifestRes] = await Promise.all([
          duckdbClient.init('/data/dram_market.parquet'),
          fetch('/data/dataset_manifest.json').then((r) =>
            r.ok ? (r.json() as Promise<DatasetManifest>) : null,
          ),
        ]);
        if (cancelled) return;
        setBootTelemetry(telemetry);
        setManifest(manifestRes);
        setBootStatus('ready');
      } catch (err) {
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : String(err));
        setBootStatus('error');
      }
    }

    void bootEngine();
    return () => {
      cancelled = true;
    };
  }, []);

  // Execute analytical queries whenever the filter state changes.
  useEffect(() => {
    if (bootStatus !== 'ready') return;
    let cancelled = false;
    setIsQuerying(true);
    setQueryError(null);

    async function runQueries() {
      try {
        const wallStart = performance.now();
        const [summaryRes, heatmapRes, glyphRes, kitsRes] = await Promise.all([
          ramRepository.getSummaryMetrics(filterState),
          ramRepository.getHeatmapMetrics(filterState),
          ramRepository.getGlyphMetrics(filterState),
          ramRepository.getFilteredKits(filterState, {
            limit: 6,
            orderBy: 'price_per_gb',
            orderDir: 'DESC',
          }),
        ]);
        const totalLatencyMs = performance.now() - wallStart;
        if (cancelled) return;

        setSummary(summaryRes.data);
        setHeatmapCells(heatmapRes.data);
        setGlyphs(glyphRes.data);
        setSampleKits(kitsRes.data);
        setDiagnostics({
          summaryLatencyMs: summaryRes.latencyMs,
          heatmapLatencyMs: heatmapRes.latencyMs,
          glyphLatencyMs: glyphRes.latencyMs,
          sampleLatencyMs: kitsRes.latencyMs,
          totalLatencyMs,
        });
      } catch (err) {
        if (cancelled) return;
        setQueryError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setIsQuerying(false);
      }
    }

    void runQueries();
    return () => {
      cancelled = true;
    };
  }, [bootStatus, filterState]);

  const handleToggleCriticalInventory = () => {
    if (inventoryShortageActive) {
      setPcp('global_inventory_weeks', null);
    } else {
      setPcp('global_inventory_weeks', [0, CRITICAL_INVENTORY_WEEKS]);
    }
  };

  const handleDatasetModeChange = (mode: DatasetMode) => {
    if (mode !== datasetMode) {
      setDatasetMode(mode);
    }
  };

  const isCriticalInv =
    summary?.medianInventoryWeeks !== null &&
    summary?.medianInventoryWeeks !== undefined &&
    summary.medianInventoryWeeks < CRITICAL_INVENTORY_WEEKS;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Telemetry Bar */}
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-slate-50">
                  SiliconAIShock
                </h1>
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-cyan-300">
                  v2 · PHASE 1 ENGINE
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Client-Side DuckDB-WASM + ZSTD Parquet DRAM Crisis Telemetry (2024–2026)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            <span
              data-testid="engine-status"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                bootStatus === 'ready'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : bootStatus === 'error'
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  bootStatus === 'ready'
                    ? 'bg-emerald-400'
                    : bootStatus === 'error'
                      ? 'bg-rose-400'
                      : 'animate-pulse bg-amber-400'
                }`}
              />
              {bootStatus === 'ready'
                ? `DuckDB-WASM (${bootTelemetry?.bundleVariant.toUpperCase()})`
                : bootStatus === 'error'
                  ? 'Engine Error'
                  : 'Booting Worker…'}
            </span>

            {bootTelemetry && (
              <span className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300">
                Parquet: {(bootTelemetry.parquetBytes / 1024).toFixed(1)} KB · Boot:{' '}
                {bootTelemetry.bootLatencyMs.toFixed(0)} ms
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {/* Error Banner */}
        {(bootError || queryError) && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold">DuckDB-WASM Execution Error</p>
              <p className="mt-1 font-mono text-xs text-rose-300">{bootError ?? queryError}</p>
            </div>
          </div>
        )}

        {/* Interactive Cross-Filter Control Bar */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Dataset Mode Switcher */}
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
                <Database className="h-3.5 w-3.5" />
                Dataset
              </span>
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                <button
                  type="button"
                  data-testid="mode-full"
                  onClick={() => handleDatasetModeChange('full')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    datasetMode === 'full'
                      ? 'bg-cyan-500/20 text-cyan-200 shadow-sm ring-1 ring-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Full ({manifest ? manifest.clean_row_count.toLocaleString('en-US') : '~10k'})
                </button>
                <button
                  type="button"
                  data-testid="mode-stratified"
                  onClick={() => handleDatasetModeChange('stratified')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    datasetMode === 'stratified'
                      ? 'bg-cyan-500/20 text-cyan-200 shadow-sm ring-1 ring-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  300 Stratified (v1 Baseline)
                </button>
              </div>
            </div>

            {/* Generation Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5" />
                Generation
              </span>
              {GENERATIONS.map((g: Generation) => {
                const isActive = activeGen === g;
                const color = GEN_COLORS[g];
                return (
                  <button
                    key={g}
                    type="button"
                    data-testid={`gen-pill-${genShort(g).toLowerCase()}`}
                    onClick={() => toggleGen(g)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      isActive
                        ? 'border-slate-200/40 bg-slate-800 text-white'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    {genShort(g)}
                    {summary && (
                      <span className="font-mono text-[11px] text-slate-400">
                        {summary.countByGeneration[g].toLocaleString('en-US')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Quick-Filter & Reset Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="quick-filter-inventory"
                onClick={handleToggleCriticalInventory}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  inventoryShortageActive
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-rose-500/40 hover:text-rose-200'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                Inventory &lt; 8 Weeks
              </button>

              <button
                type="button"
                data-testid="reset-filters"
                disabled={!hasFilters && pinnedId === null}
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </button>
            </div>
          </div>

          {/* Live Sanitized SQL WHERE Readout */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/80 px-3 py-2 font-mono text-xs">
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="shrink-0 text-cyan-400">WHERE</span>
              <code data-testid="sql-where" className="text-slate-300">
                {activeWhereSql}
              </code>
            </div>
            <span className="shrink-0 text-[11px] text-slate-500">
              {isQuerying ? 'Executing SQL…' : 'DuckDB SQL Ready'}
            </span>
          </div>
        </section>

        {/* Live Telemetry KPI Strip */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Filtered / Total Kits</span>
              <Database className="h-4 w-4 text-cyan-400" />
            </div>
            <div
              data-testid="kpi-counts"
              className="mt-2 font-mono text-xl font-semibold text-slate-50"
            >
              {summary
                ? `${summary.filteredCount.toLocaleString('en-US')} / ${summary.totalCount.toLocaleString('en-US')}`
                : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              {summary
                ? `Consumer ${summary.countBySegment.Consumer.toLocaleString('en-US')} · Ent. ${summary.countBySegment['Enterprise/AI'].toLocaleString('en-US')}`
                : 'Waiting for query…'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Median $/GB</span>
              <Activity className="h-4 w-4 text-blue-400" />
            </div>
            <div
              data-testid="kpi-median-price"
              className="mt-2 font-mono text-xl font-semibold text-slate-50"
            >
              {summary?.medianPricePerGb !== null && summary
                ? `$${formatNumber(summary.medianPricePerGb, 2)}`
                : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              2024→2026 jump:{' '}
              <span className="font-mono text-slate-200">
                {summary?.priceMultiplier2024To2026 !== null && summary
                  ? `${formatNumber(summary.priceMultiplier2024To2026, 2)}×`
                  : '—'}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Median Inventory</span>
              <AlertTriangle
                className={`h-4 w-4 ${isCriticalInv ? 'text-rose-400' : 'text-teal-400'}`}
              />
            </div>
            <div
              data-testid="kpi-median-inventory"
              className={`mt-2 font-mono text-xl font-semibold ${
                isCriticalInv ? 'text-rose-300' : 'text-slate-50'
              }`}
            >
              {summary?.medianInventoryWeeks !== null && summary
                ? `${formatNumber(summary.medianInventoryWeeks, 2)} wks`
                : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              {summary?.medianInventoryWeeks === null || !summary
                ? 'Threshold: 8.0 wks'
                : isCriticalInv
                  ? 'Below 8-week critical line'
                  : 'Above 8-week critical line'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Median Fab Util %</span>
              <Gauge className="h-4 w-4 text-indigo-400" />
            </div>
            <div
              data-testid="kpi-median-fab"
              className="mt-2 font-mono text-xl font-semibold text-slate-50"
            >
              {summary ? formatPercent(summary.medianFabUtilization, 1) : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              HBM trend med.:{' '}
              <span className="font-mono text-slate-200">
                {summary?.medianGpuHbmTrendGb !== null && summary
                  ? `${formatNumber(summary.medianGpuHbmTrendGb, 0)} GB`
                  : '—'}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Shortage-Inflated</span>
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            </div>
            <div
              data-testid="kpi-shortage-pct"
              className="mt-2 font-mono text-xl font-semibold text-amber-300"
            >
              {summary ? formatPercent(summary.shortageInflatedRatio, 1) : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              {summary
                ? `${summary.shortageInflatedCount.toLocaleString('en-US')} inflated kits`
                : '—'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Query Latency</span>
              <Timer className="h-4 w-4 text-emerald-400" />
            </div>
            <div
              data-testid="kpi-latency"
              className="mt-2 font-mono text-xl font-semibold text-emerald-300"
            >
              {diagnostics ? formatMs(diagnostics.summaryLatencyMs) : '—'}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              4-query batch:{' '}
              <span className="font-mono text-slate-200">
                {diagnostics ? formatMs(diagnostics.totalLatencyMs) : '—'}
              </span>
            </p>
          </div>
        </section>

        {/* Repository Diagnostic Readouts (Phase 2 Canvas/D3 Views Mount Here) */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Aggregate Engine Verification */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Analytical Repository Verification
              </h2>
              <span className="font-mono text-[11px] text-slate-400">
                Heatmap {heatmapCells.length}/36 cells · Glyphs {glyphs.length}/6 strata
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-3">
              {glyphs.map((g) => (
                <div
                  key={`${g.generation}-${g.market_segment}`}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="font-semibold"
                      style={{ color: GEN_COLORS[g.generation] }}
                    >
                      {genShort(g.generation)}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {segShort(g.market_segment)}
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-slate-100">
                    {g.priceMultiplier !== null ? `${g.priceMultiplier.toFixed(2)}×` : '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    24: ${g.baseline2024 ? g.baseline2024.price_per_gb.toFixed(2) : '—'} →{' '}
                    ${g.active ? g.active.price_per_gb.toFixed(2) : '—'}
                  </div>
                </div>
              ))}
            </div>

            {diagnostics && (
              <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-800/80 pt-3 font-mono text-[11px] text-slate-400">
                <span>summary: {formatMs(diagnostics.summaryLatencyMs)}</span>
                <span>heatmap: {formatMs(diagnostics.heatmapLatencyMs)}</span>
                <span>glyphs: {formatMs(diagnostics.glyphLatencyMs)}</span>
                <span>kits: {formatMs(diagnostics.sampleLatencyMs)}</span>
              </div>
            )}
          </div>

          {/* Top Filtered Kits Preview */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Top Filtered Kits (by $/GB)
              </h2>
              <span className="font-mono text-[11px] text-slate-400">
                {inspectedId ? `Pinned: ${inspectedId}` : 'Click row to pin'}
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                    <th className="pb-2 pr-3">Kit</th>
                    <th className="pb-2 pr-3">Gen</th>
                    <th className="pb-2 pr-3">Sem</th>
                    <th className="pb-2 pr-3 text-right">$/GB</th>
                    <th className="pb-2 text-right">Inv (w)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {sampleKits.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500">
                        {bootStatus === 'ready'
                          ? 'No kits match the active filter combination.'
                          : 'Loading Parquet table…'}
                      </td>
                    </tr>
                  ) : (
                    sampleKits.map((kit) => {
                      const isPinned = pinnedId === kit.kit_id;
                      return (
                        <tr
                          key={kit.kit_id}
                          onClick={() => togglePin(kit.kit_id)}
                          className={`cursor-pointer transition ${
                            isPinned
                              ? 'bg-cyan-500/15 text-cyan-100'
                              : 'hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-1.5 pr-3 font-sans text-slate-200">
                            <span className="font-medium">{kit.model_name}</span>
                            <span className="ml-1.5 font-mono text-[10px] text-slate-500">
                              {kit.capacity_gb}GB
                            </span>
                          </td>
                          <td
                            className="py-1.5 pr-3 font-semibold"
                            style={{ color: GEN_COLORS[kit.generation] }}
                          >
                            {genShort(kit.generation)}
                          </td>
                          <td className="py-1.5 pr-3 text-slate-400">{kit.semester}</td>
                          <td className="py-1.5 pr-3 text-right text-slate-100">
                            ${kit.price_per_gb.toFixed(2)}
                          </td>
                          <td className="py-1.5 text-right text-slate-300">
                            {kit.global_inventory_weeks.toFixed(1)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
