import { describe, expect, it } from 'vitest';
import { parseMoneyInput, formatMoney } from './money';

describe('parseMoneyInput', () => {
  it('menerima ribuan bertitik dan desimal berkoma', () => {
    expect(parseMoneyInput('1.234.567')).toBe(1234567);
    expect(parseMoneyInput('1.234.567,89')).toBe(1234567.89);
    expect(parseMoneyInput('Rp 960.000')).toBe(960000);
  });
  it('menerima angka mentah dan desimal bertitik', () => {
    expect(parseMoneyInput('158076.92')).toBe(158076.92);
    expect(parseMoneyInput('1234567')).toBe(1234567);
  });
  it('kosong atau sampah menjadi null', () => {
    expect(parseMoneyInput('')).toBe(null);
    expect(parseMoneyInput('abc')).toBe(null);
  });
});

describe('formatMoney', () => {
  it('memakai pemisah ribuan', () => {
    expect(formatMoney(960000)).toBe('960.000');
    expect(formatMoney('158076.92')).toBe('158.076,92');
    expect(formatMoney('')).toBe('');
  });
});
