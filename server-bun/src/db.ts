// Data layer server: MariaDB lewat Drizzle ORM.
// SQLite tidak dipakai di server lagi — itu untuk data lokal mobile (offline cache).
import { and, count, eq, sql, type SQL } from 'drizzle-orm';
import { db } from './database.ts';
import { criteriaDefinitions, documentFormats, positions, rolePageAccess, users } from './schema.ts';
import { hashPassword, validatePassword, validateUsername } from './auth.ts';
import { CRITERIA_LABELS } from './constants.ts';
import { DEFAULT_PAGE_ACCESS, PAGES, ROLES } from './pageAccess.ts';

export { db };

type Row = Record<string, any>;

// Helper query: pakai sql template Drizzle (parameter tetap ter-bind, aman).
export async function all<T = Row>(chunk: SQL): Promise<T[]> {
  const result = await db.execute(chunk);
  return result[0] as unknown as T[];
}

export async function one<T = Row>(chunk: SQL): Promise<T | null> {
  const rows = await all<T>(chunk);
  return rows[0] ?? null;
}

export async function run(chunk: SQL): Promise<any> {
  const result = await db.execute(chunk);
  return result[0];
}

// Posisi untuk nama salesman: cocok nama (huruf kecil, trim) hanya bila unik DAN aktif.
export async function resolveSalesmanPositionId(salesman: unknown): Promise<number | null> {
  const name = String(salesman || '').trim().toLowerCase();
  if (!name) return null;
  const rows = await db
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.active, 1), sql`lower(trim(${positions.name})) = ${name}`));
  if (rows.length > 1) {
    console.warn(`[resolveSalesmanPositionId] ambiguous name "${salesman}" matches ${rows.length} active positions; using name fallback`);
  }
  return rows.length === 1 ? rows[0].id : null;
}

// Seed data awal (idempoten): format dokumen, kriteria baku, superadmin pertama.
export async function seedDatabase(): Promise<void> {
  // Tabel akses halaman: dibuat di sini karena tidak ada langkah migrasi saat
  // startup. INSERT IGNORE menjaga pengaturan superadmin yang sudah ada.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS role_page_access (
    role VARCHAR(20) NOT NULL,
    page_key VARCHAR(40) NOT NULL,
    allowed TINYINT NOT NULL DEFAULT 0,
    PRIMARY KEY (role, page_key)
  )`);
  for (const role of ROLES) {
    for (const page of PAGES) {
      await db.insert(rolePageAccess).ignore().values({
        role,
        pageKey: page.key,
        allowed: DEFAULT_PAGE_ACCESS[role].includes(page.key) ? 1 : 0,
      });
    }
  }

  // Unique index anti-duplikat dokumen per periode. Gagal (mis. data lama
  // sudah duplikat) hanya dicatat, startup tetap jalan; cek aplikasi tetap aktif.
  for (const ddl of [
    'ALTER TABLE incentive_documents ADD UNIQUE INDEX uq_doc_kind_salesman_period (doc_kind, salesman, period)',
    'ALTER TABLE incentive_documents ADD UNIQUE INDEX uq_doc_kind_salesman_pos_period (doc_kind, salesman_position_id, period)',
    'ALTER TABLE incentive_documents ADD UNIQUE INDEX uq_doc_spv_range (doc_kind, position_id, period, period_end)',
  ]) {
    try { await db.execute(sql.raw(ddl)); } catch (err: any) {
      const errno = err?.errno ?? err?.cause?.errno;
      if (errno !== 1061) console.warn(`[seed] index belum bisa dibuat (${ddl}):`, err?.code || err?.message);
    }
  }

  await db.execute(sql`CREATE TABLE IF NOT EXISTS login_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    username VARCHAR(80) NOT NULL,
    ip VARCHAR(64) NULL,
    success TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_login_logs_created (created_at)
  )`);

  // Warna tag divisi (opsional, #RRGGBB).
  try { await db.execute(sql`ALTER TABLE divisions ADD COLUMN color VARCHAR(10)`); } catch (err: any) {
    const errno = err?.errno ?? err?.cause?.errno;
    if (errno !== 1060) console.warn('[seed] kolom divisions.color belum bisa dibuat:', err?.code || err?.message);
  }

  for (const name of ['Default', 'Sales', 'SPV', 'BM']) {
    await db.insert(documentFormats).ignore().values({ name, version: '1', active: 1 });
  }

  const [criteriaCount] = await db.select({ value: count() }).from(criteriaDefinitions);
  if (Number(criteriaCount?.value || 0) === 0) {
    const targetUnits: Record<string, string> = {
      'EFFECTIVE CALLS': 'calls', 'ITEM / FAKTOR': 'items', 'LANGGANAN TRANSAKSI': 'transactions',
      'TOTAL OMZET': 'Rp', 'GOLONGAN PRODUK': 'products', 'GOL YG GUGUR KURANG DARI 50%': 'count', 'CALL COMPLIANCE': '%',
    };
    await db.insert(criteriaDefinitions).values(
      CRITERIA_LABELS.map((label, idx) => ({ label, targetUnit: targetUnits[label] || '', sortOrder: idx + 1 })),
    );
  }

  const [userCount] = await db.select({ value: count() }).from(users);
  if (Number(userCount?.value || 0) > 0) return;

  const username = process.env.SUPERADMIN_USERNAME || 'superadmin';
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!password) {
    console.warn('WARNING: SUPERADMIN_PASSWORD not set — skipping superadmin seed. Set it and restart, or create the admin via /api/users.');
    return;
  }
  if (!validateUsername(username) || !validatePassword(password)) {
    console.warn('WARNING: SUPERADMIN credentials invalid — skipping superadmin seed.');
    return;
  }
  const passwordHash = await hashPassword(password);
  const info = await db.insert(users).values({ username, passwordHash, role: 'superadmin', active: 1 });
  console.log(`Seeded Super Admin user: ${username} (id: ${info[0].insertId})`);
}
