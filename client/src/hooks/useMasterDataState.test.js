import { describe, expect, it, vi } from 'vitest';
import { loadMasterSources } from './useMasterDataState';

const fakeApi = () => ({
  listUsers: vi.fn(async () => ({ users: [{ id: 1 }] })),
  listCriteria: vi.fn(async () => ({ criteria: [{ id: 2 }] })),
  listMasterData: vi.fn(async () => ({ divisions: [{ id: 4 }], principals: [], brands: [], regions: [], branches: [] })),
  listPositions: vi.fn(async () => ({ positions: [{ id: 3 }] })),
});

describe('loadMasterSources', () => {
  it('observer tidak menarik daftar akun', async () => {
    const api = fakeApi();
    const out = await loadMasterSources({ role: 'observer' }, api);
    expect(api.listUsers).not.toHaveBeenCalled();
    expect(api.listPositions).toHaveBeenCalledTimes(1);
    expect(out.users).toEqual([]);
    expect(out.positions).toEqual([{ id: 3 }]);
    expect(out.masterData.divisions).toEqual([{ id: 4 }]);
  });

  it('superadmin menarik daftar akun', async () => {
    const api = fakeApi();
    const out = await loadMasterSources({ role: 'superadmin' }, api);
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    expect(out.users).toEqual([{ id: 1 }]);
  });
});
