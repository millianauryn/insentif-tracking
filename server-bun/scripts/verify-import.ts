// Verifikasi ketepatan import: bandingkan dokumen di DB dengan isi file Excel
// baris per baris dan kolom per kolom (header, golongan, kriteria).
// Aturan insentif (safeIncentiveAmount/status) dipakai ulang supaya perbedaan
// yang terdeteksi = bug posisi/nilai, bukan aturan bisnis.
// Jalankan: bun scripts/verify-import.ts <file.xlsx> [periode yyyy-mm]
import mysql from 'mysql2/promise';
import ExcelJS from 'exceljs';
import { parseIncentiveWorkbookAll, periodToApi } from '../src/excel-import.ts';
import { parseMoney, safeIncentiveAmount } from '../src/spv.ts';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const file = process.argv[2];
const periodArg = process.argv[3];
if (!file) {
  console.error('usage: bun scripts/verify-import.ts <file.xlsx> [yyyy-mm]');
  process.exit(1);
}

const conn = await mysql.createConnection(url);
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(Buffer.from(await (await import('node:fs/promises')).readFile(file)) as any);
const sheets = parseIncentiveWorkbookAll(wb).filter((s) => s.type === 'sales' && !s.hidden && !s.error);

const norm = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/\bFAKTUR\b/g, 'FAKTOR');
const numEq = (a: unknown, b: unknown) => {
  const x = a == null ? null : Number(a);
  const y = b == null ? null : Number(b);
  if (x === null && y === null) return true;
  if (x === null || y === null) return false;
  return Math.abs(x - y) < 1e-6;
};

let problems = 0;
let checked = 0;
for (const sheet of sheets) {
  const period = periodToApi(sheet.period);
  if (!periodArg && !period) { console.log(`${sheet.sheet}: PERIODE TIDAK DIKENALI (${sheet.period})`); problems++; continue; }
  const usePeriod = periodArg || period;
  const [docs] = await conn.query(
    "SELECT * FROM incentive_documents WHERE doc_kind='sales' AND salesman=? AND period=? LIMIT 1",
    [sheet.salesman || '', usePeriod],
  );
  const doc = (docs as any[])[0];
  if (!doc) { console.log(`${sheet.sheet}: DOC TIDAK ADA (${sheet.salesman} ${usePeriod})`); problems++; continue; }
  checked++;
  const errs: string[] = [];

  // Header
  if (String(doc.wilayah ?? '') !== String(sheet.wilayah ?? '')) errs.push(`wilayah: db=${doc.wilayah} file=${sheet.wilayah}`);
  if (String(doc.product ?? '') !== String(sheet.product ?? '')) errs.push(`product: db=${doc.product} file=${sheet.product}`);
  if (!numEq(doc.insentif_total, sheet.insentif_total)) errs.push(`total: db=${doc.insentif_total} file=${sheet.insentif_total}`);

  // Golongan: urutan + label + target + achievement per baris
  const [gRows] = await conn.query('SELECT * FROM golongan_rows WHERE document_id=? ORDER BY sort_order, id', [doc.id]);
  const gol = gRows as any[];
  if (gol.length !== sheet.golongan_rows.length) {
    errs.push(`golongan jumlah: db=${gol.length} file=${sheet.golongan_rows.length}`);
  }
  const n = Math.min(gol.length, sheet.golongan_rows.length);
  for (let i = 0; i < n; i++) {
    const f = sheet.golongan_rows[i];
    const d = gol[i];
    const expLabel = f.type === 'divisi' ? `DIVISI:${f.divisi || ''}`
      : f.type === 'total-divisi' ? `TOTALDIVISI:${f.divisi || ''}`
        : f.label;
    if (String(d.label ?? '') !== String(expLabel ?? '')) errs.push(`gol[${i}] label: db=${JSON.stringify(d.label)} file=${JSON.stringify(expLabel)}`);
    if (!numEq(d.target, f.target)) errs.push(`gol[${i}] (${expLabel}) target: db=${d.target} file=${f.target}`);
    if (!numEq(d.achievement, f.achievement)) errs.push(`gol[${i}] (${expLabel}) achievement: db=${d.achievement} file=${f.achievement}`);
  }

  // Kriteria: kolom target/tercapai/%/insentif/status per label.
  // Aturan duplikat sama dengan import: baris ber-KET menang, kalau tidak ada, pertama.
  const [cRows] = await conn.query('SELECT * FROM document_criteria_rows WHERE document_id=? ORDER BY sort_order, id', [doc.id]);
  const crit = cRows as any[];
  const byLabel = new Map(crit.map((c) => [norm(c.label), c]));
  const fileLabels = new Set<string>();
  let infoMaster = 0;
  const fileCrit = new Map<string, any>();
  for (const f of sheet.criteria_rows) {
    const k = norm(f.label);
    const prev = fileCrit.get(k);
    if (!prev || (f.status != null && prev.status == null)) fileCrit.set(k, f);
  }
  for (const [key, f] of fileCrit) {
    fileLabels.add(key);
    const d = byLabel.get(key);
    if (!d) { infoMaster++; continue; }
    const isCall = key === 'CALL COMPLIANCE';
    const target = isCall ? null : (f.target_value == null ? null : Number(f.target_value));
    const achievement = isCall ? null : (f.achievement_value == null ? null : Number(f.achievement_value));
    const pctTarget = target ?? 0;
    const pctAchievement = achievement ?? 0;
    const percentage = pctTarget > 0 ? (pctAchievement / pctTarget) * 100 : 0;
    const effectivePct = isCall ? (f.percentage_value ?? 0) : percentage;
    const expIncentive = safeIncentiveAmount(f.label, f.incentive_amount, effectivePct);
    const expStatus = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
    if (!numEq(d.target_value, target)) errs.push(`kriteria ${f.label}: target db=${d.target_value} file=${target}`);
    if (!numEq(d.achievement_value, achievement)) errs.push(`kriteria ${f.label}: tercapai db=${d.achievement_value} file=${achievement}`);
    if (!numEq(d.percentage_value, f.percentage_value)) errs.push(`kriteria ${f.label}: %file db=${d.percentage_value} file=${f.percentage_value}`);
    if (!numEq(d.percentage, percentage)) errs.push(`kriteria ${f.label}: %hitung db=${d.percentage} exp=${percentage}`);
    if (!numEq(d.incentive_amount, expIncentive)) errs.push(`kriteria ${f.label}: insentif db=${d.incentive_amount} exp=${expIncentive} (file=${f.incentive_amount})`);
    if (String(d.status) !== expStatus) errs.push(`kriteria ${f.label}: status db=${d.status} exp=${expStatus}`);
  }
  for (const c of crit) {
    if (!fileLabels.has(norm(c.label)) && c.target_value != null) errs.push(`kriteria db "${c.label}" tidak ada di file (nilai=${c.target_value})`);
  }

  if (errs.length) {
    problems += errs.length;
    console.log(`\n${sheet.sheet} (${doc.id}): ${errs.length} masalah${infoMaster ? ` | ${infoMaster} kriteria file di luar master` : ''}`);
    for (const e of errs.slice(0, 12)) console.log('  - ' + e);
    if (errs.length > 12) console.log(`  ... +${errs.length - 12} lagi`);
  }
}
await conn.end();
console.log(`\n=== ${checked}/${sheets.length} sheet diperiksa, ${problems} masalah ===`);
process.exit(problems ? 1 : 0);
