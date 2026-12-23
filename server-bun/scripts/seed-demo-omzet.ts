// Data demo omzet Januari-Desember 2025 dan 2026 untuk SEMUA sales.
// Kloning dokumen yang ada bila bulan itu belum punya dokumen, lalu isi
// TOTAL OMZET yang bervariasi. Idempoten: aman dijalankan berulang.
// Jalankan manual di database development:
//   cd server-bun; bun scripts/seed-demo-omzet.ts
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

const YEARS = [2025, 2026];
const [salesRows] = await conn.query(
  "SELECT DISTINCT salesman FROM incentive_documents WHERE doc_kind = 'sales' AND salesman IS NOT NULL ORDER BY salesman",
);
const sales = (salesRows as any[]).map((r) => r.salesman);

for (const [si, name] of sales.entries()) {
  const [srcRows] = await conn.query(
    "SELECT * FROM incentive_documents WHERE salesman = ? AND doc_kind = 'sales' ORDER BY id LIMIT 1",
    [name],
  );
  const src = (srcRows as any[])[0];
  if (!src) continue;
  let created = 0;

  for (const year of YEARS) {
    for (let m = 1; m <= 12; m += 1) {
      const period = `${year}-${String(m).padStart(2, '0')}`;
      const [exist] = await conn.query(
        "SELECT id FROM incentive_documents WHERE doc_kind = 'sales' AND salesman = ? AND period = ?",
        [name, period],
      );
      if ((exist as any[]).length) continue;

      // Omzet bervariasi per sales, bulan, dan tahun supaya grafik wajar.
      const omzet = 400_000_000 + ((m * 173 + si * 257 + (year - 2025) * 91) % 800) * 1_000_000;
      const target = 1_000_000_000;

      const [info] = await conn.query(
        `INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'sales', NULL, 'Final', ?, ?, ?, ?)`,
        [src.owner_id, src.format_id, src.division_id, name, src.salesman_position_id, src.product, period, src.wilayah, Math.round(omzet / 10), src.kwitansi, src.divisi],
      );
      const id = (info as any).insertId;

      await conn.query(
        `INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order)
         SELECT ?, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order
         FROM document_criteria_rows WHERE document_id = ?`,
        [id, src.id],
      );
      await conn.query(
        `UPDATE document_criteria_rows
         SET target_value = ?, achievement_value = ?, percentage = ?, status = ?
         WHERE document_id = ? AND label = 'TOTAL OMZET'`,
        [target, omzet, (omzet / target) * 100, omzet >= target ? 'Tercapai' : 'Gugur', id],
      );
      await conn.query(
        `INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
         SELECT ?, NULL, label, principal_id, brand_id, target, achievement, sort_order, is_group
         FROM golongan_rows WHERE document_id = ?`,
        [id, src.id],
      );
      created += 1;
    }
  }
  console.log(`${name}: +${created} dokumen baru`);
}

// Pass kedua: samakan TOTAL OMZET semua dokumen demo dengan tren naik
// (bulan makin besar, dan 2026 lebih tinggi dari 2025) supaya growth terlihat.
for (const [si, name] of sales.entries()) {
  for (const year of YEARS) {
    for (let m = 1; m <= 12; m += 1) {
      const period = `${year}-${String(m).padStart(2, '0')}`;
      const omzet = 400_000_000 + m * 45_000_000 + si * 25_000_000 + (year - 2025) * 60_000_000;
      const target = 1_000_000_000;
      await conn.query(
        `UPDATE document_criteria_rows c
         JOIN incentive_documents d ON d.id = c.document_id
         SET c.target_value = ?, c.achievement_value = ?, c.percentage = ?, c.status = ?
         WHERE d.salesman = ? AND d.period = ? AND d.doc_kind = 'sales' AND c.label = 'TOTAL OMZET'`,
        [target, omzet, (omzet / target) * 100, omzet >= target ? 'Tercapai' : 'Gugur', name, period],
      );
    }
  }
}

const [counts] = await conn.query(
  `SELECT salesman,
          SUM(period LIKE '2025-%') AS y2025,
          SUM(period LIKE '2026-%') AS y2026
   FROM incentive_documents WHERE doc_kind = 'sales'
   GROUP BY salesman ORDER BY salesman`,
);
console.table(counts);
await conn.end();
