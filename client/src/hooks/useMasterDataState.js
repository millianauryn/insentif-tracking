import { useCallback, useEffect, useState } from 'react';
import { listUsers, listCriteria, listMasterData, listPositions, errMsg } from '../api';
import { canManageAdmin } from '../access';

export function useMasterDataState(user, toast, listUsers, listCriteria, listMasterData, listPositions) {
  const [adminData, setAdminData] = useState({ users: [], criteria: [], masterData: { divisions: [], principals: [], brands: [], regions: [], branches: [] } });
  const [positions, setPositions] = useState([]);

  // Initial load + periodic refresh
  useEffect(() => {
    if (!user) return;
    const admin = canManageAdmin(user);
    Promise.all([
      listUsers(),
      listCriteria(),
      listMasterData(),
      listPositions(),
    ]).then(([{ users }, { criteria: crit }, { divisions, principals, brands, regions, branches }, pos]) => {
      setAdminData({ users, criteria: crit, masterData: { divisions, principals, brands, regions, branches } });
      setPositions(pos.positions || []);
    }).catch((err) => toast('error', errMsg(err)));
  }, [user, toast, listUsers, listCriteria, listMasterData, listPositions, canManageAdmin]);

  // Refresh function exposed to Master page
  const reload = useCallback(async () => {
    if (!user) return;
    try {
      const [{ users }, { criteria: crit }, { divisions, principals, brands, regions, branches }, pos] = await Promise.all([
        listUsers(), listCriteria(), listMasterData(), listPositions()
      ]);
      setAdminData({ users, criteria: crit, masterData: { divisions, principals, brands, regions, branches } });
      setPositions(pos.positions || []);
    } catch (err) {
      toast('error', errMsg(err));
    }
  }, [user, toast, listUsers, listCriteria, listMasterData, listPositions, canManageAdmin]);

  return { adminData, setAdminData, positions, setPositions, reloadMasterData: reload };
}