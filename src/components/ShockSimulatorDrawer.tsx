import { useSimulationStore } from '../state/useSimulationStore';
import { computeMacroDelta, type Inputs } from '../simulation/shockModel';
import { genShort, segShort } from '../domain/constants';

const LABELS = ['Fab utilization', 'Global inventory', 'HBM demand'];
export function ShockSimulatorDrawer() {
  const { model, inputs, predictions, drawerOpen, enabled, error, setInputs, close, setEnabled } = useSimulationStore();
  if (!drawerOpen) return null;
  const presets: [string, Inputs][] = model ? [
    ['2024 Pre-Crisis', model.baselines['2024']], ['2026 Observed', model.baselines['2026']],
    ['Extreme AI Crunch', [.95, 4, model.baselines['2026'][2]]], ['Supply Relief', [.68, 14, model.baselines['2026'][2]]],
  ] : [];
  return <aside className="sim-drawer" aria-label="Shock Simulator" data-testid="simulator-drawer">
    <div className="sim-head"><div><span className="panel-index">WHAT IF / 01</span><h2>Supply Shock Simulator</h2></div><button type="button" onClick={close} aria-label="Close simulator">×</button></div>
    <div className="sim-content">
      <p className="sim-intro">Explore how supply conditions relate to modeled prices and shortage risk in the synthetic dataset.</p>
      {error ? <p role="alert">Could not load model: {error}</p> : !model || !inputs ? <p>Loading model…</p> : <>
        <div className="sim-presets">{presets.map(([label, value]) => <button key={label} type="button" data-testid={label === 'Extreme AI Crunch' ? 'preset-extreme' : undefined} onClick={() => setInputs(value)}>{label}</button>)}</div>
        <p className="sim-note">Inputs are limited to the observed data range; the 95% preset is capped at the observed maximum.</p>
        <div className="sim-inputs">{model.features.map((feature, i) => {
          const [min, max] = model.bounds[feature]!;
          const display = (v: number) => i === 0 ? `${(v * 100).toFixed(1)}%` : `${v.toFixed(i === 1 ? 1 : 0)} ${i === 1 ? 'wks' : 'GB'}`;
          return <label className="sim-slider" key={feature}><span><b>{LABELS[i]}</b><strong>{display(inputs[i]!)}</strong></span>
            <input type="range" data-testid={`sim-slider-${i}`} min={min} max={max} step={i === 0 ? .001 : .1} value={inputs[i]} onChange={(event) => { const next = [...inputs] as Inputs; next[i] = Number(event.target.value); setInputs(next); }} />
            <small><span>{display(min)}</span><span>2024 {display(model.baselines['2024'][i]!)}</span><span>2026 {display(model.baselines['2026'][i]!)}</span><span>{display(max)}</span></small>
          </label>;
        })}</div>
        <div className="sim-actions"><button type="button" onClick={() => setInputs(model.baselines['2026'])}>Reset to 2026</button><label><input type="checkbox" data-testid="simulation-toggle" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Show overlays on views C &amp; D</label></div>
        <div className="sim-results"><h3>Modeled outcomes <span>{computeMacroDelta(model, predictions) >= 0 ? '+' : ''}{computeMacroDelta(model, predictions).toFixed(1)}% weighted vs 2026</span></h3>
          <div className="sim-table-wrap"><table><thead><tr><th>Group</th><th>$/GB</th><th>vs 2026</th><th>BW/$</th><th>Risk</th></tr></thead><tbody>{predictions.map((p) => <tr key={`${p.generation}-${p.market_segment}`}><th>{genShort(p.generation)} {segShort(p.market_segment) === 'Enterprise' ? 'Ent.' : 'Cons.'}</th><td>${p.price_per_gb.toFixed(2)}</td><td>{p.delta2026 >= 0 ? '+' : ''}{p.delta2026.toFixed(1)}%</td><td>{p.bandwidth_per_dollar.toFixed(1)}</td><td>{(p.shortage_prob * 100).toFixed(0)}%</td></tr>)}</tbody></table></div>
        </div>
        <details className="sim-notes"><summary>Model notes</summary><p>Ridge models with supply-direction constraints and logistic classifiers trained on 9,787 synthetic records. Associations are not causal forecasts; combinations may be outside the joint observed distribution. Some inventory effects are effectively zero at the constraint boundary.</p>{model.strata.map((g) => <p key={`${g.generation}${g.market_segment}`}>{genShort(g.generation)} {segShort(g.market_segment)}: log-price R² {g.regressions.price_per_gb.r2.toFixed(3)} · MAE ${g.regressions.price_per_gb.mae.toFixed(2)} · risk AUC {g.classifier.roc_auc.toFixed(3)}</p>)}</details>
      </>}
    </div>
  </aside>;
}
