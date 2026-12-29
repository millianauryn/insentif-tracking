// Data demo untuk SALES DUMMY 1/2/3: Januari 2025 s/d Desember 2026 (24 bulan
// per sales, 72 dokumen). Angka dibuat acak tapi mengikuti aturan aplikasi:
//   golongan (2 brand + TOTAL) menjadi sumber TOTAL OMZET, GOLONGAN PRODUK dan
//   baris GOL YG GUGUR <50%; status serta insentif memakai rumus yang sama
//   dengan upsertCriteriaRows (docs.ts) dan golonganStats (client/src/lib/golongan.js).
// Idempoten: PRNG berbasis (salesman, period), jadi dijalankan ulang hasilnya sama.
//
// Jalankan manual di database development:
//   cd server-bun; bun scripts/seed-dummy-sales.ts
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

const SALES = ['SALES DUMMY 1', 'SALES DUMMY 2', 'SALES DUMMY 3'];
const YEARS = [2025, 2026];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const PENERIMA = 'PT. BINTANG SINAR JAYA';

// Brand tetap (hanya dua di master), target dan rasio capaian bervariasi per bulan.
const BRANDS = [
  { sort: 1, brandId: 1, principalId: 1, label: 'BRAND ALPHA', targetMin: 300_000_000, targetMax: 900_000_000, ratioMin: 0.55, ratioMax: 1.35 },
  { sort: 2, brandId: 2, principalId: 1, label: 'BRAND BETA', targetMin: 200_000_000, targetMax: 700_000_000, ratioMin: 0.45, ratioMax: 1.25 },
];

const LABEL = {
  CALLS: 'EFFECTIVE CALLS',
  ITEMS: 'ITEM / FAKTOR',
  TRANS: 'LANGGANAN TRANSAKSI',
  OMZET: 'TOTAL OMZET',
  PRODUK: 'GOLONGAN PRODUK',
  GUGUR: 'GOL YG GUGUR KURANG DARI 50%',
  COMPLY: 'CALL COMPLIANCE',
};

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

// Rumus yang sama dengan upsertCriteriaRows di routes/documents.ts.
function derive(label: string, target: number | null, achievement: number | null, percentageValue: number | null, incentiveInput: number) {
  const pctTarget = target ?? 0;
  const pctAchievement = achievement ?? 0;
  const percentage = pctTarget > 0 ? (pctAchievement / pctTarget) * 100 : 0;
  const effectivePct = label === LABEL.COMPLY ? (percentageValue ?? 0) : percentage;
  const isPenalty = label === LABEL.GUGUR;
  const incentive = isPenalty
    ? incentiveInput
    : (incentiveInput > 0 && effectivePct >= 100 ? incentiveInput : 0);
  const status = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
  return { percentage: round2(percentage), status, incentive };
}

type Planned = {
  golongan: Array<{ sort: number; target: number; achievement: number }>;
  criteria: Array<{ criteriaId: number; label: string; target: number | null; achievement: number | null; percentageValue: number | null; incentive: number }>;
  total: number;
};

function plan(salesman: string, period: string): Planned {
  const rnd = mulberry32(hashSeed(`${salesman}|${period}`));

  const golongan = BRANDS.map((brand) => {
    const target = roundStep(int(rnd, brand.targetMin, brand.targetMax) / 1_000_000, 1) * 1_000_000;
    const achievement = roundStep(target * between(rnd, brand.ratioMin, brand.ratioMax) / 1_000_000, 1) * 1_000_000;
    return { sort: brand.sort, target, achievement };
  });
  const totalTarget = golongan.reduce((sum, row) => sum + row.target, 0);
  const totalAchievement = golongan.reduce((sum, row) => sum + row.achievement, 0);
  golongan.push({ sort: 3, target: totalTarget, achievement: totalAchievement });

  const pctOf = (row: { target: number; achievement: number }) => (row.target > 0 ? (row.achievement / row.target) * 100 : 0);
  const brandPcts = golongan.slice(0, 2).map(pctOf);
  const brandCount = brandPcts.length;
  const achieved = brandPcts.filter((p) => p >= 100).length;
  const below50 = brandPcts.filter((p) => p < 50).length;
  const omzetPct = totalTarget > 0 ? (totalAchievement / totalTarget) * 100 : 0;

  // Tiga kriteria manual: target dan capaian di sekitar target.
  const manual = [
    { criteriaId: 1, label: LABEL.CALLS, target: int(rnd, 15, 30), ratioMin: 0.7, ratioMax: 1.3, perUnit: 10_000 },
    { criteriaId: 2, label: LABEL.ITEMS, target: int(rnd, 20, 40), ratioMin: 0.65, ratioMax: 1.3, perUnit: 5_000 },
    { criteriaId: 3, label: LABEL.TRANS, target: int(rnd, 25, 50), ratioMin: 0.7, ratioMax: 1.25, perUnit: 8_000 },
  ].map((row) => {
    const achievement = Math.max(0, Math.round(row.target * between(rnd, row.ratioMin, row.ratioMax)));
    const pct = row.target > 0 ? (achievement / row.target) * 100 : 0;
    return {
      criteriaId: row.criteriaId,
      label: row.label,
      target: row.target,
      achievement,
      percentageValue: null,
      // Insentif diusulkan sebanding capaian; derive() memotong jadi 0 bila Gugur.
      incentive: roundStep(row.target * row.perUnit * (pct / 100), 1_000),
    };
  });

  const criteria = [
    ...manual,
    {
      criteriaId: 4,
      label: LABEL.OMZET,
      target: totalTarget,
      achievement: totalAchievement,
      percentageValue: round2(omzetPct),
      incentive: roundStep(totalAchievement * 0.004, 50_000),
    },
    { criteriaId: 5, label: LABEL.PRODUK, target: brandCount, achievement: achieved, percentageValue: null, incentive: 250_000 },
    { criteriaId: 6, label: LABEL.GUGUR, target: 45, achievement: below50, percentageValue: null, incentive: 0 },
    { criteriaId: 7, label: LABEL.COMPLY, target: null, achievement: null, percentageValue: int(rnd, 85, 100), incentive: 0 },
  ].map((row) => {
    const d = derive(row.label, row.target, row.achievement, row.percentageValue, row.incentive);
    return {
      criteriaId: row.criteriaId,
      label: row.label,
      target: row.target,
      achievement: row.achievement,
      percentageValue: row.percentageValue,
      incentive: d.incentive,
      percentage: d.percentage,
      status: d.status,
    };
  });

  return { golongan, criteria, total: criteria.reduce((sum, row) => sum + row.incentive, 0) };
}

let docsUpdated = 0;
let rowsUpdated = 0;

for (const salesman of SALES) {
  const [docs] = await conn.query(
    "SELECT id, period FROM incentive_documents WHERE doc_kind = 'sales' AND salesman = ? ORDER BY period",
    [salesman],
  );
  for (const doc of docs as Array<{ id: number; period: string }>) {
    const planned = plan(salesman, doc.period);

    for (const row of planned.golongan) {
      const [info] = await conn.query(
        'UPDATE golongan_rows SET target = ?, achievement = ? WHERE document_id = ? AND sort_order = ?',
        [row.target, row.achievement, doc.id, row.sort],
      );
      rowsUpdated += (info as any).affectedRows;
    }

    for (const row of planned.criteria) {
      const [info] = await conn.query(
        `UPDATE document_criteria_rows
            SET target_value = ?, achievement_value = ?, percentage = ?, percentage_value = ?, status = ?, incentive_amount = ?
          WHERE document_id = ? AND criteria_id = ?`,
        [row.target, row.achievement, row.percentage, row.percentageValue, row.status, row.incentive, doc.id, row.criteriaId],
      );
      rowsUpdated += (info as any).affectedRows;
    }

    const [yearText, monthText] = doc.period.split('-');
    const kwitansi = JSON.stringify({
      penerima: PENERIMA,
      jumlahUang: `Insentif ${BULAN[Number(monthText) - 1]} ${yearText} - ${salesman}`,
    });
    await conn.query(
      'UPDATE incentive_documents SET insentif_total = ?, kwitansi = ?, updated_at = NOW() WHERE id = ?',
      [planned.total, kwitansi, doc.id],
    );
    docsUpdated += 1;
  }
}

// Verifikasi: baca ulang dari database, turunkan ulang, dan cocokkan dengan
// aturan aplikasi. Angka tidak cocok berarti data tidak sesuai aturan.
const problems: string[] = [];
// NULL harus dibandingkan sebagai NULL, bukan lewat Number() yang mengubahnya jadi 0.
const sameNumber = (actual: unknown, expected: number | null) =>
  expected === null ? actual === null || actual === undefined : Number(actual) === expected;
for (const salesman of SALES) {
  const [docs] = await conn.query(
    "SELECT id, period FROM incentive_documents WHERE doc_kind = 'sales' AND salesman = ? ORDER BY period",
    [salesman],
  );
  for (const doc of docs as Array<{ id: number; period: string }>) {
    const [gol] = await conn.query('SELECT label, target, achievement, is_group, sort_order FROM golongan_rows WHERE document_id = ? ORDER BY sort_order', [doc.id]);
    const [crit] = await conn.query('SELECT label, target_value, achievement_value, percentage, percentage_value, status, incentive_amount FROM document_criteria_rows WHERE document_id = ? ORDER BY sort_order', [doc.id]);
    const [meta] = await conn.query('SELECT insentif_total FROM incentive_documents WHERE id = ?', [doc.id]);

    const brands = (gol as any[]).filter((r) => !r.is_group);
    const totalRow = (gol as any[]).find((r) => r.is_group && String(r.label).toUpperCase() === 'TOTAL');
    const sumTarget = brands.reduce((s, r) => s + Number(r.target || 0), 0);
    const sumAch = brands.reduce((s, r) => s + Number(r.achievement || 0), 0);
    if (Number(totalRow?.target) !== sumTarget || Number(totalRow?.achievement) !== sumAch) {
      problems.push(`${salesman} ${doc.period}: TOTAL golongan tidak sama dengan jumlah brand`);
    }

    const pcts = brands.map((r) => (Number(r.target) > 0 ? (Number(r.achievement) / Number(r.target)) * 100 : 0));
    const stats = { brandCount: brands.length, achieved: pcts.filter((p) => p >= 100).length, below50: pcts.filter((p) => p < 50).length };
    const omzetTarget = Number(totalRow?.target) || 0;
    const omzetAch = Number(totalRow?.achievement) || 0;

    for (const c of crit as any[]) {
      const label = String(c.label || '').trim().toUpperCase();
      let wantTarget: number | null = Number(c.target_value);
      let wantAch: number | null = Number(c.achievement_value);
      if (label === LABEL.OMZET) { wantTarget = omzetTarget; wantAch = omzetAch; }
      else if (label === LABEL.PRODUK) { wantTarget = stats.brandCount; wantAch = stats.achieved; }
      else if (label === LABEL.GUGUR) { wantAch = stats.below50; }
      else if (label === LABEL.COMPLY) { wantTarget = null; wantAch = null; }

      const pctTarget = wantTarget ?? 0;
      const percentage = pctTarget > 0 ? ((wantAch ?? 0) / pctTarget) * 100 : 0;
      const effectivePct = label === LABEL.COMPLY ? Number(c.percentage_value) || 0 : percentage;
      const status = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
      const incentiveInput = Number(c.incentive_amount) || 0;
      const incentive = label === LABEL.GUGUR ? incentiveInput : (incentiveInput > 0 && effectivePct >= 100 ? incentiveInput : 0);

      if (!sameNumber(c.target_value, wantTarget)) problems.push(`${salesman} ${doc.period} ${label}: target ${c.target_value} != ${wantTarget}`);
      if (!sameNumber(c.achievement_value, wantAch)) problems.push(`${salesman} ${doc.period} ${label}: capaian ${c.achievement_value} != ${wantAch}`);
      if (Number(c.percentage || 0) !== round2(percentage)) problems.push(`${salesman} ${doc.period} ${label}: persen ${c.percentage} != ${round2(percentage)}`);
      if (String(c.status) !== status) problems.push(`${salesman} ${doc.period} ${label}: status ${c.status} != ${status}`);
      if (Number(c.incentive_amount || 0) !== incentive) problems.push(`${salesman} ${doc.period} ${label}: insentif ${c.incentive_amount} != ${incentive}`);
    }

    const sumIncentive = (crit as any[]).reduce((s, r) => s + Number(r.incentive_amount || 0), 0);
    if (Number(meta[0].insentif_total) !== sumIncentive) {
      problems.push(`${salesman} ${doc.period}: insentif_total ${meta[0].insentif_total} != jumlah baris ${sumIncentive}`);
    }
  }
}

const [stats] = await conn.query(
  `SELECT d.salesman, COUNT(DISTINCT d.id) dokumen,
          SUM(CASE WHEN c.status = 'Tercapai' THEN 1 ELSE 0 END) tercapai,
          SUM(CASE WHEN c.status = 'Gugur' THEN 1 ELSE 0 END) gugur,
          MIN(d.insentif_total) total_min, MAX(d.insentif_total) total_max,
          AVG(d.insentif_total) total_avg,
          SUM(CASE WHEN d.insentif_total = 0 THEN 1 ELSE 0 END) nol_rows
     FROM incentive_documents d
     JOIN document_criteria_rows c ON c.document_id = d.id
    WHERE d.doc_kind = 'sales' AND d.salesman IN (?, ?, ?)
    GROUP BY d.salesman`,
  SALES,
);

console.log(`dokumen diperbarui: ${docsUpdated}, baris diperbarui: ${rowsUpdated}`);
for (const row of stats as any[]) {
  console.log(`  ${row.salesman}: ${row.dokumen} dokumen, status tercapai/gugur ${row.tercapai}/${row.gugur}, total ${row.total_min}..${row.total_max} (rata-rata ${Math.round(row.total_avg)}, dokumen total nol: ${row.nol_rows / 7})`);
}
if (problems.length) {
  console.log(`VERIFIKASI GAGAL (${problems.length}):`);
  for (const p of problems.slice(0, 20)) console.log(`  - ${p}`);
} else {
  console.log('VERIFIKASI OK: semua baris cocok dengan aturan aplikasi');
}
await conn.end();
if (problems.length) process.exit(1);
