# Dokumentasi Server (`server-bun/src`)

Server Bun + Elysia + MariaDB (Drizzle ORM). Semua handler memakai pola sama: `requireUser` → `requirePage`/role → validasi → transaksi → `writeAudit`. Error memakai `ApiError` dengan body `{ error: { code, message } }`.

## Titik masuk & infrastruktur

### `index.ts` — bootstrap aplikasi
Merakit semua rute, melayani client hasil build, dan memasang: health check, `GET /robots.txt`, CSP/security headers, rate-limit login, CSRF double-submit untuk mutasi cookie-auth (header `x-csrf-token`), dan SPA fallback `GET /*`.

| Rute | Keterangan |
|---|---|
| `POST /api/auth/login` | Login (rate-limited), mencatat `login_logs`, set cookie sesi + CSRF |
| `POST /api/auth/logout` | Hapus sesi |
| `POST /api/auth/change-password` | Ganti password sendiri (password lama wajib) |
| `POST /api/auth/change-password/:id` | Superadmin mengganti password user lain |
| `GET /api/auth/me` | User aktif + `page_access` per role |
| `GET /api/protected`, `GET /api/admin` | Probe guard role (contoh pemakaian middleware) |
| `GET /api/page-access`, `PUT /api/page-access` | Baca / ubah matriks akses halaman per role (superadmin) |
| `GET /api/health` | Status server + DB |
| `GET /robots.txt`, `GET /sitemap.xml` | File utilitas |

Fungsi: `buildApp()` menyusun aplikasi Elysia; `startServer()` menjalankan seed + listen.

### `db.ts` — koneksi & utilitas SQL
| Fungsi | Kegunaan |
|---|---|
| `all`, `one`, `run` | Helper query SQL mentah di atas pool Drizzle |
| `resolveSalesmanPositionId(name)` | Petakan nama salesman ke jabatan SALES aktif (bila cocok persis) |
| `seedDatabase()` | Buat tabel bila belum ada + isi default (superadmin, role_page_access, criteria, format) secara idempoten |

### `database.ts`
Ekspor `pool` dan `db` — handle pool mysql2 yang dipakai script/tooling tertentu di luar rute utama.

### `schema.ts`
Definisi tabel Drizzle (MariaDB). Lihat [DATA-MODEL.md](./DATA-MODEL.md) untuk daftar tabel, kolom kunci, dan unik.

### `types.ts`
Tipe bersama server. `jsonError()` membentuk body error baku untuk handler lama di `index.ts`.

### `http.ts` — format error baku
| Ekspor | Kegunaan |
|---|---|
| `ApiError` | Kelas error (status + code + message) |
| `badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`, `unprocessable`, `serverError` | Factory `ApiError` per status |
| `errorBody(err)` | Serialisasi ke `{ error: { code, message } }` |

### `constants.ts`
`CRITERIA_LABELS` — label kriteria baku; `DEFAULT_CRITERIA_ROWS` — baris kriteria default saat seed.

## Autentikasi & keamanan

### `auth.ts`
| Fungsi | Kegunaan |
|---|---|
| `validateUsername` / `validatePassword` | Aturan format kredensial (huruf kecil untuk username; password minimal 6 karakter) |
| `hashPassword` / `verifyPassword` | Hash scrypt+salt 64-byte, verifikasi timing-safe |
| `hashToken` | SHA-256 token sesi untuk disimpan di DB (token asli hanya di cookie) |
| `createSession(userId)` / `deleteSession(token)` | Buat/hapus sesi beserta kedaluwarsanya |
| `isCookieSecure()` | Cookie Secure otomatis `true` di production |
| `createCsrfToken()` | Token CSRF tersimpan di cookie, wajib dikirim balik sebagai header pada mutasi |

### `middleware.ts`
| Fungsi | Kegunaan |
|---|---|
| `bearerToken(authUser)` | Ambil token dari cookie/header untuk derive |
| `tokenHash` | Hash token aktif |
| `sessionUser()` | Resolve user dari sesi + muat `page_access` |
| `requireUser` / `requireRole` | Tolak 401 / 403 bila tidak masuk / peran salah |
| `pageAccessForRole` / `clearPageAccessCache` | Cache matriks akses per role (fail-closed) |
| `requirePage(user, ...keys)` | Guard halaman: tolak 403 bila role tidak diizinkan membuka halaman |
| `authDerive()` | Derive Elysia `{ authUser }` untuk semua rute |
| `criteriaIdsForUser` / `clearCriteriaCache` | ID kriteria yang berlaku per user (dari jabatan), dengan cache |

### `pageAccess.ts`
`ROLES` — daftar role; `PAGES` — daftar kunci halaman; `DEFAULT_PAGE_ACCESS` — matriks default saat seed; `docKindPage(kind)` — petakan `sales`/`spv`/`bm` ke kunci halaman guard.

### `rate-limit.ts`
`loginRateLimited(key)` — true bila percobaan login per kunci (IP+username) melewati ambang per menit; `resetLoginRateLimit(key)` — bersihkan setelah login berhasil.

### `audit.ts`
`writeAudit(actorId, action, entityType, entityId, oldValue, newValue, executor?)` — tulis satu baris `audit_logs` (JSON snapshot sebelum/sesudah). Dipakai semua rute tulis; mendukung transaksi lewat executor opsional.

## Excel

### `excel-import.ts` — parser deterministik laporan insentif
Parser membaca **warna fill sel** untuk mengenali jenis baris dan membaca header `WILAYAH/SALESMAN/SUPERVISOR/PRODUK/BULAN`. Persen di file selalu pecahan (0,84 = 84%) sehingga selalu dikali 100. Aturan lengkap di [DATA-MODEL.md](./DATA-MODEL.md).

| Fungsi | Kegunaan |
|---|---|
| `cellText(value)` | Nilai sel → teks (menangani rich text, hasil formula, error) |
| `cellNumber(value)` | Nilai sel → angka/`null` (mengambil `result` formula) |
| `roundUp(value, decimals)` | Bulatkan ke atas (persen tampil maksimal 2 desimal) |
| `rowKindFromStyle(label, fill)` | Klasifikasi baris dari warna: hijau=principal, biru=total-divisi, kuning=total, krem=divisi, putih=brand |
| `parseIncentiveSheet(ws)` | Parse satu worksheet → header + `golongan_rows` + `criteria_rows` + `insentif_total` |
| `parseIncentiveWorkbook(wb)` | Parse workbook: sheet relevan pertama (jalur lama) |
| `classifyWorksheet(ws)` | Klasifikasi satu sheet: type `sales`/`spv`/`rekap` (SPV dari header `JABATAN: SUPERVISOR` + `NAMA PEJABAT`, nama di `spv_name`), flag `hidden`, plus hasil parse |
| `parseIncentiveWorkbookAll(wb)` | Klasifikasi semua sheet dalam workbook |
| `parseWorkbookSheet(wb, name)` | Parse penuh satu sheet berdasarkan nama (`null` bila tidak ada) |
| `periodToApi(label)` | `"September 2026"` → `"2026-09"` |
| `SALESMAN_DIVISIONS` | Peta kode prefix → nama perusahaan (PBJ/LIJ/PIJ) |
| `divisionFromSalesman(name)` | Ekstrak `{ code, name }` divisi dari prefix nama salesman |
| `previewSheetGrid(ws)` | Grid preview setia file: kolom A–F; baris tanpa angka numerik disembunyikan (kecuali header/meta), 2 baris spacer bernomor sebelum header KRITERIA pertama; sel membawa `col`, teks, warna fill, nilai numerik, format angka |

### `excel-workbook.ts` — cache workbook
| Ekspor | Kegunaan |
|---|---|
| `MAX_UPLOAD_BYTES` | Batas unggah 10MB (penolakan 413) |
| `loadWorkbook(buffer)` | Validasi ukuran → hit memori (TTL 10 menit, maks 2) → hit disk (buffer per hash SHA-256) → parse baru; hasil ditulis balik ke disk secara best-effort |

### `excel-import-db.ts` — penulisan golongan
| Fungsi | Kegunaan |
|---|---|
| `validateGolonganRows(rows)` | Validasi payload golongan (maks 500 baris, label ≤120, parent sebelum anak, nilai finite — negatif sah untuk koreksi/retur) |
| `insertGolonganRows(tx, docId, rows)` | Insert satu-per-satu (alur manual per dokumen), menjaga relasi parent |
| `bulkInsertGolonganRows(tx, docId, rows)` | Insert multi-baris dua fase untuk import batch: induk dulu (id dipetakan dari `insertId` + offset), lalu anak |

### `excel-export.ts`
| Fungsi | Kegunaan |
|---|---|
| `periodLabel(api)` | `"2026-09"` → label bulan Indonesia |
| `employeeCode(doc)` | Kode karyawan dari dokumen/jabatan untuk header ekspor |
| `resolveExportContext(documents)` | Ambil peta referensi (principal/brand/jabatan) dari DB untuk worker |
| `buildExportWorkbookFromData(documents, ctx)` | Bangun workbook murni dari data+konteks (aman di worker thread) |
| `buildExportWorkbook(documents)` | Kombinasi keduanya (jalur langsung) |

### `excel-export-worker.ts`
Worker thread pembangun workbook: menerima `{documents, context}`, membalas ArrayBuffer `.xlsx`. Dipakai rute export lewat antrean satu proses di `routes/export.ts` (`EXPORT_WORKER=off` untuk jalur in-process); timeout 120 detik, worker dibuat ulang otomatis bila error/timeout.

## Domain SPV

### `spv.ts`
| Fungsi | Kegunaan |
|---|---|
| `spvScopeError(user, positionId)` | Validasi wewenang SPV atas jabatan target (scope cabang) |
| `computeSpvRows(positionId, start, end)` | Agregasi golongan+kriteria dari dokumen anak Final dalam rentang periode |
| `spvCriteriaRows(doc, override?)` | Baris kriteria SPV tersimpan atau hasil komputasi |
| `parseMoney(value)` | Parse string uang ketat → angka/`null` |
| `safeIncentiveAmount(label, amount, pct)` | Aturan insentif: hanya kriteria tercapai ≥100% (penalti boleh negatif); selain itu 0 |
| `storeSpvCriteriaRows(docId, rows, tx?)` | Simpan baris kriteria SPV (hapus lama, hitung ulang %, status, insentif aman) |
| `mergeIncentives` | Gabung insentif per kriteria saat agregasi |

## Rute

### `routes/documents.ts` — prefix `/api/documents`
| Endpoint | Guard | Keterangan |
|---|---|---|
| `GET /` | halaman dokumen | Daftar dokumen (filter + limit, total terpisah) |
| `POST /` | tulis sales/SPV | Buat dokumen; sales langsung `Final`, SPV `Draft`; duplikat dicegah aplikasi + unique index |
| `GET /spv/preview` | `documents_spv` | Pratinjau agregasi SPV untuk rentang periode |
| `POST /parse-excel` | sales/spv/bm | **Ringan**: metadata semua sheet saja (nama, type, salesman, periode, total, jumlah baris) |
| `POST /parse-sheet` | sales/spv/bm | Parse penuh satu sheet berdasarkan nama (untuk tombol Muat) |
| `POST /preview-excel` | sales/spv/bm | Grid preview satu sheet (isi endpoint `previewSheetGrid`) |
| `POST /import-excel` | `documents_sales` (+ `documents_spv` untuk sheet SPV) | Import batch per sheet sales **dan SPV** (transaksi per sheet): buat / timpa / lewati konflik / gagal dilaporkan per sheet; duplikat dalam satu batch selalu dilewati; timpa menyimpan snapshot audit lama. Sheet SPV diresolve ke jabatan SPV aktif dari `spv_name` (gagal per sheet bila tidak ada di master), disimpan sebagai dokumen SPV `Final` dengan baris file apa adanya (angka SPV di file sudah hasil penjumlahan sales di bawahnya), format SPV bila ada |
| `GET /criteria-summary?ids=1,2,…` | baca dokumen | Ringkasan `criteria_rows` banyak dokumen dalam satu query (maks 500 id; officer hanya miliknya) — pengganti N request detail untuk Dashboard & Grafik |
| `GET /:id/history` | baca dokumen | Riwayat audit dokumen (+ fallback pemilik untuk dokumen lama) |
| `GET /:id` | baca dokumen | Detail dokumen + golongan + kriteria + nama principal |
| `PATCH /:id` | tulis | Ubah dokumen (audit snapshot sebelum/sesudah) |
| `DELETE /:id` | tulis | Hapus dokumen (audit) |
| `POST /:id/finalize` | observer/superadmin | Finalkan dokumen Draft (jalur SPV); snapshot baris SPV dulu bila perlu |

Fungsi pendukung: `getDocument(id)` (detail lengkap), `getReadableDocument`, `findDuplicateDoc`/`findDuplicateSpvDoc`, `upsertCriteriaRows` (termasuk aturan duplikat label ber-KET, CALL COMPLIANCE).

### `routes/export.ts` — prefix `/api/documents`
| Endpoint | Keterangan |
|---|---|
| `POST /export-excel` | ≤20 dokumen: sinkron, langsung file. Dengan `async:true` dan >20 dokumen: masuk antrean, balas 202 + `jobId` |
| `GET /export-excel/jobs/:id` | Status job (`queued`/`running`/`done`/`failed`); officer hanya job miliknya |
| `GET /export-excel/jobs/:id/download` | Unduh hasil job yang selesai (file dihapus setelah diunduh; TTL bersih-bersih 30 menit) |

Antrean berjalan satu proses dalam satu waktu (CPU-bound); kegagalan satu job tidak menghentikan antrean. Pembuatan workbook sendiri berjalan di worker thread (`excel-export-worker.ts`) lewat antrean terpisah, sehingga event loop API tidak terblokir selama export berlangsung. Metadata job persisten di tabel `export_jobs` (status/file/error): tahan restart server — job yang tertinggal `queued`/`running` saat startup ditandai `failed`; hasil (file) dibersihkan setelah diunduh atau lewat sweep TTL 30 menit (timer 5 menit). Pembuatan workbook berjalan di pool worker (default 2, `EXPORT_WORKERS` maks 4; `EXPORT_WORKER=off` untuk in-process); antrean dibatasi (job pending maks 20, tugas worker maks 50) dengan penolakan 429.

### `routes/criteria.ts`
| Endpoint | Keterangan |
|---|---|
| `GET /api/document-formats` | Daftar format dokumen aktif |
| `GET /api/criteria-definitions` | Definisi kriteria aktif (terfilter per user di middleware). `?trash=1` mengembalikan yang sudah dihapus (`active=0`) |
| `POST /api/criteria-definitions` | Buat definisi kriteria (izin khusus; label reserved tidak boleh diduplikasi) |
| `PATCH /api/criteria-definitions/:id` | Ubah definisi (audit). `active:false` = pindah ke sampah, `active:true` = kembalikan |
| `DELETE /api/criteria-definitions/:id` | Nonaktifkan definisi (audit). Label reserved (`GOL YG GUGUR KURANG DARI 50%`, `CALL COMPLIANCE`) ditolak 409 |

### `routes/master-data.ts` — prefix `/api/master-data`
`GET /` mengambil seluruh master dalam satu respons. CRUD penuh untuk kelima entitas (divisi termasuk warna tag + auto-color, principal, brand per-principal, region, branch dengan region wajib + divisi-region opsional): `POST|PATCH|DELETE /divisions|principals|brands|regions|branches`. Duplikat nama ditolak 409.

### `routes/master-data.ts` — salesman tak dikenal (superadmin)
| Endpoint | Keterangan |
|---|---|
| `GET /unknown-salesmen` | Daftar salesman dari file upload yang belum ada jabatan SALES-nya (terbaru di atas) |
| `DELETE /unknown-salesmen/:id` | Hapus satu catatan dari daftar |

### `routes/import.ts` — prefix `/api/master-data`
| Endpoint | Keterangan |
|---|---|
| `GET /import-template` | Unduh template Excel import master |
| `POST /import` | Import workbook master (upsert divisi/region/cabang/principal/brand dsb. dalam transaksi) |

Batas unggah 10MB juga berlaku di sini.

### `routes/positions.ts` — prefix `/api/positions`
`GET /` daftar jabatan (+ cabang & kriteria terhubung); `POST /` buat jabatan (tipe BM/SPV/SALES tervalidasi, hierarki dicek); `PATCH /:id`; `DELETE /:id`; `POST /apply-criteria-preset` ganti kriteria semua jabatan sejenis dalam satu transaksi (dipakai tab Kriteria Dokumen). Superadmin saja untuk tulis.

### `routes/users.ts` — prefix `/api/users`
`GET /` daftar user (+ cabang); `POST /` buat user (username huruf kecil, password ≥6, officer wajib cabang, jabatan harus SALES); `PATCH /:id` (termasuk guard: superadmin aktif terakhir tidak bisa diturunkan/dinonaktifkan); `DELETE /:id`.

### `routes/logs.ts` — prefix `/api/logs` (superadmin)
`GET /?type=audit|login|input&q=&limit=&offset=` — audit semua aksi / hanya perubahan dokumen insentif / riwayat login, dengan total untuk pager.

### `routes/dev-auth.ts`
`POST /dev-login` — login cepat khusus development (dicegat di production).

## Script operasional (`server-bun/scripts/`)

| Script | Kegunaan |
|---|---|
| `seed-demo-omzet.ts` | Data demo semua sales Jan–Des 2025+2026 (kloning, tren naik, idempoten) |
| `verify-import.ts` | Bandingkan DB vs file Excel per baris/kolom (header, golongan, kriteria) — bukti ketepatan import |
| `bench.ts` | Benchmark parse, latency endpoint (avg/p50/p95), throughput paralel, query DB + EXPLAIN, export |
| `bench-streaming.ts` | Prototipe terukur ExcelJS streaming vs DOM load (keputusan: tetap DOM) |
| `load-test.ts` | Load test bertahap user virtual (campuran endpoint nyata + fase export): `--stages=10,25,50 --seconds=15` |
| `archive-audit.ts` | Pindah audit >N hari ke `audit_logs_archive` (dry-run default, `--apply`, `--days=`) + buat index riwayat |

Script root: `scripts/backup.ps1` (dump + uji restore + retensi), `scripts/register-backup-task.ps1` (task harian Windows).

## Test server

| Berkas | Isi |
|---|---|
| `src/app.test.ts` | Health, seed idempoten, page-access & guard 403, sesi/CSRF, warna tag divisi, guard ekspor & jenis dokumen, log login+audit, guard superadmin terakhir, cookie Secure |
| `src/excel-import.test.ts` | Parser (header/golongan/kriteria/total), pemetaan prefix divisi, parse satu sheet, grid preview (penyembunyian baris kosong + spacer) |
