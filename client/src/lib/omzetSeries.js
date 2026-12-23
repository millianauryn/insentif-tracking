// Data seri omzet bulanan untuk halaman Analisa Dokumen.
// Omzet satu dokumen = nilai TOTAL OMZET (nominal Rp) di criteria_rows.

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const CONTINUOUS_LABELS = ['Des lalu', ...MONTHS_SHORT, 'Jan depan'];

const norm = (value) => String(value || '').trim().toUpperCase();

// Target dan realisasi Rp satu dokumen (baris TOTAL OMZET).
export function omzetValues(doc) {
  const row = (doc?.criteria_rows || []).find((r) => norm(r.label) === 'TOTAL OMZET');
  return {
    target: row ? Number(row.target_value) || 0 : 0,
    achievement: row ? Number(row.achievement_value) || 0 : 0,
  };
}

export function omzetOf(doc) {
  return omzetValues(doc).achievement;
}

// 'YYYY-MM' -> total omzet semua dokumen pada bulan itu.
export function monthlyTotals(docs, detailById = new Map()) {
  const map = new Map();
  for (const d of docs || []) {
    const period = String(d.period || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) continue;
    const omzet = omzetOf(detailById.get?.(d.id) || d);
    map.set(period, (map.get(period) || 0) + omzet);
  }
  return map;
}

// 'YYYY-MM' -> capaian % = SUM realisasi / SUM target (bukan rata-rata persen).
export function monthlyCapaian(docs, detailById = new Map()) {
  const acc = new Map();
  for (const d of docs || []) {
    const period = String(d.period || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) continue;
    const v = omzetValues(detailById.get?.(d.id) || d);
    const cur = acc.get(period) || { achievement: 0, target: 0 };
    cur.achievement += v.achievement;
    cur.target += v.target;
    acc.set(period, cur);
  }
  const out = new Map();
  for (const [period, v] of acc) if (v.target > 0) out.set(period, (v.achievement / v.target) * 100);
  return out;
}

// 12 nilai Jan..Des; bulan tanpa data = null (JANGAN 0, agar garis terputus).
export function yearSeries(monthly, year) {
  return Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    return monthly.has(key) ? monthly.get(key) : null;
  });
}

// Rata-rata hanya dari bulan yang berisi data.
export function averageOf(series) {
  const list = (series || []).filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
  if (!list.length) return { value: null, count: 0 };
  return { value: list.reduce((s, v) => s + Number(v), 0) / list.length, count: list.length };
}

// Titik sambung antar tahun: Des tahun lalu, 12 bulan tahun ini, Jan tahun depan.
export function continuousSeries(monthly, year) {
  const prev = yearSeries(monthly, year - 1);
  const next = yearSeries(monthly, year + 1);
  return [prev[11], ...yearSeries(monthly, year), next[0]];
}

export function hasAny(series) {
  return (series || []).some((v) => v !== null && v !== undefined && Number(v) > 0);
}

// Sumbu Y kelipatan bulat: 0, 100, 200, 300 bukan 0, 83, 165.
export function niceTicks(maxValue, count = 4) {
  const max = Math.max(Number(maxValue) || 0, 1);
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { top: top || 1, ticks };
}

// Label sumbu Y ringkas: 1.2 M / 350 jt / 960 rb.
export function shortMoney(value) {
  const n = Number(value) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} M`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} jt`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} rb`;
  return String(Math.round(n));
}

export function shortPercent(value) {
  const n = Number(value) || 0;
  return `${Math.round(n * 10) / 10}%`;
}
