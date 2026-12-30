// Import cabang PBJ / PBJ 2 / PBJ 3 + karyawannya ke master data.
// Kode dinormalkan (hilangkan spasi) supaya "PBM 2" di referensi cocok dengan
// "PBM2" di data karyawan. Default dry-run; jalankan dengan --apply untuk menulis.
//
// Pakai:
//   bun scripts/import-pbj.ts              # dry-run
//   bun scripts/import-pbj.ts --apply      # tulis ke database
import ExcelJS from 'exceljs';
import mysql from 'mysql2/promise';

const APPLY = process.argv.includes('--apply');
const FILE = process.argv.find((a) => !a.startsWith('--') && a.endsWith('.xlsx'))
  || 'C:\\Users\\pbj\\Downloads\\data sales, spv, dan cabang (3).xlsx';
const TARGET_CODES = ['PBJ', 'PBJ 2', 'PBJ 3'];
const REGION_NAME = 'KALIMANTAN SELATAN';
const DIVISION_NAME = 'PULAU BARU JAYA';

const REGION_LABELS: Record<string, string> = {
  KALSEL: 'KALIMANTAN SELATAN',
  KALTENG: 'KALIMANTAN TENGAH',
  KALTIM: 'KALIMANTAN TIMUR',
  KALTARA: 'KALIMANTAN UTARA',
};

const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();
const text = (cell: ExcelJS.Cell): string => {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'richText' in (v as any)) return (v as any).richText.map((x: any) => x.text).join('');
  if (typeof v === 'object' && 'text' in (v as any)) return String((v as any).text);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
};

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(FILE);
const ws = wb.worksheets[0];

// ---- Tabel referensi cabang (header provinsi di baris 1, blok kode/kota).
const header = ws.getRow(1);
const blocks: Array<{ region: string; codeCol: number; cityCol: number }> = [];
for (let c = 1; c <= ws.columnCount; c += 1) {
  const label = text(header.getCell(c)).trim().toUpperCase();
  if (REGION_LABELS[label]) blocks.push({ region: label, codeCol: c, cityCol: c + 1 });
}
const refByCode = new Map<string, { code: string; city: string; region: string }>();
for (const b of blocks) {
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const code = text(row.getCell(b.codeCol)).trim();
    const city = text(row.getCell(b.cityCol)).trim();
    if (!code || code.toUpperCase() === 'COMPANY CODE') continue; // baris sub-header
    refByCode.set(norm(code), { code, city, region: b.region });
  }
}

// Nama panjang PT: blok pasangan kolom SINGKATAN / KEPANJANGAN per provinsi
// (kolom17-24), baris berurutan sehingga sejajar. Dipakai sebagai nama cabang,
// kode tetap singkatan.
const LONG_NAME_PAIRS: Array<[number, number]> = [[17, 18], [19, 20], [21, 22], [23, 24]];
const longNameByCode = new Map<string, string>();
for (const [shortCol, longCol] of LONG_NAME_PAIRS) {
  for (let r = 4; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const short = text(row.getCell(shortCol)).trim();
    const long = text(row.getCell(longCol)).trim();
    if (!short || !long || short.toUpperCase() === 'SINGKATAN') continue;
    longNameByCode.set(norm(short), long);
  }
}

// ---- Karyawan.
type Emp = { id: string; code: string; rawCode: string; name: string; spv: string; area: string };
const emps: Emp[] = [];
const skipped: Array<{ name: string; code: string; reason: string }> = [];
for (let r = 2; r <= ws.rowCount; r += 1) {
  const row = ws.getRow(r);
  const id = text(row.getCell(1)).trim();
  const rawCode = text(row.getCell(2)).trim();
  const name = text(row.getCell(3)).trim();
  const spv = text(row.getCell(4)).trim();
  const area = text(row.getCell(5)).trim();
  if (!id && !name && !rawCode) continue;
  if (!rawCode || !name) continue;
  if (!refByCode.has(norm(rawCode))) {
    skipped.push({ name, code: rawCode, reason: 'kode tidak ada di tabel referensi cabang' });
    continue;
  }
  emps.push({ id, code: norm(rawCode), rawCode, name, spv, area });
}

const targetNorms = new Set(TARGET_CODES.map(norm));
const inScope = emps.filter((e) => targetNorms.has(e.code));
const outOfScope = emps.filter((e) => !targetNorms.has(e.code));

console.log(`mode            : ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
console.log(`file            : ${FILE}`);
console.log(`karyawan cocok  : ${emps.length} (dilewati ${skipped.length}: ${[...new Set(skipped.map((s) => s.code))].join(', ')})`);
console.log(`di luar cakupan : ${outOfScope.length} (kode lain)`);
console.log(`DALAM CAKUPAN   : ${inScope.length}`);

// ---- Cabang yang akan dibuat.
console.log('\n=== CABANG ===');
for (const code of TARGET_CODES) {
  const ref = refByCode.get(norm(code));
  const n = inScope.filter((e) => e.code === norm(code)).length;
  const long = (ref && longNameByCode.get(norm(code))) || '(tanpa nama panjang)';
  console.log(`  ${(ref?.code ?? code).padEnd(8)} ${long.padEnd(26)} kota=${ref?.city ?? '?'} region=${ref?.region ?? '?'} karyawan=${n}`);
}

// ---- SPV: nama unik dalam cakupan, plus penanda (BM). Casing diambil dari
// file apa adanya (file sendiri campur: "Azhari" dan "MULYADI YUDI PUTRA").
const spvMap = new Map<string, { label: string; isBm: boolean; branches: Set<string>; children: number }>();
for (const e of inScope) {
  const raw = e.spv.trim();
  if (!raw) continue;
  const isBm = /\(BM\)/i.test(raw);
  const label = raw.replace(/\s*\(BM\)/gi, '').replace(/\s+/g, ' ').trim();
  const key = label.toUpperCase();
  if (!spvMap.has(key)) spvMap.set(key, { label, isBm: false, branches: new Set(), children: 0 });
  const entry = spvMap.get(key)!;
  entry.isBm = entry.isBm || isBm;
  entry.branches.add(e.code);
  entry.children += 1;
}
console.log(`\n=== SPV DALAM CAKUPAN (${spvMap.size}) ===`);
for (const [name, info] of [...spvMap.entries()].sort((a, b) => b[1].children - a[1].children)) {
  console.log(`  ${name.padEnd(30)} anak=${String(info.children).padStart(2)} cabang=${[...info.branches].join(',')}${info.isBm ? '   <-- (BM)' : ''}`);
}

// ---- Karyawan yang namanya sama dengan SPV (dirinya sendiri supervisor).
const spvNames = new Set(spvMap.keys());
const selfSupervised = inScope.filter((e) => spvNames.has(e.name.replace(/\s+/g, ' ').trim().toUpperCase()));
console.log(`\nkaryawan yang juga tercatat sebagai SPV: ${selfSupervised.length}`);
for (const e of selfSupervised) console.log(`  ${e.rawCode} | ${e.name} | spv=${e.spv}`);

// ---- Nama duplikat dalam cakupan (posisi SALES harus unik, kalau tidak
// resolveSalesmanPositionId mengembalikan null dan dokumen tidak bisa dibuat).
const byName = new Map<string, number>();
for (const e of inScope) byName.set(`${e.code}|${e.name.toUpperCase()}`, (byName.get(`${e.code}|${e.name.toUpperCase()}`) || 0) + 1);
const dupes = [...byName.entries()].filter(([, n]) => n > 1);
console.log(`\nnama duplikat dalam satu cabang: ${dupes.length ? dupes.map(([k, n]) => `${k}(${n})`).join(', ') : '(tidak ada)'}`);
// Nama posisi = nama orang saja. Kode cabang (PBJ dst) tinggal di tabel cabang,
// bukan menempel di nama. Nama kembar dibedakan dengan Employee ID supaya
// dua-duanya tetap masuk: nama sales harus unik, kalau tidak
// resolveSalesmanPositionId mengembalikan null dan dokumen tidak bisa dibuat.
const salesDisplayName = (e: Emp) =>
  (byName.get(`${e.code}|${e.name.toUpperCase()}`) || 0) > 1 ? `${e.name} (${e.id})` : e.name;
// Format lama berprefix cabang, dipakai untuk menemukan baris yang sudah terlanjur dibuat.
const legacySalesName = (e: Emp) => `${e.code}-${salesDisplayName(e)}`;

const crossBranchNames = new Map<string, Set<string>>();
for (const e of inScope) {
  const k = e.name.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!crossBranchNames.has(k)) crossBranchNames.set(k, new Set());
  crossBranchNames.get(k)!.add(e.code);
}
const cross = [...crossBranchNames.entries()].filter(([, v]) => v.size > 1);
console.log(`nama sama lintas cabang: ${cross.length ? cross.map(([k, v]) => `${k}[${[...v].join(',')}]`).join(', ') : '(tidak ada)'}`);

// ---- Nama posisi yang akan dibuat.
console.log('\n=== CONTOH POSISI YANG AKAN DIBUAT ===');
for (const e of inScope.slice(0, 6)) {
  const spvKey = e.spv.replace(/\s*\(BM\)/gi, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const isSelf = spvKey === e.name.replace(/\s+/g, ' ').trim().toUpperCase();
  console.log(`  ${isSelf ? 'SPV' : 'SALES'}  ${salesDisplayName(e)}   (spv=${e.spv})`);
}

console.log(`\nRencana: ${new Set(inScope.map((e) => e.code)).size} cabang, ${spvMap.size} SPV, ${inScope.length - selfSupervised.length} SALES, ${selfSupervised.length} karyawan jadi SPV (dirinya sendiri supervisor).`);

if (!APPLY) {
  console.log('\nDRY-RUN selesai. Tambah --apply untuk menulis ke database.');
  process.exit(0);
}

// ============================ APPLY ============================
const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

// 1. Region (unik per nama).
let [regionRows] = await conn.query('SELECT id FROM regions WHERE name = ?', [REGION_NAME]);
if (!(regionRows as any[]).length) {
  const [info] = await conn.query('INSERT INTO regions (name) VALUES (?)', [REGION_NAME]);
  (regionRows as any[]).push({ id: (info as any).insertId });
}
const regionId = Number((regionRows as any[])[0].id);

// 2. Divisi patokan (opsional; bila tidak ada, cabang tetap tanpa divisi).
const [divRows] = await conn.query('SELECT id FROM divisions WHERE name = ?', [DIVISION_NAME]);
const divisionId = (divRows as any[]).length ? Number((divRows as any[])[0].id) : null;

// 3. Cabang.
const branchIdByCode = new Map<string, number>();
for (const code of TARGET_CODES) {
  const ref = refByCode.get(norm(code))!;
  const branchName = longNameByCode.get(norm(code)) || ref.code;
  const [existing] = await conn.query('SELECT id FROM branches WHERE code = ?', [ref.code]);
  let branchId: number;
  if ((existing as any[]).length) {
    branchId = Number((existing as any[])[0].id);
    // Sinkronkan nama: tipe data lama memakai kode sebagai nama.
    await conn.query('UPDATE branches SET name = ? WHERE id = ?', [branchName, branchId]);
    console.log(`cabang ${ref.code} sudah ada (id=${branchId}) -> ${branchName}`);
  } else {
    const [info] = await conn.query('INSERT INTO branches (name, code, city, region_id, is_active) VALUES (?, ?, ?, ?, 1)', [branchName, ref.code, ref.city, regionId]);
    branchId = (info as any).insertId;
    console.log(`cabang ${ref.code} dibuat (id=${branchId}) -> ${branchName}`);
  }
  branchIdByCode.set(norm(code), branchId);
  // Junction branch_regions: cabang sudah punya region_id, tapi banyak bacaan
  // (label area di Master, filter area) memakai tabel junction, bukan kolom itu.
  await conn.query('INSERT IGNORE INTO branch_regions (branch_id, region_id) VALUES (?, ?)', [branchId, regionId]);
  if (divisionId) {
    await conn.query('INSERT IGNORE INTO branch_divisions (branch_id, division_id, is_primary) VALUES (?, ?, 1)', [branchId, divisionId]);
  }
}

// 4. Posisi SPV dulu (jadi parent SALES).
const spvIdByName = new Map<string, number>();
for (const [spvKey, info] of spvMap) {
  // Nama SPV = nama orang saja; cabangnya lewat position_branches.
  const homeCode = [...info.branches].sort()[0];
  const displayName = info.label;
  const legacyName = `${homeCode}-${info.label}`;
  const [existing] = await conn.query(
    "SELECT id FROM positions WHERE position_type IN ('SPV','BM') AND name IN (?, ?)",
    [displayName, legacyName],
  );
  let spvId: number;
  if ((existing as any[]).length) {
    spvId = Number((existing as any[])[0].id);
    await conn.query('UPDATE positions SET name = ? WHERE id = ?', [displayName, spvId]);
  } else {
    const [info2] = await conn.query('INSERT INTO positions (name, position_type) VALUES (?, ?)', [displayName, 'SPV']);
    spvId = (info2 as any).insertId;
  }
  spvIdByName.set(spvKey, spvId);
  for (const b of info.branches) {
    await conn.query('INSERT IGNORE INTO position_branches (position_id, branch_id) VALUES (?, ?)', [spvId, branchIdByCode.get(b)]);
  }
  console.log(`SPV ${displayName} id=${spvId} anak=${info.children}${info.isBm ? ' (BM)' : ''}`);
}

// 5. Posisi SALES.
let salesMade = 0;
for (const e of inScope) {
  const displayName = salesDisplayName(e);
  const spvKey = e.spv.replace(/\s*\(BM\)/gi, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const spvId = spvIdByName.get(spvKey) ?? null;
  const branchId = branchIdByCode.get(e.code)!;

  const [existing] = await conn.query(
    "SELECT id FROM positions WHERE position_type = 'SALES' AND name IN (?, ?)",
    [displayName, legacySalesName(e)],
  );
  let posId: number;
  if ((existing as any[]).length) {
    posId = Number((existing as any[])[0].id);
    await conn.query('UPDATE positions SET name = ?, parent_position_id = ?, sales_code = ? WHERE id = ?', [displayName, spvId, e.id, posId]);
  } else {
    const [info] = await conn.query('INSERT INTO positions (name, position_type, parent_position_id, sales_code) VALUES (?, ?, ?, ?)', [displayName, 'SALES', spvId, e.id]);
    posId = (info as any).insertId;
    salesMade += 1;
  }
  await conn.query('INSERT IGNORE INTO position_branches (position_id, branch_id) VALUES (?, ?)', [posId, branchId]);
}
console.log(`SALES dibuat baru: ${salesMade} (total ${inScope.length})`);

// ---- Ringkasan akhir.
const [sumBranch] = await conn.query(
  `SELECT b.code, b.city, r.name region, COUNT(pb.position_id) posisi
     FROM branches b JOIN regions r ON r.id = b.region_id
     LEFT JOIN position_branches pb ON pb.branch_id = b.id
    WHERE b.code IN (?, ?, ?) GROUP BY b.id ORDER BY b.code`, TARGET_CODES);
console.log('\n=== RINGKASAN ===');
for (const row of sumBranch as any[]) console.log(`  ${row.code} | ${row.city} | ${row.region} | ${row.posisi} posisi`);

const [typeCount] = await conn.query(
  `SELECT p.position_type, COUNT(*) n FROM positions p
     JOIN position_branches pb ON pb.position_id = p.id
     JOIN branches b ON b.id = pb.branch_id
    WHERE b.code IN (?, ?, ?) GROUP BY p.position_type`, TARGET_CODES);
console.log('tipe posisi:', (typeCount as any[]).map((r) => `${r.position_type}=${r.n}`).join(', '));

await conn.end();
console.log('\nSelesai.');
