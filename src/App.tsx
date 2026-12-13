import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

import { HeaderBar } from './components/HeaderBar';
import { InspectorPanel } from './components/InspectorPanel';
import { StatusFooter } from './components/StatusFooter';
import { ShockSimulatorDrawer } from './components/ShockSimulatorDrawer';
import { StoryBar } from './components/StoryBar';
import { HeatmapView } from './components/views/HeatmapView';
import { ParallelCoordinatesView } from './components/views/ParallelCoordinatesView';
import { ScatterView } from './components/views/ScatterView';
import { StarGlyphsView } from './components/views/StarGlyphsView';
import { analyticsCoordinator } from './data/analyticsCoordinator';
import { duckdbClient } from './data/duckdbClient';
import { ramRepository } from './data/ramRepository';
import { recordCache } from './data/recordCache';
import { buildWhereClause } from './data/sqlBuilder';
import type { DatasetManifest, FilterState, NumericRange } from './domain/types';
import { useAnalyticsStore } from './state/useAnalyticsStore';
import { hydrateShareState, startUrlSync } from './state/urlSync';

const UNFILTERED_FULL: FilterState = {
  datasetMode: 'full',
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
};

export default function App() {
  const bootError = useAnalyticsStore((s) => s.bootError);
  const queryError = useAnalyticsStore((s) => s.queryError);

  useEffect(() => {
    let cancelled = false;
    let stopUrlSync: (() => void) | undefined;

    async function bootstrapPlatform() {
      try {
        const [telemetry, manifest] = await Promise.all([
          duckdbClient.init('/data/dram_market.parquet'),
          fetch('/data/dataset_manifest.json').then((r) =>
            r.ok ? (r.json() as Promise<DatasetManifest>) : null,
          ),
        ]);

        // Populate in-memory typed cache & compute fixed global Heatmap domain once.
        const [allKitsRes, globalHeatRes] = await Promise.all([
          ramRepository.getFilteredKits(UNFILTERED_FULL),
          ramRepository.getHeatmapMetrics(UNFILTERED_FULL),
        ]);
        if (cancelled) return;

        recordCache.load(allKitsRes.data);
        await hydrateShareState(location.search);
        if (cancelled) return;
        stopUrlSync = startUrlSync();

        // Explicitly opt-in diagnostics for reproducible browser verification.
        if (new URLSearchParams(location.search).has('diagnostics')) {
          Object.assign(window, {
            siliconDiagnostics: {
              parity: async (filter: FilterState) => {
                const mask = recordCache.evaluateMask(filter);
                const result = await duckdbClient.query<{ count: number }>(
                  `SELECT COUNT(*) AS count FROM dram_market WHERE ${buildWhereClause(filter)}`,
                );
                return { mask: mask.activeCount, sql: Number(result.data[0]?.count) };
              },
            },
          });
        }

        const medians = globalHeatRes.data.map((c) => c.medianPricePerGb);
        const globalHeatmapDomain: NumericRange =
          medians.length > 0
            ? [Math.min(...medians), Math.max(...medians)]
            : [4, 200];

        useAnalyticsStore.getState().setBootReady({
          telemetry,
          manifest,
          globalHeatmapDomain,
          totalCount: allKitsRes.data.length,
        });

        analyticsCoordinator.start();
      } catch (err) {
        if (cancelled) return;
        useAnalyticsStore
          .getState()
          .setBootError(err instanceof Error ? err.message : String(err));
      }
    }

    void bootstrapPlatform();

    return () => {
      cancelled = true;
      analyticsCoordinator.stop();
      stopUrlSync?.();
    };
  }, []);

  return (
    <div id="dashboard-export" className="flex min-h-screen flex-col bg-[#F5F4F0] text-[#18181B] lg:h-screen lg:overflow-hidden">
      <HeaderBar />
      <StoryBar />

      {(bootError || queryError) && (
        <div
          role="alert"
          className="mx-3 mt-2 flex items-center gap-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="font-mono">{bootError ?? queryError}</span>
        </div>
      )}

      {/* Main Analytical Workspace Grid */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 p-2.5 lg:grid-cols-[minmax(0,1fr)_310px] xl:grid-cols-[minmax(0,1fr)_330px]">
        {/* Left Coordinated Views Stack */}
        <div className="grid min-h-0 grid-rows-[minmax(280px,46%)_minmax(300px,54%)] gap-2.5">
          {/* Top Wide View A: Parallel Coordinates */}
          <div className="min-h-0">
            <ParallelCoordinatesView />
          </div>

          {/* Bottom Row: Views B, C, D */}
          <div className="grid min-h-0 grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            <div className="min-h-[260px] lg:min-h-0">
              <ScatterView />
            </div>
            <div className="min-h-[260px] lg:min-h-0">
              <HeatmapView />
            </div>
            <div className="min-h-[260px] md:col-span-2 lg:col-span-1 lg:min-h-0">
              <StarGlyphsView />
            </div>
          </div>
        </div>

        {/* Right Sidebar: Kit / Selection Inspector */}
        <div className="min-h-[320px] lg:min-h-0">
          <InspectorPanel />
        </div>
      </main>
      <StatusFooter />
      <ShockSimulatorDrawer />
    </div>
  );
}
