// Salin seluruh data dari SQLite lama ke MariaDB (sekali jalan).
// Jalankan: cd server-bun; bun scripts/migrate-sqlite-to-mariadb.ts [path-sqlite]
import { Database } from 'bun:sqlite';
import { pool } from '../src/database.ts';

const sqlitePath = process.argv[2] || '../server/data/incentive.sqlite';
const source = new Database(sqlitePath, { readonly: true });

const TABLES = [
  'regions', 'divisions', 'principals', 'brands', 'branches', 'branch_divisions', 'branch_regions',
  'document_formats', 'criteria_definitions', 'positions', 'users', 'sessions', 'user_branches',
  'position_branches', 'position_criteria', 'incentive_documents', 'golongan_rows',
  'document_criteria_rows', 'audit_logs',
];

const isoToSql = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  // sessions.expires_at disimpan ISO ('2026-...T...Z'); MariaDB DATETIME pakai spasi.
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(value);
  return m ? `${m[1]} ${m[2]}` : value;
};

const conn = await pool.getConnection();
try {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of TABLES) {
    await conn.query(`DELETE FROM \`${table}\``);
    const rows = source.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    if (!rows.length) { console.log(`${table}: 0`); continue; }
    const columns = Object.keys(rows[0]);
    const placeholders = columns.map(() => '?').join(', ');
    const sql = `INSERT INTO \`${table}\` (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders})`;
    for (const row of rows) {
      await conn.query(sql, columns.map((c) => isoToSql(row[c])));
    }
    console.log(`${table}: ${rows.length}`);
  }
} finally {
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  conn.release();
  source.close();
  await pool.end();
}
console.log('Migrasi selesai.');
