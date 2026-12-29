// Skema Drizzle untuk MariaDB (server). SQLite tetap dipakai untuk data lokal mobile.
import { sql } from 'drizzle-orm';
import {
  mysqlTable, int, varchar, text, double, datetime, tinyint,
  primaryKey, uniqueIndex, index,
} from 'drizzle-orm/mysql-core';

const createdAt = datetime('created_at', { mode: 'string' }).notNull().default(sql`CURRENT_TIMESTAMP`);
const updatedAt = datetime('updated_at', { mode: 'string' }).notNull().default(sql`CURRENT_TIMESTAMP`);

export const regions = mysqlTable('regions', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  isActive: int('is_active').notNull().default(1),
  createdAt,
}, (t) => [uniqueIndex('idx_regions_name').on(t.name)]);

export const divisions = mysqlTable('divisions', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  code: varchar('code', { length: 20 }),
  color: varchar('color', { length: 10 }),
  isActive: int('is_active').notNull().default(1),
  createdAt,
}, (t) => [uniqueIndex('idx_divisions_name').on(t.name), uniqueIndex('idx_divisions_code').on(t.code)]);

export const principals = mysqlTable('principals', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  code: varchar('code', { length: 20 }),
  address: varchar('address', { length: 200 }),
  divisionId: int('division_id').references(() => divisions.id, { onDelete: 'set null' }),
  isActive: int('is_active').notNull().default(1),
  createdAt,
}, (t) => [uniqueIndex('idx_principals_name').on(t.name)]);

export const brands = mysqlTable('brands', {
  id: int('id').autoincrement().primaryKey(),
  principalId: int('principal_id').notNull().references(() => principals.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  isActive: int('is_active').notNull().default(1),
  createdAt,
}, (t) => [uniqueIndex('idx_brands_principal_name').on(t.principalId, t.name)]);

export const branches = mysqlTable('branches', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  code: varchar('code', { length: 20 }),
  address: varchar('address', { length: 200 }),
  city: varchar('city', { length: 80 }),
  regionId: int('region_id').notNull().references(() => regions.id, { onDelete: 'restrict' }),
  isActive: int('is_active').notNull().default(1),
  createdAt,
}, (t) => [index('idx_branches_region').on(t.regionId)]);

export const branchDivisions = mysqlTable('branch_divisions', {
  branchId: int('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  divisionId: int('division_id').notNull().references(() => divisions.id, { onDelete: 'cascade' }),
  isPrimary: int('is_primary').notNull().default(0),
  createdAt,
}, (t) => [
  primaryKey({ columns: [t.branchId, t.divisionId] }),
  index('idx_branch_divisions_branch').on(t.branchId),
  index('idx_branch_divisions_division').on(t.divisionId),
]);

export const branchRegions = mysqlTable('branch_regions', {
  branchId: int('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  regionId: int('region_id').notNull().references(() => regions.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.branchId, t.regionId] }),
  index('idx_branch_regions_branch').on(t.branchId),
  index('idx_branch_regions_region').on(t.regionId),
]);

export const documentFormats = mysqlTable('document_formats', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  version: varchar('version', { length: 20 }),
  active: int('active').notNull().default(1),
  createdAt,
}, (t) => [uniqueIndex('idx_document_formats_name').on(t.name)]);

export const criteriaDefinitions = mysqlTable('criteria_definitions', {
  id: int('id').autoincrement().primaryKey(),
  label: varchar('label', { length: 120 }).notNull(),
  targetUnit: varchar('target_unit', { length: 20 }),
  formula: text('formula'),
  sortOrder: int('sort_order').notNull().default(0),
  active: int('active').notNull().default(1),
  createdAt,
  updatedAt,
});

export const positions = mysqlTable('positions', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  salesCode: varchar('sales_code', { length: 20 }),
  positionType: varchar('position_type', { length: 10 }).notNull(),
  joinDate: varchar('join_date', { length: 10 }),
  parentPositionId: int('parent_position_id').references((): any => positions.id, { onDelete: 'set null' }),
  branchId: int('branch_id').references(() => branches.id, { onDelete: 'set null' }),
  active: int('active').notNull().default(1),
  createdAt,
  updatedAt,
}, (t) => [
  index('idx_positions_parent').on(t.parentPositionId),
  index('idx_positions_branch').on(t.branchId),
]);

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  username: varchar('username', { length: 80 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(),
  parentId: int('parent_id').references((): any => users.id, { onDelete: 'set null' }),
  createdBy: int('created_by').references((): any => users.id, { onDelete: 'set null' }),
  salesCode: varchar('sales_code', { length: 20 }),
  positionId: int('position_id').references(() => positions.id, { onDelete: 'set null' }),
  avatarKey: varchar('avatar_key', { length: 20 }),
  avatarColor: varchar('avatar_color', { length: 10 }),
  active: int('active').notNull().default(1),
  createdAt,
  updatedAt,
}, (t) => [uniqueIndex('idx_users_username').on(t.username)]);

export const sessions = mysqlTable('sessions', {
  id: int('id').autoincrement().primaryKey(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  userId: int('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: datetime('expires_at', { mode: 'string' }).notNull(),
  createdAt,
}, (t) => [
  uniqueIndex('idx_sessions_token_hash').on(t.tokenHash),
  index('idx_sessions_user_id').on(t.userId),
  index('idx_sessions_expires_at').on(t.expiresAt),
]);

export const userBranches = mysqlTable('user_branches', {
  userId: int('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  branchId: int('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.userId, t.branchId] }),
  index('idx_user_branches_user').on(t.userId),
  index('idx_user_branches_branch').on(t.branchId),
]);

export const positionBranches = mysqlTable('position_branches', {
  positionId: int('position_id').notNull().references(() => positions.id, { onDelete: 'cascade' }),
  branchId: int('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.positionId, t.branchId] }),
  index('idx_position_branches_position').on(t.positionId),
  index('idx_position_branches_branch').on(t.branchId),
]);

export const positionCriteria = mysqlTable('position_criteria', {
  positionId: int('position_id').notNull().references(() => positions.id, { onDelete: 'cascade' }),
  criteriaId: int('criteria_id').notNull().references(() => criteriaDefinitions.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.positionId, t.criteriaId] }),
  index('idx_position_criteria_position').on(t.positionId),
  index('idx_position_criteria_criteria').on(t.criteriaId),
]);

export const incentiveDocuments = mysqlTable('incentive_documents', {
  id: int('id').autoincrement().primaryKey(),
  ownerId: int('owner_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  formatId: int('format_id').references(() => documentFormats.id, { onDelete: 'set null' }),
  divisionId: int('division_id').references(() => divisions.id, { onDelete: 'set null' }),
  salesman: varchar('salesman', { length: 120 }),
  salesmanPositionId: int('salesman_position_id').references(() => positions.id, { onDelete: 'set null' }),
  product: varchar('product', { length: 120 }),
  period: varchar('period', { length: 7 }),
  status: varchar('status', { length: 10 }).notNull().default('Draft'),
  wilayah: varchar('wilayah', { length: 120 }),
  insentifTotal: double('insentif_total'),
  kwitansi: text('kwitansi'),
  createdAt,
  updatedAt,
  divisi: varchar('divisi', { length: 120 }),
  periodEnd: varchar('period_end', { length: 7 }),
  docKind: varchar('doc_kind', { length: 10 }).notNull().default('sales'),
  positionId: int('position_id').references(() => positions.id, { onDelete: 'set null' }),
}, (t) => [
  index('idx_doc_sales_period').on(t.salesman, t.period),
  index('idx_doc_spv_period').on(t.positionId, t.period, t.periodEnd),
  index('idx_documents_owner').on(t.ownerId),
  // Satu dokumen per sales/SPV per periode; dicegah di DB, bukan hanya cek aplikasi.
  uniqueIndex('uq_doc_kind_salesman_period').on(t.docKind, t.salesman, t.period),
  uniqueIndex('uq_doc_kind_salesman_pos_period').on(t.docKind, t.salesmanPositionId, t.period),
  uniqueIndex('uq_doc_spv_range').on(t.docKind, t.positionId, t.period, t.periodEnd),
]);

export const golonganRows = mysqlTable('golongan_rows', {
  id: int('id').autoincrement().primaryKey(),
  documentId: int('document_id').notNull().references(() => incentiveDocuments.id, { onDelete: 'cascade' }),
  label: varchar('label', { length: 120 }),
  parentId: int('parent_id').references((): any => golonganRows.id, { onDelete: 'cascade' }),
  principalId: int('principal_id').references(() => principals.id, { onDelete: 'set null' }),
  brandId: int('brand_id').references(() => brands.id, { onDelete: 'set null' }),
  target: double('target'),
  achievement: double('achievement'),
  sortOrder: int('sort_order').notNull().default(0),
  isGroup: int('is_group').notNull().default(0),
  createdAt,
}, (t) => [
  index('idx_golongan_rows_document_id').on(t.documentId),
  index('idx_golongan_rows_parent_id').on(t.parentId),
]);

export const documentCriteriaRows = mysqlTable('document_criteria_rows', {
  id: int('id').autoincrement().primaryKey(),
  documentId: int('document_id').notNull().references(() => incentiveDocuments.id, { onDelete: 'cascade' }),
  criteriaId: int('criteria_id').notNull().references(() => criteriaDefinitions.id, { onDelete: 'restrict' }),
  label: varchar('label', { length: 120 }).notNull(),
  targetUnit: varchar('target_unit', { length: 20 }),
  formula: text('formula'),
  targetValue: double('target_value'),
  achievementValue: double('achievement_value'),
  percentage: double('percentage'),
  percentageValue: double('percentage_value'),
  status: varchar('status', { length: 20 }),
  incentiveAmount: double('incentive_amount'),
  sortOrder: int('sort_order').notNull().default(0),
}, (t) => [index('idx_document_criteria_rows_document_id').on(t.documentId)]);

export const auditLogs = mysqlTable('audit_logs', {
  id: int('id').autoincrement().primaryKey(),
  // Nullable + SET NULL: akun yang dihapus tidak menghapus jejak audit, hanya
  // aktornya dikosongkan. NOT NULL + RESTRICT dulu membuat hapus akun gagal 500.
  actorId: int('actor_id').references(() => users.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 20 }).notNull(),
  entityType: varchar('entity_type', { length: 40 }).notNull(),
  entityId: int('entity_id').notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  createdAt,
}, (t) => [index('idx_audit_logs_entity').on(t.entityType, t.entityId)]);

// Hak akses halaman per role: satu baris per (role, page_key).
export const rolePageAccess = mysqlTable('role_page_access', {
  role: varchar('role', { length: 20 }).notNull(),
  pageKey: varchar('page_key', { length: 40 }).notNull(),
  allowed: tinyint('allowed').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.role, t.pageKey] })]);

// Riwayat login: satu baris per percobaan login (berhasil atau gagal).
export const loginLogs = mysqlTable('login_logs', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').references(() => users.id, { onDelete: 'set null' }),
  username: varchar('username', { length: 80 }).notNull(),
  ip: varchar('ip', { length: 64 }),
  success: tinyint('success').notNull().default(1),
  createdAt,
}, (t) => [index('idx_login_logs_created').on(t.createdAt)]);

// Antrian export besar: metadata job persisten (file hasil di disk tmp).
export const exportJobs = mysqlTable('export_jobs', {
  id: varchar('id', { length: 36 }).notNull().primaryKey(),
  ownerId: int('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 20 }).notNull().default('queued'),
  filePath: varchar('file_path', { length: 255 }),
  error: text('error'),
  createdAt,
}, (t) => [index('idx_export_jobs_created').on(t.createdAt), index('idx_export_jobs_owner').on(t.ownerId)]);

// Nama salesman dari file upload yang belum ada sebagai jabatan SALES di master.
// Terlihat hanya superadmin (Master Data) agar jabatannya bisa dibuatkan.
export const unknownSalesmen = mysqlTable('unknown_salesmen', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  code: varchar('code', { length: 20 }),
  personName: varchar('person_name', { length: 120 }),
  wilayah: varchar('wilayah', { length: 120 }),
  areaName: varchar('area_name', { length: 120 }),
  branchName: varchar('branch_name', { length: 120 }),
  occurrences: int('occurrences').notNull().default(1),
  uploadedBy: varchar('uploaded_by', { length: 80 }),
  firstSeenAt: createdAt,
  lastSeenAt: datetime('last_seen_at', { mode: 'string' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => [uniqueIndex('uq_unknown_salesman_name').on(t.name), index('idx_unknown_salesman_last_seen').on(t.lastSeenAt)]);
