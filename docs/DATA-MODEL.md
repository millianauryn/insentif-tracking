# Model Data & Aturan Bisnis

Sumber kebenaran skema: `server-bun/src/schema.ts` (Drizzle → MariaDB). Dokumen ini menjelaskan makna tabel dan aturan yang ditegakkan kode.

## Tabel

### Master & organisasi

| Tabel | Isi kunci | Catatan |
|---|---|---|
| `regions` | `name` unik, `is_active` | Area tingkat atas |
| `divisions` | `name` unik, `code` unik (PBJ/LIJ/PIJ/contoh lain), `color` tag, `is_active` | Perusahaan/divisi; warna tag dipakai Dashboard & Analisa |
| `principals` | `name` unik, `code`, `division_id` → divisions (set null) | Principal pemilik brand |
| `brands` | `principal_id` (cascade), `name` unik per principal | Unik pasangan (principal, nama) |
| `branches` | `name`, `code`, `city`, `region_id` wajib (restrict) | Cabang/distributor |
| `branch_divisions` | PK (branch, division), `is_primary` | Cabang ditautkan ke divisi yang ditangani |
| `branch_regions` | PK (branch, region) | Cabang boleh melayani banyak region |
| `positions` | `name`, `sales_code`, `position_type` (BM/SPV/SALES), `parent_position_id` (pohon), `branch_id`, `active` | Jabatan orang |
| `position_branches` | PK (position, branch) | Jabatan bertugas di cabang mana saja |
| `position_criteria` | PK (position, criteria) | Kriteria yang berlaku untuk jabatan (filter kriteria per user). Preset awal per tipe (`CRITERIA_BY_POSITION_TYPE`): BM = TOTAL OMZET + GOLONGAN PRODUK + CALL COMPLIANCE; SPV = tanpa CALL COMPLIANCE; SALES = ketujuh kriteria. Jabatan lama tanpa kriteria di-seed sekali saat startup; pilihan manual tidak ditimpa |

### Pengguna & akses

| Tabel | Isi kunci | Catatan |
|---|---|---|
| `users` | `username` unik, `password_hash` (scrypt), `role`, `position_id`, `sales_code`, `avatar_key/color`, `active`, `created_by` | Role: `superadmin`, `officer`, `observer` |
| `user_branches` | PK (user, branch) | Cakupan cabang officer |
| `sessions` | `token_hash` unik, `user_id`, `expires_at` | Token asli hanya di cookie |
| `role_page_access` | PK (role, page_key), `allowed` | Matriks RBAC halaman; tanpa baris = ditolak (fail-closed) |
| `login_logs` | `user_id` nullable, `username`, `ip`, `success` | Setiap percobaan login tercatat |
| `unknown_salesmen` | `name` unik, `code`, `person_name`, `wilayah`, `area_name`, `branch_name`, `occurrences`, `uploaded_by`, `last_seen_at` | Salesman dari file upload yang belum ada jabatannya; hanya superadmin; terhapus otomatis saat jabatan SALES cocok dibuat |

### Dokumen insentif (inti)

| Tabel | Isi kunci | Catatan |
|---|---|---|
| `document_formats` | `name` unik (Sales/SPV/BM/Default), `version`, `active` | Format cetak/perhitungan dokumen |
| `criteria_definitions` | `label`, `target_unit`, `formula`, `sort_order`, `active` | Master kriteria (lihat Aturan kriteria) |
| `incentive_documents` | `owner_id`, `format_id`, `division_id`, `salesman`, `salesman_position_id`, `product`, `period` (`YYYY-MM`), `period_end`, `doc_kind` (`sales`/`spv`/`bm`), `position_id`, `status` (`Draft`/`Final`), `wilayah`, `insentif_total`, `kwitansi` (JSON teks), `divisi` (teks) | Unik: (doc_kind, salesman, period), (doc_kind, salesman_position, period), rentang SPV (doc_kind, position, period, period_end) |
| `golongan_rows` | `document_id` (cascade), `parent_id` (self, cascade), `label`, `principal_id`, `brand_id`, `target`, `achievement`, `sort_order`, `is_group` | Baris tabel LAPORAN per dokumen;.parent = baris principal pemilik brand |
| `document_criteria_rows` | `document_id` (cascade), `criteria_id`, label/unit/formula (snapshot), `target_value`, `achievement_value`, `percentage`, `percentage_value`, `status`, `incentive_amount`, `sort_order` | Nilai kriteria per dokumen. `percentage` = hitung server; `percentage_value` = isi file (hanya CASE CALL COMPLIANCE yang dipakai sebagai % efektif) |

### Audit

| Tabel | Isi kunci | Catatan |
|---|---|---|
| `audit_logs` | `actor_id` (**nullable**: `ON DELETE SET NULL`, jadi hapus akun tidak menghapus jejak audit, hanya aktornya dikosongkan), `action` (CREATE/UPDATE/FINALIZE/DELETE), `entity_type`, `entity_id`, `old_value`, `new_value` (JSON), `created_at` | Index (entity_type, entity_id, created_at); arsip lama ke `audit_logs_archive` (dibuat script `archive-audit.ts`, struktur sama) |

## Siklus hidup dokumen

1. **Sales**: dibuat langsung `Final` (alur input cepat & import Excel). **SPV**: dibuat `Draft`, dihitung dari agregasi dokumen anak Final, lalu difinalkan lewat tombol Finalisasi (barisnya di-snapshot saat itu).
2. `PATCH` hanya mengubah isi; status tidak berubah. `POST /:id/finalize` menolak dokumen yang sudah Final (409).
3. Import Excel mempertahankan `id` dan pemilik dokumen lama saat menimpa; isi diganti utuh dalam satu transaksi dan snapshot lama ditulis ke `audit_logs.old_value`.
4. Penghapusan dokumen menghapus baris anak (cascade) dan tercatat di audit.

## Aturan salesman terdaftar (input wajib ada di database)

Dokumen sales **hanya dapat dibuat** bila nama salesman cocok dengan jabatan `SALES` aktif di master `positions` — satu-satunya sumber kebenaran "siapa sales yang sah". Aturan ini ditegakkan server di semua jalur input:

| Jalur | Bila salesman tidak ada di database |
|---|---|
| Input manual (`POST /api/documents`) | Ditolak **422** dengan pesan nama yang hilang |
| Ubah nama salesman (`PATCH`) | Ditolak 422 (nama yang tidak berubah tidak dievaluasi ulang — dokumen lawas tetap bisa dikoreksi) |
| Import Excel (per sheet sales) | Sheet itu dilaporkan `failed` dengan alasan yang sama; sheet lain tetap jalan |

Pencocokan nama: persis (termasuk prefix perusahaan, mis. jabatan `PBJ-NAFISAH`), atau nama setelah strip pertama bila unik (jabatan `NAFISAH` untuk salesman `PBJ-NAFISAH`). Nama ambigu (lebih dari satu jabatan cocok) dianggap tidak ditemukan. Dokumen yang lolos menyimpan `salesman_position_id` — inilah yang dipakai agregasi SPV dan cakupan cabang, bukan lagi pencocokan nama bebas.

Dokumen yang sudah tersimpan sebelum aturan ini berlaku tidak diubah dan tetap tampil di Analisa; aturan hanya mengikat input baru.

Tampilan di Analisa Dokumen mengikuti Master Data: nama yang ditampilkan adalah nama orang dari jabatannya (tanpa prefix perusahaan menempel di nama), sedangkan prefix/`sales_code` jabatan tampil terpisah sebagai **kode sales** (`salesDisplay` di `lib/docHierarchy.js`).

Bila sheet sales pada import Excel gagal karena nama belum terdaftar, nama itu dicatat ke `unknown_salesmen` (nama penuh, kode prefix, nama orang, wilayah dari sheet, area+cabang turunan dari pencocokan kota cabang) beserta pengunggah dan jumlah kemunculan. Daftar ini **hanya terlihat superadmin** (panel "Salesman Belum Terdaftar" di Master Data, API `/api/master-data/unknown-salesmen` khusus superadmin) dan barisnya terhapus otomatis begitu jabatan SALES yang cocok dibuat.

## Jenis baris golongan

Jenis dibaca parser dari **warna fill label** di file Excel, lalu disimpan sebagai `is_group` + konvensi label:

| Jenis | Warna file | Penyimpanan | Perilaku hitung |
|---|---|---|---|
| `divisi` | krem | label `DIVISI:<nama>`, is_group=1 | Header seksi; mereset principal aktif |
| `principal` | hijau | label nama principal, is_group=1, `principal_id` bila cocok master | Nilai manual dari file (tidak pernah disum dari brand di bawahnya); menjadi parent brand berikutnya |
| `brand` | putih | label nama brand, `brand_id`+`principal_id` bila cocok; `parent_id` = principal terakhir | Nilai sendiri apa adanya (termasuk negatif untuk koreksi/retur) |
| `total-divisi` | biru | label `TOTALDIVISI:<nama>`, is_group=1 | Total seksi; perhitungannya dihitung ulang/stored dari file |
| `total` | kuning | label sumber (mis. `T O T A L`), is_group=1 | Grand total |

Urutan tampil selalu urutan file (`sort_order` = indeks). Di editor, baris tanpa nilai % positif untuk brand/principal tidak ditampilkan (filter Muat), tetapi import batch menyimpan semua baris file.

## Aturan kriteria

Definisi kriteria aktif dimuat dari `criteria_definitions`; tiap dokumen mendapat satu baris per definisi aktif. Penilaian server (`upsertCriteriaRows` + `safeIncentiveAmount`):

| Kriteria | Target | Tercapai | % efektif | Insentif |
|---|---|---|---|---|
| Umum (EFFECTIVE CALLS, ITEM/FAKTOR, LANGGANAN TRANSAKSI, TOTAL OMZET, dst.) | dari input/file | dari input/file | tercapai÷target×100 | hanya bila %≥100 dan nilai >0; selain itu 0 |
| `GOLONGAN PRODUK` | jumlah brand (otomatis) | brand ≥50% (otomatis) | turunan | sesuai aturan umum |
| `GOL YG GUGUR KURANG DARI 50%` (penalti) | manual | jumlah brand <50% (otomatis) | turunan | boleh negatif (pengurang), apa adanya dari file/input |
| `CALL COMPLIANCE` | — (tanpa target/tercapai) | — | langsung dari kolom % file | sesuai aturan umum terhadap % itu |

Status: `Tercapai` bila target>0 dan % efektif ≥100, selain itu `Gugur` (CALL COMPLIANCE: Gugur bila tanpa target). Alias label: `FAKTUR` di file dipetakan ke `FAKTOR` di master. Bila satu file memuat label kriteria yang sama dua kali, baris yang **ber-KET** (dinilai) yang dipakai.

## Divisi dari prefix nama salesman

Format nama di file: `<KODE>-<NAMA>`:

| Prefix | Perusahaan | Penyimpanan |
|---|---|---|
| `PBJ` | PULAU BARU JAYA | `divisions.code='PBJ'` |
| `LIJ` | LAUT INDAH JAYA | `divisions.code='LIJ'` |
| `PIJ` | PULAU INDAH JAYA | `divisions.code='PIJ'` |

Nama salesman disimpan **utuh berprefix** (kunci unik salesman+periode), sedangkan divisi turunannya mengisi `division_id` dan kolom teks `divisi`. Karena itu orang yang sama di dua perusahaan (mis. `PBJ-DANIKA` dan `LIJ-DANIKA`) adalah dua dokumen sah yang tidak saling konflik. Nama tanpa prefix dikenal (mis. `LIPB51-AYIK`) tidak mendapat divisi.

## Index penting

- `uq_doc_kind_salesman_period`, `uq_doc_kind_salesman_pos_period`, `uq_doc_spv_range` — satu dokumen per orang/jabatan per periode ditegakkan DB.
- `idx_doc_sales_period`, `idx_doc_spv_period` — daftar & agregasi per periode.
- `idx_golongan_rows_document_id`, `idx_document_criteria_rows_document_id` — muat detail dokumen.
- `idx_audit_logs_entity` + `idx_audit_entity_created` (dari script arsip) — riwayat dokumen dan pemindaian arsip.
- Lookup sales+periode memakai unique index (`EXPLAIN type=const`).
