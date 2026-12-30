// Data layer server: MariaDB lewat Drizzle ORM.
// SQLite tidak dipakai di server lagi — itu untuk data lokal mobile (offline cache).
import { and, count, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from './database.ts';
import { branches, criteriaDefinitions, documentFormats, positionCriteria, positions, rolePageAccess, users } from './schema.ts';
import { hashPassword, validatePassword, validateUsername } from './auth.ts';
import { CRITERIA_BY_POSITION_TYPE, CRITERIA_LABELS } from './constants.ts';
import { DEFAULT_PAGE_ACCESS, PAGES, ROLES } from './pageAccess.ts';

export { db };

type Row = Record<string, any>;

// Validasi cabang yang dirujuk branch_ids: tanpa ini, cabang yang terhapus di
// antara form dimuat dan dikirim membuat insert user_branches /
// position_branches gagal FK dan dibalas 500 SERVER_ERROR yang menyesatkan.
// Dipakai rute users dan positions.
export async function missingBranchIds(ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const found = await db.select({ id: branches.id }).from(branches).where(inArray(branches.id, ids));
  const foundSet = new Set(found.map((b) => Number(b.id)));
  return ids.filter((id) => !foundSet.has(id));
}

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

// Posisi SALES aktif untuk nama salesman. Aturan input: salesman harus ada di
// database sebagai jabatan SALES aktif. Pencocokan: nama penuh (termasuk prefix
// divisi, mis. "PBJ-NAFISAH") harus unik; bila tidak ada, coba nama setelah
// strip pertama (mis. "NAFISAH") bila juga unik. Ambigu/tidak ada -> null.
export async function resolveSalesmanPositionId(salesman: unknown): Promise<number | null> {
  const name = String(salesman || '').trim().toLowerCase();
  if (!name) return null;
  const byName = async (candidate: string) => db
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.active, 1), eq(positions.positionType, 'SALES'), sql`lower(trim(${positions.name})) = ${candidate}`));
  const exact = await byName(name);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) {
    console.warn(`[resolveSalesmanPositionId] ambiguous name "${salesman}" matches ${exact.length} active SALES positions`);
    return null;
  }
  const dash = name.indexOf('-');
  if (dash <= 0) return null;
  const suffix = name.slice(dash + 1).trim();
  if (!suffix) return null;
  const bySuffix = await byName(suffix);
  if (bySuffix.length > 1) {
    console.warn(`[resolveSalesmanPositionId] ambiguous suffix "${suffix}" for "${salesman}" matches ${bySuffix.length} active SALES positions`);
    return null;
  }
  return bySuffix.length === 1 ? bySuffix[0].id : null;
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

  // Hapus akun dulu selalu gagal 500: audit_logs.actor_id NOT NULL dengan
  // ON DELETE RESTRICT memblokir penghapusan user yang punya riwayat aksi.
  // Longgarkan ke nullable + SET NULL sekali; jejak audit tetap tersimpan,
  // hanya aktornya yang dikosongkan saat akunnya dihapus.
  try {
    const fkRows = (await db.execute(sql`
      SELECT col.IS_NULLABLE AS nullable, c.DELETE_RULE AS deleteRule
      FROM information_schema.COLUMNS col
      JOIN information_schema.KEY_COLUMN_USAGE k
        ON k.TABLE_SCHEMA = col.TABLE_SCHEMA
       AND k.TABLE_NAME = col.TABLE_NAME
       AND k.COLUMN_NAME = col.COLUMN_NAME
      JOIN information_schema.REFERENTIAL_CONSTRAINTS c
        ON c.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
       AND c.CONSTRAINT_NAME = k.CONSTRAINT_NAME
       AND c.TABLE_NAME = k.TABLE_NAME
      WHERE col.TABLE_SCHEMA = DATABASE()
        AND col.TABLE_NAME = 'audit_logs'
        AND col.COLUMN_NAME = 'actor_id'
        AND k.REFERENCED_TABLE_NAME = 'users'`))[0] as unknown as any[];
    const fk = fkRows[0];
    if (fk && (fk.nullable !== 'YES' || fk.deleteRule !== 'SET NULL')) {
      if (fk.nullable !== 'YES') await db.execute(sql.raw('ALTER TABLE audit_logs MODIFY actor_id INT NULL'));
      await db.execute(sql.raw('ALTER TABLE audit_logs DROP FOREIGN KEY audit_logs_actor_id_users_id_fk'));
      await db.execute(sql.raw('ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_actor_id_users_id_fk FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE NO ACTION'));
      console.log('[seed] audit_logs.actor_id dilonggarkan: nullable + ON DELETE SET NULL');
    }
  } catch (err: any) {
    console.warn('[seed] audit_logs.actor_id tidak bisa dilonggarkan:', err?.cause?.message || err?.code || err?.message);
  }

  await db.execute(sql`CREATE TABLE IF NOT EXISTS export_jobs (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    owner_id INT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued',
    file_path VARCHAR(255) NULL,
    error TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_export_jobs_created (created_at),
    INDEX idx_export_jobs_owner (owner_id)
  )`);

  await db.execute(sql`CREATE TABLE IF NOT EXISTS unknown_salesmen (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    code VARCHAR(20) NULL,
    person_name VARCHAR(120) NULL,
    wilayah VARCHAR(120) NULL,
    area_name VARCHAR(120) NULL,
    branch_name VARCHAR(120) NULL,
    occurrences INT NOT NULL DEFAULT 1,
    uploaded_by VARCHAR(80) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX uq_unknown_salesman_name (name),
    INDEX idx_unknown_salesman_last_seen (last_seen_at)
  )`);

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

  // Preset kriteria per tipe jabatan untuk jabatan yang belum punya kriteria sama
  // sekali (BM ringkas, SPV menengah, Sales lengkap). Jabatan yang sudah diatur
  // manual tidak disentuh.
  const allCriteria = await db.select({ id: criteriaDefinitions.id, label: criteriaDefinitions.label }).from(criteriaDefinitions);
  const criteriaIdByUpperLabel = new Map(allCriteria.map((c) => [String(c.label).trim().toUpperCase(), c.id]));
  const existingLinks = await db.select({ positionId: positionCriteria.positionId }).from(positionCriteria);
  const linkedPositionIds = new Set(existingLinks.map((l) => Number(l.positionId)));
  const allPositions = await db.select({ id: positions.id, positionType: positions.positionType }).from(positions);
  const presetRows = allPositions
    .filter((p) => !linkedPositionIds.has(Number(p.id)))
    .flatMap((p) => (CRITERIA_BY_POSITION_TYPE[p.positionType] || CRITERIA_BY_POSITION_TYPE.SALES)
      .map((label) => criteriaIdByUpperLabel.get(label))
      .filter((id): id is number => !!id)
      .map((criteriaId) => ({ positionId: p.id, criteriaId })));
  if (presetRows.length) await db.insert(positionCriteria).values(presetRows);
  void presetRows.length;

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
