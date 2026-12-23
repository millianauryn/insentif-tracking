import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

// Test memakai database MariaDB terpisah (insetive_test) agar data dev tidak tersentuh.
const TEST_DB = 'insetive_test';
const BASE = { host: '127.0.0.1', port: 3312, user: 'insetive', password: 'insetive_2026' };

let app: any;
let pool: any;
let cookies = '';
let csrf = '';

const call = (pathname: string, init?: RequestInit) => app.handle(new Request(`http://localhost:3012${pathname}`, init));
const authed = (pathname: string, init: RequestInit = {}) => call(pathname, {
  ...init,
  headers: { ...(init.headers || {}), cookie: cookies },
});

// Login user uji dan kembalikan cookie + CSRF-nya.
async function loginAs(username: string, password: string) {
  const res = await call('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const jar = res.headers.getSetCookie().map((c: string) => c.split(';')[0]).join('; ');
  return { status: res.status, cookie: jar, csrf: /csrf_token=([^;]+)/.exec(jar)?.[1] || '' };
}

beforeAll(async () => {
  const root = await mysql.createConnection(BASE);
  await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await root.query(`CREATE DATABASE \`${TEST_DB}\``);
  await root.end();

  process.env.DATABASE_URL = `mysql://insetive:insetive_2026@127.0.0.1:3312/${TEST_DB}`;
  process.env.NODE_ENV = 'test';
  process.env.SUPERADMIN_USERNAME = 'admin';
  process.env.SUPERADMIN_PASSWORD = 'test-password';

  const setup = await mysql.createConnection({ ...BASE, database: TEST_DB });
  await setup.query('SET FOREIGN_KEY_CHECKS = 0');
  const migration = fs.readFileSync(path.join(import.meta.dir, '..', 'drizzle', '0000_init.sql'), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)) {
    await setup.query(statement);
  }
  await setup.query('SET FOREIGN_KEY_CHECKS = 1');
  await setup.end();

  // Import setelah DATABASE_URL diset: pool Drizzle dibuat saat modul dimuat.
  const { buildApp } = await import('./index.ts');
  const { seedDatabase } = await import('./db.ts');
  const { pool: dbPool } = await import('./database.ts');
  pool = dbPool;
  await seedDatabase();
  app = buildApp();

  const res = await call('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'test-password' }),
  });
  expect(res.status).toBe(200);
  cookies = res.headers.getSetCookie().map((c: string) => c.split(';')[0]).join('; ');
  csrf = /csrf_token=([^;]+)/.exec(cookies)?.[1] || '';
}, 30_000);

afterAll(async () => {
  if (pool) await pool.end();
  const root = await mysql.createConnection(BASE);
  await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await root.end();
}, 30_000);

describe('server Bun + Elysia + MariaDB', () => {
  it('health check', async () => {
    const res = await call('/api/health');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe('ok');
    expect(body.database).toBe('mariadb');
    expect(String(body.runtime)).toContain('bun');
  });

  it('seed mengisi default role_page_access dan idempoten', async () => {
    const { sql } = await import('drizzle-orm');
    const { all, run, seedDatabase } = await import('./db.ts');
    const rows = await all<{ role: string; page_key: string; allowed: number }>(
      sql`SELECT role, page_key, allowed FROM role_page_access ORDER BY role, page_key`);
    const allowed = (role: string) => rows.filter((r) => r.role === role && Number(r.allowed) === 1).map((r) => r.page_key).sort();
    expect(allowed('superadmin')).toEqual(['dashboard', 'documents_bm', 'documents_sales', 'documents_spv', 'insetif', 'master']);
    expect(allowed('officer')).toEqual(['dashboard', 'documents_bm', 'documents_sales', 'documents_spv', 'insetif']);
    expect(allowed('observer')).toEqual(['dashboard', 'insetif']);
    await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'observer' AND page_key = 'insetif'`);
    await seedDatabase();
    const [row] = await all<{ allowed: number }>(sql`SELECT allowed FROM role_page_access WHERE role = 'observer' AND page_key = 'insetif'`);
    expect(Number(row.allowed)).toBe(0);
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'observer' AND page_key = 'insetif'`);
  });

  it('page_access: superadmin semua, observer terbatas, role lain fail-closed', async () => {
    const { pageAccessForRole } = await import('./middleware.ts');
    const all = await pageAccessForRole('superadmin');
    expect(Object.values(all).every(Boolean)).toBe(true);
    const obs = await pageAccessForRole('observer');
    expect(obs.dashboard).toBe(true);
    expect(obs.documents_sales).toBe(false);
    const unknown = await pageAccessForRole('kasir');
    expect(unknown).toEqual({ dashboard: true, insetif: false, documents_sales: false, documents_spv: false, documents_bm: false, master: false });
  });

  it('requirePage menolak 403 untuk role yang tidak diizinkan', async () => {
    const { requirePage } = await import('./middleware.ts');
    await expect(requirePage({ id: 9, username: 'x', role: 'observer' } as any, 'documents_sales')).rejects.toMatchObject({ status: 403 });
    await expect(requirePage({ id: 9, username: 'x', role: 'observer' } as any, 'dashboard')).resolves.toBeTruthy();
    await expect(requirePage({ id: 1, username: 'y', role: 'superadmin' } as any, 'master')).resolves.toBeTruthy();
  });

  it('/auth/me mengirim page_access per role', async () => {
    const res = await authed('/api/auth/me');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.user.page_access.master).toBe(true);
    expect(body.user.page_access.dashboard).toBe(true);
  });

  it('guard halaman pada endpoint dokumen: baca dan tulis', async () => {
    const { sql } = await import('drizzle-orm');
    const { run } = await import('./db.ts');
    const { hashPassword } = await import('./auth.ts');
    const { clearPageAccessCache } = await import('./middleware.ts');
    const hash = await hashPassword('rahasia123');
    await run(sql`INSERT INTO users (username, password_hash, role, active) VALUES ('off_test', ${hash}, 'officer', 1)`);
    const off = await loginAs('off_test', 'rahasia123');
    expect(off.status).toBe(200);

    const list = () => call('/api/documents', { headers: { cookie: off.cookie } });
    const post = () => call('/api/documents', {
      method: 'POST',
      headers: { cookie: off.cookie, 'content-type': 'application/json', 'x-csrf-token': off.csrf },
      body: JSON.stringify({ doc_kind: 'sales', period: '2026-01', salesman: 'NOBODY' }),
    });

    expect((await list()).status).toBe(200);
    await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'officer' AND page_key IN ('dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm')`);
    clearPageAccessCache();
    expect((await list()).status).toBe(403);
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'officer' AND page_key IN ('dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm')`);
    clearPageAccessCache();
    expect((await list()).status).toBe(200);

    expect((await post()).status).toBe(422); // guard lolos, validasi format_id gagal
    await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'officer' AND page_key = 'documents_sales'`);
    clearPageAccessCache();
    expect((await post()).status).toBe(403);
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'officer' AND page_key = 'documents_sales'`);
    clearPageAccessCache();
  });

  it('PUT page-access mengubah matriks dan langsung berlaku', async () => {
    const put = (body: object) => authed('/api/page-access', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify(body),
    });
    const { pageAccessForRole } = await import('./middleware.ts');

    expect((await put({ role: 'observer', page_key: 'documents_bm', allowed: true })).status).toBe(200);
    expect((await pageAccessForRole('observer')).documents_bm).toBe(true);

    expect((await put({ role: 'superadmin', page_key: 'master', allowed: false })).status).toBe(400);
    expect((await put({ role: 'observer', page_key: 'master', allowed: true })).status).toBe(400);
    expect((await put({ role: 'kasir', page_key: 'dashboard', allowed: true })).status).toBe(400);
    expect((await put({ role: 'observer', page_key: 'tidak_ada', allowed: true })).status).toBe(400);

    const get = await authed('/api/page-access');
    expect(get.status).toBe(200);
    const body = await get.json() as any;
    expect(body.pages.length).toBe(6);
    expect(body.roles).toEqual(['superadmin', 'officer', 'observer']);
    expect(body.access.observer.documents_bm).toBe(true);
    expect(body.access.superadmin.master).toBe(true);

    // non-superadmin ditolak
    const { sql } = await import('drizzle-orm');
    const { run } = await import('./db.ts');
    const { hashPassword } = await import('./auth.ts');
    await run(sql`INSERT INTO users (username, password_hash, role, active) VALUES ('acc_test', ${await hashPassword('rahasia123')}, 'officer', 1)`);
    const nonSuperLogin = await loginAs('acc_test', 'rahasia123');
    const denied = await call('/api/page-access', { headers: { cookie: nonSuperLogin.cookie } });
    expect(denied.status).toBe(403);

    // kembalikan default
    await put({ role: 'observer', page_key: 'documents_bm', allowed: false });
  });

  it('menolak akses tanpa sesi', async () => {
    const res = await call('/api/documents');
    expect(res.status).toBe(401);
  });

  it('sesi valid bisa membaca daftar dokumen', async () => {
    const res = await authed('/api/documents');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(Array.isArray(body.documents)).toBe(true);
  });

  it('menolak tulis tanpa CSRF', async () => {
    const res = await authed('/api/master-data/divisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'TANPA CSRF' }),
    });
    expect(res.status).toBe(403);
    const body = await res.json() as any;
    expect(body.error.code).toBe('CSRF_INVALID');
  });

  it('menerima tulis dengan CSRF', async () => {
    const res = await authed('/api/master-data/divisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ name: 'DIVISI UJI' }),
    });
    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.division.name).toBe('DIVISI UJI');
  });

  it('divisi menyimpan warna tag', async () => {
    const res = await authed('/api/master-data/divisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ name: 'DIVISI WARNA', color: '#C2410C' }),
    });
    expect(res.status).toBe(201);
    const list = await authed('/api/master-data');
    const body = await list.json() as any;
    const d = body.divisions.find((x: any) => x.name === 'DIVISI WARNA');
    expect(d.color).toBe('#C2410C');

    const bad = await authed('/api/master-data/divisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ name: 'DIVISI WARNA SALAH', color: 'merah' }),
    });
    expect(bad.status).toBe(400);

    // Tanpa warna: server memilih warna yang belum terpakai, jadi tag selalu beda.
    for (const name of ['DIVISI AUTO 1', 'DIVISI AUTO 2']) {
      await authed('/api/master-data/divisions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ name }),
      });
    }
    const list2 = await authed('/api/master-data');
    const rows2 = (await list2.json() as any).divisions;
    const c1 = rows2.find((x: any) => x.name === 'DIVISI AUTO 1')?.color;
    const c2 = rows2.find((x: any) => x.name === 'DIVISI AUTO 2')?.color;
    expect(c1).toBeTruthy();
    expect(c2).toBeTruthy();
    expect(c1).not.toBe(c2);
  });

  it('rute AGLiS sudah tidak ada', async () => {
    const res = await authed('/api/aglis/criteria-filtered');
    expect(res.status).toBe(404);
  });

  it('export dokumen dijaga halaman', async () => {
    const { sql } = await import('drizzle-orm');
    const { run } = await import('./db.ts');
    const { hashPassword } = await import('./auth.ts');
    const { clearPageAccessCache } = await import('./middleware.ts');
    await run(sql`INSERT INTO users (username, password_hash, role, active) VALUES ('exp_test', ${await hashPassword('rahasia123')}, 'officer', 1)`);
    const u = await loginAs('exp_test', 'rahasia123');
    const doExport = () => call('/api/documents/export-excel', {
      method: 'POST',
      headers: { cookie: u.cookie, 'content-type': 'application/json', 'x-csrf-token': u.csrf },
      body: JSON.stringify({ ids: [1] }),
    });
    expect((await doExport()).status).toBe(404); // guard lolos, dokumennya tidak ada
    await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'officer' AND page_key IN ('dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm')`);
    clearPageAccessCache();
    expect((await doExport()).status).toBe(403);
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'officer' AND page_key IN ('dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm')`);
    clearPageAccessCache();
  });

  it('jenis dokumen yang disimpan menentukan guard, bukan body', async () => {
    const { sql } = await import('drizzle-orm');
    const { run } = await import('./db.ts');
    const { hashPassword } = await import('./auth.ts');
    const { clearPageAccessCache } = await import('./middleware.ts');
    await run(sql`INSERT INTO users (username, password_hash, role, active) VALUES ('kind_test', ${await hashPassword('rahasia123')}, 'officer', 1)`);
    const u = await loginAs('kind_test', 'rahasia123');
    await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'officer' AND page_key = 'documents_sales'`);
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'officer' AND page_key = 'documents_bm'`);
    clearPageAccessCache();
    const res = await call('/api/documents', {
      method: 'POST',
      headers: { cookie: u.cookie, 'content-type': 'application/json', 'x-csrf-token': u.csrf },
      body: JSON.stringify({ doc_kind: 'bm', period: '2026-01', salesman: 'NOBODY' }),
    });
    expect(res.status).toBe(403); // body bilang bm, tapi yang tersimpan sales
    await run(sql`UPDATE role_page_access SET allowed = 1 WHERE role = 'officer' AND page_key IN ('documents_sales', 'documents_bm')`);
    clearPageAccessCache();
  });

  it('log akses: login tercatat, input log berisi detail dokumen, role lain ditolak', async () => {
    const login = await authed('/api/logs?type=login');
    expect(login.status).toBe(200);
    const loginBody = await login.json() as any;
    expect(loginBody.rows.some((r: any) => r.username === 'admin' && Number(r.success) === 1)).toBe(true);

    const { sql } = await import('drizzle-orm');
    const { run } = await import('./db.ts');
    await run(sql`INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value) VALUES (1, 'UPDATE', 'incentive_document', 99, NULL, '{"salesman":"SALES LOG","period":"2026-05"}')`);
    const input = await authed('/api/logs?type=input');
    expect(input.status).toBe(200);
    const inputBody = await input.json() as any;
    expect(inputBody.rows[0]).toMatchObject({ action: 'UPDATE', salesman: 'SALES LOG', period: '2026-05' });

    const audit = await authed('/api/logs?type=audit');
    expect(audit.status).toBe(200);
    expect(((await audit.json()) as any).rows.length).toBeGreaterThan(0);

    const { hashPassword } = await import('./auth.ts');
    await run(sql`INSERT INTO users (username, password_hash, role, active) VALUES ('log_test', ${await hashPassword('rahasia123')}, 'officer', 1)`);
    const u = await loginAs('log_test', 'rahasia123');
    const denied = await call('/api/logs', { headers: { cookie: u.cookie } });
    expect(denied.status).toBe(403);
  });

  it('superadmin terakhir tidak bisa diturunkan atau dinonaktifkan', async () => {
    const patch = (payload: object) => authed('/api/users/1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify(payload),
    });
    expect((await patch({ role: 'officer' })).status).toBe(403);
    expect((await patch({ active: false })).status).toBe(403);
  });

  it('cookie Secure default aman di production', async () => {
    const { isCookieSecure } = await import('./auth.ts');
    const prevNode = process.env.NODE_ENV;
    const prevCookie = process.env.COOKIE_SECURE;
    process.env.NODE_ENV = 'production';
    delete process.env.COOKIE_SECURE;
    expect(isCookieSecure()).toBe(true); // HTTPS default, tidak diam-diam insecure
    process.env.COOKIE_SECURE = 'false';
    expect(isCookieSecure()).toBe(false); // bisa dimatikan eksplisit untuk HTTP lokal
    process.env.NODE_ENV = prevNode;
    if (prevCookie === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = prevCookie;
  });

  it('dev-login menyertakan page_access', async () => {
    const res = await call('/api/auth/dev-login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: 'direksi' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.user.page_access.insetif).toBe(true);
    expect(body.user.page_access.documents_sales).toBe(false);
  });
});
