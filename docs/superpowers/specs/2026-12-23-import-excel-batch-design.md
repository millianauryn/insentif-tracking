# Import Excel Multi-Sheet dengan Perbandingan Duplikat

Tanggal: 2026-12-23
Status: menunggu persetujuan

## Tujuan

Satu file Excel berisi banyak sheet sales bisa diupload di Inputan Dokumen Sales.
Sheet dipilah otomatis, dan bila dokumen sales+periode sudah ada, data
dibandingkan dulu sebelum user memilih **Lewati** atau **Timpa**.

## Yang sudah ada

- `POST /api/documents/parse-excel` membaca semua sheet: klasifikasi sales / spv /
  rekap / hidden, header (salesman, wilayah, produk, periode), insentif total,
  baris golongan (jenis dari warna), baris kriteria (persen dari kolom %).
- Panel preview di halaman Sales: checkbox per sheet, tombol **Muat** mengisi form.
- `POST /api/documents/import-excel` membuat dokumen per sheet terpilih
  (transaksi per sheet, laporan per sheet). **Belum terverifikasi end-to-end**:
  dokumen tidak tercipta pada uji terakhir, masih didiagnosis.

## Rancangan alur (usulan)

1. **Upload** file -> server parse -> daftar sheet.
2. **Cek konflik** untuk tiap sheet sales: dokumen dengan `salesman` + `period`
   yang sama sudah ada?
   - Tidak ada: siap import.
   - Ada: tandai **Konflik** dan ambil ringkasan dokumen lama
     (id, insentif_total, status, updated_at, jumlah baris golongan/kriteria).
3. **Preview perbandingan** di panel, per konflik, menampilkan berdampingan:
   - Excel: insentif total, total target, total tercapai.
   - Lama: insentif total, status, terakhir diubah.
   - Pilihan radio per sheet: **Lewati** (default) atau **Timpa**.
4. **Import**:
   - Sheet tanpa konflik atau yang dipilih Timpa: buat/update dokumen.
   - Update: ganti golongan dan nilai kriteria dokumen yang sama (id tetap),
     tulis audit log berisi snapshot lama, lakukan dalam satu transaksi.
   - Sheet yang dilewati dilaporkan "dilewati".
5. **Laporan** hasil per sheet ditampilkan di panel (bukan hanya toast):
   dibuat / ditimpa / dilewati / gagal + alasannya.

## Endpoint

- `POST /api/documents/import-excel` diperluas: `overwrite` (daftar nama sheet
  yang boleh ditimpa; default tidak ada = lewati).
- Respons: `{ report: [{ sheet, action: 'created'|'overwritten'|'skipped'|'failed', id?, error? }] }`.
- `GET` perbandingan tidak perlu endpoint baru: ringkasan dokumen lama bisa
  diambil dari `GET /api/documents` yang sudah ada lalu dicocokkan
  salesman+period di client, atau server menyertakannya di respons parse.

## Keputusan

- Default konflik = **Lewati**; Timpa harus dipilih eksplisit.
- Timpa tidak mengubah `owner_id` maupun id dokumen; hanya isi dan updated_at.
- Audit log wajib saat menimpa (aturan yang sama dengan update dokumen biasa).

## Bukan sasaran

- Mode "simpan sebagai revisi" (butuh skema revisi baru).
- Mengubah aturan perhitungan insentif.

## Risiko

- Menimpa dokumen Final menghilangkan angka lama; mitigasi: pilihan eksplisit +
  audit log + snapshot di audit.
- File dengan sheet duplikat internal (sales yang sama dua kali) -> sheet kedua
  masuk konflik dengan yang pertama; user memutuskan.
