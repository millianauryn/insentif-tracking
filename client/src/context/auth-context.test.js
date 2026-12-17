import { describe, expect, it } from 'vitest';
import { sameUserSnapshot } from './AuthContext';

describe('sameUserSnapshot', () => {
  it('objek dengan isi sama dianggap sama', () => {
    expect(sameUserSnapshot(
      { id: 1, role: 'observer', page_access: { dashboard: true } },
      { id: 1, role: 'observer', page_access: { dashboard: true } },
    )).toBe(true);
  });

  it('perubahan isi terdeteksi', () => {
    expect(sameUserSnapshot({ id: 1, role: 'observer' }, { id: 1, role: 'officer' })).toBe(false);
  });

  it('null aman', () => {
    expect(sameUserSnapshot(null, null)).toBe(true);
    expect(sameUserSnapshot(null, { id: 1 })).toBe(false);
  });
});
