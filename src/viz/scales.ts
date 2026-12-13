import * as d3 from 'd3';

import { GEN_COLORS } from '../domain/constants';
import type { Generation, NumericRange } from '../domain/types';

export const DARK_GEN_COLORS: Readonly<Record<Generation, string>> = GEN_COLORS;

export const PCP_INACTIVE_STROKE = 'rgba(161, 161, 170, 0.28)';
export const PCP_INACTIVE_STROKE_STRATIFIED = 'rgba(161, 161, 170, 0.28)';
export const SCATTER_INACTIVE_FILL = 'rgba(161, 161, 170, 0.28)';
export const SCATTER_INACTIVE_STROKE = '#D4D4D8';

export const DARK_HALO_STROKE = '#FFFFFF';

export function createCapacityRadiusScale(
  range: readonly [number, number] = [2.4, 9.2],
): d3.ScalePower<number, number> {
  return d3.scaleSqrt<number, number>().domain([8, 512]).range([range[0], range[1]]).clamp(true);
}

export function createSafeLogScale(
  domain: NumericRange,
  range: readonly [number, number],
): d3.ScaleLogarithmic<number, number> {
  const lo = Math.max(1e-6, domain[0]);
  const hi = Math.max(lo * 1.01, domain[1]);
  return d3.scaleLog<number, number>().domain([lo, hi]).range([range[0], range[1]]);
}

export function createHeatmapColorScale(
  globalDomain: NumericRange,
): d3.ScaleSequential<string> {
  const lo = Math.max(1e-3, globalDomain[0]);
  const hi = Math.max(lo * 1.05, globalDomain[1]);
  return d3.scaleSequentialLog(d3.interpolateYlOrRd).domain([lo, hi]).clamp(true);
}

/**
 * Automatic WCAG-friendly ink color selection over Heatmap cells using CIE Lab lightness.
 */
export function getLegibleInkColor(backgroundColor: string): '#FFFFFF' | '#18181B' {
  return d3.lab(backgroundColor).l < 60 ? '#FFFFFF' : '#18181B';
}

export function formatDecimal(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatUsd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `$${formatDecimal(value, digits)}`;
}

export function formatPct(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatLogTick(val: number): string {
  if (val >= 1000) return `${Math.round(val / 1000)}k`;
  if (val >= 100) return `${Math.round(val)}`;
  if (val >= 10) return `${Number(val.toFixed(0))}`;
  return `${Number(val.toFixed(1))}`;
}
