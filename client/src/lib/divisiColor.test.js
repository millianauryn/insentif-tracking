import { describe, expect, it } from 'vitest';
import { divisiColor, DIVISI_COLORS } from './divisiColor';

describe('divisiColor', () => {
  it('memakai warna dari Data Master bila ada', () => {
    const c = divisiColor('CONSUMER', [{ name: 'consumer', color: '#C2410C' }]);
    expect(c.dot).toBe('#C2410C');
    expect(c.bg).toContain('rgba');
  });

  it('jatuh ke palet tetap bila warna kosong atau tidak valid', () => {
    const a = divisiColor('INSTITUSI', [{ name: 'INSTITUSI', color: null }]);
    const b = divisiColor('INSTITUSI', [{ name: 'INSTITUSI', color: 'merah' }]);
    expect(a).toEqual(b);
    expect(DIVISI_COLORS).toContainEqual(a);
  });

  it('nama sama menghasilkan warna sama (deterministik)', () => {
    expect(divisiColor('INDUSTRIAL')).toEqual(divisiColor('INDUSTRIAL'));
  });
});
