# Data Master Redesign + Excel Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign Data Master menjadi ringkas (tab berhitung, tanpa pagination, aksi berlabel) dan menambahkan import satu workbook Excel multi-sheet plus template unduhan.

**Architecture:** Server (Bun+Elysia) mendapat dua endpoint baru di `server-bun/src/routes/import.ts`: GET template (exceljs) dan POST import multipart yang memproses sheet per sheet mengikuti urutan relasi. Client memakai ComboSelect/API yang ada; Master.jsx hanya diubah tampilannya plus tombol import/template dan dialog laporan.

**Tech Stack:** Bun, Elysia, TypeScript, Drizzle ORM, MariaDB, exceljs (sudah terpasang), React JS, Vite, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-16-data-master-redesign-import-design.md`

## Global Constraints

- Import dan template khusus superadmin (gate yang sama dengan semua tulis master-data).
- Duplikat berdasarkan natural key selalu di-skip dan dilaporkan, tidak pernah menimpa.
- Urutan sheet: Divisi, Region, Principal, Brand, Cabang, Kriteria, Jabatan, Akun.
- Relasi antar-sheet dicocokkan dari nama; multi-nilai dipisahkan `;`.
- Password akun di-hash memakai helper auth yang ada; validasi mengikuti endpoint CRUD yang ada.
- Tidak ada dependensi baru.

## Review Focus

- Workbook dengan sheet hilang / nama sheet beda huruf besar-kecil: sheet yang tidak dikenal diabaikan, sheet wajib yang kosong menghasilkan laporan 0 tanpa error.
- Baris duplikat di dalam file itu sendiri: baris kedua di-skip, bukan error SQL yang menggugurkan sheet.
- Brand yang principal-nya tidak ada, jabatan yang atasannya tidak ada, akun yang jabatannya bukan SALES: baris di-skip dengan error per baris, baris lain tetap masuk.
- File bukan .xlsx / rusak: endpoint menjawab 400, bukan 500, dan tidak ada data masuk.
- Import kedua dengan file yang sama: semua baris ter-skip sebagai duplikat, tidak ada baris ganda baru.

---

### Task 1: Server template + import endpoint

**Files:**
- Create: `server-bun/src/routes/import.ts`
- Modify: `server-bun/src/index.ts` (registrasi route)
- Test: manual API script (Task 3 verification covers behavior end-to-end)

**Interfaces:**
- Produces: `GET /api/master-data/import-template` -> xlsx bytes (8 sheet: Divisi, Region, Principal, Brand, Cabang, Kriteria, Jabatan, Akun; baris 1 adalah header persis seperti tabel di spec).
- Produces: `POST /api/master-data/import` multipart field `file` -> `{ sheets: Record<string,{created:number,skipped:number,errors:{row:number,message:string}[]}>, totals:{created,skipped,errors} }`.

- [ ] **Step 1: Tulis `import.ts`**
  Pakai pola route yang ada di `routes/master-data.ts` (authDerive, requireRole superadmin, ApiError). Baca workbook dengan ExcelJS `workbook.xlsx.load(buffer)`; normalisasi nilai sel (Date -> `YYYY-MM-DD`, rich text -> teks gabungan, sisanya `String(value ?? '').trim()`). Proses sheet sesuai urutan spec; bangun peta nama->id dari DB di awal tiap sheet dan perbarui saat baris dibuat. Insert per baris dengan try/catch per baris; kegagalan insert menjadi error baris, bukan menggugurkan sheet. Jabatan dua pass (non-SALES / tanpa atasan dulu, lalu SALES) agar atasan se-sheet bisa dirujuk.
- [ ] **Step 2: Registrasi route di `index.ts`** (`importRoutes()` di samping `masterDataRoutes()`, keduanya prefix `/api/master-data`).
- [ ] **Step 3: Typecheck** — `bunx tsc --noEmit` di `server-bun`, harus bersih.

### Task 2: Client API helpers

**Files:**
- Modify: `client/src/api.js`

**Interfaces:**
- Produces: `downloadMasterTemplate(): Promise<void>` (fetch blob + trigger unduh `master-template.xlsx`).
- Produces: `importMasterWorkbook(file: File): Promise<report>` (FormData POST, tanpa Content-Type JSON manual, CSRF dari cookie seperti helper lain).

- [ ] **Step 1: Baca pola `apiRequest` yang ada** lalu tambahkan kedua helper mengikuti pola yang sama (CSRF double-submit untuk POST).

### Task 3: Redesign UI Master + tombol import/template + dialog laporan

**Files:**
- Modify: `client/src/pages/Master.jsx`

**Interfaces:**
- Consumes: `downloadMasterTemplate`, `importMasterWorkbook` dari Task 2; data `masterData`, `positions`, `criteria`, users state yang ada.

- [ ] **Step 1: Hitungan tab** — label tab menjadi `Divisi (n)` dst. dari data yang sudah termuat; muat positions+criteria sekali saat mount agar hitungan Jabatan/Kriteria akurat juga di tab lain.
- [ ] **Step 2: Hapus pagination** pada seksi generik — tampilkan semua `filteredItems`, buang state page/limit dan baris pager-nya.
- [ ] **Step 3: Aksi baris berlabel teks** — Edit / Nonaktifkan|Aktifkan / Hapus sebagai tombol teks kecil (chevron expand khusus baris yang memang bisa dibuka tetap ikon).
- [ ] **Step 4: Tombol global** di kepala halaman: `Unduh Template` dan `Import Excel` (input file tersembunyi `.xlsx`). Setelah import selesai: panggil `onRefresh()`, tampilkan dialog laporan per sheet (dibuat / dilewati / daftar error per baris) dengan tombol Tutup.
- [ ] **Step 5: Sesuaikan test yang mengunci pagination/ikon** bila ada (`master.positions.test.jsx` dkk.), lalu jalankan smoke test Master + Dashboard.

### Task 4: Verifikasi end-to-end

**Files:**
- Temporary: script bun pembuat workbook uji (dihapus setelah verifikasi)

- [ ] **Step 1:** Build client (`npm run build`) dan restart server 3012 bila perlu.
- [ ] **Step 2:** Buat workbook uji dari template: beberapa baris valid per sheet + 1 duplikat + 1 brand dengan principal tidak ada + 1 jabatan SALES dengan atasan SPV dari sheet yang sama. Import lewat API dan lewat browser.
- [ ] **Step 3:** Pastikan laporan sesuai, baris baru tampil di Data Master, import ulang semuanya ter-skip.
- [ ] **Step 4:** Hapus semua baris uji (divisi, region, principal, brand, cabang, kriteria, jabatan, akun) lewat API; pastikan data dummy asli utuh.
- [ ] **Step 5:** Screenshot Data Master hasil redesign; jalankan `graphify update .`.
