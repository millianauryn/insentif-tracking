import { fmtMoney0 } from './format';

// Parser uang ketat — satu-satunya aturan format angka di klien.
// Sesuai server (routes/documents.js parseMoney): hanya "-123", "123", "123.45".
// Nilai kosong/sampah -> null (tampil '-' / tidak ikut jumlah), bukan NaN/0 diam-diam.
export function parseMoney(value) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Angka yang diketik manusia: "1.234.567", "1.234.567,89", "1234567.89".
// Koma = desimal (gaya Indonesia); titik = ribuan bila berpola 3 digit,
// selain itu titik dianggap desimal ("1234.56").
export function parseMoneyInput(value) {
  if (value === null || value === undefined) return null;
  let s = String(value).trim().replace(/\s|Rp/gi, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  s = s.replace(/[^0-9.,]/g, '').replace(/^-/, '');
  if (!s) return null;
  let normalized;
  if (s.includes(',')) normalized = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) normalized = s.replace(/\./g, '');
  else normalized = s;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

// Tampilan ribuan gaya Indonesia (titik), rupiah penuh tanpa desimal.
// Satu logika dengan fmtMoney0; beda hanya nilai kosong -> '' (bukan '-').
export function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '';
  const s = fmtMoney0(value);
  return s === '-' ? '' : s;
}
