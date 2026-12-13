import { describe, expect, it } from 'vitest';
import { parseShareState, serializeShareState, type ShareState } from './urlSync';
const bounds = { global_inventory_weeks: [0,20], price_per_gb: [0,1000], speed_mts: [0,30000] } as const;
const simBounds = [[.5,.95],[2,16.2],[40,290]] as const;
const state: ShareState = { filter: { datasetMode:'stratified', pcp:{speed_mts:[4000,8000]}, box:{x:[2,8],y:[10,100]}, cell:null, gen:'DDR5', segment:'Enterprise/AI' }, pin:'MPN-123456', sim:[.8,5,250] };
describe('share URLs', () => {
  it('round trips filters, pin and simulator inputs', () => { expect(parseShareState(serializeShareState(state), bounds, simBounds)).toEqual(state); });
  it('round trips cell selection and omits defaults', () => {
    const cell = { ...state, filter: {...state.filter, datasetMode:'full' as const, pcp:{}, box:null, gen:null, segment:null, cell:{generation:'DDR5' as const, market_segment:'Enterprise/AI' as const, semester:'2026-S2' as const}}, pin:null, sim:null };
    expect(parseShareState(serializeShareState(cell), bounds, simBounds)).toEqual(cell);
    expect(serializeShareState({ ...cell, filter:{...cell.filter, cell:null} })).toBe('');
  });
  it('ignores malicious, malformed and out-of-range parameters', () => {
    const p = parseShareState('?gen=evil&cell=DDR5%7Cbad%7C2026-S2&pcp=speed_mts:0..Infinity,constructor:0..1&scatter=0..9,0..10000&pin=MPN-000001%27&sim=1,99,3,5', bounds, simBounds);
    expect(p).toEqual({filter:{datasetMode:'full',pcp:{},box:null,cell:null,gen:null,segment:null},pin:null,sim:null});
  });
  it('formats values compactly and restores a rounded observed limit', () => {
    const rounded = { ...state, filter: { ...state.filter, pcp: { speed_mts: [4000.123, 8000.456] as const }, box: { x: [2.345, 8.234] as const, y: [10.555, 100.999] as const } }, sim: [.9495999813079834, 4, 248.94000244140625] as [number, number, number] };
    const query = serializeShareState(rounded);
    expect(decodeURIComponent(query)).toContain('sim=1,94.96,4,248.94');
    expect(decodeURIComponent(query)).toContain('speed_mts:4000.12..8000.46');
    expect(decodeURIComponent(query)).toContain('scatter=2.35..8.23,10.55..101');
    expect(parseShareState(query, bounds, [[.5,.9495999813079834],[2,16.2],[40,290]]).sim).toEqual([.9495999813079834,4,248.94]);
  });
});
