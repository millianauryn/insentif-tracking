// Parser file insentif Excel (format laporan insentif sales) menjadi data siap
// isi form Inputan Dokumen Sales. Dipisah dari route supaya mudah diuji.
import type ExcelJS from 'exceljs';

export type ParsedGolonganRow = {
  label: string;
  type: 'principal' | 'brand' | 'divisi' | 'total-divisi' | 'total';
  divisi: string | null;
  target: number | null;
  achievement: number | null;
  percentage: number | null;
  ket: string | null;
  is_group: boolean;
};

export type ParsedCriteriaRow = {
  label: string;
  target_value: number | null;
  achievement_value: number | null;
  percentage_value: number | null;
  incentive_amount: number | null;
  status: string | null;
};

export type ParsedIncentive = {
  salesman: string;
  wilayah: string;
  product: string;
  period: string;
  golongan_rows: ParsedGolonganRow[];
  criteria_rows: ParsedCriteriaRow[];
  insentif_total: number | null;
};

// Sel Excel bisa berupa angka, teks, rich text, atau hasil formula.
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  const v = value as any;
  if (Array.isArray(v.richText)) return v.richText.map((t: any) => String(t.text || '')).join('').trim();
  if (v.result !== undefined) return cellText(v.result);
  if (v.text !== undefined) return String(v.text).trim();
  if (v.error !== undefined) return String(v.error);
  return String(value).trim();
}

export function cellNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = (typeof value === 'object' && value !== null && (value as any).result !== undefined) ? (value as any).result : value;
  if (raw === '' || raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// 'SEPTEMBER 2026' -> 'September 2026' (label yang dipakai form).
function periodLabel(raw: string): string {
  const m = /^([A-Za-z]+)\s+(\d{4})$/.exec(raw.trim());
  if (!m) return raw.trim();
  const name = MONTHS.find((x) => x.toUpperCase() === m[1].toUpperCase());
  return name ? `${name} ${m[2]}` : raw.trim();
}

// Bulatkan ke ATAS 2 desimal: cukup 2-3 angka penting, tidak menampilkan
// deretan desimal mentah (21.0769... -> 21.08).
export function roundUp(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.ceil((value - Number.EPSILON) * f) / f;
}

// Persen di file berupa pecahan (0.84). Nilai > 2 dianggap sudah persen.
function asPercent(value: number | null): number | null {
  if (value === null) return null;
  return Math.abs(value) <= 2 ? roundUp(value * 100) : roundUp(value);
}

// Maksimal 2 desimal (pembulatan biasa) untuk nominal uang.
const round2 = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100);

const upper = (v: unknown) => cellText(v).toUpperCase();

type RowKind = 'brand' | 'principal' | 'divisi' | 'total-divisi' | 'total';

// Jenis baris dibaca dari warna fill Excel (seperti membaca tabel manual):
// hijau = grup/principal, biru = total divisi, kuning = grand total,
// krem (warna tema bertint) = divisi, putih = brand. Label dipakai saat ambigu.
export function rowKindFromStyle(label: string, fill: any): RowKind {
  const up = upper(label).replace(/\s+/g, ' ');
  const argb = String(fill?.fgColor?.argb || '').toUpperCase();
  const themeTinted = fill?.fgColor?.theme !== undefined && Number(fill?.fgColor?.tint || 0) > 0.2;
  let color: 'blue' | 'yellow' | 'green' | 'cream' | 'plain' = 'plain';
  if (/^[0-9A-F]{8}$/.test(argb)) {
    const r = parseInt(argb.slice(2, 4), 16);
    const g = parseInt(argb.slice(4, 6), 16);
    const b = parseInt(argb.slice(6, 8), 16);
    if (r > 200 && g > 200 && b < 120) color = 'yellow';
    else if (b > 170 && r < 120) color = 'blue';
    else if (g > 130 && r < 190 && b < 150) color = 'green';
  } else if (themeTinted) {
    color = 'cream';
  }

  if (color === 'blue' || up.startsWith('TOTAL DIVISI') || up.startsWith('T O T A L DIVISI')) return 'total-divisi';
  if (color === 'yellow' || up === 'TOTAL' || up === 'T O T A L') return 'total';
  if (up.startsWith('DIVISI') || color === 'cream') return 'divisi';
  if (color === 'green') return 'principal';
  return 'brand';
}

export function parseIncentiveWorkbook(workbook: ExcelJS.Workbook): ParsedIncentive {
  const ws = workbook.worksheets[0];
  if (!ws) throw new Error('File tidak punya sheet.');
  const rowText = (r: number, c: number) => cellText(ws.getRow(r).getCell(c).value);

  // Header: WILAYAH / SALESMAN / PRODUK / BULAN.
  const meta: Record<string, string> = {};
  for (let r = 1; r <= 10; r += 1) {
    const m = /^(WILAYAH|SALESMAN|PRODUK|BULAN)\s*:\s*(.+)$/i.exec(rowText(r, 1));
    if (m) meta[m[1].toUpperCase()] = m[2].trim();
  }

  const golongan: ParsedGolonganRow[] = [];
  let criteriaStart = 0;
  let golonganStart = 0;
  let firstCriteriaHeader = 0;
  for (let r = 1; r <= ws.rowCount; r += 1) {
    const a = upper(rowText(r, 1));
    if (!golonganStart && a === 'GOLONGAN') { golonganStart = r; continue; }
    if (!golonganStart || a !== 'KRITERIA') continue;
    // Tabel kriteria punya dua baris header; yang kedua berisi JUMLAH/YG DPT.
    if (!firstCriteriaHeader) { firstCriteriaHeader = r; continue; }
    if (upper(rowText(r, 3)) === 'JUMLAH' || upper(rowText(r, 6)).includes('YG')) { criteriaStart = r; break; }
  }

  const golonganEnd = firstCriteriaHeader || (ws.rowCount + 1);
  for (let r = golonganStart + 1; r < golonganEnd; r += 1) {
    const label = rowText(r, 1);
    if (!label) continue;
    if (upper(label) === 'GOLONGAN') continue;
    const vals = [1, 2, 3, 4, 5].map((c) => rowText(r, c));
    const isPrincipalHeader = vals.every((v) => v && v.toUpperCase() === vals[0].toUpperCase());
    const target = round2(cellNumber(ws.getRow(r).getCell(2).value));
    const achievement = round2(cellNumber(ws.getRow(r).getCell(3).value));
    const pct = asPercent(cellNumber(ws.getRow(r).getCell(4).value));
    const ket = rowText(r, 5) || null;
    let kind = rowKindFromStyle(label, ws.getRow(r).getCell(1).fill);
    if (kind === 'brand' && isPrincipalHeader) kind = 'principal';
    golongan.push({
      label,
      type: kind,
      divisi: kind === 'divisi' ? (label.replace(/^DIVISI\s*/i, '').trim() || null) : null,
      target,
      achievement,
      percentage: pct,
      ket,
      is_group: kind !== 'brand',
    });
  }

  const criteria: ParsedCriteriaRow[] = [];
  let insentifTotal: number | null = null;
  if (criteriaStart) {
    for (let r = criteriaStart + 1; r <= ws.rowCount; r += 1) {
      const raw = rowText(r, 1);
      const label = raw.replace(/^[-\s]+/, '').trim();
      const target = round2(cellNumber(ws.getRow(r).getCell(2).value));
      const achievement = round2(cellNumber(ws.getRow(r).getCell(3).value));
      const pctRaw = cellNumber(ws.getRow(r).getCell(4).value);
      const ket = rowText(r, 5) || null;
      const incentive = round2(cellNumber(ws.getRow(r).getCell(6).value));
      if (!label) {
        if (incentive !== null) insentifTotal = incentive;
        continue;
      }
      criteria.push({
        label: label.toUpperCase(),
        target_value: target,
        achievement_value: achievement,
        percentage_value: asPercent(pctRaw),
        incentive_amount: incentive,
        status: ket,
      });
    }
    if (insentifTotal === null) {
      const sum = criteria.reduce((s, c) => s + (c.incentive_amount || 0), 0);
      insentifTotal = sum || null;
    }
    insentifTotal = round2(insentifTotal);
  }

  return {
    salesman: meta.SALESMAN || '',
    wilayah: meta.WILAYAH || '',
    product: meta.PRODUK || '',
    period: periodLabel(meta.BULAN || ''),
    golongan_rows: golongan,
    criteria_rows: criteria,
    insentif_total: insentifTotal,
  };
}
