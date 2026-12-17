// Aturan akses halaman di client; server tetap penjaga sebenarnya.
export const PAGE_ORDER = [
  { key: 'dashboard', path: '/dashboard' },
  { key: 'insetif', path: '/insetif' },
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
