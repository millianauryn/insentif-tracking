import { Elysia } from 'elysia';
import { eq, inArray, sql } from 'drizzle-orm';
import { authDerive, requireRole, requireUser, clearCriteriaCache } from '../middleware.ts';
import { badRequest, notFound, unprocessable } from '../http.ts';
import { all, db, missingBranchIds } from '../db.ts';
import { positionBranches, positionCriteria, positions } from '../schema.ts';

const VALID_TYPES = ['BM', 'SPV', 'SALES'];

// Urutan list Jabatan User: BM -> SPV -> SALES.
const POSITION_ORDER = `
  ORDER BY CASE p.position_type WHEN 'BM' THEN 0 WHEN 'SPV' THEN 1 ELSE 2 END,
           CASE WHEN p.sales_code IS NOT NULL AND p.sales_code <> ''
                     AND p.sales_code NOT REGEXP '[^0-9]' THEN 0 ELSE 1 END,
           CASE WHEN p.sales_code IS NOT NULL AND p.sales_code <> ''
                     AND p.sales_code NOT REGEXP '[^0-9]' THEN CAST(p.sales_code AS SIGNED) END,
           p.name`;

const POSITION_SELECT = `
  SELECT p.id, p.name, p.sales_code, p.position_type, p.join_date, p.parent_position_id, p.branch_id, p.active,
         CASE WHEN p.position_type = 'BM' OR p.name LIKE '%(BM)%' THEN 1 ELSE 0 END AS is_bm,
         spv.name AS parent_position_name
  FROM positions p LEFT JOIN positions spv ON spv.id = p.parent_position_id`;

// Atasan (parent) tidak wajib. Yang dijaga: parent ada dan bukan diri sendiri.
async function hierarchyError(parentPositionId: unknown, selfId: unknown = null): Promise<string | null> {
  if (!parentPositionId) return null;
  if (selfId !== null && Number(parentPositionId) === Number(selfId)) {
    return 'Position cannot be its own parent';
  }
  const parent = await db.select({ id: positions.id }).from(positions).where(eq(positions.id, Number(parentPositionId))).limit(1);
  if (!parent[0]) return 'Parent position not found';
  return null;
}

function validateArrayFields(body: any): void {
  if (body.branch_ids !== undefined && !Array.isArray(body.branch_ids)) throw badRequest('branch_ids harus array');
  if (body.criteria_ids !== undefined && !Array.isArray(body.criteria_ids)) throw badRequest('criteria_ids harus array');
}

// Cabang bisa terhapus antara form dimuat dan dikirim; tanpa cek ini insert
// position_branches gagal FK dan dibalas 500 SERVER_ERROR yang menyesatkan.
async function assertBranchesExist(branchIds: unknown): Promise<void> {
  if (!Array.isArray(branchIds)) return;
  const missing = await missingBranchIds([...new Set(branchIds.map(Number))]);
  if (missing.length) {
    throw unprocessable(`Cabang tidak ditemukan (id ${missing.join(', ')}). Muat ulang halaman lalu pilih cabang yang tersedia.`, 'BRANCH_NOT_FOUND');
  }
}

// Dua scan penuh (position_branches + position_criteria, ±2,3ms) dijalankan di
// setiap GET /api/positions. Di-cache singkat; rute tulis mengosongkannya lewat
// hook di bawah. Dua detik cukup: definisi kriteria yang dihapus baru akan
// hilang dari `criteria_ids` setelah TTL, dan itu jendela yang tidak terlihat.
const BRIDGE_TTL_MS = 2_000;
let bridgeCache: { branchesBy: Map<number, number[]>; criteriaBy: Map<number, number[]>; at: number } | null = null;

export function positionsRoutes() {
  return new Elysia({ prefix: '/api/positions' })
    .derive(authDerive())
    .onAfterResponse(({ request }) => {
      if (request.method !== 'GET') bridgeCache = null;
    })
    .get('/', async ({ authUser }) => {
      const user = requireUser(authUser);
      const list = user.role === 'superadmin'
        ? await all(sql`${sql.raw(POSITION_SELECT)} ${sql.raw(POSITION_ORDER)}`)
        : await all(sql`${sql.raw(POSITION_SELECT)} WHERE p.active = 1 ${sql.raw(POSITION_ORDER)}`);

      if (!bridgeCache || Date.now() - bridgeCache.at >= BRIDGE_TTL_MS) {
        const branchesBy = new Map<number, number[]>();
        for (const r of await db.select({ positionId: positionBranches.positionId, branchId: positionBranches.branchId }).from(positionBranches)) {
          if (!branchesBy.has(r.positionId)) branchesBy.set(r.positionId, []);
          branchesBy.get(r.positionId)!.push(r.branchId);
        }
        const criteriaBy = new Map<number, number[]>();
        for (const r of await db.select({ positionId: positionCriteria.positionId, criteriaId: positionCriteria.criteriaId }).from(positionCriteria)) {
          if (!criteriaBy.has(r.positionId)) criteriaBy.set(r.positionId, []);
          criteriaBy.get(r.positionId)!.push(r.criteriaId);
        }
        bridgeCache = { branchesBy, criteriaBy, at: Date.now() };
      }
      const { branchesBy, criteriaBy } = bridgeCache;
      return {
        positions: (list as any[]).map((p) => ({
          ...p,
          branch_ids: branchesBy.get(Number(p.id)) || [],
          criteria_ids: criteriaBy.get(Number(p.id)) || [],
        })),
      };
    })
    .post('/', async ({ authUser, body, set }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      if (!input.name || String(input.name).trim() === '') throw badRequest('Nama wajib diisi');
      if (!VALID_TYPES.includes(input.position_type)) throw badRequest('Tipe posisi tidak valid');
      validateArrayFields(input);
      const { name, position_type, join_date, parent_position_id, branch_ids, criteria_ids, sales_code } = input;
      const hierarchyMsg = await hierarchyError(parent_position_id);
      if (hierarchyMsg) throw badRequest(hierarchyMsg);
      await assertBranchesExist(branch_ids);

      const positionId = await db.transaction(async (tx) => {
        const info = await tx.insert(positions).values({
          name: String(name).trim(),
          salesCode: sales_code || null,
          positionType: position_type,
          joinDate: join_date || null,
          parentPositionId: parent_position_id || null,
          branchId: branch_ids?.[0] || null,
        });
        const id = Number(info[0].insertId);
        if (Array.isArray(branch_ids) && branch_ids.length > 0) {
          await tx.insert(positionBranches).values([...new Set(branch_ids.map(Number))].map((bid) => ({ positionId: id, branchId: bid })));
        }
        if (Array.isArray(criteria_ids) && criteria_ids.length > 0) {
          await tx.insert(positionCriteria).values([...new Set(criteria_ids.map(Number))].map((cid) => ({ positionId: id, criteriaId: cid })));
        }
        return id;
      });

      // Jabatan SALES baru membersihkan catatan salesman tak dikenal yang cocok.
      if (position_type === 'SALES') {
        try {
          const pname = String(name).trim().toUpperCase();
          await db.execute(sql`DELETE FROM unknown_salesmen WHERE UPPER(TRIM(name)) = ${pname} OR UPPER(TRIM(SUBSTRING_INDEX(name, '-', -1))) = ${pname}`);
        } catch { /* tabel mungkin belum ada di DB lama */ }
      }

      const created = (await all(sql`${sql.raw(POSITION_SELECT)} WHERE p.id = ${positionId}`))[0];
      clearCriteriaCache(Number(user.id));
      set.status = 201;
      return { message: 'Position created', position: { ...created, branch_ids: branch_ids || [], criteria_ids: criteria_ids || [] } };
    })
    // Terapkan preset kriteria ke semua jabatan sejenis (tab Kriteria Dokumen).
    // Menimpa pilihan kriteria lama tiap jabatan tipe itu dalam satu transaksi.
    .post('/apply-criteria-preset', async ({ authUser, body }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      if (!VALID_TYPES.includes(input.position_type)) throw badRequest('Tipe posisi tidak valid');
      validateArrayFields(input);
      const type = String(input.position_type);
      const rawIds: unknown[] = Array.isArray(input.criteria_ids) ? input.criteria_ids : [];
      const ids = [...new Set(rawIds.map((v) => Number(v)))].filter((n) => Number.isFinite(n));
      const targets = await db.select({ id: positions.id }).from(positions).where(eq(positions.positionType, type));
      const targetIds = targets.map((t) => Number(t.id));
      if (targetIds.length) {
        await db.transaction(async (tx) => {
          await tx.delete(positionCriteria).where(inArray(positionCriteria.positionId, targetIds));
          if (ids.length) {
            await tx.insert(positionCriteria).values(targetIds.flatMap((positionId) => ids.map((criteriaId) => ({ positionId, criteriaId }))));
          }
        });
        clearCriteriaCache(Number(user.id));
      }
      return { message: 'Preset applied', updated: targetIds.length, criteria_ids: ids };
    })
    .patch('/:id', async ({ authUser, body, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      validateArrayFields(input);
      const id = Number(params.id);
      const { name, position_type, join_date, parent_position_id, branch_ids, criteria_ids, active, sales_code } = input;
      const position = await db.select({ id: positions.id, positionType: positions.positionType, parentPositionId: positions.parentPositionId })
        .from(positions).where(eq(positions.id, id)).limit(1).then((r) => r[0]);
      if (!position) throw notFound('Position not found');
      if (position_type !== undefined && !VALID_TYPES.includes(position_type)) throw badRequest('Invalid position type');
      await assertBranchesExist(branch_ids);
      if (position_type !== undefined || parent_position_id !== undefined) {
        const hierarchyMsg = await hierarchyError(
          parent_position_id !== undefined ? (parent_position_id || null) : position.parentPositionId,
          id,
        );
        if (hierarchyMsg) throw badRequest(hierarchyMsg);
      }

      const updates: Partial<typeof positions.$inferInsert> = {};
      if (name !== undefined) updates.name = String(name).trim();
      if (sales_code !== undefined) updates.salesCode = sales_code || null;
      if (position_type !== undefined) updates.positionType = position_type;
      if (join_date !== undefined) updates.joinDate = join_date || null;
      if (parent_position_id !== undefined) updates.parentPositionId = parent_position_id || null;
      if (active !== undefined) updates.active = active ? 1 : 0;

      await db.transaction(async (tx) => {
        if (Object.keys(updates).length > 0) {
          await tx.update(positions).set({ ...updates, updatedAt: sql`NOW()` }).where(eq(positions.id, id));
        }
        if (Array.isArray(branch_ids)) {
          await tx.delete(positionBranches).where(eq(positionBranches.positionId, id));
          const unique = [...new Set(branch_ids.map(Number))];
          if (unique.length) await tx.insert(positionBranches).values(unique.map((bid) => ({ positionId: id, branchId: bid })));
          // Sinkronkan kolom denormalisasi. PATCH dulu hanya mengubah
          // position_branches, jadi branch_id menusa dan dashboard menampilkan
          // cabang lama. Kolom ini dibaca middleware (kriteria), spv.ts (scope),
          // dan label cabang di dashboard.
          await tx.update(positions).set({ branchId: unique[0] ?? null, updatedAt: sql`NOW()` }).where(eq(positions.id, id));
        }
        if (Array.isArray(criteria_ids)) {
          await tx.delete(positionCriteria).where(eq(positionCriteria.positionId, id));
          const unique = [...new Set(criteria_ids.map(Number))];
          if (unique.length) await tx.insert(positionCriteria).values(unique.map((cid) => ({ positionId: id, criteriaId: cid })));
        }
      });

      clearCriteriaCache(Number(user.id));
      return { message: 'Position updated' };
    })
    .delete('/:id', async ({ authUser, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const position = await db.select({ id: positions.id }).from(positions).where(eq(positions.id, id)).limit(1);
      if (!position[0]) throw notFound('Position not found');
      await db.delete(positions).where(eq(positions.id, id));
      clearCriteriaCache(Number(user.id));
      return { message: 'Position deleted' };
    });
}
