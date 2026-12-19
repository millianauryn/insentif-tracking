import { useCallback, useEffect, useState } from 'react';
import { listUsers, listCriteria, listMasterData, listPositions, errMsg } from '../api';
import { canManageAdmin } from '../access';

const EMPTY_ADMIN = { users: [], criteria: [], masterData: { divisions: [], principals: [], brands: [], regions: [], branches: [] } };

// Sumber data master untuk satu user. GET /api/users khusus superadmin, jadi
// akun lain tidak menarik daftar akun (403) dan cukup memakai daftar kosong.
export async function loadMasterSources(user, api) {
  const admin = canManageAdmin(user);
  const [usersRes, criteriaRes, masterRes, posRes] = await Promise.all([
    admin ? api.listUsers() : Promise.resolve({ users: [] }),
    api.listCriteria(),
    api.listMasterData(),
    api.listPositions(),
  ]);
  const { divisions, principals, brands, regions, branches } = masterRes;
  return {
    users: usersRes.users,
    criteria: criteriaRes.criteria,
    masterData: { divisions, principals, brands, regions, branches },
    positions: posRes.positions || [],
  };
}

export function useMasterDataState(user, toast, usersApi = listUsers, criteriaApi = listCriteria, masterApi = listMasterData, positionsApi = listPositions) {
  const [adminData, setAdminData] = useState(EMPTY_ADMIN);
  const [positions, setPositions] = useState([]);

  const apply = (loaded) => {
    setAdminData({ users: loaded.users, criteria: loaded.criteria, masterData: loaded.masterData });
    setPositions(loaded.positions);
  };
  const api = { listUsers: usersApi, listCriteria: criteriaApi, listMasterData: masterApi, listPositions: positionsApi };

  // Initial load + periodic refresh
  useEffect(() => {
    if (!user) return undefined;
    let alive = true;
    loadMasterSources(user, api)
      .then((loaded) => { if (alive) apply(loaded); })
      .catch((err) => toast('error', errMsg(err)));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, toast, usersApi, criteriaApi, masterApi, positionsApi]);

  // Refresh function exposed to Master page
  const reload = useCallback(async () => {
    if (!user) return;
    try {
      apply(await loadMasterSources(user, api));
    } catch (err) {
      toast('error', errMsg(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, toast, usersApi, criteriaApi, masterApi, positionsApi]);

  return { adminData, setAdminData, positions, setPositions, reloadMasterData: reload };
}
