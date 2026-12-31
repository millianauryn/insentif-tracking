import { describe, expect, it } from 'vitest';
import { gabungToast } from './Toast';

describe('gabungToast', () => {
  it('pesan identik tidak ditumpuk', () => {
    const ada = [{ id: 'a', type: 'success', message: 'Dihapus dari daftar' }];
    const hasil = gabungToast(ada, { id: 'b', type: 'success', message: 'Dihapus dari daftar' });
    expect(hasil).toHaveLength(1);
    expect(hasil[0].id).toBe('a');
  });

  it('pesan berbeda ditambahkan', () => {
    const ada = [{ id: 'a', type: 'success', message: 'Dihapus dari daftar' }];
    const hasil = gabungToast(ada, { id: 'b', type: 'error', message: 'Gagal' });
    expect(hasil).toHaveLength(2);
  });

  it('maksimal3 toast, yang paling lama dibuang', () => {
    const list = [1, 2, 3].map((n) => ({ id: `t${n}`, type: 'success', message: `pesan ${n}` }));
    const hasil = gabungToast(list, { id: 't4', type: 'success', message: 'pesan 4' });
    expect(hasil.map((x) => x.id)).toEqual(['t2', 't3', 't4']);
  });
});
