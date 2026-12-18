import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Layout from './Layout';

// Shell baru: Floating Pill di atas, tanpa sidebar kiri.
// Aksi akun (ganti password, keluar) ada di popover "Menu akun" yang tertutup
// secara default, jadi SSR hanya membuktikan trigger dan atribut aksesibilitasnya.

const authState = vi.hoisted(() => ({ user: null }));

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    user: authState.user,
    loading: false,
    login: vi.fn(),
    devLogin: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

const allPages = { dashboard: true, insetif: true, documents_sales: true, documents_spv: true, documents_bm: true, master: true };
const observerPages = { dashboard: true, insetif: true, documents_sales: false, documents_spv: false, documents_bm: false, master: false };

function renderLayout(user, path = '/dashboard') {
  authState.user = user;
  return renderToString(
    <MemoryRouter initialEntries={[path]}>
      <Layout title="Dokumen Insentif" breadcrumb={['Dashboard']}>
        <div>child</div>
      </Layout>
    </MemoryRouter>
  );
}

describe('Shell Pill — navigasi utama', () => {
  beforeEach(() => {
    authState.user = null;
  });

  it('superadmin melihat brand dan semua menu', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages });
    expect(html).toContain('aria-label="Navigasi utama"');
    expect(html).toContain('Insetive Tracking');
    expect(html).toContain('Dashboard');
    expect(html).toContain('Analisa Dokumen');
    expect(html).toContain('Inputan Dokumen');
    expect(html).toContain('Data Master');
  });

  it('observer tanpa halaman dokumen tidak melihat Inputan Dokumen dan Data Master', () => {
    const html = renderLayout({ id: 3, username: 'direksi', role: 'observer', page_access: observerPages });
    expect(html).toContain('Dashboard');
    expect(html).toContain('Analisa Dokumen');
    expect(html).not.toContain('Inputan Dokumen');
    expect(html).not.toContain('Data Master');
  });

  it('menu aktif diberi aria-current="page"', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages }, '/dashboard');
    expect(html).toMatch(/aria-current="page"[^>]*>Dashboard|Dashboard<\/a>/);
    expect((html.match(/aria-current="page"/g) || []).length).toBeGreaterThanOrEqual(1);
  });
});

describe('Shell Pill — akun dan aksesibilitas', () => {
  beforeEach(() => {
    authState.user = null;
  });

  it('trigger akun punya label, aria-haspopup, dan aria-expanded', () => {
    const html = renderLayout({ id: 7, username: 'admin', role: 'superadmin', page_access: allPages });
    expect(html).toContain('aria-label="Menu akun"');
    expect(html).toMatch(/aria-label="Menu akun"[^>]*aria-haspopup="menu"/);
    expect(html).toMatch(/aria-expanded="false"/);
  });

  it('tidak ada lagi sidebar kiri', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages });
    expect(html).not.toContain('<aside');
    expect(html).not.toContain('sidebar-edge-btn');
  });

  it('footer copyright tetap ada', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages });
    expect(html).toContain('© 2026 Insetive Tracking · Insentif Sales Management');
  });
});
