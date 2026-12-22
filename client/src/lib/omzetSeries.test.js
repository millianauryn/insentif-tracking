import { describe, expect, it } from 'vitest';
import { average, continuousSeries, monthlyTotals, omzetOf, shortMoney, yearSeries } from './omzetSeries';

const detail = (id, omzet) => ({
  id,
  criteria_rows: [
    { label: 'EFFECTIVE CALLS', target_value: 10, achievement_value: 10 },
    { label: 'TOTAL OMZET', target_value: 1000, achievement_value: omzet },
  ],
});

const docs = [
  { id: 1, period: '2025-12' },
  { id: 2, period: '2026-01' },
  { id: 3, period: '2026-01' },
  { id: 4, period: '2026-02' },
  { id: 5, period: '2027-01' },
];
const details = new Map([[1, detail(1, 500)], [2, detail(2, 300)], [3, detail(3, 200)], [4, detail(4, 100)], [5, detail(5, 900)]]);

describe('omzetOf', () => {
  it('mengambil nilai TOTAL OMZET saja', () => {
    expect(omzetOf(detail(1, 750))).toBe(750);
    expect(omzetOf({ criteria_rows: [{ label: 'EFFECTIVE CALLS', achievement_value: 5 }] })).toBe(0);
  });
});

describe('monthlyTotals + yearSeries', () => {
  it('menjumlah per bulan dan menyusun 12 bulan', () => {
    const monthly = monthlyTotals(docs, details);
    expect(monthly.get('2026-01')).toBe(500);
    const s2026 = yearSeries(monthly, 2026);
    expect(s2026).toHaveLength(12);
    expect(s2026[0]).toBe(500);
    expect(s2026[1]).toBe(100);
    expect(s2026[11]).toBe(0);
  });
});

describe('continuousSeries', () => {
  it('menyambung Des tahun lalu, tahun ini, dan Jan tahun depan', () => {
    const monthly = monthlyTotals(docs, details);
    const c = continuousSeries(monthly, 2026);
    expect(c).toHaveLength(14);
    expect(c[0]).toBe(500); // Des 2025
    expect(c[1]).toBe(500); // Jan 2026
    expect(c[13]).toBe(900); // Jan 2027
  });
});

describe('average', () => {
  it('rata-rata 12 bulan', () => {
    expect(average([120, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(10);
    expect(average([])).toBe(0);
  });
});

describe('shortMoney', () => {
  it('meringkas nominal', () => {
    expect(shortMoney(1_200_000_000)).toBe('1,2 M');
    expect(shortMoney(350_000_000)).toBe('350 jt');
    expect(shortMoney(2_500)).toBe('3 rb');
  });
});
