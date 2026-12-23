// Data demo omzet 2025 untuk grafik perbandingan (Analisa Dokumen).
// Jalankan manual di database development:
//   cd server-bun; bun scripts/seed-demo-2025.ts
// Mengkloning satu dokumen sales yang ada lalu mengisi TOTAL OMZET 2025.
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

const [srcRows] = await conn.query(
  "SELECT * FROM incentive_documents WHERE salesman = 'SALES DUMMY 1' AND doc_kind = 'sales' ORDER BY id LIMIT 1",
);
const src = (srcRows as any[])[0];
if (!src) {
  console.error('Dokumen sumber SALES DUMMY 1 tidak ada.');
  process.exit(1);
}

const months = [
  { period: '2025-06', target: 1_000_000_000, omzet: 780_000_000 },
  { period: '2025-07', target: 1_000_000_000, omzet: 910_000_000 },
  { period: '2025-08', target: 1_000_000_000, omzet: 640_000_000 },
  { period: '2025-09', target: 1_000_000_000, omzet: 1_120_000_000 },
  { period: '2025-10', target: 1_000_000_000, omzet: 860_000_000 },
  { period: '2025-11', target: 1_000_000_000, omzet: 990_000_000 },
  { period: '2025-12', target: 1_000_000_000, omzet: 1_050_000_000 },
];

for (const m of months) {
  const [exist] = await conn.query(
    "SELECT id FROM incentive_documents WHERE salesman = ? AND period = ? AND doc_kind = 'sales'",
    [src.salesman, m.period],
  );
  if ((exist as any[]).length) continue;

  const [info] = await conn.query(
    `INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'sales', NULL, 'Final', ?, ?, ?, ?)`,
    [src.owner_id, src.format_id, src.division_id, src.salesman, src.salesman_position_id, src.product, m.period, src.wilayah, Math.round(m.omzet / 10), src.kwitansi, src.divisi],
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
    [m.target, m.omzet, (m.omzet / m.target) * 100, m.omzet >= m.target ? 'Tercapai' : 'Gugur', id],
  );
  await conn.query(
    `INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
     SELECT ?, NULL, label, principal_id, brand_id, target, achievement, sort_order, is_group
     FROM golongan_rows WHERE document_id = ?`,
    [id, src.id],
  );
  console.log(`2025 ${m.period}: dokumen ${id} (omzet ${m.omzet.toLocaleString('id-ID')})`);
}

console.log('Data demo 2025 siap.');
await conn.end();
