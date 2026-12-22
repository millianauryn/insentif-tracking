// Data seri omzet bulanan untuk halaman Grafik Omzet.
// Omzet satu dokumen = nilai TOTAL OMZET (nominal Rp) di criteria_rows.

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Nilai omzet (Rp) satu dokumen. Detail dokumen bisa berasal dari list (tanpa
// criteria_rows) atau dari getDocument (dengan criteria_rows).
export function omzetOf(doc) {
  const row = (doc?.criteria_rows || []).find(
    (r) => String(r.label || '').trim().toUpperCase() === 'TOTAL OMZET',
  );
  return row ? Number(row.achievement_value) || 0 : 0;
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

// 12 nilai Jan..Des untuk satu tahun.
export function yearSeries(monthly, year) {
  return Array.from({ length: 12 }, (_, i) => monthly.get(`${year}-${String(i + 1).padStart(2, '0')}`) || 0);
}

// Rata-rata 12 bulan (dipakai untuk garis putus-putus tahun lalu).
export function average(series) {
  const list = series || [];
  if (!list.length) return 0;
  return list.reduce((sum, v) => sum + (Number(v) || 0), 0) / list.length;
}

// Titik sambung antar tahun: Des tahun lalu, 12 bulan tahun ini, Jan tahun depan.
// Garis tahun lalu diteruskan ke tahun ini, dan tahun ini diteruskan ke tahun depan.
export function continuousSeries(monthly, year) {
  const prev = yearSeries(monthly, year - 1);
  const next = yearSeries(monthly, year + 1);
  return [prev[11], ...yearSeries(monthly, year), next[0]];
}

export const CONTINUOUS_LABELS = ['Des lalu', ...MONTHS_SHORT, 'Jan depan'];

// Label sumbu Y ringkas: 1.2 M / 350 jt / 960 rb.
export function shortMoney(value) {
  const n = Number(value) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} M`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} jt`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} rb`;
  return String(Math.round(n));
}
