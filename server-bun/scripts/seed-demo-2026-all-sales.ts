// Data demo Januari-Desember 2026 untuk SEMUA sales: kloning dokumen yang ada
// bila bulan itu belum punya dokumen, lalu isi TOTAL OMZET yang bervariasi.
// Jalankan manual di database development:
//   cd server-bun; bun scripts/seed-demo-2026-all-sales.ts
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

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

  for (let m = 1; m <= 12; m += 1) {
    const period = `2026-${String(m).padStart(2, '0')}`;
    const [exist] = await conn.query(
      "SELECT id FROM incentive_documents WHERE doc_kind = 'sales' AND salesman = ? AND period = ?",
      [name, period],
    );
    if ((exist as any[]).length) continue;

    // Omzet bervariasi per sales dan per bulan supaya grafik terlihat wajar.
    const omzet = 500_000_000 + ((m * 173 + si * 257) % 700) * 1_000_000;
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
  }
  console.log(`${name}: Jan-Des 2026 lengkap`);
}

const [counts] = await conn.query(
  "SELECT salesman, COUNT(*) c FROM incentive_documents WHERE doc_kind = 'sales' AND period LIKE '2026-%' GROUP BY salesman ORDER BY salesman",
);
console.table(counts);
await conn.end();
