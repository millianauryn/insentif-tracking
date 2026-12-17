// Satu sumber daftar halaman dan default akses per role.
// Client memakai key dan label yang sama lewat /api/page-access dan /auth/me.
export const ROLES = ['superadmin', 'officer', 'observer'] as const;

export const PAGES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'insetif', label: 'Analisa Dokumen' },
  { key: 'documents_sales', label: 'Inputan Dokumen: Sales' },
  { key: 'documents_spv', label: 'Inputan Dokumen: SPV' },
  { key: 'documents_bm', label: 'Inputan Dokumen: BM' },
  { key: 'master', label: 'Data Master' },
] as const;

export type PageKey = (typeof PAGES)[number]['key'];

// Default mereproduksi perilaku sebelum matriks: officer mengerjakan dokumen,
// observer (direksi) hanya melihat Dashboard dan Analisa Dokumen.
export const DEFAULT_PAGE_ACCESS: Record<(typeof ROLES)[number], PageKey[]> = {
  superadmin: PAGES.map((p) => p.key),
  officer: ['dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm'],
  observer: ['dashboard', 'insetif'],
};

// Jenis dokumen -> halaman yang menjaganya.
export function docKindPage(kind: string): PageKey {
  if (kind === 'spv') return 'documents_spv';
  if (kind === 'bm') return 'documents_bm';
  return 'documents_sales';
}
