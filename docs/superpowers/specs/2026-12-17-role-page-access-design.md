# Hak Akses Halaman per Role (role_page_access)

Tanggal: 2026-12-17
Status: menunggu persetujuan

## Tujuan dan alasan

Superadmin perlu menentukan sendiri halaman mana yang boleh dibuka tiap role,
tanpa deploy ulang. Contoh yang diminta: direksi hanya boleh melihat Dashboard
dan Analisa Dokumen, karena data yang dia lihat berasal dari officer.

Saat ini akses di-hardcode di client dan server:

- `client/src/access.js`: Data Master hanya untuk superadmin.
- `client/src/components/Layout.jsx`: NAV dan DOC_CHILDREN tanpa filter hak.
- `client/src/App.jsx`: semua route dijaga oleh `user` saja.
- `server-bun/src/middleware.ts`: `requireRole(...)` per endpoint.
- Role login hanya tiga: `superadmin`, `officer`, `observer`.

Akun bernama "direksi" di screenshot tertulis role SUPERADMIN. Pembatasan
direksi baru berlaku bila akun itu memakai role `observer` (atau role baru
yang disepakati). Dokumen ini mengasumsikan `observer` = direksi.

## Sasaran

- Matriks halaman x role yang bisa diubah superadmin dari Data Master.
- Default seed mereproduksi kebutuhan bisnis:
  - superadmin: semua halaman.
  - officer: Dashboard, Analisa Dokumen, Inputan Sales/SPV/BM.
  - observer: Dashboard, Analisa Dokumen (read-only, seperti sekarang).
- Penjagaan di client (menu dan route) dan di server (endpoint per modul).
- Perubahan langsung berlaku tanpa logout.

## Bukan sasaran

- Tingkat akses per aksi (None/Read/Create/Full ala Image 2). Hak edit tetap
  mengikuti aturan role yang sudah ada: officer hanya dokumen miliknya,
  observer read-only.
- Izin per akun (override individual). Hanya per role.
- Menambah role baru, rename role, atau mengubah halaman "Jabatan User".
- Scope cabang officer (`branch_ids`) tidak berubah.

## Pendekatan

A. **Matriks halaman x role di database** (dipilih pengguna). Satu tabel,
   satu tab baru di Data Master, penjagaan di client dan server. Kecil dan
   sesuai permintaan.
B. Matriks bertingkat None/Read/Create/Full. Fleksibel tapi menyentuh semua
   endpoint dan mengaburkan semantik role yang ada. Risiko besar.
C. Pemetaan di file konfigurasi. Paling kecil, tapi superadmin tidak bisa
   mengubah sendiri.

## Rancangan

### 1. Data

Tabel baru `role_page_access` (Drizzle di `server-bun/src/schema.ts`):

| kolom | tipe | catatan |
|---|---|---|
| role | varchar(20) | `superadmin` / `officer` / `observer` |
| page_key | varchar(40) | kunci halaman |
| allowed | tinyint(1) | 0 atau 1 |

Primary key gabungan `(role, page_key)`.

Kunci halaman (`PAGE_KEYS`, satu sumber di server dan dikirim ke client):
`dashboard`, `insetif`, `documents_sales`, `documents_spv`, `documents_bm`,
`master`.

Karena tidak ada langkah migrasi saat startup, `seedDatabase()` di
`server-bun/src/db.ts` menjalankan `CREATE TABLE IF NOT EXISTS
role_page_access ...` lalu mengisi default dengan `INSERT IGNORE`. Idempoten,
aman untuk volume lama. `drizzle/0000_init.sql` dan `schema.sql` ikut
diperbarui agar instalasi baru konsisten.

Default seed:

| role | dashboard | insetif | sales | spv | bm | master |
|---|---|---|---|---|---|---|
| superadmin | 1 | 1 | 1 | 1 | 1 | 1 |
| officer | 1 | 1 | 1 | 1 | 1 | 0 |
| observer | 1 | 1 | 0 | 0 | 0 | 0 |

### 2. Resolusi akses (server)

Di `middleware.ts`:

- `pageAccessForRole(role)`: baca tabel, cache 30 detik (pola sama dengan
  `criteriaIdsForUser`), invalidasi saat matriks diubah.
- `requirePage(user, pageKey)`: tolak dengan 403 bila tidak diizinkan.
- **Superadmin selalu lolos** semua halaman. Halaman `master` tetap
  superadmin-only: baris `master` untuk role lain dikunci di UI dan endpoint
  master tetap memakai `requireRole('superadmin')` yang sudah ada. Jadi
  matriks tidak membuka Data Master ke role lain.
- Role yang tidak punya baris di tabel: hanya `dashboard` yang diizinkan,
  sisanya ditolak (fail-closed).

### 3. Penjagaan endpoint

Prinsip: `requirePage` hanya ditambahkan di endpoint yang sudah dibatasi
modulnya; endpoint referensi bersama tidak dijaga halaman karena semua layar
memerlukannya.

- Endpoint yang sudah `requireRole('superadmin')` (users, positions writes,
  criteria writes, master-data writes, import, admin): biarkan seperti
  sekarang. Halaman `master` tetap superadmin-only.
- Referensi bersama yang dibaca semua layar (`GET /api/master-data`,
  `GET /api/positions`, `GET /api/criteria-definitions`,
  `GET /api/document-formats`): tetap `requireUser`, tanpa `requirePage`.
  Kalau ini dijaga, form dokumen dan Dashboard milik officer ikut rusak.
- Buat/ubah/finalisasi/hapus dokumen sales/spv/bm: `requirePage` halaman
  sesuai jenis dokumennya, di samping aturan ownership yang sudah ada.
- Baca daftar/detail/history/export dokumen: cukup salah satu dari
  `dashboard`, `insetif`, atau halaman dokumen yang relevan. Daftar dan export
  memang mencampur jenis dokumen, jadi penjagaannya per modul, bukan per baris.
  Semua role default punya Dashboard, jadi perilaku hari ini tidak berubah.
- `POST /api/documents/:id/finalize`: aturan role-nya tidak diubah (observer
  memang boleh finalisasi hari ini); akses halaman jenis dokumen yang menentukan
  apakah tombolnya bisa dicapai.

### 4. API

- `GET /api/auth/me` dan respons login menambahkan
  `page_access: { dashboard: true, ... }` untuk role user. Ini yang dipakai
  client.
- `GET /api/page-access` (superadmin): daftar halaman, daftar role, dan
  seluruh matriks.
- `PUT /api/page-access` (superadmin): body `{ role, page_key, allowed }`.
  Validasi role dan page_key dari daftar tetap. Tolak `master` + bukan
  superadmin bila `allowed=true`? Tidak: `master` untuk role lain tetap boleh
  diatur, hanya superadmin yang tidak bisa dikunci. Setiap perubahan
  menghapus cache akses.

### 5. Client

- `AuthContext` menyimpan `page_access` dari `/auth/me` dan login, dan
  menyegarkan `/auth/me` pada setiap perubahan route. Satu request ringan per
  navigasi, dan menu mengikuti perubahan matriks pada navigasi berikutnya
  tanpa logout atau reload.
- `access.js` menambah `canOpenPage(user, pageKey)`; `canManageAdmin` tetap.
- `Layout.jsx`: NAV, DOC_CHILDREN, dan menu Data Master difilter dengan
  `canOpenPage`. Grup "Inputan Dokumen" tidak tampil jika semua anaknya
  ditolak.
- `App.jsx`: pembungkus `RequirePage page="...">` untuk tiap route. Bila
  ditolak, redirect ke halaman pertama yang diizinkan. Bila tidak ada sama
  sekali, tampil layar singkat "Tidak ada halaman yang bisa diakses" dengan
  tombol keluar.
- Data Master: tab baru "Akses Halaman" (khusus superadmin, di samping
  Divisi, Principal, Brand, Region, Cabang, Jabatan User, Akun, Kriteria
  Dokumen). Isi: matriks halaman x role, checkbox per sel, keterangan singkat.
  Baris `master` untuk role non-superadmin dikunci dan ditandai "Kunci";
  baris superadmin juga dikunci.
- Setelah matriks diubah, client memuat ulang `/auth/me` agar menu langsung
  mengikuti.

### 6. Desain UI matriks (antislop)

Design Read: tabel pengaturan untuk superadmin, bahasa visual ledger hijau PBJ
yang sudah ada, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

- Satu titik fokus: matriks itu sendiri. Tanpa kartu pembungkus berlapis.
- Header tabel sticky memakai pola `.data-table` yang sudah ada; angka dan
  status memakai tabular-nums.
- Sel: checkbox native + label teks status ("Boleh" / "Tidak"), bukan hanya
  warna. Sel terkunci: ikon kunci kecil + teks "Kunci".
- Aksen hijau hanya pada checkbox tercentang dan fokus. Tanpa pill dekoratif,
  tanpa badge AI.
- Mobile: tabel bisa discroll horizontal di dalam wadahnya, tidak memotong
  halaman.

## Kasus tepi

- Superadmin yang mengubah aksesnya sendiri: baris superadmin terkunci, jadi
  tidak bisa mengunci diri sendiri.
- Perubahan matriks saat user lain sedang aktif: cache 30 detik, API menolak
  segera setelah cache segar, client redirect saat navigasi berikutnya.
- `observer` tidak mendapat hak edit dari halaman tambahan; read-only tetap
  ditentukan role.
- Officer tanpa cabang tetap ditolak saat membuat akun (aturan lama utuh).

## Pengujian

- Server: `bun test` (pola yang sudah ada, `app.test.ts` memakai `bun:test`
  terhadap MariaDB sungguhan): default seed, resolusi per role, deny 403,
  superadmin bypass, `master` terkunci untuk superadmin, fail-closed role tak
  dikenal, invalidasi cache setelah PUT.
- Client (vitest): NAV terfilter, route guard redirect, grup Inputan
  tersembunyi, matriks menampilkan 6 halaman x 3 role dan checkbox terkunci.
- Manual di browser pada 1280px: login sebagai observer dengan akses hanya
  Dashboard + Analisa, pastikan menu lain hilang dan URL langsung ditolak;
  ubah matriks sebagai superadmin lalu lihat menu observer berubah.

## Risiko

- Salah konfigurasi bisa mengunci role dari halaman penting. Mitigasi: baris
  superadmin terkunci dan selalu bisa mengembalikan pengaturan.
- Akun "direksi" yang masih superadmin tidak ikut terbatasi. Perlu keputusan
  role akun tersebut di luar lingkup teknis ini.
