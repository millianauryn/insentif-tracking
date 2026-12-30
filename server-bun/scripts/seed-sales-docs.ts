// Isi dokumen sales per cabang: Januari s/d Desember tahun yang dipilih.
//
// Aturan angka mengikuti aplikasi, bukan angka bebas:
//   golongan (brand + TOTAL) menjadi sumber TOTAL OMZET, GOLONGAN PRODUK dan
//   baris GOL YG GUGUR <50%; status serta insentif memakai rumus yang sama
//   dengan upsertCriteriaRows (routes/documents.ts) dan golonganStats,
//   omzetTotals (client/src/lib/golongan.js).
// Idempoten: PRNG berbasis (salesman, period), jadi dijalankan ulang hasilnya
// sama. Dokumen yang belum ada di-INSERT, yang sudah ada di-UPDATE.
//
// Pakai:
//   bun scripts/seed-sales-docs.ts                          # dry-run, PBJ 2,2025-2026
//   bun scripts/seed-sales-docs.ts --apply
//   bun scripts/seed-sales-docs.ts --branch=PBJ --years=2026
import mysql from 'mysql2/promise';

const APPLY = process.argv.includes('--apply');
const argOf = (name: string, fallback: string) => {
  const found = process.argv.find((a) => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const BRANCH_CODE = argOf('branch', 'PBJ 2');
const YEARS = argOf('years', '2025,2026').split(',').map((y) => Number(y.trim())).filter((y) => Number.isInteger(y));
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const PENERIMA = 'PT. BINTANG SINAR JAYA';
const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();

// Brand tetap; target dan rasio capaian bervariasi per bulan supaya grafik wajar.
const BRAND_RATIO = { targetMin: 300_000_000, targetMax: 900_000_000, ratioMin: 0.5, ratioMax: 1.35 };

// PRNG deterministik supaya pengulangan tidak mengubah data.
function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (rnd: () => number, min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
const between = (rnd: () => number, min: number, max: number) => min + rnd() * (max - min);
const roundStep = (value: number, step: number) => Math.round(value / step) * step;
const round2 = (value: number) => Math.round(value * 100) / 100;

type CritDef = { id: number; label: string; targetUnit: string | null; sortOrder: number };
type BrandRow = { id: number; name: string; principalId: number | null };
type PlannedGolongan = { label: string; principalId: number | null; brandId: number | null; target: number; achievement: number; sortOrder: number; isGroup: number };
type PlannedCriteria = { criteriaId: number; label: string; target: number | null; achievement: number | null; percentageValue: number | null; percentage: number; status: string; incentive: number };

// Rumus yang sama dengan upsertCriteriaRows di routes/documents.ts.
function derive(label: string, target: number | null, achievement: number | null, percentageValue: number | null, incentiveInput: number) {
  const pctTarget = target ?? 0;
  const pctAchievement = achievement ?? 0;
  const percentage = pctTarget > 0 ? (pctAchievement / pctTarget) * 100 : 0;
  const effectivePct = label === 'CALL COMPLIANCE' ? (percentageValue ?? 0) : percentage;
  const incentive = label === 'GOL YG GUGUR KURANG DARI 50%'
    ? incentiveInput
    : (incentiveInput > 0 && effectivePct >= 100 ? incentiveInput : 0);
  const status = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
  return { percentage: round2(percentage), status, incentive };
}

function plan(salesman: string, period: string, brands: BrandRow[], criteria: CritDef[]) {
  const rnd = mulberry32(hashSeed(`${salesman}|${period}`));

  // Golongan: satu baris brand + satu baris TOTAL (is_group =1, label TOTAL,
  // jadi klien membacanya sebagai type 'total').
  const brandRows = brands.map((brand, idx) => {
    const target = roundStep(int(rnd, BRAND_RATIO.targetMin, BRAND_RATIO.targetMax) / 1_000_000, 1) * 1_000_000;
    const achievement = roundStep(target * between(rnd, BRAND_RATIO.ratioMin, BRAND_RATIO.ratioMax) / 1_000_000, 1) * 1_000_000;
    return {
      label: brand.name,
      principalId: brand.principalId,
      brandId: brand.id,
      target,
      achievement,
      sortOrder: idx + 1,
      isGroup: 0,
    };
  });
  const totalTarget = brandRows.reduce((s, r) => s + r.target, 0);
  const totalAchievement = brandRows.reduce((s, r) => s + r.achievement, 0);
  const golongan: PlannedGolongan[] = [...brandRows, {
    label: 'TOTAL', principalId: null, brandId: null, target: totalTarget, achievement: totalAchievement,
    sortOrder: brandRows.length + 1, isGroup: 1,
  }];

  const pcts = brandRows.map((r) => (r.target > 0 ? (r.achievement / r.target) * 100 : 0));
  const stats = { brandCount: brandRows.length, achieved: pcts.filter((p) => p >= 100).length, below50: pcts.filter((p) => p < 50).length };
  const omzetPct = totalTarget > 0 ? (totalAchievement / totalTarget) * 100 : 0;

  // Tiga kriteria manual: target dan capaian di sekitar target.
  const manual = [
    { label: 'EFFECTIVE CALLS', target: int(rnd, 15, 30), ratioMin: 0.7, ratioMax: 1.3, perUnit: 10_000 },
    { label: 'ITEM / FAKTOR', target: int(rnd, 20, 40), ratioMin: 0.65, ratioMax: 1.3, perUnit: 5_000 },
    { label: 'LANGGANAN TRANSAKSI', target: int(rnd, 25, 50), ratioMin: 0.7, ratioMax: 1.25, perUnit: 8_000 },
  ].map((row) => {
    const achievement = Math.max(0, Math.round(row.target * between(rnd, row.ratioMin, row.ratioMax)));
    const pct = row.target > 0 ? (achievement / row.target) * 100 : 0;
    return {
      label: row.label,
      target: row.target,
      achievement,
      percentageValue: null as number | null,
      incentive: roundStep(row.target * row.perUnit * (pct / 100), 1_000),
    };
  });

  const wanted: Record<string, { target: number | null; achievement: number | null; percentageValue: number | null; incentive: number }> = {
    'EFFECTIVE CALLS': manual[0],
    'ITEM / FAKTOR': manual[1],
    'LANGGANAN TRANSAKSI': manual[2],
    'TOTAL OMZET': { target: totalTarget, achievement: totalAchievement, percentageValue: round2(omzetPct), incentive: roundStep(totalAchievement * 0.004, 50_000) },
    'GOLONGAN PRODUK': { target: stats.brandCount, achievement: stats.achieved, percentageValue: null, incentive: 250_000 },
    'GOL YG GUGUR KURANG DARI 50%': { target: 45, achievement: stats.below50, percentageValue: null, incentive: 0 },
    'CALL COMPLIANCE': { target: null, achievement: null, percentageValue: int(rnd, 85, 100), incentive: 0 },
  };

  const plannedCriteria: PlannedCriteria[] = criteria.map((def) => {
    const pick = wanted[def.label] ?? { target: null, achievement: null, percentageValue: null, incentive: 0 };
    const d = derive(def.label, pick.target, pick.achievement, pick.percentageValue, pick.incentive);
    return {
      criteriaId: def.id,
      label: def.label,
      target: pick.target,
      achievement: pick.achievement,
      percentageValue: pick.percentageValue,
      percentage: d.percentage,
      status: d.status,
      incentive: d.incentive,
    };
  });

  return { golongan, criteria: plannedCriteria, total: plannedCriteria.reduce((s, r) => s + r.incentive, 0) };
}

// ============================ JALANKAN ============================
const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);
const one = async <T>(sql: string, params: unknown[] = []): Promise<T | null> => {
  const [rows] = await conn.query(sql, params);
  return (rows as T[])[0] ?? null;
};
const many = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
  const [rows] = await conn.query(sql, params);
  return rows as T[];
};

const branch = await one<{ id: number; name: string; code: string; city: string | null }>(
  'SELECT id, name, code, city FROM branches WHERE code = ? OR name = ?', [BRANCH_CODE, BRANCH_CODE],
);
if (!branch) throw new Error(`cabang "${BRANCH_CODE}" tidak ditemukan`);

const division = await one<{ id: number; name: string }>(
  'SELECT d.id, d.name FROM branch_divisions bd JOIN divisions d ON d.id = bd.division_id WHERE bd.branch_id = ? ORDER BY bd.is_primary DESC LIMIT 1',
  [branch.id],
);
const format = await one<{ id: number }>("SELECT id FROM document_formats WHERE name = 'Sales' AND active = 1");
const brands = await many<BrandRow>('SELECT id, name, principal_id FROM brands WHERE is_active = 1 ORDER BY id');
const criteria = await many<CritDef>('SELECT id, label, target_unit AS targetUnit, sort_order AS sortOrder FROM criteria_definitions WHERE active = 1 ORDER BY sort_order, id');
const positions = await many<{ id: number; name: string }>(
  `SELECT p.id, p.name FROM positions p
     JOIN position_branches pb ON pb.position_id = p.id
    WHERE pb.branch_id = ? AND p.position_type = 'SALES' AND p.active = 1
    ORDER BY p.name`, [branch.id],
);

console.log(`mode      : ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
console.log(`cabang    : ${branch.name} (${branch.code}) kota=${branch.city ?? '-'}`);
console.log(`divisi    : ${division?.name ?? '(tanpa divisi)'} | format=${format?.id ?? '?'} | brand=${brands.length} | kriteria=${criteria.length}`);
console.log(`sales     : ${positions.length} orang x ${YEARS.length} tahun x12 bulan = ${positions.length * YEARS.length * 12} dokumen`);

if (!positions.length) throw new Error('tidak ada jabatan SALES aktif di cabang ini');
if (!brands.length) throw new Error('master brand kosong');
if (!criteria.length) throw new Error('master kriteria kosong');

let created = 0;
let updated = 0;
const periods: string[] = [];
for (const year of YEARS) for (let m = 1; m <= 12; m += 1) periods.push(`${year}-${String(m).padStart(2, '0')}`);

for (const pos of positions) {
  for (const period of periods) {
    const planned = plan(pos.name, period, brands, criteria);
    const existing = await one<{ id: number }>(
      "SELECT id FROM incentive_documents WHERE doc_kind = 'sales' AND salesman = ? AND period = ?", [pos.name, period],
    );

    let docId: number;
    if (existing) {
      docId = existing.id;
      if (APPLY) {
        await conn.query(
          'UPDATE incentive_documents SET insentif_total = ?, kwitansi = ?, updated_at = NOW() WHERE id = ?',
          [planned.total, JSON.stringify(kwitansiFor(pos.name, period)), docId],
        );
        updated += 1;
      }
    } else if (APPLY) {
      const [info] = await conn.query(
        `INSERT INTO incentive_documents
           (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end,
            doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
         VALUES (1, ?, ?, ?, ?, ?, ?, NULL, 'sales', NULL, 'Final', ?, ?, ?, ?)`,
        [
          format?.id ?? null, division?.id ?? null, pos.name, pos.id,
          brands.map((b) => b.name).join(', '), period, branch.city,
          planned.total, JSON.stringify(kwitansiFor(pos.name, period)), division?.name ?? null,
        ],
      );
      docId = Number((info as any).insertId);
      created += 1;
    } else {
      continue;
    }

    if (!APPLY) continue;

    // Golongan: ganti utuh supaya jumlah baris brand tidak menyisakan sisa.
    await conn.query('DELETE FROM golongan_rows WHERE document_id = ?', [docId]);
    for (const row of planned.golongan) {
      await conn.query(
        `INSERT INTO golongan_rows (document_id, label, principal_id, brand_id, parent_id, target, achievement, sort_order, is_group)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        [docId, row.label, row.principalId, row.brandId, row.target, row.achievement, row.sortOrder, row.isGroup],
      );
    }

    // Kriteria juga diganti utuh. Tanpa DELETE di depan, run berikutnya
    // menumpuk baris dan jumlah baris jadi kelipatan insentif_total.
    await conn.query('DELETE FROM document_criteria_rows WHERE document_id = ?', [docId]);
    const defsById = new Map(criteria.map((c) => [c.id, c]));
    for (const row of planned.criteria) {
      const def = defsById.get(row.criteriaId)!;
      await conn.query(
        `INSERT INTO document_criteria_rows
           (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value,
            percentage, percentage_value, status, incentive_amount, sort_order)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [
          docId, row.criteriaId, row.label, def.targetUnit, row.target, row.achievement,
          row.percentage, row.percentageValue, row.status, row.incentive, def.sortOrder,
        ],
      );
    }
  }
}

function kwitansiFor(salesman: string, period: string) {
  const [y, m] = period.split('-');
  return { penerima: PENERIMA, jumlahUang: `Insentif ${BULAN[Number(m) - 1]} ${y} - ${salesman}` };
}

console.log(APPLY ? `dokumen dibuat: ${created} | diperbarui: ${updated}` : 'DRY-RUN selesai. Tambah --apply untuk menulis.');

if (!APPLY) {
  await conn.end();
  process.exit(0);
}

// Verifikasi: baca ulang, turunkan ulang, cocokkan dengan aturan aplikasi.
const problems: string[] = [];
const sameNumber = (actual: unknown, expected: number | null) =>
  expected === null ? actual === null || actual === undefined : Number(actual) === expected;

const docs = await many<{ id: number; salesman: string; period: string; insentif_total: number | null }>(
  `SELECT id, salesman, period, insentif_total FROM incentive_documents
    WHERE doc_kind = 'sales' AND salesman IN (${positions.map(() => '?').join(',')})
    ORDER BY salesman, period`, positions.map((p) => p.name),
);

for (const doc of docs) {
  const gol = await many<{ label: string; target: number; achievement: number; is_group: number }>(
    'SELECT label, target, achievement, is_group FROM golongan_rows WHERE document_id = ? ORDER BY sort_order, id', [doc.id],
  );
  const crit = await many<{ label: string; target_value: number | null; achievement_value: number | null; percentage: number; percentage_value: number | null; status: string; incentive_amount: number }>(
    'SELECT label, target_value, achievement_value, percentage, percentage_value, status, incentive_amount FROM document_criteria_rows WHERE document_id = ? ORDER BY sort_order, id', [doc.id],
  );

  const brandsRows = gol.filter((r) => !r.is_group);
  const totalRow = gol.find((r) => r.is_group && r.label.toUpperCase() === 'TOTAL');
  const sumTarget = brandsRows.reduce((s, r) => s + Number(r.target || 0), 0);
  const sumAch = brandsRows.reduce((s, r) => s + Number(r.achievement || 0), 0);
  if (Number(totalRow?.target) !== sumTarget || Number(totalRow?.achievement) !== sumAch) {
    problems.push(`${doc.salesman} ${doc.period}: TOTAL golongan tidak sama dengan jumlah brand`);
  }

  const pcts = brandsRows.map((r) => (Number(r.target) > 0 ? (Number(r.achievement) / Number(r.target)) * 100 : 0));
  const stats = { brandCount: brandsRows.length, achieved: pcts.filter((p) => p >= 100).length, below50: pcts.filter((p) => p < 50).length };
  const omzetTarget = Number(totalRow?.target) || 0;
  const omzetAch = Number(totalRow?.achievement) || 0;

  for (const c of crit) {
    const label = c.label.trim().toUpperCase();
    let wantTarget: number | null = Number(c.target_value);
    let wantAch: number | null = Number(c.achievement_value);
    if (label === 'TOTAL OMZET') { wantTarget = omzetTarget; wantAch = omzetAch; }
    else if (label === 'GOLONGAN PRODUK') { wantTarget = stats.brandCount; wantAch = stats.achieved; }
    else if (label === 'GOL YG GUGUR KURANG DARI 50%') { wantAch = stats.below50; }
    else if (label === 'CALL COMPLIANCE') { wantTarget = null; wantAch = null; }

    const pctTarget = wantTarget ?? 0;
    const percentage = pctTarget > 0 ? ((wantAch ?? 0) / pctTarget) * 100 : 0;
    const effectivePct = label === 'CALL COMPLIANCE' ? Number(c.percentage_value) || 0 : percentage;
    const status = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
    const incentiveInput = Number(c.incentive_amount) || 0;
    const incentive = label === 'GOL YG GUGUR KURANG DARI 50%'
      ? incentiveInput
      : (incentiveInput > 0 && effectivePct >= 100 ? incentiveInput : 0);

    if (!sameNumber(c.target_value, wantTarget)) problems.push(`${doc.salesman} ${doc.period} ${label}: target ${c.target_value} != ${wantTarget}`);
    if (!sameNumber(c.achievement_value, wantAch)) problems.push(`${doc.salesman} ${doc.period} ${label}: capaian ${c.achievement_value} != ${wantAch}`);
    if (Number(c.percentage || 0) !== round2(percentage)) problems.push(`${doc.salesman} ${doc.period} ${label}: persen ${c.percentage} != ${round2(percentage)}`);
    if (String(c.status) !== status) problems.push(`${doc.salesman} ${doc.period} ${label}: status ${c.status} != ${status}`);
    if (Number(c.incentive_amount || 0) !== incentive) problems.push(`${doc.salesman} ${doc.period} ${label}: insentif ${c.incentive_amount} != ${incentive}`);
  }

  const sumIncentive = crit.reduce((s, r) => s + Number(r.incentive_amount || 0), 0);
  if (Number(doc.insentif_total) !== sumIncentive) {
    problems.push(`${doc.salesman} ${doc.period}: insentif_total ${doc.insentif_total} != jumlah baris ${sumIncentive}`);
  }
}

const [statsRows] = await conn.query(
  `SELECT salesman, COUNT(*) n, MIN(period) pmin, MAX(period) pmax,
          MIN(insentif_total) tmin, MAX(insentif_total) tmax, AVG(insentif_total) tavg
     FROM incentive_documents WHERE doc_kind = 'sales' AND salesman IN (${positions.map(() => '?').join(',')})
    GROUP BY salesman ORDER BY salesman`, positions.map((p) => p.name),
);
console.log(`\ndokumen terverifikasi: ${docs.length}`);
for (const row of statsRows as any[]) {
  console.log(`  ${row.salesman}: ${row.n} dokumen ${row.pmin}..${row.pmax} | total ${row.tmin}..${row.tmax} (rata-rata ${Math.round(row.tavg)})`);
}
if (problems.length) {
  console.log(`VERIFIKASI GAGAL (${problems.length}):`);
  for (const p of problems.slice(0, 20)) console.log(`  - ${p}`);
} else {
  console.log('VERIFIKASI OK: semua baris cocok dengan aturan aplikasi');
}
await conn.end();
if (problems.length) process.exit(1);
