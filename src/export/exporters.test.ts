import { describe, expect, it } from 'vitest';
import type { RamKit } from '../domain/types';
import { CSV_COLUMNS, escapeCsv, toCsv } from './exporters';
describe('CSV export', () => {
  it('quotes RFC 4180 content and neutralizes formula strings', () => {
    expect(escapeCsv('a,"b"\r\nc')).toBe('"a,""b""\r\nc"');
    expect(escapeCsv(' =SUM(A1)')).toBe("' =SUM(A1)");
    expect(escapeCsv(-4)).toBe('-4');
    expect(escapeCsv('@formula')).toBe("'@formula");
  });
  it('uses fixed headers and emits one record per row', () => {
    const row = {kit_id:'MPN-000001',brand:'Example'} as RamKit;
    const lines = toCsv([row,row]).split('\r\n');
    expect(lines[0]).toBe(CSV_COLUMNS.join(',')); expect(lines).toHaveLength(4);
  });
});
