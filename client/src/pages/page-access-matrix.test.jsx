import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { PageAccessMatrix } from './PageAccessMatrix';

const noop = () => {};

const data = {
  pages: [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'master', label: 'Data Master' },
  ],
  roles: ['superadmin', 'officer', 'observer'],
  access: {
    superadmin: { dashboard: true, master: true },
    officer: { dashboard: true, master: false },
    observer: { dashboard: true, master: false },
  },
};

describe('PageAccessMatrix', () => {
  it('merender halaman x role dan mengunci baris superadmin', () => {
    const html = renderToString(<PageAccessMatrix data={data} onToggle={noop} savingKey={null} />);
    expect(html).toContain('superadmin');
    expect(html).toContain('Dashboard');
    expect(html).toContain('Kunci'); // sel master dan baris superadmin terkunci
    const locked = html.match(/disabled/g) || [];
    expect(locked.length).toBeGreaterThanOrEqual(3);
  });

  it('menonaktifkan checkbox sel yang sedang disimpan', () => {
    const narrow = {
      pages: [{ key: 'dashboard', label: 'Dashboard' }],
      roles: ['officer'],
      access: { officer: { dashboard: true } },
    };
    const html = renderToString(<PageAccessMatrix data={narrow} onToggle={noop} savingKey="officer:dashboard" />);
    expect(html).toContain('aria-label="officer akses Dashboard"');
    expect(html).toMatch(/aria-label="officer akses Dashboard"[^>]*disabled/);
  });

  it('menampilkan pesan error dan tombol muat ulang saat gagal memuat', () => {
    const html = renderToString(<PageAccessMatrix data={null} onToggle={noop} savingKey={null} error="Jaringan gagal" onRetry={noop} />);
    expect(html).toContain('Jaringan gagal');
    expect(html).toContain('Muat ulang');
  });
});
