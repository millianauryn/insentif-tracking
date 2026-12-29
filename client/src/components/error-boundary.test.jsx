import { describe, expect, it } from 'vitest';
import ErrorBoundary from './ErrorBoundary';

function collectText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.props?.children);
}

// renderToString tidak mendukung error boundary, jadi kontrak kelasnya diuji langsung:
// state awal meneruskan children; getDerivedStateFromError mengganti tampilan ke fallback.
describe('ErrorBoundary', () => {
  it('meneruskan children saat tidak ada error', () => {
    const eb = new ErrorBoundary({ children: 'konten sehat' });
    expect(eb.state.error).toBeNull();
    expect(eb.render()).toBe('konten sehat');
  });

  it('getDerivedStateFromError menyimpan error dan render menampilkan fallback', () => {
    const err = new Error('boom-uji');
    const derived = ErrorBoundary.getDerivedStateFromError(err);
    expect(derived.error).toBe(err);
    const eb = new ErrorBoundary({ children: 'konten sehat' });
    eb.state = derived;
    const text = collectText(eb.render());
    expect(text).toContain('Terjadi kesalahan tampilan');
    expect(text).toContain('Muat Ulang');
    expect(text).toContain('Ke Dashboard');
  });
});
