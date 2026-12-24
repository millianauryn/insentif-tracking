# Dokumentasi Insetive Tracking

Aplikasi pencatatan insentif sales/SPV/BM: input dokumen per periode, perhitungan golongan & kriteria, sampai final dan ekspor Excel. Stack: **Bun + Elysia + MariaDB** (server) dan **React + Vite** (client), dikemas Docker Compose.

## Indeks dokumentasi

| Berkas | Isi |
|---|---|
| [SERVER.md](./SERVER.md) | Semua modul server: fungsi per berkas, endpoint per rute, keamanan, antrean export, script operasional |
| [CLIENT.md](./CLIENT.md) | Semua halaman, komponen, hook, dan fungsi `lib/` client beserta rute dan tanggung jawabnya |
| [DATA-MODEL.md](./DATA-MODEL.md) | Tabel database, relasi, aturan bisnis (kriteria, golongan, divisi), dan siklus hidup dokumen |

## Struktur folder

```
client/src/          Aplikasi React (pages, components, hooks, lib, context)
server-bun/src/      API Elysia (routes, excel-*, spv, auth, middleware)
server-bun/scripts/  Script operasional (seed, verifikasi, benchmark, arsip)
scripts/             Backup PowerShell + registrasi task terjadwal
docs/                Dokumentasi ini (+ specs/plans superpowers/)
backups/db/          Hasil backup database (tidak di-commit)
```

## Menjalankan

```powershell
# Seluruh stack (dari root repo)
docker compose up -d --build        # API + client tergabung di http://127.0.0.1:3012

# Alternatif: autostart lengkap dari folder server
cd server-bun; bun run autostart
```

Login awal development: `admin` / `password123` (superadmin). Role: `superadmin`, `officer`, `observer`; akses halaman per role diatur di tabel `role_page_access` (fail-closed).

## Variabel lingkungan (`.env` di root)

| Variabel | Kegunaan |
|---|---|
| `MARIADB_PASSWORD`, `MARIADB_ROOT_PASSWORD` | Kredensial MariaDB container |
| `SUPERADMIN_PASSWORD` | Password awal superadmin saat seed |
| `COOKIE_SECURE` | `true` di production (HTTPS); lokal `false` |
| `TRUST_PROXY` | Aktifkan bila di belakang reverse proxy (rate-limit membaca X-Forwarded-For) |
| `DATABASE_URL` | Dipakai script server (default terarah ke MariaDB lokal) |
| `WORKBOOK_CACHE_DIR` | Folder cache disk workbook Excel (default: tmp sistem) |

## Test & verifikasi

```powershell
cd server-bun; bun test               # 23 test (API, guard, parser Excel)
cd server-bun; bun run typecheck      # tsc --noEmit, harus 0 error
cd client;     npx vitest run         # 183 test UI/lib
cd client;     npm run build          # build produksi + precompress gzip

# Verifikasi ketepatan import vs file Excel asli (baris per baris, kolom per kolom)
cd server-bun; bun scripts/verify-import.ts <file.xlsx> [yyyy-mm]

# Benchmark (parse, latency API, throughput, query DB)
cd server-bun; bun scripts/bench.ts <file.xlsx>
```

## Operasional

| Kebutuhan | Cara |
|---|---|
| Backup DB | `powershell -File scripts/backup.ps1` (harian via task `InsetiveDbBackup`; retensi 14) |
| Uji restore | `scripts/backup.ps1 -RestoreTest` (restore ke DB sementara, bandingkan, hapus) |
| Arsip audit lama | `bun scripts/archive-audit.ts` (dry-run) lalu `--apply` |
| Data demo | `bun scripts/seed-demo-omzet.ts` (idempoten, semua sales 2025–2026) |

## Alur import Excel (ringkas)

1. Upload `.xlsx` di halaman Inputan Sales. Server mengklasifikasikan tiap sheet: `sales` / `spv` / `rekap` (+ `hidden`).
2. Satu sheet sales → langsung mengisi form. Banyak sheet → popup pemilih: daftar sheet, preview grid asli (kolom A–F, baris tanpa angka disembunyikan), dan panel hasil import.
3. Konflik salesman+periode dilaporkan dengan perbandingan Baru vs Lama; officer memilih **Lewati** (default) atau **Timpa**. Duplikat dalam satu batch tidak pernah saling menimpa — pemenang dipilih eksplisit.
4. Prefix nama salesman menentukan divisi perusahaan: `PBJ` Pulau Baru Jaya, `LIJ` Laut Indah Jaya, `PIJ` Pulau Indah Jaya. Nama orang yang sama di dua divisi adalah dua dokumen berbeda.
