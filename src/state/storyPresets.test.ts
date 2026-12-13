import { describe, expect, it } from 'vitest';
import type { RamKit } from '../domain/types';
import { storyState } from './storyPresets';
const records = [{kit_id:'MPN-000002',generation:'DDR5',market_segment:'Enterprise/AI',semester:'2026-S2',capacity_gb:512}, {kit_id:'MPN-000001',generation:'DDR5',market_segment:'Enterprise/AI',semester:'2026-S2',capacity_gb:512}] as RamKit[];
describe('guided stories', () => {
  it('defines overview, shortage, deterministic cell and simulation states', () => {
    expect(storyState('overview',records).filter.datasetMode).toBe('full');
    expect(storyState('shortage',records).filter.pcp.global_inventory_weeks).toEqual([0,8]);
    expect(storyState('inflection',records).pin).toBe('MPN-000001');
    expect(storyState('inflection',records).filter.cell?.semester).toBe('2026-S2');
    expect(storyState('crunch',records).simulation).toBe(true);
  });
});
