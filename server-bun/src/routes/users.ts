import { Elysia } from 'elysia';
import { count, eq, sql } from 'drizzle-orm';
import { hashPassword, validatePassword, validateUsername } from '../auth.ts';
import { authDerive, requireRole, requireUser } from '../middleware.ts';
import { badRequest, conflict, notFound, forbidden, unprocessable } from '../http.ts';
import { db, missingBranchIds } from '../db.ts';
import { positionBranches, positions, userBranches, users } from '../schema.ts';

const VALID_ROLES = ['superadmin', 'officer', 'observer'];

// Avatar pilihan superadmin: emoji (maks 4 kodepoin) + warna heks.
function cleanAvatarKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = Array.from(value.trim()).slice(0, 4).join('');
  return key || null;
}
function cleanAvatarColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : null;
}

function validateUserPayload(body: any, partial: boolean): void {
  if (body.username !== undefined && !validateUsername(body.username)) {
    throw badRequest('Username must be lowercase');
  }
  if (body.password !== undefined && !validatePassword(body.password)) {
    throw badRequest('Password minimal 6 karakter');
  }
  if (body.role !== undefined && !VALID_ROLES.includes(body.role)) {
    throw badRequest('Role tidak valid');
  }
  if (body.role === 'officer' && Array.isArray(body.branch_ids) && body.branch_ids.length === 0) {
    throw badRequest('Officer minimal 1 cabang');
  }
  void partial;
}

export function usersRoutes() {
  return new Elysia({ prefix: '/api/users' })
    .derive(authDerive())
    .get('/', async ({ authUser }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const list = await db.select({
        id: users.id, username: users.username, role: users.role, parentId: users.parentId,
        active: users.active, salesCode: users.salesCode, positionId: users.positionId,
        avatarKey: users.avatarKey, avatarColor: users.avatarColor,
      }).from(users);
      const links = await db.select({ userId: userBranches.userId, branchId: userBranches.branchId }).from(userBranches);
      const byUser = new Map<number, number[]>();
      for (const l of links) {
        if (!byUser.has(l.userId)) byUser.set(l.userId, []);
        byUser.get(l.userId)!.push(l.branchId);
      }
      return {
        users: list.map((u) => ({
          ...u,
          parent_id: u.parentId,
          sales_code: u.salesCode,
          position_id: u.positionId,
          avatar_key: u.avatarKey,
          avatar_color: u.avatarColor,
          branch_ids: byUser.get(u.id) || [],
        })),
      };
    })
    .post('/', async ({ authUser, body, set }) => {
      const actor = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      validateUserPayload(input, false);
      const { username, password, role: userRole, branch_ids, sales_code, position_id, avatar_key, avatar_color } = input;
      if (!validateUsername(username) || !validatePassword(password) || !userRole || !VALID_ROLES.includes(userRole)) {
        throw badRequest('Username must be lowercase and password must contain at least 6 characters');
      }
      if (await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1).then((r) => r[0])) {
        throw conflict('CONFLICT', 'Username already exists');
      }
      if (userRole === 'officer' && (!Array.isArray(branch_ids) || branch_ids.length === 0)) {
        throw badRequest('Officer must have at least one branch');
      }
      const uniqueBranches = Array.isArray(branch_ids) ? [...new Set(branch_ids.map(Number))] : [];
      // Cabang bisa terhapus antara form dimuat dan dikirim; tanpa cek ini
      // FK user_branches menjatuhkan request dengan 500 yang menyesatkan.
      const missingBranches = await missingBranchIds(uniqueBranches);
      if (missingBranches.length) {
        throw unprocessable(`Cabang tidak ditemukan (id ${missingBranches.join(', ')}). Muat ulang halaman lalu pilih cabang yang tersedia.`, 'BRANCH_NOT_FOUND');
      }
      if (position_id !== undefined && position_id !== null) {
        const pos = await db.select({ id: positions.id, positionType: positions.positionType }).from(positions)
          .where(sql`${positions.id} = ${position_id} AND ${positions.active} = 1`).limit(1).then((r) => r[0]);
        if (!pos) throw badRequest('Position not found or inactive');
        if (pos.positionType !== 'SALES') throw badRequest('Position must be SALES type');
        const posBranches = (await db.select({ branchId: positionBranches.branchId }).from(positionBranches).where(eq(positionBranches.positionId, Number(position_id)))).map((r) => r.branchId);
        const hasCommonBranch = Array.isArray(branch_ids) && branch_ids.some((bid: number) => posBranches.includes(Number(bid)));
        if (!hasCommonBranch) throw badRequest('Position must belong to at least one selected branch');
      }

      const passwordHash = await hashPassword(password);
      const userId = await db.transaction(async (tx) => {
        const info = await tx.insert(users).values({
          username,
          passwordHash,
          role: userRole,
          createdBy: Number(actor.id),
          salesCode: sales_code || null,
          positionId: position_id || null,
          avatarKey: cleanAvatarKey(avatar_key),
          avatarColor: cleanAvatarColor(avatar_color),
          active: 1,
        });
        const id = Number(info[0].insertId);
        if (uniqueBranches.length) {
          await tx.insert(userBranches).values(uniqueBranches.map((bid) => ({ userId: id, branchId: bid })));
        }
        return id;
      });
      set.status = 201;
      return { message: 'User created', user: { id: userId, username, role: userRole, branch_ids: branch_ids || [], sales_code, position_id, avatar_key: cleanAvatarKey(avatar_key), avatar_color: cleanAvatarColor(avatar_color) } };
    })
    .patch('/:id', async ({ authUser, body, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      validateUserPayload(input, true);
      const id = Number(params.id);
      const { username, password, role: userRole, active, parent_id, branch_ids, sales_code, position_id, avatar_key, avatar_color } = input;
      const user = await db.select({ id: users.id, role: users.role, active: users.active }).from(users).where(eq(users.id, id)).limit(1).then((r) => r[0]);
      if (!user) throw notFound('User not found');
      if (userRole !== undefined && !VALID_ROLES.includes(userRole)) throw badRequest('Invalid role');
      // Superadmin terakhir tidak boleh diturunkan atau dinonaktifkan.
      const nextRole = userRole !== undefined ? userRole : user.role;
      const nextActive = active !== undefined ? (active ? 1 : 0) : user.active;
      if (user.role === 'superadmin' && (nextRole !== 'superadmin' || !nextActive)) {
        const [{ value: activeSupers }] = await db.select({ value: count() }).from(users)
          .where(sql`${users.role} = 'superadmin' AND ${users.active} = 1`);
        if (Number(activeSupers) <= 1) throw forbidden('FORBIDDEN', 'Tidak bisa menurunkan atau menonaktifkan superadmin terakhir');
      }
      if (username !== undefined && !validateUsername(username)) throw badRequest('Username must be lowercase');
      if (password !== undefined && !validatePassword(password)) throw badRequest('Password must contain at least 6 characters');
      if (username !== undefined && await db.select({ id: users.id }).from(users).where(sql`${users.username} = ${username} AND ${users.id} != ${id}`).limit(1).then((r) => r[0])) {
        throw conflict('CONFLICT', 'Username already exists');
      }

      const finalRoleForCheck = userRole !== undefined ? userRole : user.role;
      if (Array.isArray(branch_ids) && finalRoleForCheck === 'officer' && branch_ids.length === 0) {
        throw badRequest('Officer must have at least one branch');
      }
      if (Array.isArray(branch_ids)) {
        const missingBranches = await missingBranchIds([...new Set(branch_ids.map(Number))]);
        if (missingBranches.length) {
          throw unprocessable(`Cabang tidak ditemukan (id ${missingBranches.join(', ')}). Muat ulang halaman lalu pilih cabang yang tersedia.`, 'BRANCH_NOT_FOUND');
        }
      }

      const updates: Partial<typeof users.$inferInsert> = {};
      if (username !== undefined) updates.username = username;
      if (password !== undefined) updates.passwordHash = await hashPassword(password);
      if (userRole !== undefined) updates.role = userRole;
      if (active !== undefined) updates.active = active ? 1 : 0;
      if (parent_id !== undefined) updates.parentId = parent_id || null;
      if (sales_code !== undefined) updates.salesCode = sales_code || null;
      if (position_id !== undefined) {
        if (position_id === null) {
          updates.positionId = null;
        } else {
          const pos = await db.select({ id: positions.id, positionType: positions.positionType }).from(positions)
            .where(sql`${positions.id} = ${position_id} AND ${positions.active} = 1`).limit(1).then((r) => r[0]);
          if (!pos) throw badRequest('Position not found or inactive');
          if (pos.positionType !== 'SALES') throw badRequest('Position must be SALES type');
          const finalBranchIds = Array.isArray(branch_ids)
            ? branch_ids
            : (await db.select({ branchId: userBranches.branchId }).from(userBranches).where(eq(userBranches.userId, id))).map((r) => r.branchId);
          const posBranches = (await db.select({ branchId: positionBranches.branchId }).from(positionBranches).where(eq(positionBranches.positionId, Number(position_id)))).map((r) => r.branchId);
          if (!finalBranchIds.some((bid: number) => posBranches.includes(Number(bid)))) {
            throw badRequest('Position must belong to at least one selected branch');
          }
          updates.positionId = Number(position_id);
        }
      }
      if (avatar_key !== undefined) updates.avatarKey = cleanAvatarKey(avatar_key);
      if (avatar_color !== undefined) updates.avatarColor = cleanAvatarColor(avatar_color);

      await db.transaction(async (tx) => {
        if (Object.keys(updates).length > 0) {
          await tx.update(users).set({ ...updates, updatedAt: sql`NOW()` }).where(eq(users.id, id));
        }
        if (Array.isArray(branch_ids)) {
          await tx.delete(userBranches).where(eq(userBranches.userId, id));
          const uniqueBranches = [...new Set(branch_ids.map(Number))];
          if (uniqueBranches.length) {
            await tx.insert(userBranches).values(uniqueBranches.map((bid) => ({ userId: id, branchId: bid })));
          }
        }
      });

      return { message: 'User updated' };
    })
    .delete('/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const user = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, id)).limit(1).then((r) => r[0]);
      if (!user) throw notFound('User not found');
      const [{ value }] = await db.select({ value: count() }).from(users)
        .where(sql`${users.role} = 'superadmin' AND ${users.active} = 1`);
      if (user.role === 'superadmin' && Number(value) <= 1) {
        throw forbidden('FORBIDDEN', 'Cannot delete the only Super Admin');
      }
      await db.delete(users).where(eq(users.id, id));
      return { message: 'User deleted' };
    });
}
