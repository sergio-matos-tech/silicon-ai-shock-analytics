import { duckdbClient } from '../data/duckdbClient';
import { ramRepository } from '../data/ramRepository';
import { recordCache } from '../data/recordCache';
import { buildWhereClause } from '../data/sqlBuilder';
import { DEFAULT_FILTER_STATE } from '../domain/filterUtils';
import type { DatasetManifest, FilterState, NumericRange } from '../domain/types';
import { useAnalyticsStore } from '../state/useAnalyticsStore';
import { hydrateShareState, startUrlSync } from '../state/urlSync';
import { analyticsCoordinator } from './analyticsCoordinator';

export interface BootstrapHandle {
  stop: () => void;
}

/**
 * Boots DuckDB-WASM, loads the in-memory typed cache, hydrates URL share state,
 * computes the global heatmap scale domain, and starts reactive query coordination.
 */
export function startApplication(): BootstrapHandle {
  let cancelled = false;
  let stopUrlSync: (() => void) | undefined;

  async function bootstrap(): Promise<void> {
    try {
      const [telemetry, manifest] = await Promise.all([
        duckdbClient.init('/data/dram_market.parquet'),
        fetch('/data/dataset_manifest.json').then((r) =>
          r.ok ? (r.json() as Promise<DatasetManifest>) : null,
        ),
      ]);

      const [allKitsRes, globalHeatRes] = await Promise.all([
        ramRepository.getFilteredKits(DEFAULT_FILTER_STATE),
        ramRepository.getHeatmapMetrics(DEFAULT_FILTER_STATE),
      ]);
      if (cancelled) return;

      recordCache.load(allKitsRes.data);
      await hydrateShareState(location.search);
      if (cancelled) return;
      stopUrlSync = startUrlSync();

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
        medians.length > 0 ? [Math.min(...medians), Math.max(...medians)] : [4, 200];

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

  void bootstrap();

  return {
    stop: () => {
      cancelled = true;
      analyticsCoordinator.stop();
      stopUrlSync?.();
    },
  };
}
