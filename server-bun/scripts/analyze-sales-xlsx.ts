// Analisis workbook: tabel referensi cabang + daftar karyawan, plus deteksi
// masalah sebelum diimpor ke master data (duplikat, kode tak dikenal, SPV (BM)).
import ExcelJS from 'exceljs';

const file = process.argv[2];
if (!file) throw new Error('pakai: bun scripts/analyze-sales-xlsx.ts "<path.xlsx>"');

const text = (cell: ExcelJS.Cell): string => {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'richText' in (v as any)) return (v as any).richText.map((x: any) => x.text).join('');
  if (typeof v === 'object' && 'text' in (v as any)) return String((v as any).text);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
};

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.worksheets[0];

// ---- Tabel referensi cabang: header provinsi di baris 1, pasangan kode/kota di bawahnya.
const REGION_LABELS: Record<string, string> = {
  KALSEL: 'Kalimantan Selatan',
  KALTENG: 'Kalimantan Tengah',
  KALTIM: 'Kalimantan Timur',
  KALTARA: 'Kalimantan Utara',
};
const headerRow = ws.getRow(1);
const refBlocks: Array<{ region: string; codeCol: number; cityCol: number }> = [];
for (let c = 1; c <= ws.columnCount; c += 1) {
  const label = text(headerRow.getCell(c)).trim().toUpperCase();
  if (REGION_LABELS[label]) refBlocks.push({ region: label, codeCol: c, cityCol: c + 1 });
}

const branches: Array<{ code: string; city: string; region: string }> = [];
for (const block of refBlocks) {
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const code = text(row.getCell(block.codeCol)).trim();
    const city = text(row.getCell(block.cityCol)).trim();
    if (!code) continue;
    branches.push({ code, city, region: block.region });
  }
}

console.log('=== TABEL REFERENSI CABANG ===');
for (const region of Object.keys(REGION_LABELS)) {
  const list = branches.filter((b) => b.region === region);
  console.log(`${region} (${REGION_LABELS[region]}): ${list.length} cabang`);
  for (const b of list) console.log(`   ${b.code.padEnd(8)} ${b.city}`);
}

// ---- Karyawan: kolom A..E.
type Emp = { id: string; companyCode: string; name: string; spv: string; area: string; row: number };
const emps: Emp[] = [];
for (let r = 2; r <= ws.rowCount; r += 1) {
  const row = ws.getRow(r);
  const id = text(row.getCell(1)).trim();
  const companyCode = text(row.getCell(2)).trim();
  const name = text(row.getCell(3)).trim();
  const spv = text(row.getCell(4)).trim();
  const area = text(row.getCell(5)).trim();
  if (!id && !name && !companyCode) continue;
  emps.push({ id, companyCode, name, spv, area, row: r });
}

console.log(`\n=== KARYAWAN (${emps.length} baris) ===`);
const byCode = new Map<string, number>();
for (const e of emps) byCode.set(e.companyCode, (byCode.get(e.companyCode) || 0) + 1);
console.log('kode perusahaan dipakai:');
for (const [code, n] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) console.log(`   ${code.padEnd(8)} ${n}`);

const refCodes = new Set(branches.map((b) => b.code));
const unknownCodes = [...byCode.keys()].filter((c) => !refCodes.has(c) && c);
console.log(`\nkode karyawan TIDAK ada di tabel referensi: ${unknownCodes.length ? unknownCodes.join(', ') : '(tidak ada)'}`);

const refUnused = branches.filter((b) => !byCode.has(b.code));
console.log(`cabang referensi TANPA karyawan: ${refUnused.length ? refUnused.map((b) => b.code).join(', ') : '(tidak ada)'}`);

// ---- AREA vs kode cabang.
const areaByCode = new Map<string, Set<string>>();
for (const e of emps) {
  if (!areaByCode.has(e.companyCode)) areaByCode.set(e.companyCode, new Set());
  areaByCode.get(e.companyCode)!.add(e.area);
}
console.log('\nAREA per kode cabang (harus satu AREA per kode):');
const mismatch: string[] = [];
for (const [code, areas] of [...areaByCode.entries()].sort()) {
  const ref = branches.find((b) => b.code === code);
  const list = [...areas].filter(Boolean);
  const flag = list.length > 1 || (ref && list.length === 1 && list[0] !== ref.region) ? '  <-- BEDA' : '';
  if (flag) mismatch.push(`${code}: AREA=${list.join('/')} referensi=${ref?.region ?? '?'}`);
  console.log(`   ${code.padEnd(8)} AREA=${list.join(',') || '(kosong)'} referensi=${ref?.region ?? '?'}${flag}`);
}

// ---- SPV.
const spvs = new Map<string, { n: number; bm: boolean; areas: Set<string> }>();
for (const e of emps) {
  if (!e.spv) continue;
  const isBm = /\(BM\)/i.test(e.spv);
  const key = e.spv.replace(/\s*\(BM\)\s*/i, '').trim().toUpperCase();
  if (!spvs.has(key)) spvs.set(key, { n: 0, bm: false, areas: new Set() });
  const entry = spvs.get(key)!;
  entry.n += 1;
  entry.bm = entry.bm || isBm;
  if (e.area) entry.areas.add(e.area);
}
console.log(`\n=== SPV (${spvs.size} nama unik) ===`);
for (const [name, info] of [...spvs.entries()].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`   ${name.padEnd(28)} ${String(info.n).padStart(3)} anak${info.bm ? '  [BM juga jadi SPV]' : ''}  area=${[...info.areas].join('/')}`);
}

const bmOnly = [...spvs.entries()].filter(([, v]) => v.bm);
console.log(`\nSPV bertanda (BM): ${bmOnly.length} -> ${bmOnly.map(([k]) => k).join(', ') || '(tidak ada)'}`);

// ---- Nama sales: prefix kode di depan nama (mis. "G1R1CRS M SYAFII").
const prefixed = emps.filter((e) => /^[A-Z0-9]{2,}[A-Z]/.test(e.name) && !/^[A-Z]+ [A-Z]+/.test(e.name));
console.log(`\nnama dengan prefix kode: ${prefixed.length} contoh: ${prefixed.slice(0, 5).map((e) => e.name).join(' | ')}`);
const plain = emps.filter((e) => !/^[A-Z0-9]{4,}/.test(e.name));
console.log(`nama tanpa prefix: ${plain.length} contoh: ${plain.slice(0, 8).map((e) => e.name).join(' | ')}`);

// ---- Duplikat.
const byName = new Map<string, number>();
for (const e of emps) byName.set(e.name.toUpperCase(), (byName.get(e.name.toUpperCase()) || 0) + 1);
const dupNames = [...byName.entries()].filter(([, n]) => n > 1);
console.log(`\nnama karyawan duplikat: ${dupNames.length ? dupNames.map(([n, c]) => `${n}(${c})`).join(', ') : '(tidak ada)'}`);
const byId = new Map<string, number>();
for (const e of emps) if (e.id) byId.set(e.id, (byId.get(e.id) || 0) + 1);
const dupIds = [...byId.entries()].filter(([, n]) => n > 1);
console.log(`employee id duplikat: ${dupIds.length ? dupIds.map(([n, c]) => `${n}(${c})`).join(', ') : '(tidak ada)'}`);
const noSpv = emps.filter((e) => !e.spv);
console.log(`karyawan tanpa SPV: ${noSpv.length}${noSpv.length ? ' -> ' + noSpv.slice(0, 5).map((e) => e.name).join(', ') : ''}`);
