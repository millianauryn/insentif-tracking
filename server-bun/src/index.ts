import fs from 'node:fs';
import path from 'node:path';
import { Elysia } from 'elysia';
import { eq, sql } from 'drizzle-orm';
import { db, seedDatabase } from './db.ts';
import { pool } from './database.ts';
import { sessions, users, userBranches, rolePageAccess, loginLogs } from './schema.ts';
import {
  hashPassword, verifyPassword, createSession, deleteSession, validateUsername,
  validatePassword, isCookieSecure, createCsrfToken,
} from './auth.ts';
import { authDerive, clearPageAccessCache, criteriaIdsForUser, pageAccessForRole, requireRole, requireUser, tokenHash } from './middleware.ts';
import { ApiError, badRequest, conflict, errorBody, forbidden, unauthorized } from './http.ts';
import { loginRateLimited } from './rate-limit.ts';
import { usersRoutes } from './routes/users.ts';
import { positionsRoutes } from './routes/positions.ts';
import { masterDataRoutes } from './routes/master-data.ts';
import { importRoutes } from './routes/import.ts';
import { criteriaRoutes } from './routes/criteria.ts';
import { documentsRoutes } from './routes/documents.ts';
import { exportRoutes } from './routes/export.ts';
import { devAuthRoutes } from './routes/dev-auth.ts';
import { logsRoutes } from './routes/logs.ts';
import { PAGES, ROLES } from './pageAccess.ts';
import type { CookieJar } from './types.ts';

// .env server ini menang atas PORT global shell (mesin ini punya PORT=3003 untuk app lain).
const envFilePort = (() => {
  try {
    const m = fs.readFileSync(path.join(import.meta.dir, '..', '.env'), 'utf8').match(/^PORT=(\d+)/m);
    return m ? Number(m[1]) : NaN;
  } catch { return NaN; }
})();
const PORT = Number.isFinite(envFilePort) ? envFilePort : (Number(process.env.PORT) || 3012);
const HOST = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';

const CLIENT_DIST = path.join(import.meta.dir, '..', '..', 'client', 'dist');

const ALLOWED_ORIGINS = [
  process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3012',
  'http://127.0.0.1:3012',
  'https://insetive-pbg.tail5a8e04.ts.net',
];

function requestHosts(request: Request): Set<string> {
  const hosts = new Set<string>();
  const raw = [request.headers.get('host'), request.headers.get('x-forwarded-host')].filter(Boolean) as string[];
  for (const value of raw) {
    for (const part of String(value).split(',')) {
      const host = part.trim().toLowerCase();
      if (host) hosts.add(host);
    }
  }
  return hosts;
}

function isSameOrigin(origin: string, request: Request): boolean {
  try {
    const host = new URL(origin).host.toLowerCase();
    if (!host) return false;
    const hosts = requestHosts(request);
    if (hosts.has(host)) return true;
    const withoutPort = host.replace(/:\d+$/, '');
    for (const candidate of hosts) {
      if (candidate.replace(/:\d+$/, '') === withoutPort) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isAllowedOrigin(origin: string, request: Request): boolean {
  return ALLOWED_ORIGINS.includes(origin)
    || isSameOrigin(origin, request);
}

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function safeJoin(root: string, relative: string): string | null {
  const resolved = path.normalize(path.join(root, relative));
  return resolved.startsWith(path.normalize(root)) ? resolved : null;
}

async function serveStatic(request: Request, urlPath: string, set: any): Promise<Response | string> {
  const relative = decodeURIComponent(urlPath.replace(/^\//, ''));
  const isAsset = relative.startsWith('assets/');
  let filePath = safeJoin(CLIENT_DIST, relative);
  if (!filePath) return '';

  // Aset ber-hash: kirim .gz kalau browser menerima gzip (dikompresi saat build).
  const gzip = isAsset && (request.headers.get('accept-encoding') || '').includes('gzip') && fs.existsSync(`${filePath}.gz`);
  if (gzip) filePath = `${filePath}.gz`;

  const file = Bun.file(filePath);
  if (!(await file.exists())) return '';
  const ext = path.extname(filePath.replace(/\.gz$/, ''));
  // Header dikirim eksplisit pada Response: tipe dari Bun.file(.gz) akan
  // menimpa set.headers dan membuat browser menolak script (application/gzip).
  const headers: Record<string, string> = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=0, must-revalidate',
  };
  if (gzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
  }
  Object.assign(set.headers, headers);
  return new Response(file, { headers });
}

// Catat percobaan login; gagal mencatat tidak boleh menggagalkan login.
async function recordLogin(username: string, userId: number | null, ip: string, success: boolean): Promise<void> {
  try {
    await db.insert(loginLogs).values({ username, userId, ip, success: success ? 1 : 0 });
  } catch (err: any) {
    console.warn('[login-log] gagal mencatat:', err?.message);
  }
}

function buildApp() {
  const app = new Elysia()
    .onRequest(({ request, set }) => {
      const origin = request.headers.get('origin');
      if (!origin || !isAllowedOrigin(origin, request)) return;
      set.headers['Access-Control-Allow-Origin'] = origin;
      set.headers['Access-Control-Allow-Credentials'] = 'true';
      set.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-CSRF-Token';
      set.headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';
      set.headers['Vary'] = 'Origin';
    })
    .options('/*', ({ set }) => { set.status = 204; return ''; })
    .onBeforeHandle(({ request, cookie }) => {
      const url = new URL(request.url);
      const method = request.method;
      if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) return;
      if (!url.pathname.startsWith('/api/')) return;
      if (url.pathname.startsWith('/api/auth/login') || url.pathname.startsWith('/api/auth/dev-login')) return;
      const cookieToken = (cookie as CookieJar).csrf_token?.value;
      const headerToken = request.headers.get('x-csrf-token');
      if (!cookieToken || !headerToken || cookieToken !== headerToken) {
        throw new ApiError(403, 'CSRF_INVALID', 'CSRF token missing or mismatched');
      }
    })
    .onAfterHandle(({ set }) => {
      set.headers['Content-Security-Policy'] = "default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline'";
      set.headers['X-Content-Type-Options'] = 'nosniff';
      set.headers['X-Frame-Options'] = 'SAMEORIGIN';
      set.headers['Referrer-Policy'] = 'no-referrer';
      set.headers['Cross-Origin-Opener-Policy'] = 'same-origin';
      set.headers['Cross-Origin-Resource-Policy'] = 'same-origin';
      set.headers['Origin-Agent-Cluster'] = '?1';
      set.headers['X-DNS-Prefetch-Control'] = 'off';
      set.headers['X-Download-Options'] = 'noopen';
      set.headers['X-Permitted-Cross-Domain-Policies'] = 'none';
      set.headers['X-XSS-Protection'] = '0';
    })
    .onError(({ code, error, set }) => {
      if (error instanceof ApiError) {
        set.status = error.status;
        return errorBody(error.code, error.message);
      }
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return errorBody('NOT_FOUND', 'Not found');
      }
      if (code === 'VALIDATION') {
        set.status = 422;
        return errorBody('VALIDATION_ERROR', 'Invalid request body');
      }
      if (code === 'PARSE') {
        set.status = 400;
        return errorBody('VALIDATION_ERROR', 'Invalid JSON body');
      }
      console.error('[UNEXPECTED]', error);
      set.status = 500;
      return errorBody('SERVER_ERROR', 'Internal server error');
    })
    .derive(authDerive())
    .post('/api/auth/login', async ({ body, cookie, request }) => {
      // X-Forwarded-For hanya dipercaya bila TRUST_PROXY=true (di belakang proxy
      // internal). Tanpa itu header bisa dipalsukan untuk melewati rate limit.
      const forwarded = process.env.TRUST_PROXY === 'true' ? request.headers.get('x-forwarded-for')?.split(',')[0].trim() : '';
      const ip = forwarded || 'direct';
      const input = (body || {}) as any;
      const usernameKey = String(input.username || '').toLowerCase();
      if (loginRateLimited(`${ip}:${usernameKey}`)) {
        throw new ApiError(429, 'AUTH_RATE_LIMITED', 'Too many login attempts, try again in 1 minute');
      }
      const { username, password } = input;
      if (!validateUsername(username) || !validatePassword(password)) {
        throw badRequest('Username must be lowercase and password must contain at least 6 characters');
      }
      const user = await db.select({
        id: users.id, username: users.username, passwordHash: users.passwordHash, role: users.role,
        active: users.active, avatarKey: users.avatarKey, avatarColor: users.avatarColor,
      }).from(users).where(eq(users.username, username)).limit(1).then((r) => r[0]);
      if (!user || !user.active) {
        // Verifikasi palsu menyamakan waktu respons agar username yang tidak ada
        // tidak terdeteksi lewat perbedaan timing.
        await verifyPassword(password, `${'0'.repeat(32)}:${'0'.repeat(128)}`);
        await recordLogin(String(username || ''), null, ip, false);
        throw unauthorized('AUTH_INVALID', 'Invalid credentials');
      }
      if (!(await verifyPassword(password, user.passwordHash))) {
        await recordLogin(String(username), Number(user.id), ip, false);
        throw unauthorized('AUTH_INVALID', 'Invalid credentials');
      }

      const session = await createSession(user.id);
      await recordLogin(String(username), Number(user.id), ip, true);
      const branchIds = (await db.select({ branchId: userBranches.branchId }).from(userBranches).where(eq(userBranches.userId, user.id)))
        .map((r) => r.branchId);
      const userCriteriaIds = await criteriaIdsForUser(user.id, user.role);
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
          role: user.role,
          avatar_key: user.avatarKey ?? null,
          avatar_color: user.avatarColor ?? null,
          branch_ids: branchIds,
          criteria_ids: userCriteriaIds,
          page_access: await pageAccessForRole(user.role),
        },
      };
    })
    .post('/api/auth/logout', async ({ cookie }) => {
      const jar = cookie as CookieJar;
      const token = jar.session_token?.value;
      if (token) await deleteSession(token);
      jar.session_token?.remove?.();
      return { success: true };
    })
    .post('/api/auth/change-password', async ({ authUser, body, cookie }) => {
      const user = requireUser(authUser);
      const input = (body || {}) as any;
      const { current_password, new_password } = input;
      if (!current_password || !new_password) throw badRequest('Password lama dan password baru wajib diisi');
      if (!validatePassword(new_password)) throw badRequest('Password baru minimal 6 karakter');
      const row = await db.select({ id: users.id, username: users.username, passwordHash: users.passwordHash })
        .from(users).where(eq(users.id, Number(user.id))).limit(1).then((r) => r[0]);
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'User tidak ditemukan');
      if (!(await verifyPassword(current_password, row.passwordHash))) throw unauthorized('AUTH_INVALID', 'Password lama salah');
      if (await verifyPassword(new_password, row.passwordHash)) throw badRequest('Password baru tidak boleh sama dengan password lama');
      const passwordHash = await hashPassword(new_password);
      await db.update(users).set({ passwordHash }).where(eq(users.id, Number(user.id)));
      const currentTokenHash = tokenHash((cookie as CookieJar).session_token?.value || '');
      await db.delete(sessions).where(sql`${sessions.userId} = ${Number(user.id)} AND ${sessions.tokenHash} != ${currentTokenHash}`);
      return { message: 'Password berhasil diubah' };
    })
    .post('/api/auth/change-password/:id', async ({ authUser, body, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const { new_password } = input;
      if (!new_password) throw badRequest('Password baru wajib diisi');
      if (!validatePassword(new_password)) throw badRequest('Password baru minimal 6 karakter');
      const target = await db.select({ id: users.id, username: users.username, role: users.role })
        .from(users).where(sql`${users.id} = ${id} AND ${users.active} = 1`).limit(1).then((r) => r[0]);
      if (!target) throw new ApiError(404, 'NOT_FOUND', 'User tidak ditemukan atau tidak aktif');
      if (target.role === 'superadmin' && Number(target.id) !== Number(user.id)) {
        throw forbidden('FORBIDDEN', 'Tidak boleh mengubah password superadmin lain');
      }
      await db.update(users).set({ passwordHash: await hashPassword(new_password) }).where(eq(users.id, id));
      await db.delete(sessions).where(eq(sessions.userId, id));
      return { message: `Password ${target.username} berhasil diubah` };
    })
    .get('/api/auth/me', async ({ authUser }) => {
      const user = requireUser(authUser);
      const branchIds = (await db.select({ branchId: userBranches.branchId }).from(userBranches).where(eq(userBranches.userId, Number(user.id))))
        .map((r) => r.branchId);
      const userCriteriaIds = await criteriaIdsForUser(user.id, user.role);
      return {
        user: {
          id: user.id, username: user.username, role: user.role,
          avatar_key: user.avatar_key ?? null, avatar_color: user.avatar_color ?? null,
          branch_ids: branchIds, criteria_ids: userCriteriaIds,
          page_access: await pageAccessForRole(user.role),
        },
      };
    })
    .get('/api/protected', ({ authUser }) => ({ message: 'Protected data', user: requireUser(authUser) }))
    .get('/api/admin', ({ authUser }) => ({ message: 'Super admin area', user: requireRole(requireUser(authUser), 'superadmin') }))
    .get('/api/page-access', async ({ authUser }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const access: Record<string, Record<string, boolean>> = {};
      for (const role of ROLES) access[role] = await pageAccessForRole(role);
      return { pages: PAGES, roles: ROLES, access };
    })
    .put('/api/page-access', async ({ authUser, body }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      const role = String(input.role || '');
      const pageKey = String(input.page_key || '');
      if (!(ROLES as readonly string[]).includes(role)) throw badRequest('Role tidak dikenal');
      if (!PAGES.some((p) => p.key === pageKey)) throw badRequest('Halaman tidak dikenal');
      if (role === 'superadmin') throw badRequest('Akses superadmin terkunci');
      if (pageKey === 'master') throw badRequest('Data Master hanya untuk superadmin');
      const allowed = input.allowed ? 1 : 0;
      await db.insert(rolePageAccess).values({ role, pageKey, allowed })
        .onDuplicateKeyUpdate({ set: { allowed } });
      clearPageAccessCache();
      return { role, page_key: pageKey, allowed: !!allowed };
    })
    .use(usersRoutes())
    .use(positionsRoutes())
    .use(masterDataRoutes())
    .use(importRoutes())
    .use(criteriaRoutes())
    .use(exportRoutes())
    .use(documentsRoutes())
    .use(logsRoutes())
    .get('/api/health', () => ({
      status: 'ok',
      service: 'incentive-tracking-api',
      runtime: `bun ${Bun.version}`,
      database: 'mariadb',
      cookieSecure: isCookieSecure(),
    }));

  // Dev-login hanya dengan flag eksplisit (default aman di semua lingkungan).
  if (process.env.ALLOW_DEV_LOGIN === '1') app.use(devAuthRoutes());

  app
    .get('/robots.txt', ({ set }) => {
      set.headers['Content-Type'] = 'text/plain; charset=utf-8';
      set.headers['Cache-Control'] = 'public, max-age=86400';
      return 'User-agent: *\nDisallow: /\n';
    })
    .get('/sitemap.xml', ({ set }) => {
      set.status = 404;
      set.headers['Content-Type'] = 'text/plain; charset=utf-8';
      return 'Not found';
    })
    .get('/*', async ({ request, set }) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api')) {
        set.status = 404;
        return errorBody('NOT_FOUND', 'Not found');
      }
      const served = await serveStatic(request, url.pathname === '/' ? 'index.html' : url.pathname, set);
      if (served) return served;
      const index = Bun.file(path.join(CLIENT_DIST, 'index.html'));
      if (!(await index.exists())) {
        set.status = 404;
        return 'Client build belum ada. Jalankan: cd client; npm run build';
      }
      set.headers['Content-Type'] = 'text/html; charset=utf-8';
      set.headers['Cache-Control'] = 'no-store';
      return new Response(index);
    });

  return app;
}

// Crash protection: error background tidak boleh mematikan proses API.
process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err.message);
  console.error(err.stack);
});
process.on('unhandledRejection', (reason: any) => {
  console.error('[UNHANDLED REJECTION]', reason?.message ? reason.message : String(reason));
});

if (process.env.ALLOW_DEV_LOGIN === '1' && process.env.NODE_ENV === 'production') {
  console.warn('WARNING: ALLOW_DEV_LOGIN=1 aktif di production. /api/auth/dev-login terbuka — matikan setelah selesai.');
}

export async function startServer() {
  // Tunggu database siap (container MariaDB mungkin belum menerima koneksi
  // saat API start): coba seed berulang, menyerah hanya setelah batas waktu.
  let lastSeedError: any = null;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await seedDatabase();
      lastSeedError = null;
      break;
    } catch (err: any) {
      lastSeedError = err;
      console.warn(`[startup] seedDatabase gagal (percobaan ${attempt}/30): ${err?.message || err}`);
      await Bun.sleep(2000);
    }
  }
  if (lastSeedError) throw lastSeedError;

  // Job export yang tertinggal dari proses sebelumnya tidak bisa dilanjutkan
  // (payload antrean hanya di memori) — tandai gagal agar polling klien berhenti.
  try {
    await db.execute(sql`UPDATE export_jobs SET status = 'failed', error = 'Server restart saat export berjalan' WHERE status IN ('queued', 'running')`);
  } catch (err: any) {
    console.warn('[startup] reset export_jobs gagal:', err?.message || err);
  }

  // Buang sesi kedaluwarsa saat start + sekali sehari.
  const sweep = () => db.delete(sessions).where(sql`${sessions.expiresAt} < NOW()`);
  await sweep();
  setInterval(() => { void sweep(); }, 24 * 60 * 60 * 1000).unref();

  const app = buildApp();
  app.listen({ port: PORT, hostname: HOST });
  console.log(`Incentive API (Bun + Elysia + MariaDB) listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down gracefully...`);
    await app.stop();
    try { await pool.end(); } catch (err: any) { console.warn('Error closing database pool:', err.message); }
    process.exit(0);
  };
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });

  return { app };
}

if (import.meta.main) await startServer();

export { buildApp };
