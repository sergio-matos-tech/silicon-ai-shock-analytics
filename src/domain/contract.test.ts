import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { GENERATIONS, SEGMENTS, SEMESTERS } from './constants';
import {
  SHOCK_FEATURES,
  computeMacroDelta,
  parseShockModel,
} from '../simulation/shockModel';

const manifestPath = resolve(process.cwd(), 'public/data/dataset_manifest.json');
const shockModelPath = resolve(process.cwd(), 'public/data/shock_model.json');

describe('ETL-to-Frontend Artifact Contracts', () => {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    clean_row_count: number;
    stratified_sample_count: number;
    generations: Record<string, number>;
    market_segments: Record<string, number>;
    semesters: string[];
  };
  const rawModel = JSON.parse(readFileSync(shockModelPath, 'utf8')) as unknown;

  it('keeps TypeScript domain enums aligned with dataset_manifest.json', () => {
    expect(Object.keys(manifest.generations).sort()).toEqual([...GENERATIONS].sort());
    expect(Object.keys(manifest.market_segments).sort()).toEqual([...SEGMENTS].sort());
    expect(manifest.semesters).toEqual([...SEMESTERS]);
    expect(manifest.clean_row_count).toBeGreaterThan(0);
    expect(manifest.stratified_sample_count).toBeGreaterThan(0);
  });

  it('validates shock_model.json via parseShockModel and aligns row counts with manifest', () => {
    const model = parseShockModel(rawModel);
    expect(model.features).toEqual([...SHOCK_FEATURES]);
    expect(model.train_count + model.test_count).toBe(manifest.clean_row_count);
    expect(model.strata).toHaveLength(GENERATIONS.length * SEGMENTS.length);
  });

  it('rejects malformed or schema-drifted shock model payloads', () => {
    expect(() => parseShockModel(null)).toThrow(/expected JSON object/i);
    expect(() => parseShockModel({ version: 2 })).toThrow(/Unsupported shock model version/i);

    const badScale = structuredClone(rawModel) as { strata: Array<{ scale: number[] }> };
    badScale.strata[0]!.scale[0] = 0;
    expect(() => parseShockModel(badScale)).toThrow(/invalid mean\/scale/i);

    const badFeatures = structuredClone(rawModel) as { features: string[] };
    badFeatures.features = ['wrong', 'global_inventory_weeks', 'gpu_hbm_trend_gb'];
    expect(() => parseShockModel(badFeatures)).toThrow(/feature schema mismatch/i);
  });

  it('handles empty strata safely in computeMacroDelta', () => {
    const model = parseShockModel(rawModel);
    const emptyModel = { ...model, strata: [] };
    expect(computeMacroDelta(emptyModel, [])).toBe(0);
  });
});
