import { describe, expect, it } from 'vitest';

import { computeAdaptiveAlpha, computeScatterAlpha } from './canvasUtils';

describe('canvasUtils adaptive opacity', () => {
  it('clamps to maxAlpha at or below the sparse threshold (<= 150)', () => {
    expect(computeAdaptiveAlpha(0)).toBe(0.45);
    expect(computeAdaptiveAlpha(1)).toBe(0.45);
    expect(computeAdaptiveAlpha(150)).toBe(0.45);
    expect(computeAdaptiveAlpha(-5)).toBe(0.45);
    expect(computeAdaptiveAlpha(Number.NaN)).toBe(0.45);
  });

  it('clamps to minAlpha at or above the dense threshold (>= 9787)', () => {
    expect(computeAdaptiveAlpha(9787)).toBeCloseTo(0.07, 6);
    expect(computeAdaptiveAlpha(20000)).toBeCloseTo(0.07, 6);
  });

  it('decreases monotonically as active row count grows from sparse to dense', () => {
    const counts = [50, 150, 300, 1000, 3000, 6000, 9787];
    const alphas = counts.map((n) => computeAdaptiveAlpha(n));

    for (let i = 1; i < alphas.length; i += 1) {
      expect(alphas[i]!).toBeLessThanOrEqual(alphas[i - 1]!);
    }
    expect(alphas[2]!).toBeLessThan(0.45);
    expect(alphas[2]!).toBeGreaterThan(0.07);
  });

  it('keeps scatter alpha bounded between 0.32 and 0.85', () => {
    expect(computeScatterAlpha(100)).toBe(0.85);
    expect(computeScatterAlpha(9787)).toBeCloseTo(0.32, 6);
    expect(computeScatterAlpha(1200)).toBeGreaterThan(0.32);
    expect(computeScatterAlpha(1200)).toBeLessThan(0.85);
  });
});
