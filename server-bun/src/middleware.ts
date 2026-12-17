import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from './database.ts';
import { sessions, users } from './schema.ts';
import type { AuthUser, CookieJar } from './types.ts';
import { forbidden, unauthorized } from './http.ts';
import { PAGES, type PageKey } from './pageAccess.ts';

export function bearerToken(authorization?: string | null): string | undefined {
  const value = String(authorization || '');
  return value.startsWith('Bearer ') ? value.slice(7) : undefined;
}

export function tokenHash(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Sesi valid -> user; token hilang/kedaluwarsa/user nonaktif -> null.
export async function sessionUser(token?: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  const rows = await db
    .select({
      userId: users.id,
      username: users.username,
      role: users.role,
      avatarKey: users.avatarKey,
      avatarColor: users.avatarColor,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(sql`${sessions.tokenHash} = ${tokenHash(token)} AND ${sessions.expiresAt} > NOW() AND ${users.active} = 1`)
    .limit(1);
  const session = rows[0];
  if (!session) return null;
  return {
    id: session.userId,
    username: session.username,
    role: session.role,
    avatar_key: session.avatarKey,
    avatar_color: session.avatarColor,
  };
}

export function requireUser(user: AuthUser | null): AuthUser {
  if (!user) throw unauthorized();
  return user;
}

export function requireRole(user: AuthUser, ...allowedRoles: string[]): AuthUser {
  if (!allowedRoles.includes(user.role)) throw forbidden();
  return user;
}

// Halaman yang boleh dibuka per role. Superadmin selalu semua halaman; role
// tanpa baris di tabel hanya boleh Dashboard (fail-closed).
const PAGE_ACCESS_TTL_MS = 30_000;
const pageAccessCache = new Map<string, { map: Record<PageKey, boolean>; at: number }>();
const ALL_PAGES = Object.fromEntries(PAGES.map((p) => [p.key, true])) as Record<PageKey, boolean>;
const DASHBOARD_ONLY = Object.fromEntries(PAGES.map((p) => [p.key, p.key === 'dashboard'])) as Record<PageKey, boolean>;

export function clearPageAccessCache(): void { pageAccessCache.clear(); }

export async function pageAccessForRole(role: string): Promise<Record<PageKey, boolean>> {
  if (role === 'superadmin') return { ...ALL_PAGES };
  const hit = pageAccessCache.get(role);
  if (hit && Date.now() - hit.at < PAGE_ACCESS_TTL_MS) return { ...hit.map };
  const result = await db.execute(sql`SELECT page_key, allowed FROM role_page_access WHERE role = ${role}`);
  const list = result[0] as unknown as { page_key: string; allowed: number }[];
  const map = list.length
    ? Object.fromEntries(PAGES.map((p) => [p.key, list.some((r) => r.page_key === p.key && Number(r.allowed) === 1)])) as Record<PageKey, boolean>
    : DASHBOARD_ONLY;
  pageAccessCache.set(role, { map, at: Date.now() });
  return { ...map };
}

export async function requirePage(user: AuthUser, ...keys: PageKey[]): Promise<AuthUser> {
  if (user.role === 'superadmin') return user;
  const access = await pageAccessForRole(user.role);
  if (!keys.some((k) => access[k])) throw forbidden();
  return user;
}

// Elysia derive: satu lookup sesi per request, hasilnya `authUser` di context.
export const authDerive = () => async ({ cookie, headers }: any) => ({
  authUser: await sessionUser((cookie as CookieJar).session_token?.value || bearerToken(headers.authorization)),
});

// Jabatan → kriteria bridge: officer's criteria = union of criteria from positions at their branches.
// superadmin (atau belum dikonfigurasi) → null → client menampilkan semua kriteria.
const CRITERIA_TTL_MS = 30_000;
const criteriaCache = new Map<number, { ids: number[] | null; at: number }>();

export function clearCriteriaCache(userId?: number): void {
  if (userId === undefined) criteriaCache.clear();
  else criteriaCache.delete(Number(userId));
}

export async function criteriaIdsForUser(userId: number | bigint, role: string): Promise<number[] | null> {
  if (role === 'superadmin') return null;
  const key = Number(userId);
  const hit = criteriaCache.get(key);
  if (hit && Date.now() - hit.at < CRITERIA_TTL_MS) return hit.ids;
  const branchRows = await db.execute(sql`SELECT branch_id FROM user_branches WHERE user_id = ${userId}`);
  const branchIds = (branchRows[0] as unknown as any[]).map((r) => r.branch_id);
  if (!branchIds.length) {
    criteriaCache.set(key, { ids: [], at: Date.now() });
    return [];
  }
  const ph = sql.join(branchIds.map((id) => sql`${id}`), sql`, `);
  const rows = await db.execute(sql`
    SELECT DISTINCT pc.criteria_id FROM position_criteria pc
    JOIN position_branches pb ON pb.position_id = pc.position_id
    JOIN positions p ON p.id = pc.position_id AND p.active = 1
    WHERE pb.branch_id IN (${ph})
    UNION
    SELECT DISTINCT pc.criteria_id FROM position_criteria pc
    JOIN positions p ON p.id = pc.position_id AND p.active = 1
    WHERE p.branch_id IN (${ph})
  `);
  const ids = (rows[0] as unknown as any[]).map((r) => Number(r.criteria_id));
  criteriaCache.set(key, { ids, at: Date.now() });
  return ids;
}
