import { useShallow } from 'zustand/react/shallow';
import { useAnalyticsStore } from '../state/useAnalyticsStore';

export function StatusFooter() {
  const {
    activeCount,
    totalCount,
    sqlLatencyMs,
    sqlBreakdown,
    maskMs,
    canvasRenderMs,
    fps,
    bootStatus,
    bootTelemetry,
  } = useAnalyticsStore(
    useShallow((s) => ({
      activeCount: s.activeCount,
      totalCount: s.totalCount,
      sqlLatencyMs: s.sqlLatencyMs,
      sqlBreakdown: s.sqlBreakdown,
      maskMs: s.maskMs,
      canvasRenderMs: s.canvasRenderMs,
      fps: s.fps,
      bootStatus: s.bootStatus,
      bootTelemetry: s.bootTelemetry,
    })),
  );

  return (
    <footer className="status-footer" data-testid="perf-hud">
      <div className="status-footer-inner">
        <span>Dataset: Kaggle Synthetic Stress Benchmark (2024–2026)</span>
        <div className="status-metrics">
          <span
            data-testid="engine-status"
            title={
              bootTelemetry
                ? `DuckDB-WASM ${bootTelemetry.bundleVariant.toUpperCase()}`
                : 'Booting DuckDB-WASM'
            }
            className={`status-dot ${bootStatus}`}
          />
          <span data-testid="hud-counts">
            {activeCount.toLocaleString('en-US')} / {totalCount.toLocaleString('en-US')}
          </span>{' '}
          kits <span>·</span>
          <span
            data-testid="hud-sql-ms"
            data-breakdown={sqlBreakdown ? JSON.stringify(sqlBreakdown) : ''}
          >
            SQL {sqlLatencyMs === null ? '—' : `${sqlLatencyMs.toFixed(1)}ms`}
          </span>
          <span>·</span>
          <span data-testid="hud-mask-ms">
            Mask {maskMs === null ? '—' : `${maskMs.toFixed(2)}ms`}
          </span>
          <span>·</span>
          <span data-testid="hud-render-ms">
            Render {canvasRenderMs === null ? '—' : `${canvasRenderMs.toFixed(1)}ms`}
          </span>
          {fps !== null && (
            <>
              <span>·</span>
              <span>{fps} fps</span>
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
