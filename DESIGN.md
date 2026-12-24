# DESIGN.md — Insetive Tracking

Arah desain resmi untuk UI Insetive Tracking. Dokumen ini adalah sumber identitas;
aturan antislop dipakai sebagai filter di atasnya.

## Identitas

- Produk: konsol insentif sales internal Pulau Baru Group (PBJ), dipakai setiap hari
  oleh sales, SPV, BM, officer, dan superadmin.
- Karakter: tenang, rapi, presisi, seperti buku besar yang diketik dengan mesin tik
  modern. Bukan startup yang ingin terlihat keren, tapi alat kerja yang ingin
  dipercaya.
- Dial: **ENERGY 1 / RHYTHM 2 / MOTION 1**.
  - ENERGY 1: tenang, tidak berteriak. Tidak ada glow, gradien dekoratif, atau animasi panggung.
  - RHYTHM 2: konsisten dengan beberapa jeda sengaja: halaman daftar, halaman form, dan halaman analisa boleh berbeda komposisi.
  - MOTION 1: hanya hover, focus, dan transisi kecil (150-200ms). Tanpa parallax.

## Warna

- Inti: hijau PBJ (brand emerald) di atas kanvas hijau-abu sangat muda.
  - `--color-action` / primary: `#1F6B50` (aksi utama, tautan aktif)
  - brand-700: `#276A52`, brand-500: `#3E8A6E`, brand-50: `#F0F5F2`
  - canvas: `#F3F5F4`, surface: `#FFFFFF`
  - ink: `#131A17` (teks utama), `#2E3A36`, `#5E6C67` (sekunder), `#7B8985` (redup)
  - border: `#D5DEDA`
- Aksen status (bukan aksen dekoratif): sukses `#1F6B50`, peringatan `#B45309`,
  bahaya `#B91C1C`, info `#1D4ED8`.
- Alasan: hijau adalah identitas perusahaan yang sudah dipakai di logo dan dokumen
  cetak; status memakai warna berbeda agar tidak tertukar dengan brand.
- Maksimum 3 warna inti + aksen status. Tanpa gradien dekoratif.

## Tipografi

- Sans: **Inter** untuk seluruh UI. Alasan: keterbacaan tinggi di ukuran kecil,
  netral, sudah terpasang.
- Mono: **JetBrains Mono** hanya untuk angka tabular, kode dokumen, periode, dan
  nominal uang. Alasan: angka harus sejajar kolom demi kolom di tabel insentif.
- Skala: 11 (label mikro), 12 (tabel), 12.5 (body padat), 13.5 (body), 15 (judul kartu),
  20-26 (judul halaman). Tracking negatif hanya untuk judul besar.
- Tidak ada huruf monospace besar untuk gaya-gayaan, tidak ada label uppercase dengan
  letter-spacing ekstrem selain header tabel yang memang perlu dibedakan.

## Bentuk dan Ruang

- Radius: 6px untuk kontrol kecil, 8px untuk kartu dan tabel, 12px hanya untuk modal
  besar. Bukan semuanya pill.
- Skala jarak 4px: 4, 8, 12, 16, 20, 24, 32.
- Garis pemisah tipis (1px, `--line`) sebagai motif utama: setiap bagian dipisah
  garis, bukan bayangan bertumpuk.
- Shadow hanya untuk elevasi nyata: modal, dropdown, toast. Kartu konten memakai
  border 1px, bukan bayangan.

## Motif Identitas

- **Garis buku besar**: header tabel tipis dengan latar `brand-50`, angka rata kanan
  dalam mono, dan satu aksen hijau di baris aktif. Motif ini berulang di semua tabel
  dan menjadi ciri produk.

## Komponen

- Tombol: primer solid hijau (radius 6px, tinggi 32-36px), sekunder outline putih,
  ghost untuk aksi baris. Teks aksi tabel selalu berlabel.
- Tabel: header uppercase 10.5px, baris 12px, zebra sangat halus, hover `brand-50`,
  angka mono rata kanan, tanpa bayangan.
- Chip status: titik warna + teks, radius 999 hanya untuk pill status.
- Form: label di atas field, input 36-38px, fokus ring hijau transparan.
- Navigasi: sidebar kiri dengan garis pemisah, item aktif berlatar hijau muda tipis
  dan teks hijau tua, bukan blok warna penuh.

## Aturan Tetap

- Fungsionalitas tidak boleh berubah oleh redesign.
- Semua state wajib ada: kosong, loading, error, sukses.
- Kontras teks minimal WCAG AA.
- Hanya tema terang (belum ada permintaan tema gelap; jangan mengarang toggle).
- Tanpa ikon generik AI (sparkle, bintang, robot). Ikon harus menjelaskan isinya.
- Bahasa UI: Indonesia.
