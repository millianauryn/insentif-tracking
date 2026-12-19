import crypto from 'node:crypto';
import { Elysia } from 'elysia';
import { eq } from 'drizzle-orm';
import { createSession, isCookieSecure, createCsrfToken } from '../auth.ts';
import { criteriaIdsForUser, pageAccessForRole } from '../middleware.ts';
import { notFound } from '../http.ts';
import { db } from '../db.ts';
import { userBranches, users } from '../schema.ts';
import type { CookieJar } from '../types.ts';

// Dev-only quick login: fixed name -> role map, never user-supplied role.
const DEV_USERS: Record<string, string> = {
  super: 'superadmin',
  officer: 'officer',
  direksi: 'observer',
};

export function devAuthRoutes() {
  return new Elysia({ prefix: '/api/auth' })
    .post('/dev-login', async ({ body, query, cookie }) => {
      // Fail closed: hanya NODE_ENV=development/test yang mendapat rute ini.
      const nodeEnv = process.env.NODE_ENV;
      if (nodeEnv !== 'development' && nodeEnv !== 'test') throw notFound('Not found');

      const input = (body || {}) as any;
      const name = input.user || query.user;
      const role = DEV_USERS[String(name)];
      if (!role) throw notFound('Not found');

      let user = await db.select({
        id: users.id, username: users.username, role: users.role, active: users.active,
        avatarKey: users.avatarKey, avatarColor: users.avatarColor,
      }).from(users).where(eq(users.username, String(name))).limit(1).then((r) => r[0]);

      if (!user) {
        const passwordHash = crypto.randomBytes(16).toString('hex') + ':dev';
        const info = await db.insert(users).values({ username: String(name), passwordHash, role, active: 1 });
        user = { id: Number(info[0].insertId), username: String(name), role, active: 1, avatarKey: null, avatarColor: null };
      } else if (!user.active || user.role !== role) {
        await db.update(users).set({ active: 1, role }).where(eq(users.id, user.id));
        user = { ...user, role, active: 1 };
      }

      const session = await createSession(user.id);
      const branchIds = (await db.select({ branchId: userBranches.branchId }).from(userBranches).where(eq(userBranches.userId, user.id)))
        .map((r) => r.branchId);
      const userCriteriaIds = await criteriaIdsForUser(user.id, role);
      const isSecure = isCookieSecure();
      const jar = cookie as CookieJar;

      jar.csrf_token.value = createCsrfToken();
      jar.csrf_token.httpOnly = false;
      jar.csrf_token.secure = isSecure;
      jar.csrf_token.sameSite = 'lax';
      jar.csrf_token.maxAge = 24 * 60 * 60;

      jar.session_token.value = session.token;
      jar.session_token.httpOnly = true;
      jar.session_token.secure = isSecure;
      jar.session_token.sameSite = 'lax';
      jar.session_token.maxAge = 24 * 60 * 60;

      return {
        user: {
          id: user.id,
          username: user.username,
          role,
          avatar_key: user.avatarKey ?? null,
          avatar_color: user.avatarColor ?? null,
          branch_ids: branchIds,
          criteria_ids: userCriteriaIds,
          page_access: await pageAccessForRole(role),
        },
      };
    });
}
