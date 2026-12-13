import type { Generation, MarketSegment } from '../domain/types';

export const SHOCK_FEATURES = [
  'fab_utilization_rate',
  'global_inventory_weeks',
  'gpu_hbm_trend_gb',
] as const;
export type ShockFeatureKey = (typeof SHOCK_FEATURES)[number];
export type Inputs = [number, number, number];

interface LinearModel {
  intercept: number;
  coef: Inputs;
  r2: number;
  mae: number;
  mape: number;
  elasticities: Inputs;
}
export interface ModelGroup {
  generation: Generation;
  market_segment: MarketSegment;
  train_count: number;
  test_count: number;
  mean: Inputs;
  scale: Inputs;
  regressions: Record<'price_per_gb' | 'bandwidth_per_dollar' | 'speed_premium_ratio', LinearModel>;
  classifier: { intercept: number; coef: Inputs; roc_auc: number; accuracy: number };
}
export interface ShockModel {
  version: number;
  features: readonly [ShockFeatureKey, ShockFeatureKey, ShockFeatureKey];
  train_count: number;
  test_count: number;
  bounds: Record<ShockFeatureKey, [number, number]>;
  baselines: Record<'2024' | '2026', Inputs>;
  strata: ModelGroup[];
  golden: { inputs: Inputs; outputs: RawPrediction[] }[];
}
export interface RawPrediction {
  price_per_gb: number;
  bandwidth_per_dollar: number;
  speed_premium_ratio: number;
  shortage_prob: number;
}
export interface StratumPrediction extends RawPrediction {
  generation: Generation;
  market_segment: MarketSegment;
  delta2026: number;
  multiplier2024: number;
  inputs: Inputs;
}

function isFiniteTuple3(v: unknown): v is Inputs {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

/** Validates external shock_model.json payload at the fetch trust boundary. */
export function parseShockModel(raw: unknown): ShockModel {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid shock model: expected JSON object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Unsupported shock model version: ${String(obj.version)}`);
  }
  if (
    !Array.isArray(obj.features) ||
    obj.features.length !== 3 ||
    !SHOCK_FEATURES.every((key, i) => obj.features && (obj.features as unknown[])[i] === key)
  ) {
    throw new Error('Invalid shock model: feature schema mismatch');
  }
  const bounds = obj.bounds as Record<string, unknown> | undefined;
  if (!bounds || typeof bounds !== 'object') {
    throw new Error('Invalid shock model: missing bounds');
  }
  for (const key of SHOCK_FEATURES) {
    const b = bounds[key];
    if (
      !Array.isArray(b) ||
      b.length !== 2 ||
      typeof b[0] !== 'number' ||
      typeof b[1] !== 'number' ||
      !Number.isFinite(b[0]) ||
      !Number.isFinite(b[1]) ||
      b[0] > b[1]
    ) {
      throw new Error(`Invalid shock model: bad bounds for ${key}`);
    }
  }
  const baselines = obj.baselines as Record<string, unknown> | undefined;
  if (!baselines || !isFiniteTuple3(baselines['2024']) || !isFiniteTuple3(baselines['2026'])) {
    throw new Error('Invalid shock model: missing or invalid 2024/2026 baselines');
  }
  if (!Array.isArray(obj.strata) || obj.strata.length === 0) {
    throw new Error('Invalid shock model: strata must be a non-empty array');
  }
  for (const stratum of obj.strata) {
    const g = stratum as Record<string, unknown>;
    if (!isFiniteTuple3(g.mean) || !isFiniteTuple3(g.scale) || g.scale.some((s) => s <= 0)) {
      throw new Error('Invalid shock model: stratum has invalid mean/scale');
    }
    const regs = g.regressions as Record<string, Record<string, unknown>> | undefined;
    const clf = g.classifier as Record<string, unknown> | undefined;
    if (
      !regs ||
      !(['price_per_gb', 'bandwidth_per_dollar', 'speed_premium_ratio'] as const).every(
        (t) =>
          regs[t] &&
          typeof regs[t].intercept === 'number' &&
          Number.isFinite(regs[t].intercept) &&
          isFiniteTuple3(regs[t].coef),
      ) ||
      !clf ||
      typeof clf.intercept !== 'number' ||
      !Number.isFinite(clf.intercept) ||
      !isFiniteTuple3(clf.coef)
    ) {
      throw new Error('Invalid shock model: stratum regression/classifier schema mismatch');
    }
  }
  return raw as ShockModel;
}

export function clampInputs(model: ShockModel, inputs: readonly number[]): Inputs {
  const clampAt = (idx: 0 | 1 | 2): number => {
    const feature = model.features[idx];
    const [lo, hi] = model.bounds[feature];
    const raw = inputs[idx];
    const value = raw !== undefined && Number.isFinite(raw) ? raw : model.baselines['2026'][idx];
    return Math.max(lo, Math.min(hi, value));
  };
  return [clampAt(0), clampAt(1), clampAt(2)];
}

function rawPrediction(group: ModelGroup, inputs: Inputs): RawPrediction {
  const z0 = (inputs[0] - group.mean[0]) / group.scale[0];
  const z1 = (inputs[1] - group.mean[1]) / group.scale[1];
  const z2 = (inputs[2] - group.mean[2]) / group.scale[2];
  const score = (model: { intercept: number; coef: Inputs }) =>
    model.intercept + z0 * model.coef[0] + z1 * model.coef[1] + z2 * model.coef[2];
  return {
    price_per_gb: Math.exp(score(group.regressions.price_per_gb)),
    bandwidth_per_dollar: Math.exp(score(group.regressions.bandwidth_per_dollar)),
    speed_premium_ratio: Math.exp(score(group.regressions.speed_premium_ratio)),
    shortage_prob: 1 / (1 + Math.exp(-score(group.classifier))),
  };
}

export function predictStrata(model: ShockModel, values: readonly number[]): StratumPrediction[] {
  const inputs = clampInputs(model, values);
  return model.strata.map((group) => {
    const result = rawPrediction(group, inputs);
    const baseline26 = rawPrediction(group, model.baselines['2026']).price_per_gb;
    const baseline24 = rawPrediction(group, model.baselines['2024']).price_per_gb;
    return {
      ...result,
      generation: group.generation,
      market_segment: group.market_segment,
      delta2026: (result.price_per_gb / baseline26 - 1) * 100,
      multiplier2024: result.price_per_gb / baseline24,
      inputs,
    };
  });
}

/** Dataset-count-weighted average of stratum-level percentage changes. */
export function computeMacroDelta(
  model: ShockModel,
  simulated: readonly StratumPrediction[],
): number {
  const total = model.strata.reduce((sum, group) => sum + group.train_count + group.test_count, 0);
  if (total <= 0) return 0;
  return (
    simulated.reduce((sum, row, i) => {
      const group = model.strata[i];
      if (!group) return sum;
      return sum + row.delta2026 * (group.train_count + group.test_count);
    }, 0) / total
  );
}
