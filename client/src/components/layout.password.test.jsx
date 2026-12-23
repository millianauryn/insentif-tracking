import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Layout from './Layout';

// Shell: topbar slim (hamburger, brand, breadcrumb, jam, avatar) + slide-over
// drawer dari kiri. Drawer selalu ter-mount (animasi translate), tertutup default.
// Aksi akun (ganti password, keluar) ada di dalam drawer.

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

describe('Shell Topbar + Drawer', () => {
  beforeEach(() => {
    authState.user = null;
  });

  it('topbar punya hamburger, brand, breadcrumb, jam, dan avatar', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages }, '/dashboard');
    expect(html).toContain('aria-label="Buka menu"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('Insetive Tracking');
    expect(html).toContain('Dashboard');
    expect(html).toContain('aria-label="Waktu sekarang');
    expect(html).toContain('aria-label="Menu akun"');
  });

  it('drawer tertutup secara default dan berisi menu serta aksi akun', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages });
    expect(html).toContain('role="dialog"');
    expect(html).toContain('-translate-x-full');
    expect(html).toContain('Menu utama');
    expect(html).toContain('Inputan Dokumen');
    expect(html).toContain('Data Master');
    expect(html).toContain('Ganti password');
    expect(html).toContain('Keluar');
  });

  it('observer hanya melihat menu yang diizinkan (Dokumen Tersimpan, bukan Data Master)', () => {
    const html = renderLayout({ id: 3, username: 'direksi', role: 'observer', page_access: observerPages });
    expect(html).toContain('Dashboard');
    expect(html).toContain('Analisa Dokumen');
    // Dokumen Tersimpan ada di bawah Inputan Dokumen dan boleh dibuka observer.
    expect(html).toContain('Inputan Dokumen');
    expect(html).not.toContain('Data Master');
  });

  it('menu aktif diberi aria-current="page"', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages }, '/dashboard');
    expect((html.match(/aria-current="page"/g) || []).length).toBeGreaterThanOrEqual(1);
  });

  it('footer copyright tetap ada', () => {
    const html = renderLayout({ id: 1, username: 'super', role: 'superadmin', page_access: allPages });
    expect(html).toContain('© 2026 Insetive Tracking · Insentif Sales Management');
  });
});
