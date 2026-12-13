import { useShallow } from 'zustand/react/shallow';
import { genShort, segShort } from '../domain/constants';
import { computeMacroDelta, type Inputs, type ShockFeatureKey } from '../simulation/shockModel';
import { useSimulationStore } from '../state/useSimulationStore';

const FEATURE_META: Record<
  ShockFeatureKey,
  { label: string; step: number; format: (v: number) => string }
> = {
  fab_utilization_rate: {
    label: 'Fab utilization',
    step: 0.001,
    format: (v) => `${(v * 100).toFixed(1)}%`,
  },
  global_inventory_weeks: {
    label: 'Global inventory',
    step: 0.1,
    format: (v) => `${v.toFixed(1)} wks`,
  },
  gpu_hbm_trend_gb: {
    label: 'HBM demand',
    step: 0.1,
    format: (v) => `${v.toFixed(0)} GB`,
  },
};

export function ShockSimulatorDrawer() {
  const drawerOpen = useSimulationStore((s) => s.drawerOpen);
  if (!drawerOpen) return null;
  return <ShockSimulatorDrawerBody />;
}

function ShockSimulatorDrawerBody() {
  const { model, inputs, predictions, enabled, error, setInputs, close, setEnabled } =
    useSimulationStore(
      useShallow((s) => ({
        model: s.model,
        inputs: s.inputs,
        predictions: s.predictions,
        enabled: s.enabled,
        error: s.error,
        setInputs: s.setInputs,
        close: s.close,
        setEnabled: s.setEnabled,
      })),
    );

  const presets: [string, Inputs][] = model
    ? [
        ['2024 Pre-Crisis', model.baselines['2024']],
        ['2026 Observed', model.baselines['2026']],
        ['Extreme AI Crunch', [0.95, 4, model.baselines['2026'][2]]],
        ['Supply Relief', [0.68, 14, model.baselines['2026'][2]]],
      ]
    : [];

  const macroDelta = model ? computeMacroDelta(model, predictions) : 0;

  return (
    <aside
      className="sim-drawer"
      aria-label="Shock Simulator"
      data-testid="simulator-drawer"
      data-export-exclude=""
    >
      <div className="sim-head">
        <div>
          <span className="panel-index">WHAT IF / 01</span>
          <h2>Supply Shock Simulator</h2>
        </div>
        <button type="button" onClick={close} aria-label="Close simulator">
          ×
        </button>
      </div>
      <div className="sim-content">
        <p className="sim-intro">
          Explore how supply conditions relate to modeled prices and shortage risk in the synthetic
          dataset.
        </p>
        {error ? (
          <p role="alert">Could not load model: {error}</p>
        ) : !model || !inputs ? (
          <p>Loading model…</p>
        ) : (
          <>
            <div className="sim-presets">
              {presets.map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  data-testid={label === 'Extreme AI Crunch' ? 'preset-extreme' : undefined}
                  onClick={() => setInputs(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="sim-note">
              Inputs are limited to the observed data range; the 95% preset is capped at the
              observed maximum.
            </p>
            <div className="sim-inputs">
              {model.features.map((feature, i) => {
                const idx = i as 0 | 1 | 2;
                const meta = FEATURE_META[feature];
                const [min, max] = model.bounds[feature];
                return (
                  <label className="sim-slider" key={feature}>
                    <span>
                      <b>{meta.label}</b>
                      <strong>{meta.format(inputs[idx])}</strong>
                    </span>
                    <input
                      type="range"
                      data-testid={`sim-slider-${idx}`}
                      min={min}
                      max={max}
                      step={meta.step}
                      value={inputs[idx]}
                      onChange={(event) => {
                        const next = [...inputs] as Inputs;
                        next[idx] = Number(event.target.value);
                        setInputs(next);
                      }}
                    />
                    <small>
                      <span>{meta.format(min)}</span>
                      <span>2024 {meta.format(model.baselines['2024'][idx])}</span>
                      <span>2026 {meta.format(model.baselines['2026'][idx])}</span>
                      <span>{meta.format(max)}</span>
                    </small>
                  </label>
                );
              })}
            </div>
            <div className="sim-actions">
              <button type="button" onClick={() => setInputs(model.baselines['2026'])}>
                Reset to 2026
              </button>
              <label>
                <input
                  type="checkbox"
                  data-testid="simulation-toggle"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />{' '}
                Show overlays on views C &amp; D
              </label>
            </div>
            <div className="sim-results">
              <h3>
                Modeled outcomes{' '}
                <span>
                  {macroDelta >= 0 ? '+' : ''}
                  {macroDelta.toFixed(1)}% weighted vs 2026
                </span>
              </h3>
              <div className="sim-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Group</th>
                      <th>$/GB</th>
                      <th>vs 2026</th>
                      <th>BW/$</th>
                      <th>Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {predictions.map((p) => (
                      <tr key={`${p.generation}-${p.market_segment}`}>
                        <th>
                          {genShort(p.generation)}{' '}
                          {segShort(p.market_segment) === 'Enterprise' ? 'Ent.' : 'Cons.'}
                        </th>
                        <td>${p.price_per_gb.toFixed(2)}</td>
                        <td>
                          {p.delta2026 >= 0 ? '+' : ''}
                          {p.delta2026.toFixed(1)}%
                        </td>
                        <td>{p.bandwidth_per_dollar.toFixed(1)}</td>
                        <td>{(p.shortage_prob * 100).toFixed(0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <details className="sim-notes">
              <summary>Model notes</summary>
              <p>
                Ridge models with supply-direction constraints and logistic classifiers trained on{' '}
                {(model.train_count + model.test_count).toLocaleString('en-US')} synthetic records.
                Associations are not causal forecasts; combinations may be outside the joint
                observed distribution. Some inventory effects are effectively zero at the constraint
                boundary.
              </p>
              {model.strata.map((g) => (
                <p key={`${g.generation}${g.market_segment}`}>
                  {genShort(g.generation)} {segShort(g.market_segment)}: log-price R²{' '}
                  {g.regressions.price_per_gb.r2.toFixed(3)} · MAE $
                  {g.regressions.price_per_gb.mae.toFixed(2)} · risk AUC{' '}
                  {g.classifier.roc_auc.toFixed(3)}
                </p>
              ))}
            </details>
          </>
        )}
      </div>
    </aside>
  );
}
