import { describe, expect, it } from 'vitest';
import modelJson from '../../public/data/shock_model.json';
import { clampInputs, predictStrata, type ShockModel } from './shockModel';
const model = modelJson as unknown as ShockModel;
describe('shock model inference', () => {
  it('matches Python golden vectors for all six strata', () => {
    for (const vector of model.golden) {
      const predictions = predictStrata(model, vector.inputs);
      predictions.forEach((p, i) => {
        const expected = vector.outputs[i]!;
        for (const key of ['price_per_gb', 'bandwidth_per_dollar', 'speed_premium_ratio', 'shortage_prob'] as const)
          expect(Math.abs(p[key] - expected[key])).toBeLessThan(1e-5);
      });
    }
  });
  it('clamps inputs and respects supply monotonicity', () => {
    const [fab, inv, hbm] = model.baselines['2026'];
    expect(clampInputs(model, [-100, 1e5, hbm])[0]).toBe(model.bounds.fab_utilization_rate![0]);
    const normal = predictStrata(model, [fab, inv, hbm]);
    const strained = predictStrata(model, [fab + .01, inv - .1, hbm]);
    normal.forEach((p, i) => { expect(strained[i]!.price_per_gb).toBeGreaterThan(p.price_per_gb); expect(strained[i]!.bandwidth_per_dollar).toBeLessThan(p.bandwidth_per_dollar); });
  });
});
