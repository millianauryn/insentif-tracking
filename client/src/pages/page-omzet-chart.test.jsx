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

  it('menampilkan garis rata-rata putus-putus bila ada nilainya', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} average={150} averageLabel="rata-rata lalu" ariaLabel="uji" />);
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain('rata-rata lalu');
  });

  it('tanpa rata-rata tidak ada garis putus-putus', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} ariaLabel="uji" />);
    expect(html).not.toContain('stroke-dasharray');
  });

  it('nilai null memutus garis, bukan turun ke 0', () => {
    const html = renderToString(<LineChart labels={labels} lines={[{ ...lines[0], values: [100, null, 180] }]} ariaLabel="uji" />);
    // dua segmen terpisah -> dua path garis, dan hanya 2 titik
    expect((html.match(/<path/g) || []).length).toBe(2);
    expect((html.match(/<circle/g) || []).length).toBe(2);
  });

  it('menyorot bulan terpilih', () => {
    const html = renderToString(<LineChart labels={labels} lines={lines} highlightIndex={1} ariaLabel="uji" />);
    expect(html).toContain('opacity="0.07"');
  });
});
