# Dokumentasi Client (`client/src`)

React + Vite. State dokumen tersimpan di App (hook), halaman membaca lewat props. Semua HTTP melewati `api.js` (CSRF double-submit, timeout 20 detik, redirect 401 ke login seragam).

## Titik masuk & routing

### `main.jsx` — bootstrap
Pasang `AuthProvider`, `ToastProvider`, `ConfirmProvider`, router, dan CSS global.

### `App.jsx` — orkestrasi aplikasi
Memegang state dokumen (`useDocumentState`), master data, CRUD dokumen (simpan/ubah/finalisasi/hapus), dan memuat daftar dokumen sekali saat login. Rute:

| Rute | Halaman | Catatan |
|---|---|---|
| `/login` | `Login` | Tanpa sesi |
| `/` | redirect → `/dashboard` | |
| `/dashboard` | `Dashboard` | Matriks capaian per sales per bulan |
| `/documents/sales` | `Documents` (sales) | Editor dokumen + upload Excel |
| `/documents/spv` | `SpvDocument` | Editor SPV dari agregasi anak |
| `/documents/bm` | halaman kosong BM | Placeholder rekap BM (belum tersedia) |
| `/documents` | redirect | Ke halaman dokumen pertama yang boleh diakses |
| `/analisa/dokumen-tersimpan` | `Insetif` | Daftar + detail dokumen tersimpan |
| `/analisa/grafik-omzet` | `OmzetChart` | Grafik omzet per sales dan total |
| `/insetif`, `/grafik` | redirect query-aware | URL lama tetap hidup |
| `/master` | `Master` | Data master (khusus admin) |
| `/logs` | `Logs` | Log aktivitas (khusus admin) |
| `/no-access` | `NoAccess` | Role tanpa halaman terbuka |

Fungsi kunci di App:

| Fungsi | Kegunaan |
|---|---|
| `applyParsedExcel(parsed)` | Isi form dari hasil parse Excel: salesman/wilayah/produk/periode, filter golongan (hanya baris ber-% positif; divisi harus ada di master), kriteria, lalu loncat ke editor |
| `importExcelBatch(file, sheets, overwrite)` | Import batch: pilih format (fallback format aktif pertama), panggil API, refresh daftar, toast ringkasan dari `action` laporan |
| `saveDraft` / `updateDraft` | Simpan dokumen baru / perubahan (payload dibangun hook) |
| `removeDocument(id)` | Hapus dokumen + perbarui state |
| `renderDocuments(type)` | Render editor sesuai jenis (sales memakai `Documents`, selain itu placeholder/SPV) |

### `access.js` — gerbang halaman sisi klien
| Fungsi | Kegunaan |
|---|---|
| `PAGE_ORDER` | Urutan halaman untuk navigasi & fallback |
| `canOpenPage(user, key)` | Bolehkah role membuka halaman |
| `firstOpenPage` / `firstDocumentPage` | Halaman terbuka pertama / halaman dokumen pertama (target redirect) |
| `canManageAdmin(user)` | Superadmin saja (Master & Log) |
| `canCreateDocument(user)` | Boleh membuat dokumen (bukan observer) |

### `astryx-themes.js`
`themes` + `defaultThemeSlug` — pilihan tema UI yang dipakai shell.

## Konteks & hook

### `context/AuthContext.jsx`
| Ekspor | Kegunaan |
|---|---|
| `AuthProvider` | Kelola sesi: `GET /auth/me` saat masuk, login/logout, refresh; mendukung dev-login |
| `useAuth()` | Akses `{ user, loading, login, logout, ... }` |
| `sameUserSnapshot(a, b)` | Bandingkan snapshot user untuk menghindari render ulang tak perlu |

### `hooks/useDocumentState.js`
`useDocumentState()` — seluruh state editor dokumen: salesman, periode, baris golongan, baris kriteria, format, status, kwitansi, daftar dokumen. Tugas pentingnya:

| Ekspor | Kegunaan |
|---|---|
| `defaultCriteriaRows()` | Baris kriteria kosong dari definisi aktif |
| `useDocumentState` (returned) | `buildGolonganRows`/`buildCriteriaRows` (payload API), `makeRow`, hitung total insentif, sinkronisasi kriteria turunan (TOTAL OMZET & GOLONGAN PRODUK otomatis dari tabel golongan) |

### `hooks/useMasterDataState.js`
| Fungsi | Kegunaan |
|---|---|
| `loadMasterSources(...)` | Muat paralel users/kriteria/master/positions sekali jalan |
| `useMasterDataState(user, ...)` | State `adminData` + `positions` + `reloadMasterData` |

## Lapisan API (`api.js`)

Infrastruktur internal: `buildUrl`, `getCookie`, `raw()` (fetch + CSRF + timeout + error seragam), `toB64Json`. Ekspor publik:

| Kelompok | Fungsi |
|---|---|
| Dasar | `api` (get/post relatif untuk AuthContext), `apiRequest(path, opts)`, `errMsg(error)` (pesan ramah pengguna, khusus 429/401/jaringan) |
| Unduhan | `downloadExcel(ids)` — sinkron untuk ≤20 dokumen; untuk >20 memakai antrean server (polling status job lalu unduh), `downloadMasterTemplate()` |
| Auth | `changePassword(current, new)`, `adminChangePassword(userId, new)` |
| Dokumen | `createDocument`, `updateDocument`, `finalizeDocument`, `deleteDocument`, `getDocument`, `getDocumentHistory`, `listDocuments({limit})` (default 500), `getCriteriaSummary(ids)` (satu request ringkasan kriteria banyak dokumen, chunk 200), `listDocumentFormats`, `previewSpvRows` |
| Excel insentif | `parseIncentiveExcel(file)` (metadata ringan semua sheet), `parseSheetExcel(file, sheet)` (parse penuh satu sheet), `previewIncentiveSheet(file, sheet)` (grid asli untuk preview), `importIncentiveExcel(file, sheets, formatId, overwrite)` (nama sheet sebagai base64 JSON agar aman lewat multipart) |
| Log & akses | `getLogs(params)`, `getPageAccess()`, `setPageAccess(role, pageKey, allowed)` |
| User | `listUsers`, `createUser`, `updateUser`, `deleteUser` |
| Jabatan | `listPositions`, `createPosition`, `updatePosition`, `deletePosition` |
| Kriteria | `listCriteria`, `updateCriteria` |
| Master | `listMasterData`; per entitas `create/update/delete` untuk Division, Principal, Brand, Region, Branch; `importMasterWorkbook(file)` |

## Halaman

### `pages/Login.jsx` — `/login`
Form masuk (username/password) dengan pesan error; sukses → redirect halaman pertama yang boleh dibuka. Mendukung dev-login bila tersedia.

### `pages/Dashboard.jsx` — `/dashboard`
Ringkasan operasional:
- Matriks capaian sales × bulan (ikon ✓/✗ per bulan, klik → drill ke Analisa Dokumen dengan query periode/cabang/sales). Baris per orang **default tertutup**: tabel kriteria orang hanya dirender dan rincian kriterianya hanya diambil (ringkasan) saat baris dibuka. Orang yang dibuka dipertahankan antar-halaman (`sessionStorage`); tombol melayang kanan bawah **Tutup Semua** meresetnya.
- Total omzet & insentif, perbandingan periode, chart ringkas.
- Tag divisi berwarna (`div-tag`) membedakan jabatan (pill) dan divisi (stempel kotak).

### `pages/Documents.jsx` — `/documents/sales` (editor sales)
Halaman terpadat: form dokumen (area/cabang/wilayah, salesman, produk, periode), tabel golongan yang bisa drag-reorder, tabel kriteria turunan, kwitansi, riwayat, dan upload Excel.

| Ekspor | Kegunaan |
|---|---|
| `buildBrandOptions(...)` | Opsi dropdown brand: hanya brand yang belum dipakai di baris lain, mengikuti divisi aktif & principal terpilih |
| `GolonganTable` | Tabel golongan: baris divisi/principal/brand/total(-divisi), jenis dari `JENIS_OPTIONS`, drag handle + hapus per baris, ringkasan per seksi |
| `KriteriaTable` | Tabel kriteria: input target/tercapai (terkunci untuk baris turunan), % dan status otomatis, CALL COMPLIANCE tanpa target |
| `Documents` (default) | Komponen halaman penuh: muat dari daftar, simpan/final, upload Excel (`handleExcelFile`), import batch + Timpa, popup pemilih, dan riwayat |

Di dalamnya juga: `MoneyInput` (input uang berformat ribuan saat pasif, mentah saat diketik, commit saat blur) dan `StatusMark` (label teks Tercapai/Gugur, bukan hanya ikon).

Upload Excel di halaman ini:
- File 1 sheet sales → langsung `parseSheetExcel` lalu isi form (tanpa popup, tanpa simpan otomatis).
- File banyak sheet (atau satu sheet SPV) → popup `SheetPickerModal`; sheet sales bisa **Muat** (isi form) atau dicentang untuk **Import N terpilih**. Sheet SPV ikut tercentang dan diimport dari halaman yang sama sebagai dokumen SPV (tanpa membuka halaman SPV), hanya tanpa tombol Muat.
- Laporan import per sheet (`created/overwritten/skipped/failed`) tampil di kolom Hasil import; konflik bisa ditimpa per sheet atau **Timpa Semua**.

### `pages/SheetPickerModal.jsx` — popup pemilih sheet
Tiga kolom sejajar (default 50/25/25) dengan dua gagang geser (pointer + keyboard panah, klik dua kali atur ulang):
1. **Daftar sheet** — checkbox, nama, salesman, periode, total, status, tombol Muat; klik baris memilih sheet untuk preview.
2. **Preview** — grid asli A–F dengan warna fill, uang ribuan bulat dan persen bulat; baris tanpa angka tersembunyi, 2 baris kosong bernomor sebelum KRITERIA.
3. **Hasil import** — ringkasan dibuat/ditimpa/dilewati/gagal, perbandingan Baru vs Lama, catatan duplikat, checkbox Timpa per sheet, tombol **Timpa Semua**.

Banner muncul bila salesman+periode sama terdeteksi lebih dari sekali di antara sheet terpilih. Dialog menjebak fokus keyboard (Tab berputar di dalam, fokus awal ke elemen pertama, kembali ke pemicu saat tutup).

### `pages/SpvDocument.jsx` — `/documents/spv`
Editor dokumen SPV: pilih jabatan SPV + rentang periode → preview agregasi dari dokumen anak Final (`previewSpvRows`), ubah kriteria, simpan Draft, finalisasi (snapshot baris), hapus. `toGolonganRows()` memetakan baris agregasi server ke baris tabel.

### `pages/DocPreview.jsx` — pratinjau dokumen & riwayat
`FullDocPreview` (header cetak, tabel golongan & kriteria tidak berubah) dan `HistoryBlock` (daftar riwayat), dipisah dari `Insetif.jsx` beserta helper label golongannya; `principalList` juga dari sini.

### `pages/InsetifParts.jsx` — bagian Analisa Dokumen
`RolePill` (pill jenis), `TopFilterBar` (filter atas + popover), `SidebarHeader`, dan `DocumentCard` (kartu dokumen di sidebar).

### `pages/Insetif.jsx` — `/analisa/dokumen-tersimpan`
Daftar dokumen tersimpan dengan filter persisten (sessionStorage, tombol Reset):
- Filter: pencarian, area, cabang, divisi, principal, SPV, sales, rentang periode.
- Drill-down dari Dashboard/Grafik lewat query: `name`, `id`/`openDoc`, `periode`, `cabang`, `salesId`, `salesName`, `divisi`, `jabatan`, `origin`.
- Desktop: daftar kiri + detail kanan (pratinjau cetak, muat ke editor, hapus, ekspor terpilih termasuk mode centang multi).
- Mobile: susunan kartu tersendiri dengan judul yang sama.
- Daftar hanya tampil bila rentang periode lengkap dipilih (atasan/bawahan opsional).

### `pages/OmzetChart.jsx` — `/analisa/grafik-omzet`
Grafik omzet:
| Ekspor | Kegunaan |
|---|---|
| `LineChart` | Grafik garis kustom (tooltip gelap, highlight bulan hover, garis rata-rata tahun lalu selalu tampil) |
| `Legend` | Keterangan seri grafik |
| `AnalisaDokumen` (default) | Halaman: filter sales/tahun (persisten sessionStorage), tren omzet vs tahun lalu, capaian per bulan; klik titik → drill ke Analisa Dokumen |

### `pages/Master.jsx` — `/master` (admin)
Pengelola data master dalam satu halaman: tab/section region, cabang, divisi, principal, brand, jabatan (pohon organisasi dengan `PositionRow`), user, dan kriteria. Import workbook master + unduh template tersedia di sini. `PositionRow` me-render satu baris jabatan beserta anak-anaknya secara rekursif.

### `pages/MasterUsersSection.jsx`
Section tab Akun (`UsersSection`): pencarian, form tambah/edit akun (role, cabang, ikon avatar), dan daftar akun.

### `pages/MasterSections.jsx`
Section kecil `AccessSection` (matriks akses halaman) dan `CriteriaSection` dari `Master.jsx`. `CriteriaSection`: dropdown Jenis Jabatan (BM/SPV/SALES) + checkbox kriteria tipe itu, status membaca kriteria yang benar-benar terpasang di jabatan (bukan preset statis), tombol `Terapkan ke N jabatan` (konfirmasi, menimpa semua jabatan sejenis) dan `Kembalikan ke preset`. Di bawahnya daftar kriteria bisa rename (blur), ditambah lewat form inline `Tambah Kriteria`, dan dihapus ke `Sampah` (`<details>` dengan tombol Kembalikan). Label reserved tidak bisa dihapus/dibuat ulang (guard di server + tombol dimatikan di klien).

### `pages/PositionRow.jsx`
`PositionRow` (baris jabatan: indikator aktif, toggle, edit, hapus) dan `InlinePrincipalForm` (form principal inline per divisi), dipisah dari `Master.jsx` (`PositionRow` tetap di-re-export dari `Master` untuk kompatibilitas).

### `pages/PageAccessMatrix.jsx`
Matriks role × halaman: checkbox per sel, simpan via `setPageAccess`; dipakai di Master. `PageAccessMatrix` adalah komponen tabelnya.

### `pages/Logs.jsx` — `/logs` (admin)
Tabel log dengan tab **Audit / Input / Login**, pencarian, dan pager. `LogTable` me-render baris generik (waktu, aktor, aksi, entitas, nilai baru ringkas).

### `pages/NoAccess.jsx`
Layar "tidak ada halaman yang bisa diakses" dengan tombol keluar — tujuan redirect role tanpa akses.

## Komponen bersama (`components/`)

| Komponen | Ekspor | Kegunaan |
|---|---|---|
| `Layout.jsx` | `Layout` (default) | Kerangka aplikasi: topbar ramping, drawer navigasi slide-over, menu akun dari avatar, breadcrumb, area konten scroll, footer, FAB kembali ke Dashboard (kiri bawah) |
| `ErrorBoundary.jsx` | `ErrorBoundary` (default) | Penjaga render: error komponen anak menampilkan fallback pemulihan (Muat Ulang / Ke Dashboard) alih-alih halaman kosong; di App dibungkus per pathname sehingga pindah halaman mengaturnya ulang |
| `ComboSelect.jsx` | `ComboSelect` | Combobox ketik-atau-pilih (panel + searchbar, mode select via `displayValue`, mode `compact`, `ariaLabel`, listbox ARIA) |
| `Modal.jsx` | `Modal` | Dialog generik (overlay, judul, penutup) |
| `Confirm.jsx` | `ConfirmProvider`, `useConfirm` | Konfirmasi imperatif `confirm({...})` berbasis promise |
| `Toast.jsx` | `ToastProvider`, `useToast` | Notifikasi sukses/error (`toast('success' \| 'error', pesan)`) |
| `Icon.jsx` | `Icon` (default) | Ikon SVG inline sebagai children path |
| `Avatar.jsx` | `Avatar` (default) | Avatar inisial dengan warna per user |
| `MonthPicker.jsx` | `MonthPicker` | Pemilih bulan-tahun (daftar bulan + tahun ketik) |
| `PickerChips.jsx` | `PickerChips` | Chips multi-pilih dengan hitung terpilih |
| `ListPager.jsx` | `ListPager` | Pager daftar (sebelumnya/sesudahnya + pilihan limit) |

### Primitif UI (`components/ui/`)
`Button` (`button.jsx`), `Input` (`input.jsx`), `Checkbox` (`checkbox.jsx`), `Badge` (`badge.jsx`), `Card` (+ bagian-bagiannya, `card.jsx`), `Breadcrumb` (`breadcrumb.jsx`), `Dialog` (`dialog.jsx`), `MultipleSelect` (`multiple-select.jsx`), `Select` (`select.jsx`), `Tabs` (`tabs.jsx`) — komponen bergaya shadcn/ui di atas Radix/Base UI yang diselaraskan ke token aplikasi. Dipakai konsisten lintas halaman; halaman baru sebaiknya memakai ini, bukan elemen mentah.

## Pustaka logika murni (`lib/`)

### `lib/period.js` — periode
`currentPeriodLabel` (label bulan berjalan), `monthNames`, `PERIOD_OPTIONS` (bulan lalu/sekarang/depan), `isValidApiPeriod`/`isValidPeriodLabel` (validator format), `toApiPeriod`/`fromApiPeriod` (konversi label ⇄ `YYYY-MM`), `periodRangeLabel`, `apiMonthsInRange` (daftar bulan dalam rentang).

### `lib/money.js` — uang
`parseMoney` (tegas, format kanonik), `parseMoneyInput` (toleran: pemisah ribuan titik/koma, desimal), `formatMoney` (tampilan ribuan Indonesia rupiah penuh tanpa desimal).

### `lib/format.js`
`fmtNum` (angka berformat id-ID, desimal dipertahankan untuk hitungan), `fmtMoney0` (rupiah penuh gaya Excel `#,##0`: ribuan titik tanpa desimal — dipakai semua tampilan Rp), `fmtPct` (persen 2 desimal).

### `lib/terbilang.js`
`terbilang(n)` — ejaan bilangan Rupiah untuk kwitansi.

### `lib/golongan.js` — hitung tabel golongan
| Fungsi | Kegunaan |
|---|---|
| `principalValueFor(rows, index)` | Nilai principal dari ketiga sumber: input manual principal menang atas total brand di bawahnya |
| `computeTotalAutoFor` / `computeTotalFor` | Total target/tercapai sebuah kelompok baris (segmen antar-total) |
| `computeGrandTotal(rows)` | Total menyeluruh semua baris |
| `omzetTotals(rows)` | Total target & tercapai omzet untuk kriteria TOTAL OMZET |
| `omzetAchievement(rows)` | Nilai tercapai omzet saja |
| `golonganStats(rows)` | Statistik brand: jumlah brand, tercapai (≥50%), di bawah 50% — untuk GOLONGAN PRODUK & penalti |
| `buildGolonganRowsPayload(rows)` | Serialisasi baris editor → payload API (prefix `DIVISI:`/`TOTALDIVISI:` pada label seksi) |

### `lib/criteriaPresets.js`
`presetCriteriaIds(type, criteria)` — ID kriteria dari preset per tipe jabatan (BM ringkas, SPV tanpa CALL COMPLIANCE, SALES lengkap). Dipakai form Jabatan User: memilih tipe langsung mengisi checkbox kriteria, dan tombol "Sesuai Jabatan" mengembalikannya ke preset.

### `lib/criteria.js`
`isGugurCriteria(row)` — baris kriteria berstatus gugur (untuk penandaan visual).

### `lib/omzetSeries.js` — deret grafik
`MONTHS_SHORT`, `CONTINUOUS_LABELS`, `omzetValues`, `omzetOf`, `monthlyTotals`, `monthlyCapaian`, `yearSeries` (seri tahun vs tahun lalu + rata-rata), `averageOf`, `continuousSeries`, `hasAny`, `niceTicks` (skala sumbu Y halus), `shortMoney`, `shortPercent` (label sumbu ringkas).

### `lib/orgTree.js` — pohon organisasi
`branchRegionIds(branch)` (region-region sebuah cabang), `cityOf(branch)`, `filterBranches(...)`, `buildOrgTree(positions, branches)` (pohon BM→SPV→Sales), `pruneTree(tree, predicate)`, `countPositions(tree)`.

### `lib/positionFilters.js`
`parentOptionsFor`, `isPositionActive`, `nextPositionActive`, `isBMFromName`, `getSPVName`, `activeSalesOptions(positions, scope)` (sales aktif dalam cakupan), `activePositionsByType`.

### `lib/docHierarchy.js` — dokumen mengikuti hierarki
`positionBranchId(pos, positions)` (cabang jabatan, menelusuri parent), `docPosition(doc, ...)` (jabatan dokumen dari id/nama), `docMatchesScope(doc, filters, ctx)` (saring area/cabang, fallback kota wilayah), `docMatchesPeriodeRange(doc, start, end)` (rentang bersentuhan), `sortDocsByHierarchy(docs, ...)` (urut BM→SPV→Sales sesuai pohon).

### `lib/docFilters.js`
`docPeriodLabel(doc)`, `docMatchesPeriode`, `docMatchesYear`, `docMatchesSpv` — predikat filter dokumen yang dipakai Analisa.

### `lib/divisiColor.js`
`divisiColor(name)` — warna tag stabil per nama divisi (hash), `DIVISI_COLORS` — daftar warna bergantian untuk divisi baru (selalu berbeda dari yang terpakai).

### `lib/reorder.js`
`reorder(list, from, to)` — pindah elemen dipakai drag-and-drop tabel golongan.

## Test client

| Berkas | Cakupan |
|---|---|
| `pages/documents.smoke.test.jsx`, `documents.period.test.jsx` | Render editor sales, principal manual, total otomatis, MonthPicker → ringkasan |
| `pages/dashboard.smoke.test.jsx`, `spv-document.smoke.test.jsx` | Render dashboard & editor SPV |
| `pages/master.positions.test.jsx` | Pohon jabatan di Master |
| `pages/page-access-matrix.test.jsx`, `page-logs.test.jsx`, `page-omzet-chart.test.jsx` | Matriks akses, log, grafik |
| `components/layout.password.test.jsx`, `ui/checkbox.smoke.test.jsx` | Layout & ganti password, checkbox |
| `context/auth-context.test.js` | Snapshot pengguna sesi |
| `access.test.js`, `api.test.js`, `admin.test.js` | Gerbang halaman, lapisan API, util admin |
| `lib/criteria.test.js`, `lib/divisiColor.test.js`, `lib/docFilters.test.js`, `lib/docHierarchy.test.js`, `lib/golongan.test.js`, `lib/moneyInput.test.js`, `lib/omzetSeries.test.js`, `lib/orgTree.test.js`, `lib/period.test.js`, `lib/positionFilters.test.js`, `lib/reorder.test.js`, `lib/terbilang.test.js` | Unit test tiap pustaka murni di `lib/` |
| `hooks/useMasterDataState.test.js` | Pemuatan sumber master |
