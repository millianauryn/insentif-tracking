import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from './Dashboard';

const base = {
  documents: [
    { id: 1, period: '2026-10', status: 'Final', salesman: 'Rina' },
    { id: 2, period: '2026-10', status: 'Draft', salesman: 'Budi' },
  ],
  user: { role: 'superadmin' },
  onNewDoc: () => {},
};

const masterData = {
  regions: [{ id: 1, name: 'KALIMANTAN SELATAN' }],
  branches: [{ id: 10, name: 'PT. PULAU BARU JAYA', city: 'BANJARMASIN', region_id: 1 }],
};

const positions = [
  { id: 1, name: 'BUDI', position_type: 'BM', parent_position_id: null, branch_id: 10, active: 1 },
  { id: 2, name: 'BUDO', position_type: 'SPV', parent_position_id: 1, branch_id: 10, active: 1 },
  { id: 3, name: 'BIDU', position_type: 'SALES', parent_position_id: 2, branch_id: 10, active: 1 },
];

const render = () => renderToString(
  <MemoryRouter>
    <Dashboard {...base} positions={positions} masterData={masterData} />
  </MemoryRouter>,
);

describe('Dashboard', () => {
  it('punya searchbar dan filter cabang (area dan wilayah dihilangkan)', () => {
    const html = render();
    expect(html).toContain('Cari cabang, distributor, atau nama jabatan');
    expect(html).not.toContain('Semua area');
    expect(html).not.toContain('Semua wilayah');
    expect(html).toContain('Semua cabang');
    expect(html).toContain('Cabang / Distributor');
  });

  it('seksi Struktur Jabatan sudah dihapus', () => {
    const html = render();
    expect(html).not.toContain('Struktur Jabatan');
    expect(html).not.toContain('Belum ada data jabatan');
  });

  it('tanpa data tidak crash', () => {
    const html = renderToString(
      <MemoryRouter>
        <Dashboard {...base} documents={[]} positions={[]} masterData={{}} />
      </MemoryRouter>,
    );
    expect(html).toContain('Belum ada data');
  });

  it('rail Dokumen terbaru sudah dihapus', () => {
    const html = render();
    expect(html).not.toContain('Dokumen terbaru');
    expect(html).not.toContain('status-pill');
  });
});
