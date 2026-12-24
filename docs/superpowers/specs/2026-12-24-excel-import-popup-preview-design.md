# Desain: Popup pilih sheet + preview grid asli (import Excel)

Tanggal: 2026-12-24
Status: menunggu persetujuan

## Tujuan

Upload file Excel insentif harus otomatis mengenali jumlah sheet:
- **1 sheet** → langsung isi form (seperti tombol "Muat"), tanpa langkah pemilihan.
- **>1 sheet** → buka **popup** pemilih sheet dengan **preview grid asli file** (sel + warna), bisa ditampil/sembunyikan.

## Batasan

- Tidak mengubah aturan parsing, klasifikasi sheet, duplikat/konflik (Lewati/Timpa), atau rumus insentif.
- Tidak ada simpan otomatis untuk file satu sheet: form diisi, officer tinjau, lalu Simpan seperti biasa.
- Grid preview hanya membaca; tidak ada perubahan data.

## Pendekatan (dipilih)

**A. Grid asli dari server (dipilih)** — endpoint baru `POST /api/documents/preview-excel`
menerima file + nama sheet, mengembalikan sel per baris (nilai teks hasil sel, warna fill
hex bila ada, maksimum 400 baris). Client mengambil saat preview dibuka, cache per sheet.
Officer melihat file persis seperti aslinya, termasuk baris yang difilter.

Alternatif yang ditolak:
- **B. Tabel hasil parse** — tanpa ubah server, tapi hanya baris lolos filter; bukan file
  literal, kurang meyakinkan sebagai bukti.
- **C. Parse seluruh workbook jadi grid saat upload** — payload semua sheet sekaligus
  (file 42-sheet bisa >1MB JSON), lambat; preview lazily lebih ringan.

## Perilaku

### Deteksi
- `sheets.length === 1` dan type sales → `applyParsedExcel` langsung + toast "1 sheet dimuat ke form".
- `sheets.length === 1` bukan sales → toast error "File tidak berisi sheet sales".
- `sheets.length > 1` → buka popup (gantikan panel inline sekarang).

### Popup (ganti panel inline)
- Header: judul "Pilih Sheet", tombol toggle **Preview** (default: tampil), tombol tutup (X / Esc / klik backdrop).
- Kiri: tabel sheet (checkbox, nama, sales/SPV/rekap/hidden, sales, periode, total) —
  default centang sales, sama seperti sekarang; tombol **Muat** per baris (isi form).
- Kanan: pane preview — saat baris sheet diklik, fetch `preview-excel` untuk sheet itu,
  tampilkan grid (kepala baris bernomor, kolom A.., warna fill per sel, teks sel apa adanya).
  Cache per nama sheet; toggle menyembunyikan pane tanpa menghapus cache.
- Footer: ringkasan "N sheet sales terdeteksi", tombol **Import N terpilih**, laporan per
  sheet + pilihan **Timpa** (dipindah dari panel inline, perilaku sama).
- Tutup tanpa import → bersihkan state (sama seperti batal sekarang).

### Endpoint `POST /api/documents/preview-excel`
- Body multipart: `file`, `sheet` (nama sheet).
- Respons: `{ sheet, rows: [[{ v: string, c: string|null }...]] }` — `v` = teks sel
  (formula diambil `result`), `c` = warna fill fgColor hex atau null.
- Validasi: file valid, sheet ada; `requirePage('documents_sales')`; batas 400 baris × 40 kolom.

## File yang disentuh

- `server-bun/src/routes/documents.ts` — endpoint preview.
- `client/src/api.js` — `previewIncentiveSheet(file, sheetName)`.
- `client/src/pages/Documents.jsx` — deteksi satu/banyak sheet, popup (komponen baru
  `SheetPickerModal`), pindahkan laporan/Timpa ke popup, hapus panel inline.
- Test: unit kecil untuk handler preview (format respons) + smoke test komponen popup.

## Verifikasi

- File 1 sheet → form terisi, tanpa popup.
- File 42 sheet → popup, centang default benar, preview NAFISAH menampilkan grid isi
  asli (bandingkan dengan Excel), toggle on/off, import + konflik + Timpa tetap berfungsi.
- `bun test`, `npx vitest run`, `bun run typecheck`, build client — hijau.
