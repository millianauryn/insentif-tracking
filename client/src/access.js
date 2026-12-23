// Aturan akses halaman di client; server tetap penjaga sebenarnya.
export const PAGE_ORDER = [
  { key: 'dashboard', path: '/dashboard' },
  // Dua halaman Analisa Dokumen: grafik dan daftar dokumen.
  { key: 'insetif', path: '/analisa/grafik-omzet' },
  { key: 'insetif', path: '/analisa/dokumen-tersimpan' },
  { key: 'documents_sales', path: '/documents/sales' },
  { key: 'documents_spv', path: '/documents/spv' },
  { key: 'documents_bm', path: '/documents/bm' },
  { key: 'master', path: '/master' },
];

export function canOpenPage(user, pageKey) {
  if (!user) return false;
  if (user.role === 'superadmin') return true;
  return !!user.page_access?.[pageKey];
}

export function firstOpenPage(user) {
  return PAGE_ORDER.find((p) => canOpenPage(user, p.key)) || null;
}

// Halaman dokumen pertama yang diizinkan, dipakai redirect /documents.
export function firstDocumentPage(user) {
  return PAGE_ORDER.find((p) => p.path.startsWith('/documents/') && canOpenPage(user, p.key)) || null;
}

export function canManageAdmin(user) {
  return user?.role === 'superadmin';
}

// Membuat dokumen: hanya role pembuat (officer/superadmin) yang punya akses
// minimal satu halaman Inputan Dokumen. Dipakai tombol Dokumen Baru/Tambah Dokumen.
export function canCreateDocument(user) {
  return ['officer', 'superadmin'].includes(user?.role)
    && ['documents_sales', 'documents_spv', 'documents_bm'].some((k) => canOpenPage(user, k));
}
