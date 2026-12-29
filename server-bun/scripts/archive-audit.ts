// Arsip log lama (audit_logs + login_logs) ke tabel *_archive (default dry-run).
// Pakai: bun scripts/archive-audit.ts [--apply] [--days=365]
// Index (entity_type, entity_id, created_at) pada audit_logs dipastikan ada agar query riwayat cepat.
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const apply = process.argv.includes('--apply');
const daysArg = process.argv.find((a) => a.startsWith('--days='));
const days = daysArg ? Math.max(1, Math.floor(Number(daysArg.split('=')[1]) || 365)) : 365;

const conn = await mysql.createConnection(url);
await conn.query('CREATE TABLE IF NOT EXISTS audit_logs_archive LIKE audit_logs');
await conn.query('CREATE TABLE IF NOT EXISTS login_logs_archive LIKE login_logs');

const [idx] = await conn.query(
  "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND INDEX_NAME = 'idx_audit_entity_created'",
);
if ((idx as any[]).length === 0) {
  await conn.query('ALTER TABLE audit_logs ADD INDEX idx_audit_entity_created (entity_type, entity_id, created_at)');
  console.log('index idx_audit_entity_created dibuat');
} else {
  console.log('index idx_audit_entity_created sudah ada');
}

async function archiveTable(table: string, archive: string, label: string): Promise<number> {
  const [cnt] = await conn.query(`SELECT COUNT(*) c FROM ${table} WHERE created_at < NOW() - INTERVAL ? DAY`, [days]);
  const total = Number((cnt as any[])[0].c);
  console.log(`${label} lebih tua dari ${days} hari: ${total} baris`);
  if (!apply || !total) return 0;
  let moved = 0;
  for (;;) {
    const [rows] = await conn.query(`SELECT id FROM ${table} WHERE created_at < NOW() - INTERVAL ? DAY ORDER BY id LIMIT 1000`, [days]);
    const ids = (rows as any[]).map((r) => Number(r.id));
    if (!ids.length) break;
    await conn.beginTransaction();
    try {
      await conn.query(`INSERT INTO ${archive} SELECT * FROM ${table} WHERE id IN (${ids.join(',')})`);
      await conn.query(`DELETE FROM ${table} WHERE id IN (${ids.join(',')})`);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    }
    moved += ids.length;
    console.log(`  ${label} dipindah ${moved} baris...`);
  }
  return moved;
}

const movedAudit = await archiveTable('audit_logs', 'audit_logs_archive', 'audit');
const movedLogin = await archiveTable('login_logs', 'login_logs_archive', 'login');
if (!apply) {
  console.log('mode dry-run (tidak ada yang dipindah). Tambahkan --apply untuk menjalankan.');
} else {
  console.log(`selesai: ${movedAudit} baris audit + ${movedLogin} baris login diarsipkan`);
}
await conn.end();
