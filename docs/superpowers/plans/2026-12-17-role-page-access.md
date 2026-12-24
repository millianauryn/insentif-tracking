# Hak Akses Halaman per Role: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Superadmin dapat mengatur halaman mana yang boleh dibuka tiap role lewat matriks di Data Master, dijaga di client dan server.

**Architecture:** Tabel `role_page_access` (role x page_key) di-seed dengan perilaku sekarang. `/api/auth/me` mengirim `page_access` per role; client memfilter sidebar dan route, server menolak endpoint modul yang tidak diizinkan. Halaman Data Master tetap superadmin-only.

**Tech Stack:** Bun + Elysia + Drizzle/MariaDB (server-bun), React + Vite + Tailwind (client), `bun test` (server), `vitest` (client).

**Spec:** `docs/superpowers/specs/2026-12-17-role-page-access-design.md`

## Global Constraints

- Role login tetap tiga: `superadmin`, `officer`, `observer`. Tidak ada role baru.
- `superadmin` selalu lolos semua halaman; halaman `master` tetap `requireRole('superadmin')`.
- Role tanpa baris di tabel: hanya `dashboard` yang diizinkan (fail-closed).
- Hak edit dokumen dan ownership tidak boleh berubah: officer hanya dokumen miliknya, observer read-only kecuali aturan finalisasi yang sudah ada.
- Endpoint referensi bersama (`/api/master-data`, `/api/positions`, `/api/criteria-definitions`, `/api/document-formats`) tidak dijaga halaman.
- Teks UI berbahasa Indonesia, tanpa em dash.
- Tidak mengubah nama field/endpoint/API yang sudah dipakai client.

## Review Focus

- User dengan role tak dikenal atau `page_access` kosong membuka URL langsung: harus dapat layar "tanpa akses" dengan tombol keluar, bukan layar kosong atau crash.
- Matriks diubah saat sesi role lain aktif: API harus menolak 403 segera setelah cache 30 detik segar, dan menu berubah pada navigasi berikutnya tanpa logout.
- Officer membuka form dokumen ketika halaman jenis dokumennya dicabut: harus 403 dari server, bukan hanya tombol yang hilang di client.
- Export/daftar dokumen campuran jenis: tetap berjalan selama user punya salah satu halaman baca, tanpa membocorkan modul yang dicabut.
- Toggle checkbox matriks cepat berulang atau gagal jaringan: tidak boleh desync; sel kembali ke nilai server dan muncul toast error.

---

### Task 1: Konstanta halaman + tabel `role_page_access` + seed default

**Files:**
- Create: `server-bun/src/pageAccess.ts`
- Modify: `server-bun/src/schema.ts` (tambah tabel, impor `primaryKey`)
- Modify: `server-bun/src/db.ts` (`seedDatabase`)
- Modify: `server-bun/schema.sql` (tabel yang sama untuk instalasi baru)
- Test: `server-bun/src/app.test.ts`

**Interfaces:**
- Produces:
  - `ROLES: readonly ['superadmin', 'officer', 'observer']`
  - `PAGES: readonly { key: PageKey; label: string }[]` dengan key: `dashboard`, `insetif`, `documents_sales`, `documents_spv`, `documents_bm`, `master`
  - `type PageKey`
  - `DEFAULT_PAGE_ACCESS: Record<string, PageKey[]>` (superadmin semua; officer lima tanpa master; observer `dashboard`, `insetif`)
  - `docKindPage(kind: string): PageKey` (`spv` -> `documents_spv`, `bm` -> `documents_bm`, lainnya `documents_sales`)
  - `rolePageAccess` tabel Drizzle: `role`, `pageKey`, `allowed`
- Consumes: `seedDatabase()` yang sudah dipanggil `startServer()`.

- [ ] **Step 1: Write the failing test**

Di `app.test.ts`:

```ts
test('seed mengisi default role_page_access dan idempoten', async () => {
  const rows = await all<{ role: string; page_key: string; allowed: number }>(
    sql`SELECT role, page_key, allowed FROM role_page_access ORDER BY role, page_key`);
  const allowed = (role: string) => rows.filter((r) => r.role === role && r.allowed === 1).map((r) => r.page_key);
  expect(allowed('superadmin').sort()).toEqual(['dashboard','documents_bm','documents_sales','documents_spv','insetif','master']);
  expect(allowed('officer').sort()).toEqual(['dashboard','documents_bm','documents_sales','documents_spv','insetif']);
  expect(allowed('observer').sort()).toEqual(['dashboard','insetif']);
  await run(sql`UPDATE role_page_access SET allowed = 0 WHERE role = 'observer' AND page_key = 'insetif'`);
  await seedDatabase();
  const [row] = await all<{ allowed: number }>(sql`SELECT allowed FROM role_page_access WHERE role = 'observer' AND page_key = 'insetif'`);
  expect(row.allowed).toBe(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server-bun; bun test --filter "role_page_access"`
Expected: FAIL, tabel `role_page_access` belum ada / `PAGES` belum didefinisikan.

- [ ] **Step 3: Implement**

`pageAccess.ts` berisi `ROLES`, `PAGES` (label Indonesia persis seperti menu: Dashboard, Analisa Dokumen, Inputan Dokumen: Sales/SPV/BM, Data Master), `DEFAULT_PAGE_ACCESS`, `docKindPage`, dan `type PageKey = (typeof PAGES)[number]['key']`.

`schema.ts`:

```ts
export const rolePageAccess = mysqlTable('role_page_access', {
  role: varchar('role', { length: 20 }).notNull(),
  pageKey: varchar('page_key', { length: 40 }).notNull(),
  allowed: tinyint('allowed').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.role, t.pageKey] })]);
```

`db.ts` di awal `seedDatabase()` (idempoten, aman untuk volume lama):

```ts
await db.execute(sql`CREATE TABLE IF NOT EXISTS role_page_access (
  role VARCHAR(20) NOT NULL,
  page_key VARCHAR(40) NOT NULL,
  allowed TINYINT NOT NULL DEFAULT 0,
  PRIMARY KEY (role, page_key)
)`);
for (const role of ROLES) {
  for (const page of PAGES) {
    await db.insert(rolePageAccess).ignore().values({
      role, pageKey: page.key,
      allowed: DEFAULT_PAGE_ACCESS[role].includes(page.key) ? 1 : 0,
    });
  }
}
```

`INSERT IGNORE` memastikan pengaturan yang sudah diubah superadmin tidak tertimpa saat restart. Tambahkan juga blok `CREATE TABLE` yang sama ke `schema.sql`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server-bun; bun test --filter "role_page_access"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server-bun/src/pageAccess.ts server-bun/src/schema.ts server-bun/src/db.ts server-bun/schema.sql server-bun/src/app.test.ts
git commit -m "feat(access): role_page_access table with seeded defaults"
```

---

### Task 2: Resolusi akses + `requirePage` + `page_access` di `/auth/me` dan login

**Files:**
- Modify: `server-bun/src/middleware.ts`
- Modify: `server-bun/src/index.ts` (login response, `/api/auth/me`)
- Test: `server-bun/src/app.test.ts`

**Interfaces:**
- Consumes: `PAGES`, `ROLES`, `PageKey` dari Task 1.
- Produces:
  - `pageAccessForRole(role: string): Promise<Record<PageKey, boolean>>` (superadmin: semua true tanpa baca DB; role tak dikenal: hanya dashboard)
  - `clearPageAccessCache(): void`
  - `requirePage(user: AuthUser, ...keys: PageKey[]): Promise<AuthUser>` (superadmin bypass; 403 `forbidden()` bila tidak ada key yang diizinkan)
  - Respons login dan `GET /api/auth/me`: `user.page_access: Record<PageKey, boolean>`

- [ ] **Step 1: Write the failing test**

```ts
test('page_access: superadmin semua, observer terbatas, role lain fail-closed', async () => {
  const all = await pageAccessForRole('superadmin');
  expect(Object.values(all).every(Boolean)).toBe(true);
  const obs = await pageAccessForRole('observer');
  expect(obs.dashboard).toBe(true);
  expect(obs.documents_sales).toBe(false);
  const unknown = await pageAccessForRole('kasir');
  expect(unknown).toEqual({ dashboard: true, insetif: false, documents_sales: false, documents_spv: false, documents_bm: false, master: false });
});

test('requirePage menolak 403 untuk role yang tidak diizinkan', async () => {
  await expect(requirePage({ id: 9, role: 'observer' } as any, 'documents_sales')).rejects.toMatchObject({ status: 403 });
  await expect(requirePage({ id: 9, role: 'observer' } as any, 'dashboard')).resolves.toBeTruthy();
  await expect(requirePage({ id: 1, role: 'superadmin' } as any, 'master')).resolves.toBeTruthy();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server-bun; bun test --filter "page_access|requirePage"`
Expected: FAIL, fungsi belum diekspor.

- [ ] **Step 3: Implement**

Di `middleware.ts`, pola sama dengan cache kriteria:

```ts
const PAGE_ACCESS_TTL_MS = 30_000;
const pageAccessCache = new Map<string, { map: Record<PageKey, boolean>; at: number }>();

export function clearPageAccessCache(): void { pageAccessCache.clear(); }

export async function pageAccessForRole(role: string) { /* superadmin -> semua true; cache hit; SELECT dari role_page_access; role tanpa baris -> hanya dashboard; simpan cache */ }

export async function requirePage(user: AuthUser, ...keys: PageKey[]): Promise<AuthUser> {
  if (user.role === 'superadmin') return user;
  const access = await pageAccessForRole(user.role);
  if (!keys.some((k) => access[k])) throw forbidden();
  return user;
}
```

Di `index.ts`, tambahkan `page_access: await pageAccessForRole(user.role)` ke objek `user` pada respons login (sekitar baris 214) dan `/api/auth/me` (sekitar baris 272).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server-bun; bun test --filter "page_access|requirePage"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server-bun/src/middleware.ts server-bun/src/index.ts server-bun/src/app.test.ts
git commit -m "feat(access): page access resolution and requirePage guard"
```

---

### Task 3: Penjagaan endpoint dokumen per jenis halaman

**Files:**
- Modify: `server-bun/src/routes/documents.ts` (create, update, finalize, delete, read/export)
- Test: `server-bun/src/app.test.ts`

**Interfaces:**
- Consumes: `requirePage` (Task 2), `docKindPage` (Task 1).
- Produces: perilaku HTTP: 403 `FORBIDDEN` untuk role tanpa halaman yang relevan.

- [ ] **Step 1: Write the failing test**

Dengan user observer (page access default hanya dashboard + insetif):

```ts
test('observer tanpa halaman Sales ditolak saat membuat dokumen sales', async () => {
  const res = await app.handle(new Request('http://localhost/api/documents', {
    method: 'POST', headers: { cookie: observerCookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
    body: JSON.stringify({ doc_kind: 'sales', period: '2026-01', salesman: 'X' }),
  }));
  expect(res.status).toBe(403);
});

test('observer tetap bisa membaca daftar dokumen lewat Dashboard', async () => {
  const res = await app.handle(new Request('http://localhost/api/documents', { headers: { cookie: observerCookie } }));
  expect(res.status).toBe(200);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server-bun; bun test --filter "dokumen"`
Expected: FAIL, observer masih bisa membuat dokumen.

- [ ] **Step 3: Implement**

Di handler:
- `POST /api/documents`: setelah `requireUser`, `await requirePage(user, docKindPage(input.doc_kind || 'sales'))`.
- `PUT /api/documents/:id`, `POST /api/documents/:id/finalize`, `DELETE /api/documents/:id`: setelah dokumen dimuat, `await requirePage(user, docKindPage(document.doc_kind))` sebelum aturan ownership yang sudah ada (ownership tetap berlaku sesudahnya).
- `GET /api/documents`, `GET /api/documents/:id`, history, export: `await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm')`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server-bun; bun test --filter "dokumen"`
Expected: PASS, dan seluruh test dokumen lama tetap hijau.

- [ ] **Step 5: Commit**

```bash
git add server-bun/src/routes/documents.ts server-bun/src/app.test.ts
git commit -m "feat(access): guard document endpoints by page access"
```

---

### Task 4: API matriks `GET/PUT /api/page-access`

**Files:**
- Modify: `server-bun/src/index.ts`
- Test: `server-bun/src/app.test.ts`

**Interfaces:**
- Consumes: `PAGES`, `ROLES`, `clearPageAccessCache`, `pageAccessForRole`.
- Produces:
  - `GET /api/page-access` (superadmin) -> `{ pages: typeof PAGES, roles: typeof ROLES, access: Record<role, Record<PageKey, boolean>> }`
  - `PUT /api/page-access` body `{ role, page_key, allowed }` -> `{ role, page_key, allowed }`
  - Error: 403 non-superadmin; 400 role tak dikenal, page tak dikenal, `role === 'superadmin'`, atau `page_key === 'master' && role !== 'superadmin'`.

- [ ] **Step 1: Write the failing test**

```ts
test('PUT page-access mengubah matriks dan langsung berlaku', async () => {
  const put = await superadminRequest('/api/page-access', 'PUT', { role: 'observer', page_key: 'documents_bm', allowed: true });
  expect(put.status).toBe(200);
  const after = await pageAccessForRole('observer');
  expect(after.documents_bm).toBe(true);

  const lockSuper = await superadminRequest('/api/page-access', 'PUT', { role: 'superadmin', page_key: 'master', allowed: false });
  expect(lockSuper.status).toBe(400);
  const lockMaster = await superadminRequest('/api/page-access', 'PUT', { role: 'observer', page_key: 'master', allowed: true });
  expect(lockMaster.status).toBe(400);

  const forbiddenRes = await observerRequest('/api/page-access', 'GET');
  expect(forbiddenRes.status).toBe(403);
  // kembalikan default
  await superadminRequest('/api/page-access', 'PUT', { role: 'observer', page_key: 'documents_bm', allowed: false });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server-bun; bun test --filter "page-access"`
Expected: FAIL, 404 endpoint belum ada.

- [ ] **Step 3: Implement**

Di `index.ts` (dekat `/api/admin`): GET membangun `access` dengan loop `ROLES` x `pageAccessForRole`; PUT memvalidasi lalu upsert:

```ts
await db.insert(rolePageAccess).values({ role, pageKey: page_key, allowed: allowed ? 1 : 0 })
  .onDuplicateKeyUpdate({ set: { allowed: allowed ? 1 : 0 } });
clearPageAccessCache();
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server-bun; bun test --filter "page-access"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server-bun/src/index.ts server-bun/src/app.test.ts
git commit -m "feat(access): page access matrix API"
```

---

### Task 5: Helper client + refresh `/auth/me` per navigasi + filter sidebar

**Files:**
- Modify: `client/src/access.js`
- Modify: `client/src/context/AuthContext.jsx`
- Modify: `client/src/components/Layout.jsx`
- Create: `client/src/access.test.js`

**Interfaces:**
- Consumes: `user.page_access` dari Task 2.
- Produces:
  - `canOpenPage(user, pageKey): boolean` (superadmin true; tanpa user false)
  - `PAGE_ORDER: { key: string; path: string }[]` (dashboard, insetif, documents_sales, documents_spv, documents_bm, master)
  - `firstOpenPage(user): { key: string; path: string } | null`
  - `useAuth()` menambah `refreshUser(): Promise<void>` yang memanggil ulang `GET /auth/me`.

- [ ] **Step 1: Write the failing test**

`client/src/access.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { canOpenPage, firstOpenPage } from './access';

describe('canOpenPage', () => {
  it('superadmin selalu boleh', () => {
    expect(canOpenPage({ role: 'superadmin' }, 'master')).toBe(true);
  });
  it('role lain ikut page_access', () => {
    const u = { role: 'observer', page_access: { dashboard: true, insetif: true, documents_sales: false } };
    expect(canOpenPage(u, 'dashboard')).toBe(true);
    expect(canOpenPage(u, 'documents_sales')).toBe(false);
  });
  it('tanpa user ditolak', () => {
    expect(canOpenPage(null, 'dashboard')).toBe(false);
  });
});

describe('firstOpenPage', () => {
  it('memilih halaman pertama yang diizinkan sesuai urutan', () => {
    const u = { role: 'observer', page_access: { dashboard: false, insetif: true } };
    expect(firstOpenPage(u)?.path).toBe('/insetif');
  });
  it('null bila tidak ada akses', () => {
    expect(firstOpenPage({ role: 'observer', page_access: {} })).toBe(null);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd client; npx vitest run src/access.test.js`
Expected: FAIL, `canOpenPage` belum ada.

- [ ] **Step 3: Implement**

`access.js`: helper murni di atas; `http`/`/login` tidak pernah jadi tujuan redirect.

`AuthContext.jsx`: `const refreshUser = async () => { try { const res = await api.get('/auth/me'); setUser(res.user); } catch { /* tetap pakai user lama */ } };` lalu ekspos di provider.

`Layout.jsx`:

```jsx
const location = useLocation();
const { user, logout, refreshUser } = useAuth();
useEffect(() => { refreshUser?.(); }, [location.pathname]);
```

`NAV` diberi `page` per item, `DOC_CHILDREN` juga; filter dengan `canOpenPage(user, item.page)`. Tombol "Inputan Dokumen" hanya dirender bila ada anak yang lolos. Item Data Master memakai `canOpenPage(user, 'master') && isSuper` (isSuper tetap syaratnya).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd client; npx vitest run src/access.test.js`
Expected: PASS. Lalu seluruh suite client tetap 140+ lolos selain 2 kegagalan lama `period.test.js`.

- [ ] **Step 5: Commit**

```bash
git add client/src/access.js client/src/access.test.js client/src/context/AuthContext.jsx client/src/components/Layout.jsx
git commit -m "feat(access): client page access helpers and nav filtering"
```

---

### Task 6: Route guard + layar tanpa akses

**Files:**
- Modify: `client/src/App.jsx`
- Create: `client/src/components/NoAccess.jsx`
- Test: manual click-through (dicatat di laporan), plus unit test helper di Task 5.

**Interfaces:**
- Consumes: `canOpenPage`, `firstOpenPage`.
- Produces: tiap route halaman dibungkus `guard(pageKey, element)`; bila ditolak redirect ke `firstOpenPage(user).path`, bila tidak ada tampil `<NoAccess onLogout={...} />`.

- [ ] **Step 1: Implement guard**

```jsx
const guard = (page, element) => {
  if (!user) return <Navigate to="/login" replace />;
  if (canOpenPage(user, page)) return element;
  const first = firstOpenPage(user);
  return first ? <Navigate to={first.path} replace /> : <NoAccess onLogout={async () => { await logout(); navigate('/login'); }} />;
};
```

Terapkan: `/dashboard` (dashboard), `/insetif` (insetif), `/documents/sales|spv|bm`, `/master` (master). `/documents` redirect ke halaman dokumen pertama yang diizinkan, atau `firstOpenPage`.

`NoAccess.jsx`: judul "Tidak ada halaman yang bisa diakses", satu kalimat penjelas, tombol "Keluar" memakai `Button` yang ada.

- [ ] **Step 2: Verify build + manual**

Run: `cd client; npm run build`
Expected: build sukses. Lalu buka browser 1280px: login observer, buka `/master` langsung, harus redirect ke `/dashboard`; menu Data Master tidak ada; buka `/documents/sales` langsung, harus redirect ke `/insetif` (halaman pertama yang diizinkan setelah dashboard? Sesuai `PAGE_ORDER`: dashboard dulu, jadi redirect ke `/dashboard`).

- [ ] **Step 3: Commit**

```bash
git add client/src/App.jsx client/src/components/NoAccess.jsx
git commit -m "feat(access): route guards and no-access screen"
```

---

### Task 7: Matriks "Akses Halaman" di Data Master

**Files:**
- Modify: `client/src/api.js` (`getPageAccess`, `setPageAccess`)
- Modify: `client/src/pages/Master.jsx`
- Create: `client/src/pages/PageAccessMatrix.jsx`
- Test: `client/src/pages/page-access-matrix.test.jsx`

**Interfaces:**
- Consumes: `GET/PUT /api/page-access` (Task 4), `refreshUser` (Task 5).
- Produces: `export function PageAccessMatrix({ data, onToggle, savingKey })` dengan `data = { pages, roles, access }`; tab key `access` dengan judul "Akses Halaman".

- [ ] **Step 1: Write the failing test**

```jsx
it('merender 6 halaman x 3 role dan mengunci baris superadmin', () => {
  const data = {
    pages: [{ key: 'dashboard', label: 'Dashboard' }, { key: 'master', label: 'Data Master' }],
    roles: ['superadmin', 'officer', 'observer'],
    access: { superadmin: { dashboard: true, master: true }, officer: { dashboard: true, master: false }, observer: { dashboard: true, master: false } },
  };
  const html = renderMatrix(<PageAccessMatrix data={data} onToggle={() => {}} savingKey={null} />);
  expect(html).toContain('superadmin');
  expect(html).toContain('Dashboard');
  expect(html).toContain('Kunci'); // sel master & baris superadmin terkunci
  const locked = html.match(/disabled/g) || [];
  expect(locked.length).toBeGreaterThanOrEqual(3);
});

it('menonaktifkan checkbox sel yang sedang disimpan', () => {
  const data = { pages: [{ key: 'dashboard', label: 'Dashboard' }], roles: ['officer'], access: { officer: { dashboard: true } } };
  const html = renderMatrix(<PageAccessMatrix data={data} onToggle={() => {}} savingKey="officer:dashboard" />);
  expect(html).toContain('aria-label="officer akses Dashboard"');
  expect(html).toMatch(/aria-label="officer akses Dashboard"[^>]*disabled/);
});
```

Helper `renderMatrix` mengikuti pola render yang sudah dipakai `master.positions.test.jsx` (render ke string HTML), sehingga `disabled` bisa di-assert.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd client; npx vitest run src/pages/page-access-matrix.test.jsx`
Expected: FAIL, komponen belum ada.

- [ ] **Step 3: Implement**

`api.js`: `export const getPageAccess = () => api.get('/page-access'); export const setPageAccess = (role, page_key, allowed) => api.put('/page-access', { role, page_key, allowed });`

`PageAccessMatrix.jsx`: tabel `.data-table` dengan header Role + satu kolom per halaman, baris per role. Sel berisi `Checkbox` (komponen `ui/checkbox`) + teks status kecil ("Boleh"/"Tidak"); sel `superadmin` dan sel `master` untuk role lain `disabled` dengan label "Kunci". `aria-label` tiap checkbox: `${role} akses ${page.label}`. Angka/status memakai tabular-nums. Di bawah tabel, teks bantuan: "Data Master selalu hanya untuk superadmin."

`Master.jsx`: tambah `access` ke daftar tab (`TabsTrigger` "Akses Halaman" dengan ikon yang sudah dipakai pola tab), state `pageAccessData`, `loading`, `savingKey`; muat saat tab aktif pertama kali (`getPageAccess`), toggle:

```js
const onToggle = async (role, page_key, allowed) => {
  setSavingKey(`${role}:${page_key}`);
  try { await setPageAccess(role, page_key, allowed);
    setPageAccessData((prev) => ({ ...prev, access: { ...prev.access, [role]: { ...prev.access[role], [page_key]: allowed } } }));
    await refreshUser();
  } catch (e) { toast(errMsg(e)); }
  finally { setSavingKey(null); }
};
```

Selama `savingKey` cocok, checkbox sel itu disabled (cegah desync). Error state: bila GET gagal, tampilkan pesan + tombol "Muat ulang" di area tabel (R-27).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd client; npx vitest run src/pages/page-access-matrix.test.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/api.js client/src/pages/Master.jsx client/src/pages/PageAccessMatrix.jsx client/src/pages/page-access-matrix.test.jsx
git commit -m "feat(access): page access matrix in Data Master"
```

---

### Task 8: Regresi penuh, verifikasi browser, deploy

**Files:**
- Modify: `deploy/README.md` (catatan fitur, singkat)

- [ ] **Step 1: Jalankan seluruh test**

Run: `cd server-bun; bun test` dan `cd client; npx vitest run`
Expected: server hijau; client 142+ test, hanya 2 kegagalan lama `period.test.js`.

- [ ] **Step 2: Build + deploy**

Run: `cd client; npm run build` lalu `docker compose up -d --build`
Expected: container `insetive-api-bun` healthy, `http://127.0.0.1:3012` HTTP 200.

- [ ] **Step 3: Click-through manual di 1280px (catat hasilnya)**

1. Login superadmin, buka Data Master > Akses Halaman: matriks tampil, superadmin terkunci.
2. Matikan `documents_sales` untuk officer, simpan.
3. Logout, login officer: menu Sales hilang, URL `/documents/sales` redirect.
4. Login superadmin, nyalakan kembali.
5. Login observer: hanya Dashboard dan Analisa Dokumen di menu; `/master` dan `/documents/*` redirect.
6. Nyalakan `documents_bm` untuk observer: menu BM muncul setelah navigasi berikutnya.

- [ ] **Step 4: Delivery Gate (scoped) + deploy report**

Laporkan bukti per aturan yang tersentuh (R-03, R-25, R-26, R-27, R-32, R-35, R-39), lalu `git commit` dokumentasi bila ada perubahan.
