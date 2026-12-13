import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

import { startApplication } from './application/bootstrap';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeaderBar } from './components/HeaderBar';
import { InspectorPanel } from './components/InspectorPanel';
import { KpiStrip } from './components/KpiStrip';
import { ShockSimulatorDrawer } from './components/ShockSimulatorDrawer';
import { StatusFooter } from './components/StatusFooter';
import { StoryBar } from './components/StoryBar';
import { HeatmapView } from './components/views/HeatmapView';
import { ParallelCoordinatesView } from './components/views/ParallelCoordinatesView';
import { ScatterView } from './components/views/ScatterView';
import { StarGlyphsView } from './components/views/StarGlyphsView';
import { useAnalyticsStore } from './state/useAnalyticsStore';

export default function App() {
  const bootError = useAnalyticsStore((s) => s.bootError);
  const queryError = useAnalyticsStore((s) => s.queryError);

  useEffect(() => {
    const app = startApplication();
    return () => app.stop();
  }, []);

  return (
    <div
      id="dashboard-export"
      className="flex min-h-screen flex-col bg-[#0C0C0E] text-[#F4F4F5]"
    >
      <HeaderBar />
      <StoryBar />

      {(bootError || queryError) && (
        <div className="mx-auto w-full max-w-[1680px] px-4 pt-3">
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-3.5 py-2.5 text-xs text-[#FDA4AF]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#F43F5E]" />
            <span className="font-mono">{bootError ?? queryError}</span>
          </div>
        </div>
      )}

      {/* Spacious Full-Width Analytical Studio Workspace */}
      <ErrorBoundary>
        <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-4 px-4 py-4">
          <KpiStrip />

          {/* Row 1: Full-Width Parallel Coordinates */}
          <div className="h-[390px] w-full">
            <ParallelCoordinatesView />
          </div>

          {/* Row 2: 50/50 Scatterplot + Impact Matrix */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-[380px] min-w-0">
              <ScatterView />
            </div>
            <div className="h-[380px] min-w-0">
              <HeatmapView />
            </div>
          </div>

          {/* Row 3: Full-Width Star Glyphs Strip */}
          <div className="h-[520px] w-full md:h-[400px] xl:h-[268px]">
            <StarGlyphsView />
          </div>
        </main>

        <InspectorPanel />
        <ShockSimulatorDrawer />
      </ErrorBoundary>

      <StatusFooter />
    </div>
  );
}
