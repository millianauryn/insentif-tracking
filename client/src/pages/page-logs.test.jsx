import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { LogTable } from './Logs';

describe('LogTable', () => {
  it('kolom login: waktu, username, status, ip', () => {
    const html = renderToString(
      <LogTable type="login" rows={[{ id: 1, created_at: '2026-12-19 08:00:00', username: 'admin', success: 1, ip: '127.0.0.1' }]} loading={false} error="" />,
    );
    expect(html).toContain('Username');
    expect(html).toContain('Berhasil');
    expect(html).toContain('127.0.0.1');
  });

  it('kolom audit/input menampilkan aktor, aksi, dan detail dokumen', () => {
    const html = renderToString(
      <LogTable
        type="input"
        rows={[{ id: 2, created_at: '2026-12-19 08:00:00', actor: 'admin', action: 'CREATE', entity_type: 'incentive_document', entity_id: 7, salesman: 'SALES A', period: '2026-01' }]}
        loading={false}
        error=""
      />,
    );
    expect(html).toContain('Aktor');
    expect(html).toContain('SALES A · 2026-01');
  });

  it('menampilkan state kosong dan error dengan tombol coba lagi', () => {
    expect(renderToString(<LogTable type="audit" rows={[]} loading={false} error="" />)).toContain('Belum ada log.');
    const err = renderToString(<LogTable type="audit" rows={[]} loading={false} error="Gagal memuat" onRetry={() => {}} />);
    expect(err).toContain('Gagal memuat');
    expect(err).toContain('Coba lagi');
  });
});
