import { describe, expect, it } from 'vitest';
import { averageOf, continuousSeries, hasAny, monthlyCapaian, monthlyTotals, niceTicks, omzetOf, shortMoney, yearSeries } from './omzetSeries';

const detail = (id, achievement, target = 1000) => ({
  id,
  criteria_rows: [
    { label: 'EFFECTIVE CALLS', target_value: 10, achievement_value: 10 },
    { label: 'TOTAL OMZET', target_value: target, achievement_value: achievement },
  ],
});

const docs = [
  { id: 1, period: '2025-12' },
  { id: 2, period: '2026-01' },
  { id: 3, period: '2026-01' },
  { id: 4, period: '2026-02' },
  { id: 5, period: '2027-01' },
];
const details = new Map([
  [1, detail(1, 500)], [2, detail(2, 300)], [3, detail(3, 200)], [4, detail(4, 100)], [5, detail(5, 900)],
]);

describe('omzetOf', () => {
  it('mengambil nilai TOTAL OMZET saja', () => {
    expect(omzetOf(detail(1, 750))).toBe(750);
    expect(omzetOf({ criteria_rows: [{ label: 'EFFECTIVE CALLS', achievement_value: 5 }] })).toBe(0);
  });
});

describe('monthlyTotals + yearSeries', () => {
  it('menjumlah per bulan dan menyusun 12 bulan dengan null', () => {
    const monthly = monthlyTotals(docs, details);
    expect(monthly.get('2026-01')).toBe(500);
    const s2026 = yearSeries(monthly, 2026);
    expect(s2026).toHaveLength(12);
    expect(s2026[0]).toBe(500);
    expect(s2026[1]).toBe(100);
    // Bulan tanpa dokumen = null, bukan 0 (garis harus terputus).
    expect(s2026[11]).toBe(null);
  });
});

describe('monthlyCapaian', () => {
  it('memakai rata-rata tertimbang SUM realisasi / SUM target', () => {
    const capped = monthlyCapaian(docs, details);
    // Jan: (300 + 200) / (1000 + 1000) = 25%
    expect(capped.get('2026-01')).toBe(25);
    // Feb: 100 / 1000 = 10%
    expect(capped.get('2026-02')).toBe(10);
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

describe('averageOf', () => {
  it('rata-rata hanya dari bulan berisi data', () => {
    expect(averageOf([120, null, null])).toEqual({ value: 120, count: 1 });
    expect(averageOf([120, 60, null, null])).toEqual({ value: 90, count: 2 });
    expect(averageOf([])).toEqual({ value: null, count: 0 });
  });
});

describe('hasAny', () => {
  it('membedakan seri kosong dari seri berisi', () => {
    expect(hasAny([null, null, 0])).toBe(false);
    expect(hasAny([null, 5])).toBe(true);
  });
});

describe('niceTicks', () => {
  it('menghasilkan kelipatan bulat, bukan 0, 83, 165, 248', () => {
    const { ticks, top } = niceTicks(330);
    expect(top).toBeGreaterThanOrEqual(330);
    expect(ticks[0]).toBe(0);
    expect(ticks[1] - ticks[0]).toBe(ticks[2] - ticks[1]);
    expect(ticks.every((t) => Number.isInteger(t) || String(t).split('.')[1]?.length <= 1)).toBe(true);
  });
});

describe('shortMoney', () => {
  it('meringkas nominal', () => {
    expect(shortMoney(1_200_000_000)).toBe('1,2 M');
    expect(shortMoney(350_000_000)).toBe('350 jt');
    expect(shortMoney(2_500)).toBe('3 rb');
  });
});
