import { GENERATIONS, GEN_COLORS, genShort } from '../domain/constants';
import { useAnalyticsStore } from '../state/useAnalyticsStore';
import {
  selectActiveGeneration,
  selectHasActiveFilters,
  useFilterStore,
} from '../state/useFilterStore';
import { useSimulationStore } from '../state/useSimulationStore';
import { ExportMenu } from './ExportMenu';

export function HeaderBar() {
  const mode = useFilterStore((s) => s.datasetMode);
  const setMode = useFilterStore((s) => s.setDatasetMode);
  const activeGen = useFilterStore(selectActiveGeneration);
  const toggleGen = useFilterStore((s) => s.toggleGen);
  const hasFilters = useFilterStore(selectHasActiveFilters);
  const pinnedId = useFilterStore((s) => s.pinnedId);
  const reset = useFilterStore((s) => s.resetFilters);
  const manifest = useAnalyticsStore((s) => s.manifest);
  const fullCount = (manifest?.clean_row_count ?? 9787).toLocaleString('en-US');
  const stratifiedCount = (manifest?.stratified_sample_count ?? 300).toLocaleString('en-US');
  const openSimulator = useSimulationStore((s) => s.open);
  const simulationEnabled = useSimulationStore((s) => s.enabled);
  const disableSimulation = useSimulationStore((s) => s.setEnabled);
  const closeSimulator = useSimulationStore((s) => s.close);

  return (
    <header data-testid="header-bar" className="masthead">
      <div className="masthead-inner">
        <div className="masthead-brand">
          <h1>SiliconAIShock</h1>
          <span className="masthead-divider" aria-hidden="true" />
          <span className="masthead-subtitle">DRAM Supply &amp; Pricing (2024–2026)</span>
        </div>

        <div className="masthead-controls">
          <div className="mode-toggle" role="group" aria-label="Dataset">
            <button
              type="button"
              data-testid="mode-full"
              aria-pressed={mode === 'full'}
              onClick={() => {
                if (mode !== 'full') setMode('full');
              }}
            >
              Full ({fullCount})
            </button>
            <button
              type="button"
              data-testid="mode-stratified"
              aria-pressed={mode === 'stratified'}
              onClick={() => {
                if (mode !== 'stratified') setMode('stratified');
              }}
            >
              Stratified ({stratifiedCount})
            </button>
          </div>

          <div className="generation-controls" role="group" aria-label="Generation filters">
            {GENERATIONS.map((gen) => (
              <button
                key={gen}
                type="button"
                data-testid={`gen-pill-${genShort(gen).toLowerCase()}`}
                aria-pressed={activeGen === gen}
                onClick={() => toggleGen(gen)}
              >
                <span style={{ background: GEN_COLORS[gen] }} />
                {genShort(gen)}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="open-simulator"
            className={`simulator-trigger ${simulationEnabled ? 'active' : ''}`}
            onClick={openSimulator}
          >
            {simulationEnabled && <span aria-hidden="true" />}
            Shock Simulator
          </button>

          <ExportMenu />

          <button
            type="button"
            data-testid="reset-filters"
            className="reset-button"
            disabled={!hasFilters && pinnedId === null && !simulationEnabled}
            onClick={() => {
              reset();
              disableSimulation(false);
              closeSimulator();
            }}
          >
            Reset
          </button>
        </div>
      </div>
    </header>
  );
}
