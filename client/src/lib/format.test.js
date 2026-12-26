import { describe, expect, it } from 'vitest';
import { fmtMoney0, fmtNum, fmtPct } from './format';

describe('fmtMoney0', () => {
  it('rupiah penuh: ribuan titik, tanpa desimal', () => {
    expect(fmtMoney0(165000000)).toBe('165.000.000');
    expect(fmtMoney0(115411988.4)).toBe('115.411.988');
    expect(fmtMoney0(-129194)).toBe('-129.194');
    expect(fmtMoney0(0)).toBe('0');
  });
  it('nilai kosong/sampah menjadi strip', () => {
    expect(fmtMoney0(null)).toBe('-');
    expect(fmtMoney0(undefined)).toBe('-');
    expect(fmtMoney0('')).toBe('-');
    expect(fmtMoney0('abc')).toBe('-');
  });
});

describe('fmtNum & fmtPct tetap', () => {
  it('fmtNum mempertahankan desimal untuk hitungan', () => {
    expect(fmtNum(17.54)).toBe('17,54');
    expect(fmtNum(null)).toBe('-');
  });
  it('fmtPct membulatkan 2 desimal', () => {
    expect(fmtPct(118.606)).toBe('118.61%');
  });
});
