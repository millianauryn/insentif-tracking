import { Fragment, useCallback, useRef, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Checkbox } from '../components/ui/checkbox';
import {
  createDivision, updateDivision, deleteDivision,
  createPrincipal, updatePrincipal, deletePrincipal,
  createBrand, updateBrand, deleteBrand,
  createRegion, updateRegion, deleteRegion,
  createBranch, updateBranch, deleteBranch,
  createUser, updateUser, deleteUser, updateCriteria,
  listPositions, createPosition, updatePosition, deletePosition, listCriteria, applyCriteriaPreset,
  deleteCriteria, listTrashCriteria, createCriteria,
  getPageAccess, setPageAccess,
  downloadMasterTemplate, importMasterWorkbook, errMsg,
  getUnknownSalesmen, deleteUnknownSalesman,
} from '../api';
import Icon from '../components/Icon';
import Avatar from '../components/Avatar';
import PickerChips from '../components/PickerChips';
import ComboSelect from '../components/ComboSelect';
import { PageAccessMatrix } from './PageAccessMatrix';
import { PositionRow, InlinePrincipalForm } from './PositionRow';
import { AccessSection, CriteriaSection } from './MasterSections';
import { UsersSection, AVATAR_COLORS } from './MasterUsersSection';
export { PositionRow } from './PositionRow';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { parentOptionsFor, isPositionActive, nextPositionActive, isBMFromName, getSPVName } from '../lib/positionFilters';
import { DIVISI_COLORS } from '../lib/divisiColor';
import { presetCriteriaIds } from '../lib/criteriaPresets';

// Akibat hapus per jenis — cascade ada di schema.sql, disebut eksplisit di dialog
// supaya tidak ada data ikut hilang diam-diam.
const DELETE_CONSEQUENCE = {
  division: 'Semua hubungan divisi–cabang ikut terhapus, dan principal yang menunjuk ke divisi ini jadi tanpa divisi.',
  principal: 'SEMUA brand di bawahnya ikut terhapus, dan referensi brand di dokumen jadi kosong.',
  brand: 'Referensi brand di dokumen jadi kosong (nama baris tetap tersimpan).',
  region: 'Semua hubungan wilayah–cabang ikut terhapus, dan cabang jadi tanpa wilayah.',
  branch: 'Semua akun dan jabatan yang terhubung ke cabang ini kehilangan cabangnya.',
};

const EMPTY_MASTER = { divisions: [], principals: [], brands: [], regions: [], branches: [] };

// Pilihan icon akun (superadmin pilih saat buat/edit akun): emoji; kosong → inisial nama


export default function Master({ data, onRefresh, user }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [tab, setTab] = useState('division');
  const [masterForm, setMasterForm] = useState(null);
  const [masterBusy, setMasterBusy] = useState(false);
  const [masterSearch, setMasterSearch] = useState('');
  const [masterPage, setMasterPage] = useState(1);
  const [masterLimit, setMasterLimit] = useState(10);
  const [expandedDivisions, setExpandedDivisions] = useState(new Set());
  const [expandedBranches, setExpandedBranches] = useState(new Set());
  const [inlinePrincipal, setInlinePrincipal] = useState({}); // divisionId -> {name, code, busy}
  const [importReport, setImportReport] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const importFileRef = useRef(null);

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    try {
      const report = await importMasterWorkbook(file);
      setImportReport(report);
      onRefresh();
    } catch (err) {
      setImportReport({ error: errMsg(err) });
    } finally {
      setImportBusy(false);
    }
  };

  const handleDownloadTemplate = async () => {
    try { await downloadMasterTemplate(); } catch (err) { setImportReport({ error: errMsg(err) }); }
  };

  // Akun tab state
  const [form, setForm] = useState({ username: '', password: '', role: 'officer', branch_ids: [], avatar_key: '', avatar_color: AVATAR_COLORS[0] });
  const [editingUser, setEditingUser] = useState(null);
const [createUserOpen, setCreateUserOpen] = useState(false);
  const [userError, setUserError] = useState('');
  const usernameRef = useRef(null);

  // Jabatan User tab state
  const [positions, setPositions] = useState([]);
  const [applyingType, setApplyingType] = useState('');
  const [trashCriteria, setTrashCriteria] = useState([]);
  const [posForm, setPosForm] = useState(null); // null = closed, { _isNew, id, name, position_type, join_date, parent_position_id, branch_ids, criteria_ids }
  const [posError, setPosError] = useState('');
  const [posBusy, setPosBusy] = useState(false);
  const [criteria, setCriteria] = useState([]); // criteria_definitions for position assignment

  // Akses Halaman tab state
  const [pageAccessData, setPageAccessData] = useState(null);
  const [pageAccessError, setPageAccessError] = useState('');
  const [pageAccessSaving, setPageAccessSaving] = useState(null);
  const toast = useToast();
  const [unknownSalesmen, setUnknownSalesmen] = useState([]);
  useEffect(() => {
    getUnknownSalesmen()
      .then((res) => setUnknownSalesmen(res.unknown_salesmen || []))
      .catch(() => {});
  }, []);
  const copyUnknownName = async (name) => {
    try { await navigator.clipboard.writeText(name); toast('success', `Nama disalin: ${name}`); }
    catch { toast('error', 'Gagal menyalin nama'); }
  };
  const removeUnknown = async (id) => {
    try {
      await deleteUnknownSalesman(id);
      setUnknownSalesmen((prev) => prev.filter((u) => u.id !== id));
      toast('success', 'Dihapus dari daftar');
    } catch (err) { toast('error', errMsg(err)); }
  };

  // Refresh master data when page mounts.
  useEffect(() => {
    onRefresh();
  }, [onRefresh]);

  const masterData = data?.masterData || EMPTY_MASTER;

  // Kriteria aktif + sampah dimuat ulang bersama supaya tab, preset, dan daftar
  // selalu memakai data yang sama.
  const reloadCriteria = useCallback(async () => {
    try {
      const [active, deleted] = await Promise.all([listCriteria(), listTrashCriteria()]);
      setCriteria(active.criteria || []);
      setTrashCriteria(deleted.criteria || []);
    } catch {
      setCriteria([]);
      setTrashCriteria([]);
    }
  }, []);

  // Load positions + criteria once on mount (dipakai hitungan tab dan form jabatan/akun)
  useEffect(() => {
    listPositions().then((r) => setPositions(r.positions || [])).catch(() => setPositions([]));
    reloadCriteria();
  }, [reloadCriteria]);

  // Akses Halaman: muat sekali saat tab dibuka, lalu simpan per sel.
  const loadPageAccess = useCallback(async () => {
    setPageAccessError('');
    try { setPageAccessData(await getPageAccess()); } catch (err) { setPageAccessError(errMsg(err)); }
  }, []);

  useEffect(() => {
    if (tab === 'access' && !pageAccessData) loadPageAccess();
  }, [tab, pageAccessData, loadPageAccess]);

  const togglePageAccess = async (role, pageKey, allowed) => {
    setPageAccessSaving(`${role}:${pageKey}`);
    try {
      await setPageAccess(role, pageKey, allowed);
      setPageAccessData((prev) => (prev
        ? { ...prev, access: { ...prev.access, [role]: { ...prev.access[role], [pageKey]: allowed } } }
        : prev));
      await refreshUser?.();
    } catch (err) {
      await loadPageAccess(); // sel kembali ke nilai server
      setPageAccessError(errMsg(err));
    } finally {
      setPageAccessSaving(null);
    }
  };

  const masterTabs = [
    { key: 'division', label: 'Divisi', icon: <Icon><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/></Icon> },
    { key: 'principal', label: 'Principal', icon: <Icon><path d="M6 3h9l3 3v15H6z"/><path d="M9 11h6M9 15h6"/></Icon> },
    { key: 'brand', label: 'Brand', icon: <Icon><path d="M4 5h16v14H4z"/><path d="M8 10h8M8 14h5"/></Icon> },
    { key: 'region', label: 'Region', icon: <Icon><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></Icon> },
    { key: 'branch', label: 'Cabang', icon: <Icon><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></Icon> },
    { key: 'positions', label: 'Jabatan User', icon: <Icon><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></Icon> },
    { key: 'users', label: 'Akun', icon: <Icon><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></Icon> },
    { key: 'access', label: 'Akses Halaman', icon: <Icon><path d="M4 6h16M4 12h16M4 18h10"/><path d="M18 16v4M16 18h4"/></Icon> },
    { key: 'criteria', label: 'Kriteria Dokumen', icon: <Icon><path d="M4 5h16v14H4z"/><path d="M8 10h8M8 14h5"/></Icon> },
  ];

  const plural = { division: 'divisions', principal: 'principals', brand: 'brands', region: 'regions', branch: 'branches' };
  const getItems = (key) => masterData[plural[key] ?? `${key}s`] || [];
  const getActiveItems = (key) => getItems(key).filter((item) => item.is_active !== 0 && item.active !== 0);

  const tabCount = (key) => {
    if (key === 'positions') return positions.length;
    if (key === 'criteria') return criteria.length || (data?.criteria?.length || 0);
    if (key === 'users') return data?.users?.length || 0;
    if (key === 'access') return pageAccessData ? Object.values(pageAccessData.access || {}).reduce((n, pages) => n + Object.values(pages).filter(Boolean).length, 0) : 0;
    return getItems(key).length;
  };

  const isMasterTab = ['division', 'principal', 'brand', 'region', 'branch'].includes(tab);

  const filteredItems = getItems(tab).filter((item) =>
    item.name.toLowerCase().includes(masterSearch.toLowerCase()) ||
    (item.code && item.code.toLowerCase().includes(masterSearch.toLowerCase()))
  );
  const pagedItems = filteredItems;

  const openCreateForm = (key) => {
    const defaults = {
      division: { name: '', code: '', color: '' },
      principal: { name: '', code: '', address: '', division_id: '' },
      brand: { principal_id: '', name: '' },
      region: { name: '' },
      branch: { name: '', code: '', address: '', city: '', region_id: '', division_id: '' },
    };
    setMasterForm({ ...defaults[key], _tab: key, _isNew: true });
    setMasterPage(1);
    setMasterSearch('');
  };

  const openEditForm = (item, key) => {
    setMasterForm({ ...item, _tab: key, _isNew: false });
    setMasterPage(1);
    setMasterSearch('');
  };

  const closeMasterForm = () => setMasterForm(null);

  const handleMasterFormChange = (field, value) => {
    setMasterForm((prev) => (prev ? { ...prev, [field]: value } : null));
  };

  const saveMasterForm = async (e) => {
    e.preventDefault();
    if (!masterForm || masterBusy) return;
    setMasterBusy(true);
    setUserError('');
    try {
      const { _tab, _isNew, id, ...payload } = masterForm;
      if (_tab === 'division') {
        if (_isNew) await createDivision({ name: payload.name.trim(), code: payload.code?.trim() || null, color: payload.color?.trim() || null });
        else await updateDivision(id, { name: payload.name.trim(), code: payload.code?.trim() || null, color: payload.color?.trim() || null, is_active: payload.is_active ? 1 : 0 });
      } else if (_tab === 'principal') {
        if (_isNew) await createPrincipal({ name: payload.name.trim(), code: payload.code?.trim() || null, address: payload.address?.trim() || null, division_id: payload.division_id ? Number(payload.division_id) : null });
        else await updatePrincipal(id, { name: payload.name.trim(), code: payload.code?.trim() || null, address: payload.address?.trim() || null, division_id: payload.division_id ? Number(payload.division_id) : null, is_active: payload.is_active ? 1 : 0 });
      } else if (_tab === 'brand') {
        if (!payload.principal_id) throw new Error('Principal wajib dipilih.');
        if (_isNew) await createBrand({ principal_id: Number(payload.principal_id), name: payload.name.trim() });
        else await updateBrand(id, { principal_id: Number(payload.principal_id), name: payload.name.trim(), is_active: payload.is_active ? 1 : 0 });
      } else if (_tab === 'region') {
        if (_isNew) await createRegion({ name: payload.name.trim() });
        else await updateRegion(id, { name: payload.name.trim(), is_active: payload.is_active ? 1 : 0 });
      } else if (_tab === 'branch') {
        const divisionIds = (payload.division_ids || []).map(Number);
        const regionIds = (payload.region_ids || []).map(Number);
        const regionId = regionIds[0] || null;
        if (_isNew) await createBranch({ name: payload.name.trim(), code: payload.code?.trim() || null, address: payload.address?.trim() || null, city: payload.city?.trim() || null, division_ids: divisionIds, region_ids: regionIds, region_id: regionId });
        else await updateBranch(id, { name: payload.name.trim(), code: payload.code?.trim() || null, address: payload.address?.trim() || null, city: payload.city?.trim() || null, division_ids: divisionIds, region_ids: regionIds, region_id: regionId, is_active: payload.is_active ? 1 : 0 });
      }
      closeMasterForm();
      await onRefresh();
    } catch (requestError) {
      setUserError(requestError.message);
    } finally {
      setMasterBusy(false);
    }
  };

  const deleteMasterItem = async (item, key) => {
    const ok = await confirm({
      title: `Hapus ${item.name}?`,
      message: `${DELETE_CONSEQUENCE[key] || 'Data ini akan dihapus.'}\n\nTidak bisa dikembalikan.`,
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      tone: 'danger',
    });
    if (!ok) return;
    setUserError('');
    try {
      if (key === 'division') await deleteDivision(item.id);
      else if (key === 'principal') await deletePrincipal(item.id);
      else if (key === 'brand') await deleteBrand(item.id);
      else if (key === 'region') await deleteRegion(item.id);
      else if (key === 'branch') await deleteBranch(item.id);
      await onRefresh();
    } catch (requestError) {
      setUserError(requestError.message);
    }
  };

  const toggleActive = async (item, key) => {
    setUserError('');
    try {
      const nextActive = item.is_active ? 0 : 1;
      if (key === 'division') await updateDivision(item.id, { is_active: nextActive });
      else if (key === 'principal') await updatePrincipal(item.id, { is_active: nextActive });
      else if (key === 'brand') await updateBrand(item.id, { is_active: nextActive });
      else if (key === 'region') await updateRegion(item.id, { is_active: nextActive });
      else if (key === 'branch') await updateBranch(item.id, { is_active: nextActive });
      await onRefresh();
    } catch (requestError) {
      setUserError(requestError.message);
    }
  };

  // ---------- Akun tab ----------
  const resetUserForm = () => setForm({ username: '', password: '', role: 'officer', branch_ids: [], avatar_key: '', avatar_color: AVATAR_COLORS[0] });

  const cancelEdit = () => {
    setEditingUser(null);
    setCreateUserOpen(false);
    resetUserForm();
    setUserError('');
    usernameRef.current?.blur();
  };

  const submitUser = async (event) => {
    event.preventDefault();
    if (masterBusy) return;
    if (form.role === 'officer' && form.branch_ids.length === 0) {
      setUserError('Wajib pilih minimal satu cabang untuk Officer.');
      return;
    }
    setMasterBusy(true);
    setUserError('');
    try {
      const payload = {
        username: form.username.trim().toLowerCase(),
        role: form.role,
        branch_ids: form.branch_ids.map(Number),
        avatar_key: form.avatar_key || null,
        avatar_color: form.avatar_color || AVATAR_COLORS[0]
      };
      if (editingUser) {
        await updateUser(editingUser.id, { ...payload, password: form.password || undefined });
        setEditingUser(null);
      } else {
        await createUser({ ...payload, password: form.password });
      }
      resetUserForm();
      await onRefresh();
    } catch (requestError) {
      setUserError(requestError.message);
    } finally {
      setMasterBusy(false);
    }
  };

  const startEdit = (target) => {
    setEditingUser({ id: target.id, username: target.username, role: target.role });
    setForm({
      username: target.username,
      password: '',
      role: target.role,
      branch_ids: (target.branch_ids || []).map(Number),
      avatar_key: target.avatar_key || '',
      avatar_color: target.avatar_color || AVATAR_COLORS[0]
    });
    setUserError('');
    usernameRef.current?.focus();
    usernameRef.current?.scrollIntoView({ block: 'center' });
  };

  const removeUser = async (id) => {
    setUserError('');
    if (id === user.id) {
      setUserError('Tidak bisa menghapus akun sendiri.');
      return;
    }
    const target = data.users.find((u) => u.id === id);
    const ok = await confirm({
      title: 'Hapus akun',
      message: `Hapus akun ${target?.username}? Akun yang dihapus tidak bisa dikembalikan.`,
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await deleteUser(id);
      await onRefresh();
      if (editingUser?.id === id) cancelEdit();
    } catch (requestError) {
      setUserError(requestError.message);
    }
  };

  const saveCriteria = async (criterion, label) => {
    try {
      await updateCriteria(criterion.id, { label });
      await onRefresh();
    } catch (requestError) {
      setUserError(requestError.message);
    }
  };

  // Tab Kriteria Dokumen: ganti kriteria semua jabatan sejenis sekaligus.
  const applyCriteriaPresetToType = async (type, criteriaIds) => {
    const count = positions.filter((p) => p.position_type === type).length;
    const ok = await confirm({
      title: `Terapkan kriteria ${type}?`,
      message: `${criteriaIds.length} kriteria dipasang ke ${count} jabatan tipe ${type}.\n\nKriteria lama tiap jabatan tipe ini akan diganti.`,
      confirmLabel: 'Terapkan',
      cancelLabel: 'Batal',
      tone: 'danger',
    });
    if (!ok) return false;
    setApplyingType(type);
    try {
      const result = await applyCriteriaPreset({ position_type: type, criteria_ids: criteriaIds });
      const refreshed = await listPositions();
      setPositions(refreshed.positions || []);
      toast('success', `Preset ${type} diterapkan ke ${result.updated} jabatan`);
      return true;
    } catch (err) {
      toast('error', errMsg(err));
      return false;
    } finally {
      setApplyingType('');
    }
  };

  // Kriteria dipindahkan ke sampah (soft delete): Draft lama tetap utuh.
  const deleteCriteriaItem = async (criterion) => {
    const ok = await confirm({
      title: `Hapus kriteria ${criterion.label}?`,
      message: 'Kriteria dipindahkan ke sampah dan tidak lagi muncul di form insentif.\n\nDraft lama tetap utuh. Bisa dikembalikan dari bagian Sampah di bawah.',
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCriteria(criterion.id);
      await Promise.all([onRefresh(), reloadCriteria()]);
      toast('success', `${criterion.label} dipindahkan ke sampah`);
    } catch (err) {
      toast('error', errMsg(err));
    }
  };

  const restoreCriteriaItem = async (criterion) => {
    try {
      await updateCriteria(criterion.id, { active: true });
      await Promise.all([onRefresh(), reloadCriteria()]);
      toast('success', `${criterion.label} dikembalikan`);
    } catch (err) {
      toast('error', errMsg(err));
    }
  };

  // Kriteria baru masuk di urutan paling bawah supaya tidak menggeser yang ada.
  const addCriteriaItem = async ({ label, target_unit }) => {
    try {
      const nextSort = criteria.reduce((max, c) => Math.max(max, Number(c.sort_order) || 0), 0) + 1;
      await createCriteria({ label, target_unit: target_unit || null, sort_order: nextSort });
      await Promise.all([onRefresh(), reloadCriteria()]);
      toast('success', `${label} ditambahkan`);
      return true;
    } catch (err) {
      toast('error', errMsg(err));
      return false;
    }
  };

  // ---------- Jabatan User (positions) ----------
  const openPosForm = (item = null) => {
    setPosError('');
    if (item) {
      setPosForm({ _isNew: false, id: item.id, name: item.name, sales_code: item.sales_code || '', position_type: item.position_type, join_date: item.join_date || '', parent_position_id: item.parent_position_id || '', branch_ids: item.branch_ids || [], criteria_ids: item.criteria_ids || [] });
    } else {
      setPosForm({ _isNew: true, name: '', sales_code: '', position_type: 'BM', join_date: '', parent_position_id: '', branch_ids: [], criteria_ids: presetCriteriaIds('BM', criteria) });
    }
  };

  const closePosForm = () => setPosForm(null);

  const savePosForm = async (e) => {
    e.preventDefault();
    if (!posForm || posBusy) return;
    setPosBusy(true);
    setPosError('');
    try {
      const payload = {
        name: posForm.name.trim(),
        sales_code: posForm.sales_code.trim() || undefined,
        position_type: posForm.position_type,
        join_date: posForm.join_date || null,
        parent_position_id: posForm.parent_position_id ? Number(posForm.parent_position_id) : null,
        branch_ids: posForm.branch_ids.map(Number),
        criteria_ids: posForm.criteria_ids.map(Number),
      };
      if (posForm._isNew) await createPosition(payload);
      else await updatePosition(posForm.id, payload);
      closePosForm();
      const r = await listPositions();
      setPositions(r.positions || []);
      // Segarkan juga state App: Dashboard memakai positions yang sama,
      // tanpa ini perubahan aktif/nonaktif baru terlihat setelah reload.
      await onRefresh();
    } catch (requestError) {
      setPosError(requestError.message);
    } finally {
      setPosBusy(false);
    }
  };

  // Aktif/nonaktif jabatan: record tetap ada di database, hanya disembunyikan
  // dari officer & observer. Superadmin tetap melihat semua (dan bisa toggle).
  const togglePosActive = async (p) => {
    setPosError('');
    try {
      await updatePosition(p.id, { active: nextPositionActive(p) });
      const r = await listPositions();
      setPositions(r.positions || []);
      await onRefresh();
    } catch (requestError) {
      setPosError(requestError.message);
    }
  };

  const removePosition = async (id) => {
    setPosError('');
    if (!window.confirm('Hapus jabatan ini?')) return;
    try {
      await deletePosition(id);
      const r = await listPositions();
      setPositions(r.positions || []);
      await onRefresh();
    } catch (requestError) {
      setPosError(requestError.message);
    }
  };

  // Atasan tidak dibatasi cabang — semua atasan aktif yang cocok tipe ditampilkan.
  // Atasan dibatasi cabang yang dipilih pada form; tanpa pilihan cabang, semua
  // atasan aktif tetap ditawarkan (cabang masih opsional).
  const getParentOptions = (type) => parentOptionsFor(
    positions,
    type,
    posForm?.branch_ids?.length ? posForm.branch_ids : undefined,
  );

  // Ganti cabang: buang atasan yang tidak termasuk cabang baru supaya pilihan
  // yang tersimpan tidak menyesatkan (tampilan jatuh ke "Tanpa atasan").
  const changePosBranches = (ids) => {
    const allowed = new Set(
      parentOptionsFor(positions, posForm.position_type, ids.length ? ids : undefined).map((p) => Number(p.id)),
    );
    const current = Number(posForm.parent_position_id || 0);
    const keep = !current || allowed.has(current);
    setPosForm({ ...posForm, branch_ids: ids, parent_position_id: keep ? posForm.parent_position_id : '' });
  };

  // Nama cabang atasan, supaya user tahu atasan yang dipilih berasal dari cabang mana.
  const branchLabelOf = (p) => {
    const ids = p.branch_ids || [];
    if (!ids.length) return 'Tanpa Cabang';
    const names = ids.map((id) => masterData.branches.find((b) => b.id === id)?.name).filter(Boolean);
    return names.length ? names.join(', ') : 'Tanpa Cabang';
  };

  // ---------- Master list rendering ----------
  const activeItems = {
    division: getActiveItems('division'),
    principal: getActiveItems('principal'),
    brand: getActiveItems('brand'),
    region: getActiveItems('region'),
    branch: getActiveItems('branch'),
  };

  const branchItems = masterData.branches
    .filter((b) => b.is_active !== 0 && b.active !== 0)
    .map((b) => ({ id: b.id, name: b.name, subtitle: masterData.regions.find((r) => r.id === b.region_id)?.name || '' }));

  const tabConfig = {
    division: {
      title: 'Divisi',
      desc: 'Kelola divisi untuk pengelompokan cabang dan principal.',
      createLabel: 'Tambah Divisi',
      fields: (form) => (
        <>
          <div>
            <label className="label">Nama Divisi *</label>
            <input className="input" value={form.name} onChange={(e) => handleMasterFormChange('name', e.target.value)} required placeholder="Contoh: Pulau Baru" />
          </div>
          <div>
            <label className="label">Kode</label>
            <input className="input" value={form.code || ''} onChange={(e) => handleMasterFormChange('code', e.target.value)} placeholder="Contoh: PB" maxLength={10} />
          </div>
          <div>
            <label className="label">Warna Tag</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                aria-label="Warna tag divisi"
                value={/^#[0-9a-fA-F]{6}$/.test(form.color || '') ? form.color : '#1F6B50'}
                onChange={(e) => handleMasterFormChange('color', e.target.value.toUpperCase())}
                className="shrink-0 cursor-pointer rounded border border-[var(--line)] bg-white p-0.5"
                style={{ width: 34, height: 32, minHeight: 0 }}
              />
              <input
                aria-label="Kode warna hex"
                className="input shrink-0 font-mono text-[11.5px] uppercase"
                style={{ width: 92, minHeight: 32 }}
                value={form.color || ''}
                onChange={(e) => handleMasterFormChange('color', e.target.value)}
                placeholder="#1F6B50"
                maxLength={7}
              />
              <div className="flex items-center gap-1" role="group" aria-label="Pilihan warna cepat">
                {DIVISI_COLORS.map((c) => (
                  <button
                    key={c.dot}
                    type="button"
                    aria-label={`Pilih warna ${c.dot}`}
                    aria-pressed={String(form.color || '').toUpperCase() === c.dot}
                    onClick={() => handleMasterFormChange('color', c.dot)}
                    className={`h-4 w-4 rounded-full border ${String(form.color || '').toUpperCase() === c.dot ? 'border-ink-900 ring-1 ring-ink-900/30' : 'border-black/10'}`}
                    style={{ background: c.dot }}
                  />
                ))}
              </div>
            </div>
          </div>
          {form._isNew ? null : (
            <label className="akun-toggle flex items-center gap-2 text-[13px] font-semibold text-ink-700">
              <Checkbox checked={!!form.is_active} onCheckedChange={(value) => handleMasterFormChange('is_active', value)} />
              Aktif
            </label>
          )}
        </>
      ),
    },
    principal: {
      title: 'Principal / Pabrik',
      desc: 'Daftar prinsipal/pabrik yang muncul di dropdown saat input program.',
      createLabel: 'Tambah Principal',
      fields: (form) => (
        <>
          <div>
            <label className="label">Nama *</label>
            <input className="input" value={form.name} onChange={(e) => handleMasterFormChange('name', e.target.value)} required />
          </div>
          <div>
            <label className="label">Kode</label>
            <input className="input" value={form.code || ''} onChange={(e) => handleMasterFormChange('code', e.target.value)} />
          </div>
          <div>
            <label className="label">Divisi</label>
            <ComboSelect
              displayValue={activeItems.division.find((d) => String(d.id) === String(form.division_id || ''))?.name || '- Tanpa Divisi -'}
              value={activeItems.division.find((d) => String(d.id) === String(form.division_id || ''))?.name || '- Tanpa Divisi -'}
              options={[
                { value: '- Tanpa Divisi -', data: { id: '' } },
                ...activeItems.division.map((d) => ({ value: d.code ? `${d.code} · ${d.name}` : d.name, data: d })),
              ]}
              onChange={(_n, _p, opt) => handleMasterFormChange('division_id', String(opt?.data?.id ?? ''))}
              placeholder="- Tanpa Divisi -"
            />
          </div>
          <div>
            <label className="label">Alamat</label>
            <input className="input" value={form.address || ''} onChange={(e) => handleMasterFormChange('address', e.target.value)} />
          </div>
          {form._isNew ? null : (
            <label className="akun-toggle flex items-center gap-2 text-[13px] font-semibold text-ink-700">
              <Checkbox checked={!!form.is_active} onCheckedChange={(value) => handleMasterFormChange('is_active', value)} />
              Aktif (muncul di dropdown)
            </label>
          )}
        </>
      ),
    },
    brand: {
      title: 'Brand',
      desc: 'Brand per principal untuk detail dokumen insentif.',
      createLabel: 'Tambah Brand',
      fields: (form) => (
        <>
          <div>
            <label className="label">Principal *</label>
            <ComboSelect
              displayValue={activeItems.principal.find((p) => String(p.id) === String(form.principal_id || ''))?.name || ''}
              value={activeItems.principal.find((p) => String(p.id) === String(form.principal_id || ''))?.name || ''}
              options={activeItems.principal.map((p) => ({ value: p.name, data: p }))}
              onChange={(_n, _p, opt) => handleMasterFormChange('principal_id', String(opt?.data?.id ?? ''))}
              placeholder="Pilih principal"
            />
          </div>
          <div>
            <label className="label">Nama Brand *</label>
            <input className="input" value={form.name} onChange={(e) => handleMasterFormChange('name', e.target.value)} required />
          </div>
          {form._isNew ? null : (
            <label className="akun-toggle flex items-center gap-2 text-[13px] font-semibold text-ink-700">
              <Checkbox checked={!!form.is_active} onCheckedChange={(value) => handleMasterFormChange('is_active', value)} />
              Aktif
            </label>
          )}
        </>
      ),
    },
    region: {
      title: 'Area / Region',
      desc: 'Daftar Parent Area / Region.',
      createLabel: 'Tambah Area',
      fields: (form) => (
        <>
          <div>
            <label className="label">Nama Area *</label>
            <input className="input" value={form.name} onChange={(e) => handleMasterFormChange('name', e.target.value)} required />
          </div>
          {form._isNew ? null : (
            <label className="akun-toggle flex items-center gap-2 text-[13px] font-semibold text-ink-700">
              <Checkbox checked={!!form.is_active} onCheckedChange={(value) => handleMasterFormChange('is_active', value)} />
              Aktif
            </label>
          )}
        </>
      ),
    },
    branch: {
      title: 'Cabang / Distributor',
      desc: 'Daftar Cabang / Distributor per Area.',
      createLabel: 'Tambah Cabang',
      fields: (form) => (
        <>
          <div>
            <label className="label">Nama Cabang *</label>
            <input className="input" value={form.name} onChange={(e) => handleMasterFormChange('name', e.target.value)} required />
          </div>
          <div className="col-span-2">
            <PickerChips
              label="Divisi"
              hint="(opsional)"
              variant="inline"
              searchPlaceholder="Cari divisi..."
              items={activeItems.division.map((d) => ({ id: d.id, name: d.code ? `${d.code} · ${d.name}` : d.name }))}
              selected={form.division_ids || (form.division_id ? [form.division_id] : [])}
              onChange={(ids) => handleMasterFormChange('division_ids', ids)}
            />
          </div>
          <div className="col-span-2">
            <PickerChips
              label="Area / Region"
              hint="(opsional)"
              variant="inline"
              searchPlaceholder="Cari area..."
              items={activeItems.region.map((r) => ({ id: r.id, name: r.name }))}
              selected={form.region_ids || (form.region_id ? [form.region_id] : [])}
              onChange={(ids) => handleMasterFormChange('region_ids', ids)}
            />
          </div>
          <div>
            <label className="label">Kode</label>
            <input className="input" value={form.code || ''} onChange={(e) => handleMasterFormChange('code', e.target.value)} />
          </div>
          <div>
            <label className="label">Kota / Wilayah</label>
            <input className="input" value={form.city || ''} onChange={(e) => handleMasterFormChange('city', e.target.value)} placeholder="Contoh: Kotabaru" />
          </div>
          <div>
            <label className="label">Alamat</label>
            <input className="input" value={form.address || ''} onChange={(e) => handleMasterFormChange('address', e.target.value)} />
          </div>
          {form._isNew ? null : (
            <label className="akun-toggle flex items-center gap-2 text-[13px] font-semibold text-ink-700">
              <Checkbox checked={!!form.is_active} onCheckedChange={(value) => handleMasterFormChange('is_active', value)} />
              Aktif
            </label>
          )}
        </>
      ),
    },
  };

  const config = tabConfig[tab];
  const items = pagedItems;

  const renderItem = (item) => {
    const isActive = item.is_active !== 0 && item.active !== 0;
    const statusText = isActive ? 'Aktif' : 'Nonaktif';
    const isDivisionExpanded = expandedDivisions.has(item.id);
    const isBranchExpanded = expandedBranches.has(item.id);

    let subtitle = '';
    let divisionPrincipals = [];
    let branchDivisions = item.divisions || [];
    let branchRegions = item.regions || [];

    if (tab === 'division') {
      divisionPrincipals = activeItems.principal.filter((p) => p.division_id === item.id);
      subtitle = `${item.code || ''}${divisionPrincipals.length ? ` · ${divisionPrincipals.length} Principal` : ''}`;
    } else if (tab === 'principal') {
      const division = activeItems.division.find((d) => d.id === item.division_id);
      subtitle = [item.code, item.address, division?.name].filter(Boolean).join(' · ');
    } else if (tab === 'brand') {
      const principal = activeItems.principal.find((p) => p.id === item.principal_id);
      subtitle = principal?.name || '';
    } else if (tab === 'branch') {
      const regionNames = branchRegions.map(r => r.name).join(', ');
      const divisionNames = branchDivisions.map(d => d.code ? `${d.code} · ${d.name}` : d.name).join(', ');
      subtitle = [item.code, item.city, item.address, regionNames || '-', divisionNames || '-'].filter(Boolean).join(' · ');
    }

    const hasDivisionPrincipals = tab === 'division' && divisionPrincipals.length > 0;
    const hasBranchRelations = tab === 'branch' && (branchDivisions.length > 0 || branchRegions.length > 0);

    return (
      <Fragment key={item.id}>
        <li
          key={item.id}
          className={`master-row-item ${hasDivisionPrincipals || hasBranchRelations ? 'clickable' : ''}`}
          onClick={(hasDivisionPrincipals || hasBranchRelations) ? () => {
            if (tab === 'division') {
              setExpandedDivisions((prev) => {
                const next = new Set(prev);
                if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                return next;
              });
            } else if (tab === 'branch') {
              setExpandedBranches((prev) => {
                const next = new Set(prev);
                if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                return next;
              });
            }
          } : undefined}
        >
          <span
            className={`master-dot ${isActive ? 'on' : ''}`}
            style={tab === 'division' && item.color ? { background: item.color } : undefined}
            aria-hidden="true"
          />
          <div className="master-main">
            <p className="master-name">{item.name}</p>
            {subtitle && <p className="master-sub">{subtitle}</p>}
          </div>
          <Badge className={`status-pill ${isActive ? 'success' : 'muted'}`}>{statusText}</Badge>
          <div className="master-actions">
            {(hasDivisionPrincipals || hasBranchRelations) && (
              <span className="expand-icon" aria-hidden="true">
                <Icon size={16}>
                  <path d={ (tab === 'division' ? isDivisionExpanded : isBranchExpanded) ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6" }/>
                </Icon>
              </span>
            )}
            <button className="text-action" onClick={(e) => { e.stopPropagation(); openEditForm(item, tab); }}>Edit</button>
            <button className="text-action" onClick={(e) => { e.stopPropagation(); toggleActive(item, tab); }}>{isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button className="text-action danger" onClick={(e) => { e.stopPropagation(); deleteMasterItem(item, tab); }}>Hapus</button>
          </div>
        </li>
        {tab === 'division' && isDivisionExpanded && divisionPrincipals.length > 0 && (
          <li key={`expand-${item.id}`} className="master-expand-row">
            <div className="master-expand-content">
              <div className="principal-mini-list">
                {divisionPrincipals.map((p) => {
                  const pActive = p.is_active !== 0 && p.active !== 0;
                  return (
                    <div key={p.id} className="principal-mini-item">
                      <span className={`mini-dot ${pActive ? 'on' : ''}`} aria-hidden="true" />
                      <div className="mini-main">
                        <span className="mini-name">{p.name}</span>
                        <span className="mini-meta">{p.code || ''}{p.address ? ` · ${p.address}` : ''}</span>
                      </div>
                      <Badge className={`status-pill ${pActive ? 'success' : 'muted'}`} size="sm">{pActive ? 'Aktif' : 'Nonaktif'}</Badge>
                    </div>
                  );
                })}
              </div>
              <InlinePrincipalForm
                division={item}
                existing={activeItems.principal}
                draft={inlinePrincipal[item.id] || { name: '', code: '' }}
                busy={inlinePrincipal[item.id]?.busy}
                onChange={(patch) => setInlinePrincipal((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] || { name: '', code: '' }), ...patch } }))}
                onSubmit={async () => {
                  const draft = inlinePrincipal[item.id] || { name: '', code: '' };
                  if (!draft.name.trim()) return;
                  setInlinePrincipal((prev) => ({ ...prev, [item.id]: { ...draft, busy: true } }));
                  try {
                    const name = draft.name.trim();
                    const linked = activeItems.principal.find((p) => p.name.toLowerCase() === name.toLowerCase());
                    if (linked) {
                      // Tautan ke principal lama: perbarui division_id-nya (status aktif/nonaktif dibiarkan)
                      await updatePrincipal(linked.id, { name: linked.name, code: linked.code || draft.code?.trim() || null, address: linked.address || null, division_id: item.id });
                    } else {
                      await createPrincipal({ name, code: draft.code?.trim() || null, address: null, division_id: item.id });
                    }
                    setInlinePrincipal((prev) => ({ ...prev, [item.id]: { name: '', code: '' } }));
                    await onRefresh();
                  } catch (e) {
                    setUserError(e.message);
                  } finally {
                    setInlinePrincipal((prev) => ({ ...prev, [item.id]: { name: prev[item.id]?.name || '', code: prev[item.id]?.code || '', busy: false } }));
                  }
                }}
              />
            </div>
          </li>
        )}
        {tab === 'branch' && isBranchExpanded && (branchDivisions.length > 0 || branchRegions.length > 0) && (
          <li key={`expand-${item.id}`} className="master-expand-row">
            <div className="master-expand-content">
              {branchDivisions.length > 0 && (
                <div className="principal-mini-list">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400 mb-1.5 px-1">Divisi</p>
                  {branchDivisions.map((d) => (
                    <div key={d.id} className="principal-mini-item">
                      <span className="mini-dot on" aria-hidden="true" />
                      <div className="mini-main">
                        <span className="mini-name">{d.code ? `${d.code} · ${d.name}` : d.name}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {branchRegions.length > 0 && (
                <div className="principal-mini-list">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400 mb-1.5 px-1">Area / Region</p>
                  {branchRegions.map((r) => (
                    <div key={r.id} className="principal-mini-item">
                      <span className="mini-dot on" aria-hidden="true" />
                      <div className="mini-main">
                        <span className="mini-name">{r.name}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </li>
        )}
      </Fragment>
    );
  };

  // ---------- Akun section ----------

  // ---------- Jabatan User (positions) section ----------
  const renderPositionsSection = () => (
    <>
      <section className="content-card info-card">
        {/* Judul tab sudah ada di header halaman; di sini hanya aksi supaya tidak dobel. */}
        {!posForm && (
          <div className="mb-5 flex flex-wrap items-center justify-end gap-2">
            <Button className="button primary" onClick={() => openPosForm()}>
              <Icon size={15}><path d="M12 5v14M5 12h14"/></Icon> Tambah Jabatan
            </Button>
          </div>
        )}

        {!posForm && (
          <div className="pos-branches">
            {positions.length ? (
              <>
                {(() => {
                  const shown = new Set();
                  const byBranchName = new Map();
                  positions.forEach((p) => {
                    if (shown.has(p.id)) return;
                    shown.add(p.id);
                    const branchIds = p.branch_ids || [];
                    const branch = branchIds.length > 0
                      ? masterData.branches.find((b) => b.id === branchIds[0]) || null
                      : null;
                    const name = branch ? branch.name : 'Tanpa Cabang';
                    const region = branch ? masterData.regions.find((r) => r.id === branch.region_id)?.name || '' : '';
                    if (!byBranchName.has(name)) byBranchName.set(name, []);
                    byBranchName.get(name).push({ p, branch, region });
                  });
                  // Urut: per wilayah (KALSEL dulu, lalu KALTIM/KALTENG/KALTARA,
                  // sisanya alfabetis), cabang di dalamnya berurut angka di
                  // belakang nama (JAYA 1, JAYA 2, JAYA 3).
                  const branchNum = (n) => {
                    const m = String(n).match(/(\d+)\s*$/);
                    return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
                  };
                  const REGION_URUT = ['KALIMANTAN SELATAN', 'KALIMANTAN TIMUR', 'KALIMANTAN TENGAH', 'KALIMANTAN UTARA'];
                  const regionRank = (r) => {
                    const i = REGION_URUT.indexOf(String(r || '').trim().toUpperCase());
                    return i === -1 ? REGION_URUT.length : i;
                  };
                  const cabangTerurut = Array.from(byBranchName.entries())
                    .map(([name, list]) => ({ name, list, region: list[0]?.region || '' }))
                    .sort((a, b) => regionRank(a.region) - regionRank(b.region)
                      || String(a.region).localeCompare(String(b.region))
                      || branchNum(a.name) - branchNum(b.name)
                      || a.name.localeCompare(b.name));
                  // Kelompokkan per wilayah tanpa mengubah urutan di atas.
                  const perRegion = [];
                  cabangTerurut.forEach((c) => {
                    const last = perRegion[perRegion.length - 1];
                    if (last && last.region === c.region) last.items.push(c);
                    else perRegion.push({ region: c.region, items: [c] });
                  });
                  return perRegion.map((grp) => (
                    <Fragment key={grp.region || 'tanpa-wilayah'}>
                      <h3 className="mt-4 mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-400 first:mt-0">{grp.region || 'Tanpa Wilayah'}</h3>
                      {grp.items.map(({ name: branchName, list: branchPositions }) => {
                    const collapsed = !expandedBranches.has(branchName);
                    const toggleBranch = () => {
                      const next = new Set(expandedBranches);
                      if (next.has(branchName)) next.delete(branchName);
                      else next.add(branchName);
                      setExpandedBranches(next);
                    };
                    const branchObj = branchPositions[0]?.branch;
                    const regionName = branchPositions[0]?.region || '';
                    const regionSpan = regionName ? <span className="text-[10px] text-ink-500 ml-2">{regionName}</span> : null;
                    const goToCabang = () => {
                      setTab('branch');
                      setMasterSearch(branchName);
                      setMasterPage(1);
                      navigate(`/master?tab=branch&search=${encodeURIComponent(branchName)}`);
                    };
                    return (
                      <div key={branchName} className={`pos-branch${collapsed ? '' : ' open'}`}>
                        <div className="flex items-center justify-between">
                          <button type="button" className="pos-branch-head" onClick={toggleBranch} aria-expanded={!collapsed}>
                            <span className="pos-branch-chevron"><Icon size={16}><path d="M9 18l6-6-6-6" /></Icon></span>
                            <span className="pos-branch-name">{branchName}{regionSpan}</span>
                          </button>
                          <span className="pos-branch-count">{branchPositions.length} jabatan</span>
                        </div>
                        {!collapsed && (
                          <div className="pos-branch-body">
                            {branchPositions.map(({ p, branch, region }) => {
                              return (
                                <PositionRow
                                  key={p.id}
                                  p={p}
                                  positions={positions}
                                  onEdit={() => openPosForm(p)}
                                  onToggle={() => togglePosActive(p)}
                                  onDelete={() => removePosition(p.id)}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                      })}
                    </Fragment>
                  ));
                })()}
              </>
            ) : <p className="text-center py-8 text-[13px] text-ink-400">Belum ada jabatan. Klik "Tambah Jabatan" untuk mulai.</p>}
          </div>
        )}
        {posForm && (
          <div className="modal-overlay" onClick={closePosForm}>
            <div className="modal-content modal-wide" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>{posForm._isNew ? 'Tambah Jabatan' : 'Edit Jabatan'}</h3>
                <button className="icon-button" onClick={closePosForm} aria-label="Tutup"><Icon size={18}><path d="M18 6L6 18M6 6l12 12"/></Icon></button>
              </div>
              <form onSubmit={savePosForm} className="form-grid p-4">
                <div>
                  <label className="text-[13px] font-semibold">Jabatan *</label>
                  <div className="mt-1">
                    <ComboSelect
                      displayValue={{ BM: 'BM (Bisnis Manager)', SPV: 'SPV (Supervisor)', SALES: 'SALES' }[posForm.position_type] || ''}
                      value={{ BM: 'BM (Bisnis Manager)', SPV: 'SPV (Supervisor)', SALES: 'SALES' }[posForm.position_type] || ''}
                      options={[
                        { value: 'BM (Bisnis Manager)', data: { type: 'BM' } },
                        { value: 'SPV (Supervisor)', data: { type: 'SPV' } },
                        { value: 'SALES', data: { type: 'SALES' } },
                      ]}
                      onChange={(_n, _p, opt) => {
                        const nextType = opt?.data?.type || 'BM';
                        setPosForm({ ...posForm, position_type: nextType, parent_position_id: '', criteria_ids: presetCriteriaIds(nextType, criteria) });
                      }}
                      placeholder="Pilih jabatan"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[13px] font-semibold">Nama *</label>
                  <input className="input w-full mt-1" value={posForm.name} onChange={(e) => setPosForm({ ...posForm, name: e.target.value })} required placeholder="Nama lengkap" />
                </div>
                <div>
                  <label className="text-[13px] font-semibold">Tanggal Masuk (opsional)</label>
                  <input className="input w-full mt-1" type="date" value={posForm.join_date} onChange={(e) => setPosForm({ ...posForm, join_date: e.target.value })} />
                </div>
                <div>
                  <label className="text-[13px] font-semibold">Kode Sales</label>
                  <input className="input w-full mt-1" value={posForm.sales_code || ''} onChange={(e) => setPosForm({ ...posForm, sales_code: e.target.value })} placeholder="Contoh: 11111" />
                </div>
                {/* Cabang opsional; begitu dipilih, atasan hanya dari cabang itu. */}
                <div className="col-span-2">
                  <PickerChips
                    label="Cabang / Distributor"
                    hint="(opsional)"
                    variant="inline"
                    searchPlaceholder="Cari cabang... (mis. Banjarmasin, Kapuas)"
                    items={branchItems}
                    selected={posForm.branch_ids}
                    onChange={changePosBranches}
                  />
                </div>
                {posForm.position_type !== 'BM' && (
                  <div>
                    <label className="text-[13px] font-semibold">{posForm.position_type === 'SPV' ? 'Atasan BM' : 'Atasan SPV'} (opsional)</label>
                    <div className="mt-1">
                      <ComboSelect
                        displayValue={getParentOptions(posForm.position_type).find((p) => String(p.id) === String(posForm.parent_position_id || ''))?.name || 'Tanpa atasan'}
                        value={getParentOptions(posForm.position_type).find((p) => String(p.id) === String(posForm.parent_position_id || ''))?.name || 'Tanpa atasan'}
                        options={[
                          { value: 'Tanpa atasan', data: { id: '' } },
                          ...getParentOptions(posForm.position_type).map((p) => ({ value: `${p.name} (${p.position_type})`, hint: branchLabelOf(p), data: p })),
                        ]}
                        onChange={(_n, _p, opt) => setPosForm({ ...posForm, parent_position_id: String(opt?.data?.id ?? '') })}
                        placeholder="Tanpa atasan"
                      />
                    </div>
                  </div>
                )}
                {/* Kriteria per jabatan: checkbox terpilih menentukan kriteria
                    yang tampil untuk jabatan ini (BM/SPV/Sales berbeda preset-nya). */}
                <div className="col-span-2">
                  <label className="text-[13px] font-semibold">Kriteria Dokumen</label>
                  <p className="text-[11px] text-ink-500 mt-0.5">
                    Centang kriteria yang berlaku untuk jabatan ini ({posForm.position_type}). Kriteria berbeda per jenis: BM menilai cabang, SPV menilai timnya, Sales dinilai lengkap.
                  </p>
                  <div className="flex gap-1.5 mt-1 mb-2">
                    <Button type="button" className="button secondary text-[11px] px-2 py-1" onClick={() => setPosForm({ ...posForm, criteria_ids: presetCriteriaIds(posForm.position_type, criteria) })}>Sesuai Jabatan</Button>
                    <Button type="button" className="button secondary text-[11px] px-2 py-1" onClick={() => setPosForm({ ...posForm, criteria_ids: criteria.map((c) => c.id) })}>Semua</Button>
                    <Button type="button" className="button secondary text-[11px] px-2 py-1" onClick={() => setPosForm({ ...posForm, criteria_ids: [] })}>Kosongkan</Button>
                  </div>
                  <div className="max-h-[200px] overflow-y-auto border border-slate-200 rounded-xl p-3 space-y-2">
                    {criteria.map((c) => {
                      const checked = posForm.criteria_ids.includes(c.id);
                      return (
                        <label key={c.id} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[12px] cursor-pointer transition ${checked ? 'bg-brand-50 border-brand-600 text-brand-800 font-semibold' : 'bg-white border-slate-200 text-ink-700 hover:bg-slate-50'}`}>
                          <input type="checkbox" checked={checked} onChange={(e) => { if (e.target.checked) setPosForm({ ...posForm, criteria_ids: [...posForm.criteria_ids, c.id] }); else setPosForm({ ...posForm, criteria_ids: posForm.criteria_ids.filter((id) => id !== c.id) }); }} className="sr-only" />
                          {c.label} {c.target_unit ? <span className="text-[11px] text-ink-500">({c.target_unit})</span> : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
                {posError && <p className="form-error col-span-2" role="alert">{posError}</p>}
                <div className="flex justify-end gap-2 pt-2 col-span-2">
                  <Button type="button" className="button" onClick={closePosForm}>Batal</Button>
                  <Button type="submit" className="button primary" disabled={posBusy}>{posBusy ? 'Menyimpan...' : 'Simpan'}</Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </section>
    </>
  );


  return (
    <>
      {isMasterTab && !masterForm && userError && <p className="form-error" role="alert">{userError}</p>}

      {unknownSalesmen.length > 0 && (
        <section className="content-card info-card mb-4" aria-label="Salesman belum terdaftar">
          <div className="section-heading">
            <div>
              <h2>Salesman Belum Terdaftar</h2>
              <p>Nama dari file upload officer yang belum ada sebagai jabatan SALES di Master Data. Buat jabatannya di tab Jabatan User — salesman ini lalu hilang dari daftar.</p>
            </div>
            <span className="console-count">{unknownSalesmen.length}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th>Nama (file)</th>
                  <th>Kode</th>
                  <th>Wilayah</th>
                  <th>Area</th>
                  <th>Cabang</th>
                  <th>Kemunculan</th>
                  <th>Terakhir</th>
                  <th>Oleh</th>
                  <th aria-label="Aksi" />
                </tr>
              </thead>
              <tbody>
                {unknownSalesmen.map((u) => (
                  <tr key={u.id}>
                    <td className="cell-main">{u.name}</td>
                    <td>{u.code || '-'}</td>
                    <td>{u.wilayah || '-'}</td>
                    <td>{u.area_name || '-'}</td>
                    <td>{u.branch_name || '-'}</td>
                    <td className="num right">{u.occurrences}</td>
                    <td>{u.last_seen_at ? new Date(u.last_seen_at).toLocaleDateString('id-ID') : '-'}</td>
                    <td>{u.uploaded_by || '-'}</td>
                    <td className="whitespace-nowrap">
                      <button type="button" className="text-button" onClick={() => copyUnknownName(u.name)}>Salin</button>
                      {' · '}
                      <button type="button" className="text-button danger" onClick={() => removeUnknown(u.id)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="content-card info-card">
        <div className="section-heading heading-with-action">
          <div>
            <h2>{config ? config.title : tab === 'users' ? 'Akun' : tab === 'positions' ? 'Jabatan User' : tab === 'access' ? 'Akses Halaman' : 'Kriteria Dokumen'}</h2>
            <p>{config ? config.desc : tab === 'users' ? 'Buat akun officer atau observer dengan akses cabang, kelola status aktif dan nonaktifnya.' : tab === 'positions' ? 'Kelola jabatan BM, SPV, dan SALES dalam tree per cabang. Nama dengan (BM) berarti jabatan BM, dan singkatan cabang diambil dari huruf depan nama.' : tab === 'access' ? 'Atur halaman yang boleh dibuka tiap role. Data Master tetap khusus superadmin.' : 'Centang kriteria per jenis jabatan lalu tekan Terapkan. Label tersimpan sebagai snapshot saat Draft dibuat.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>Unduh Template</Button>
            <Button size="sm" onClick={() => importFileRef.current?.click()} disabled={importBusy}>{importBusy ? 'Mengimpor...' : 'Import Excel'}</Button>
            <input ref={importFileRef} type="file" accept=".xlsx" className="hidden" onChange={handleImportFile} aria-label="Pilih file Excel untuk import data master" />
          </div>
        </div>
        <Tabs value={tab} onValueChange={(v) => { setTab(v); closeMasterForm(); }}>
          <TabsList className="master-tabs" aria-label="Sub-tab data master">
            {masterTabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className={tab === t.key ? 'active' : ''}>{t.icon} {t.label} <span className="console-count">{tabCount(t.key)}</span></TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {tab === 'users' ? <UsersSection editingUser={editingUser} createUserOpen={createUserOpen} onOpenCreate={() => setCreateUserOpen(true)} masterSearch={masterSearch} onSearch={(v) => { setMasterSearch(v); setMasterPage(1); }} onCancelEdit={cancelEdit} onSubmitUser={submitUser} usernameRef={usernameRef} form={form} setForm={setForm} branchItems={branchItems} userError={userError} masterBusy={masterBusy} users={data.users} onEdit={startEdit} onRemove={removeUser} /> : tab === 'positions' ? renderPositionsSection() : tab === 'access' ? <AccessSection pageAccessError={pageAccessError} pageAccessData={pageAccessData} togglePageAccess={togglePageAccess} pageAccessSaving={pageAccessSaving} loadPageAccess={loadPageAccess} /> : tab === 'criteria' ? <CriteriaSection criteria={criteria} saveCriteria={saveCriteria} trash={trashCriteria} onDelete={deleteCriteriaItem} onRestore={restoreCriteriaItem} onAdd={addCriteriaItem} positions={positions} onApplyPreset={applyCriteriaPresetToType} applyingType={applyingType} /> : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input type="text" className="input flex-1 min-w-[200px]" placeholder="Cari nama, kode, alamat…" value={masterSearch} onChange={(e) => { setMasterSearch(e.target.value); setMasterPage(1); }} />
              <Button className="button primary whitespace-nowrap" onClick={() => openCreateForm(tab)}>
                <Icon size={15}><path d="M12 5v14M5 12h14"/></Icon> {config.createLabel}
              </Button>
            </div>

            <ul className="master-table">
              <li className="master-table-head" aria-hidden="true">
                <span />
                <span>Nama</span>
                <span>Status</span>
                <span>Aksi</span>
              </li>
              {items.length ? items.map(renderItem) : (
                <li className="px-4 py-10 text-center text-[13px] text-ink-400">
                  {masterSearch ? 'Tidak ada data yang cocok dengan pencarian.' : 'Belum ada data.'}
                </li>
              )}
            </ul>

            {masterForm && masterForm._tab === tab && (
              <div className="modal-overlay" onClick={closeMasterForm}>
                <div className="modal-content modal-wide" onClick={(e) => e.stopPropagation()}>
                  <div className="modal-header">
                    <h3>{masterForm._isNew ? `Tambah ${config.title}` : `Edit ${config.title}`}</h3>
                    <button className="icon-button" onClick={closeMasterForm} aria-label="Tutup"><Icon size={18}><path d="M18 6L6 18M6 6l12 12"/></Icon></button>
                  </div>
                  <form onSubmit={saveMasterForm} className="form-grid p-3">
                    {config.fields(masterForm)}
                    {userError && <p className="form-error col-span-full" role="alert">{userError}</p>}
                    <div className="sticky bottom-0 z-10 -mx-3 -mb-3 mt-1 flex justify-end gap-2 border-t border-[var(--line)] bg-white px-3 py-2.5 col-span-full">
                      <Button type="button" className="button" onClick={closeMasterForm}>Batal</Button>
                      <Button type="submit" className="button primary" disabled={masterBusy}>{masterBusy ? 'Menyimpan...' : 'Simpan'}</Button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {importReport && (
          <div className="modal-overlay" onClick={() => setImportReport(null)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>Hasil Import Excel</h3>
                <button className="icon-button" onClick={() => setImportReport(null)} aria-label="Tutup"><Icon size={18}><path d="M18 6L6 18M6 6l12 12" /></Icon></button>
              </div>
              <div className="p-4 space-y-3 max-h-[60vh] overflow-y-auto">
                {importReport.error ? (
                  <p className="form-error" role="alert">{importReport.error}</p>
                ) : (
                  <>
                    <p className="text-[13px]">
                      Berhasil dibuat: <strong>{importReport.totals?.created ?? 0}</strong>
                      {' '}· Dilewati (sudah ada): <strong>{importReport.totals?.skipped ?? 0}</strong>
                      {' '}· Error: <strong>{importReport.totals?.errors ?? 0}</strong>
                    </p>
                    {Object.entries(importReport.sheets || {}).map(([sheet, s]) => (
                      <div key={sheet}>
                        <p className="text-[12.5px] font-semibold">{sheet}: dibuat {s.created}, dilewati {s.skipped}{s.errors?.length ? `, error ${s.errors.length}` : ''}</p>
                        {s.errors?.length > 0 && (
                          <ul className="text-[12px] text-red-600 list-disc pl-5">
                            {s.errors.map((er, i) => <li key={i}>Baris {er.row}: {er.message}</li>)}
                          </ul>
                        )}
                      </div>
                    ))}
                  </>
                )}
                <div className="flex justify-end pt-2">
                  <Button onClick={() => setImportReport(null)}>Tutup</Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

