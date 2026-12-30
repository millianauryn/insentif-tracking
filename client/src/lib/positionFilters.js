// Kandidat atasan (parent) untuk form Jabatan User.
// Tanpa batasan cabang: SPV bisa memilih BM mana pun, SALES bisa memilih SPV mana pun.
//
// posisi: [{ id, position_type, active, branch_ids }]
// branchIds: opsional. Kalau diberikan (array) → hanya atasan yang link ke cabang itu.
// Kalau tidak diberikan (undefined) → semua atasan aktif yang cocok tipe.
export function parentOptionsFor(positions, type, branchIds) {
  const want = type === 'SPV' ? 'BM' : type === 'SALES' ? 'SPV' : null;
  if (!want) return [];
  const candidates = (positions || []).filter((p) => p.position_type === want && p.active !== 0);
  if (branchIds === undefined) return candidates;
  const picked = (branchIds || []).map(Number);
  if (!picked.length) return [];
  return candidates.filter((p) => (p.branch_ids || []).some((id) => picked.includes(Number(id))));
}

// Status aktif/nonaktif jabatan. `active` di DB: 1 = aktif, 0 = nonaktif.
// Jabatan nonaktif tetap tersimpan (riwayat dokumen utuh) tapi disembunyikan
// dari officer & observer; hanya superadmin yang melihat dan bisa toggle.
export function isPositionActive(p) {
  return p.active !== 0;
}

// Nilai `active` berikutnya saat jabatan di-toggle (aktif → nonaktif, sebaliknya).
export function nextPositionActive(p) {
  return p.active === 0 ? 1 : 0;
}

// Deteksi jabatan BM dari nama: position_type === 'BM' atau nama mengandung "(BM)".
export function isBMFromName(p) {
  return p.position_type === 'BM' || /\(BM\)\s*$/i.test(p.name || '');
}

// Nama atasan dari posisi induk, untuk ditampilkan di kolom SPV Jabatan User.
// Atasan bebas jenis (BM maupun SPV) — yang penting masih ada.
// Mengembalikan string kosong kalau jabatan ini tidak punya atasan.
export function getSPVName(p, positions) {
  if (!p.parent_position_id) return '';
  const parent = (positions || []).find((x) => x.id === p.parent_position_id);
  if (!parent) return '';
  return parent.name || '';
}

// Pilihan sales untuk form dokumen: jabatan nonaktif tidak boleh dipilih.
// Kalau tidak ada SALES aktif, fallback ke semua jabatan aktif yang tersedia.
export function activeSalesOptions(positions) {
  const activeOptions = (positions || []).filter((p) => p.active !== 0);
  const salesOnly = activeOptions.filter((p) => p.position_type === 'SALES');
  return salesOnly.length ? salesOnly : activeOptions;
}

// Jabatan aktif dengan tipe tertentu (dipakai untuk pilihan SPV/sales).
export function activePositionsByType(positions, type) {
  return (positions || []).filter((p) => p.position_type === type && p.active !== 0);
}

// Setelah cabang diganti, atasan yang tidak termasuk cabang baru dibuang oleh
// pemanggil (lihat changePosBranches di Master.jsx); atasan boleh melayani
// banyak cabang, jadi kandidat disaring dengan kecocokan salah satu cabang.
