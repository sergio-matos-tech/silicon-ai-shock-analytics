import type { Generation, MarketSegment } from '../domain/types';

export type Inputs = [number, number, number];
interface LinearModel { intercept: number; coef: number[]; r2: number; mae: number; mape: number; elasticities: number[] }
export interface ModelGroup {
  generation: Generation; market_segment: MarketSegment; train_count: number; test_count: number;
  mean: number[]; scale: number[];
  regressions: Record<'price_per_gb' | 'bandwidth_per_dollar' | 'speed_premium_ratio', LinearModel>;
  classifier: { intercept: number; coef: number[]; roc_auc: number; accuracy: number };
}
export interface ShockModel {
  version: number; features: string[]; train_count: number; test_count: number;
  bounds: Record<string, [number, number]>; baselines: Record<'2024' | '2026', Inputs>; strata: ModelGroup[];
  golden: { inputs: Inputs; outputs: RawPrediction[] }[];
}
export interface RawPrediction { price_per_gb: number; bandwidth_per_dollar: number; speed_premium_ratio: number; shortage_prob: number }
export interface StratumPrediction extends RawPrediction {
  generation: Generation; market_segment: MarketSegment; delta2026: number; multiplier2024: number; inputs: Inputs;
}
export function clampInputs(model: ShockModel, inputs: readonly number[]): Inputs {
  return model.features.map((feature, i) => {
    const [lo, hi] = model.bounds[feature]!;
    const value = inputs[i];
    return Math.max(lo, Math.min(hi, Number.isFinite(value) ? value! : model.baselines['2026'][i]!));
  }) as Inputs;
}
function rawPrediction(group: ModelGroup, inputs: readonly number[]): RawPrediction {
  const z = inputs.map((value, i) => (value - group.mean[i]!) / group.scale[i]!);
  const score = (model: { intercept: number; coef: number[] }) => model.intercept + z.reduce((sum, value, i) => sum + value * model.coef[i]!, 0);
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
    return { ...result, generation: group.generation, market_segment: group.market_segment,
      delta2026: (result.price_per_gb / baseline26 - 1) * 100,
      multiplier2024: result.price_per_gb / baseline24, inputs };
  });
}
/** Dataset-count-weighted average of stratum-level percentage changes. */
export function computeMacroDelta(model: ShockModel, simulated: readonly StratumPrediction[]): number {
  const total = model.strata.reduce((sum, group) => sum + group.train_count + group.test_count, 0);
  return simulated.reduce((sum, row, i) => sum + row.delta2026 * (model.strata[i]!.train_count + model.strata[i]!.test_count), 0) / total;
}
