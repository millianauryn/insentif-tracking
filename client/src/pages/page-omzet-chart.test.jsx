import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { LineChart } from './OmzetChart';

const lines = [{ label: 'Omzet', color: '#1F6B50', values: [100, 250, 180] }];
const labels = ['Jan', 'Feb', 'Mar'];

describe('LineChart', () => {
  it('menggambar garis dan titik per bulan', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} ariaLabel="uji" />);
    expect(html).toContain('<path');
    expect((html.match(/<circle/g) || []).length).toBe(3);
    expect(html).toContain('Jan');
  });

  it('menampilkan garis putus-putus rata-rata bila ada nilainya', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} dashedAt={150} dashedLabel="rata-rata lalu" ariaLabel="uji" />);
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain('rata-rata lalu');
  });

  it('tanpa rata-rata tidak ada garis putus-putus', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} ariaLabel="uji" />);
    expect(html).not.toContain('stroke-dasharray');
  });
});
