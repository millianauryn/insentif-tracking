import { useEffect, useId, useMemo, useState, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { toApiPeriod, fromApiPeriod } from '../lib/period';
import { fmtNum, fmtMoney0, fmtPct } from '../lib/format';

import { docPeriodLabel, docMatchesSpv } from '../lib/docFilters';
import { docMatchesScope, docMatchesPeriodeRange, docPosition, positionBranchId, salesDisplay, sortDocsByHierarchy } from '../lib/docHierarchy';
import { branchRegionIds } from '../lib/orgTree';
import { isPositionActive } from '../lib/positionFilters';
import MonthPicker from '../components/MonthPicker';
import ComboSelect from '../components/ComboSelect';
import { downloadExcel, errMsg, getDocument, getDocumentHistory } from '../api';
import ListPager from '../components/ListPager';
import { FullDocPreview, HistoryBlock, principalList } from './DocPreview';
import { RolePill, TopFilterBar, SidebarHeader, DocumentCard } from './InsetifParts';
import { canCreateDocument } from '../access';
import { Search, ChevronLeft, ChevronRight, Plus, Loader2, FolderOpen, Download, SlidersHorizontal, X, Calendar, MapPin, Package, Building2, ArrowLeft, ChartLine } from 'lucide-react';



const childrenOf = (positions, id) => positions.filter((p) => p.parent_position_id === id);
const parentOf = (positions, p) => positions.find((x) => x.id === p.parent_position_id);

// Hanya satu layout (desktop/mobile) yang dirender sesuai breakpoint lg,
// bukan dua pohon yang disembunyikan CSS.
function useIsMobile() {
  const query = '(max-width: 1023px)';
  const [matches, setMatches] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    onChange(mq);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}


const FILTERS_KEY = 'insetif-filters';
const loadSavedFilters = () => {
  try { return JSON.parse(window.sessionStorage.getItem(FILTERS_KEY)) || {}; } catch { return {}; }
};
const saveFilters = (filters) => {
  try { window.sessionStorage.setItem(FILTERS_KEY, JSON.stringify(filters)); } catch { /* storage penuh/diblokir: filter tetap jalan di sesi ini */ }
};
const clearSavedFilters = () => {
  try { window.sessionStorage.removeItem(FILTERS_KEY); } catch { /* abaikan */ }
};

export default function Insetif({
  documents,
  setDocuments,
  onRefresh,
  positions = [],
  masterData = {},
  onLoad,
  onDelete,
  onNewDoc,
}) {
  const toast = useToast();
  const positionByName = useMemo(() => new Map(positions.map((p) => [p.name, p])), [positions]);
  const { user } = useAuth();
  const isDraft = (s) => String(s).toLowerCase() !== 'final';
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const nameParam = searchParams.get('name') || '';
  const openDocParam = searchParams.get('openDoc') || searchParams.get('id') || '';
  // Drill-down dari Dashboard/Grafik membawa cabang, sales, dan periode lewat URL.
  const periodeParam = searchParams.get('periode') || '';
  const cabangParam = searchParams.get('cabang') || '';
  const salesIdParam = searchParams.get('salesId') || '';
  const salesNameParam = searchParams.get('salesName') || '';
  // Asal drill-down dibawa lewat URL supaya tahan refresh:
  // origin=dashboard (dari Grafik Total) atau origin=analisa (dari grafik sales).
  const originParam = searchParams.get('origin');
  const drillOrigin = originParam ? {
    from: originParam === 'dashboard' ? 'dashboard' : 'analisa',
    cabang: searchParams.get('cabang') || '',
    salesId: searchParams.get('salesId') || '',
    salesName: searchParams.get('salesName') || '',
    periodeLabel: searchParams.get('periode') || '',
    divisi: searchParams.get('divisi') || '',
    jabatan: searchParams.get('jabatan') || '',
  } : null;

  // Filter states
  // Filter bertahan saat pindah halaman (sessionStorage per tab); hanya tombol
  // Reset yang mengosongkannya. URL ?name= tetap menang bila ada.
  const [savedFilters] = useState(loadSavedFilters);
  const isMobile = useIsMobile();
  const [search, setSearch] = useState(savedFilters.search || nameParam);
  const [areaId, setAreaId] = useState(savedFilters.areaId || '');
  const [branchId, setBranchId] = useState(cabangParam || savedFilters.branchId || '');
  const [divisionId, setDivisionId] = useState(savedFilters.divisionId || '');
  const [principalFilter, setPrincipalFilter] = useState(savedFilters.principalFilter || '');
  const [spvId, setSpvId] = useState(savedFilters.spvId || '');
  const [salesId, setSalesId] = useState(salesIdParam || savedFilters.salesId || '');
  const [periodStart, setPeriodStart] = useState(periodeParam ? (fromApiPeriod(periodeParam) || '') : (savedFilters.periodStart || ''));
  const [periodEnd, setPeriodEnd] = useState(periodeParam ? (fromApiPeriod(periodeParam) || '') : (savedFilters.periodEnd || ''));

  // UI states
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [activeDocId, setActiveDocId] = useState(null);
  const [detailClosed, setDetailClosed] = useState(false);
  const [exportMode, setExportMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [fullDoc, setFullDoc] = useState(null);
  const [fullLoading, setFullLoading] = useState(false);

  const listRef = useRef(null);
  const detailRef = useRef(null);
  const selectedItemRef = useRef(null);
  const cardRefs = useRef(new Map());

  // Simpan filter tiap berubah agar tidak hilang saat halaman lain dibuka.
  useEffect(() => {
    saveFilters({ search, areaId, branchId, divisionId, principalFilter, spvId, salesId, periodStart, periodEnd });
  }, [search, areaId, branchId, divisionId, principalFilter, spvId, salesId, periodStart, periodEnd]);

  // Nama sales dari URL (drill grafik) dipetakan ke id jabatan.
  useEffect(() => {
    if (!salesNameParam || !positions.length) return;
    const pos = positions.find((p) => p.name === salesNameParam);
    if (pos) setSalesId(String(pos.id));
  }, [salesNameParam, positions]);

  // Initialize filters from URL params
  useEffect(() => {
    if (!nameParam || !positions.length) return;
    const target = positions.find((p) => p.name === nameParam);
    if (!target) return;
    if (target.position_type === 'BM') {
      setAreaId(''); setBranchId(''); setDivisionId(''); setSpvId(''); setSalesId('');
    } else if (target.position_type === 'SPV') {
      setSpvId(String(target.id));
      setSalesId('');
    } else {
      setSalesId(String(target.id));
      const spv = parentOf(positions, target);
      if (spv) setSpvId(String(spv.id));
    }
  }, [nameParam, positions]);

  // Open doc from dashboard: ambil langsung dari API (daftar dokumen belum tentu termuat),
  // lalu samakan periode filter dengan periode dokumen ini agar dokumennya tampil di daftar.
  useEffect(() => {
    if (!openDocParam) return undefined;
    let cancelled = false;
    getDocument(openDocParam)
      .then((r) => {
        if (cancelled) return;
        const doc = r.document;
        setDocuments((cur) => (cur.some((d) => String(d.id) === String(doc.id)) ? cur : [doc, ...cur]));
        setDetailClosed(false);
        setActiveDocId(Number(openDocParam));
        setPeriodStart(fromApiPeriod(doc.period) || '');
        setPeriodEnd(fromApiPeriod(doc.period_end || doc.period) || '');
      })
      .catch((err) => { if (!cancelled) toast('error', errMsg(err)); });
    return () => { cancelled = true; };
  }, [openDocParam, setDocuments, toast]);

  // Sidebar width events
  useEffect(() => {
    if (activeDocId) window.dispatchEvent(new Event('insetif-narrow'));
    else window.dispatchEvent(new Event('insetif-expand'));
  }, [activeDocId]);

  // Load full document
  useEffect(() => {
    if (!activeDocId) {
      setFullDoc(null);
      return;
    }
    let cancelled = false;
    setFullLoading(true);
    getDocument(activeDocId)
      .then((r) => { if (!cancelled) setFullDoc(r.document); })
      .catch((err) => { if (!cancelled) { setFullDoc(null); toast('error', errMsg(err)); } })
      .finally(() => { if (!cancelled) setFullLoading(false); });
    return () => { cancelled = true; };
  }, [activeDocId, toast]);

  // Filter options
  const branches = useMemo(() => masterData.branches || [], [masterData.branches]);
  const areaOptions = useMemo(() => masterData.regions || [], [masterData.regions]);
  const divisionOptions = useMemo(() => masterData.divisions || [], [masterData.divisions]);
  const divisionNameById = useMemo(
    () => new Map(divisionOptions.map((d) => [String(d.id), d.name])),
    [divisionOptions],
  );
  const branchNameById = useMemo(
    () => new Map(branches.map((b) => [String(b.id), b.name])),
    [branches],
  );
  const branchOptions = useMemo(
    () => areaId ? branches.filter((b) => branchRegionIds(b).includes(Number(areaId))) : branches,
    [areaId, branches],
  );
  const inScope = (p) => {
    const bid = Number(positionBranchId(p, positions) || 0);
    if (!bid) return true;
    return branchId
      ? Number(branchId) === bid
      : !areaId || branchOptions.some((b) => Number(b.id) === bid);
  };
  // Jabatan nonaktif tidak ditawarkan sebagai pilihan SPV/sales (tetap ada di DB
  // dan dokumen lama tetap tampil lewat positionByName).
  const spvOptions = positions.filter((p) => p.position_type === 'SPV' && isPositionActive(p) && inScope(p));
  const salesScope = spvId ? childrenOf(positions, Number(spvId)) : positions.filter(inScope);
  const salesOptions = salesScope.filter((p) => p.position_type === 'SALES' && isPositionActive(p));

  const startApi = periodStart ? toApiPeriod(periodStart) : '';
  const endApi = periodEnd ? toApiPeriod(periodEnd) : '';
  const hasPeriod = !!(startApi && endApi && endApi >= startApi);

  // Periode pertama kali lengkap: tampilkan daftar, jangan buka detail otomatis.
  const closeDetailOnFirstPeriod = (nextStart, nextEnd) => {
    if (periodStart && periodEnd) return;
    if (nextStart && nextEnd) {
      setDetailClosed(true);
      setActiveDocId(null);
    }
  };
  const updatePeriodStart = (value) => {
    closeDetailOnFirstPeriod(value, periodEnd);
    setPeriodStart(value);
  };
  const updatePeriodEnd = (value) => {
    closeDetailOnFirstPeriod(periodStart, value);
    setPeriodEnd(value);
  };

  // Filtered & sorted documents
  const visibleDocs = useMemo(() => {
    if (!hasPeriod) return [];
    let rows = documents.filter((d) => docMatchesScope(d, { areaId, branchId }, { positions, branches, positionByName }));
    if (divisionId) {
      const name = divisionNameById.get(String(divisionId));
      rows = rows.filter((d) => (
        (d.division_id && String(d.division_id) === String(divisionId))
        || (name && String(d.divisi || '').toLowerCase() === name.toLowerCase())
      ));
    }
    if (principalFilter) {
      const key = String(principalFilter).toLowerCase();
      rows = rows.filter((d) => String(d.principal_names || '')
        .toLowerCase().split(',').map((s) => s.trim()).includes(key));
    }
    if (salesId) {
      const s = positions.find((p) => p.id === Number(salesId));
      if (s) rows = rows.filter((d) => d.salesman === s.name || d.salesman_position_id === s.id);
    } else if (spvId) {
      const names = childrenOf(positions, Number(spvId)).map((p) => p.name);
      rows = rows.filter((d) => docMatchesSpv(d, spvId, names));
    }
    rows = rows.filter((d) => docMatchesPeriodeRange(d, startApi, endApi));
    const q = search.trim().toLowerCase();
    if (q) {
      rows = rows.filter((d) =>
        `${d.salesman || ''} ${d.product || ''} ${d.divisi || ''} ${docPeriodLabel(d)}`.toLowerCase().includes(q),
      );
    }
    return sortDocsByHierarchy(rows, positions, positionByName);
  }, [documents, positions, positionByName, branches, areaId, branchId, divisionId, divisionNameById, principalFilter, salesId, spvId, startApi, endApi, hasPeriod, search]);

  // Reset to page 1 on filter change
  useEffect(() => { setPage(1); }, [search, areaId, branchId, divisionId, spvId, salesId, periodStart, periodEnd]);

  // Auto-select first document when filter results change or on initial load.
  // Setelah tombol Kembali, biarkan daftar tetap tanpa dokumen aktif.
  useEffect(() => {
    if (visibleDocs.length === 0) {
      if (activeDocId) {
        setDetailClosed(true);
        setActiveDocId(null);
      }
      return;
    }
    if (detailClosed) return;
    if (!activeDocId) {
      setActiveDocId(visibleDocs[0].id);
    } else if (!visibleDocs.some((d) => d.id === activeDocId)) {
      setActiveDocId(visibleDocs[0].id);
    }
  }, [visibleDocs, activeDocId, detailClosed]);

  // Scroll selected item into view
  useEffect(() => {
    const ref = cardRefs.current.get(activeDocId);
    if (ref?.current) {
      ref.current.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activeDocId]);

  const resetFilters = useCallback(() => {
    clearSavedFilters();
    setSearch(''); setAreaId(''); setBranchId(''); setDivisionId(''); setPrincipalFilter(''); setSpvId(''); setSalesId('');
    setPeriodStart(''); setPeriodEnd('');
    setDetailClosed(true);
    setActiveDocId(null);
    setCheckedIds([]);
    setExportMode(false);
  }, []);

  useEffect(() => {
    const tp = Math.ceil(visibleDocs.length / limit) || 1;
    if (page > tp) setPage(tp);
  }, [visibleDocs.length, limit, page]);

  const paginatedDocs = useMemo(() => {
    const start = (page - 1) * limit;
    return visibleDocs.slice(start, start + limit);
  }, [visibleDocs, page, limit]);

  const totalPages = Math.ceil(visibleDocs.length / limit) || 1;

  const pageIds = paginatedDocs.map((d) => d.id);
  const allPageChecked = pageIds.length > 0 && pageIds.every((id) => checkedIds.includes(id));
  const toggleCheck = (id) => setCheckedIds((prev) => (
    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
  ));
  const togglePage = () => setCheckedIds((prev) => {
    const next = new Set(prev);
    pageIds.forEach((id) => (allPageChecked ? next.delete(id) : next.add(id)));
    return [...next];
  });
  const startExport = () => {
    setExportMode(true);
    setCheckedIds([]);
  };
  const cancelExport = () => {
    setExportMode(false);
    setCheckedIds([]);
  };
  const exportSelected = async () => {
    if (!exportMode) {
      startExport();
      return;
    }
    if (!checkedIds.length || exporting) return;
    setExporting(true);
    try {
      await downloadExcel(checkedIds);
      toast('success', `${checkedIds.length} dokumen diekspor ke Excel.`);
      setExportMode(false);
      setCheckedIds([]);
    } catch (err) {
      toast('error', errMsg(err));
    } finally {
      setExporting(false);
    }
  };

  // Load history when doc opens
  useEffect(() => {
    if (!activeDocId) {
      setHistoryData(null);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryData(null);
    setHistoryLoading(true);
    getDocumentHistory(activeDocId)
      .then(({ history }) => { if (!cancelled) setHistoryData(history || []); })
      .catch((err) => { if (!cancelled) { setHistoryData([]); toast('error', errMsg(err)); } })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [activeDocId, toast]);

  const activeDoc = documents.find((d) => d.id === activeDocId);
  const activeSalesDisplay = activeDoc ? salesDisplay(activeDoc, positions, positionByName) : { code: '-', name: '-' };
  const activeBranchId = activeDoc ? positionBranchId(docPosition(activeDoc, positions, positionByName), positions) : null;
  const activeBranchName = activeBranchId ? (branchNameById.get(String(activeBranchId)) || '') : '';
  const canEditDoc = !!activeDoc && ['officer', 'superadmin'].includes(user?.role);
  const canCreateDoc = canCreateDocument(user);

  // Buka grafik individual untuk satu dokumen (dipakai tombol kembali dan banner).
  const openSalesChart = (doc) => {
    if (!doc) return;
    const pos = positionByName.get(doc.salesman);
    const bid = positionBranchId(pos, positions);
    const month = Math.max(0, Number(String(doc.period || '').slice(5, 7)) - 1);
    const q = new URLSearchParams({ sales: doc.salesman || '', bulan: String(Number.isFinite(month) ? month : 0) });
    if (bid) q.set('cabang', String(bid));
    navigate(`/analisa/grafik-omzet?${q.toString()}`);
  };

  // Tombol "Kembali ke Grafik", 4 prioritas:
  // 1) dari Dashboard -> grafik total; 2) dokumen aktif -> grafik sales+bulan;
  // 3) asal analisa -> grafik dengan cabang/sales asal; 4) fallback grafik.
  const backToGrafik = () => {
    if (drillOrigin?.from === 'dashboard') {
      const q = new URLSearchParams({ openTotalChart: '1' });
      if (drillOrigin.cabang) q.set('cabang', drillOrigin.cabang);
      if (drillOrigin.divisi) q.set('divisi', drillOrigin.divisi);
      if (drillOrigin.jabatan) q.set('jabatan', drillOrigin.jabatan);
      navigate(`/analisa/grafik-omzet?${q.toString()}`);
      return;
    }
    if (activeDoc) { openSalesChart(activeDoc); return; }
    if (drillOrigin?.from === 'analisa') {
      const q = new URLSearchParams();
      if (drillOrigin.cabang) q.set('cabang', drillOrigin.cabang);
      if (drillOrigin.salesName) q.set('sales', drillOrigin.salesName);
      navigate(`/analisa/grafik-omzet${q.toString() ? `?${q.toString()}` : ''}`);
      return;
    }
    navigate('/analisa/grafik-omzet');
  };
  const fromDashboard = drillOrigin?.from === 'dashboard';
  // Dari Dashboard: tombol header membuka grafik sales dokumen aktif;
  // tombol banner yang kembali ke grafik total.
  const backLabel = fromDashboard ? 'Grafik Sales Ini' : 'Kembali ke Grafik';
  const backTitle = fromDashboard
    ? (activeDoc ? `Buka grafik ${activeDoc.salesman || 'sales'} (${docPeriodLabel(activeDoc)})` : 'Pilih dokumen untuk membuka grafik sales')
    : activeDoc
      ? `Kembali ke grafik ${activeDoc.salesman || 'sales'} (${docPeriodLabel(activeDoc)})`
      : 'Kembali ke grafik Analisa Dokumen';
  const backAction = fromDashboard ? () => openSalesChart(activeDoc) : backToGrafik;
  const backButton = (extra = '') => (
    <button
      type="button"
      onClick={backAction}
      disabled={fromDashboard && !activeDoc}
      title={backTitle}
      aria-label={backTitle}
      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3 text-[12.5px] font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-50 ${extra}`}
    >
      <ArrowLeft size={14} aria-hidden="true" />
      <ChartLine size={14} aria-hidden="true" />
      {backLabel}
    </button>
  );
  const drillBanner = drillOrigin ? (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-[11.5px] text-emerald-900">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <ChartLine size={13} aria-hidden="true" />
        <span className="truncate">
          Dari {drillOrigin.from === 'dashboard' ? 'Grafik Total Dashboard' : 'grafik sales'}
          {drillOrigin.periodeLabel ? ` · ${drillOrigin.periodeLabel}` : ''}
        </span>
      </span>
      <button
        type="button"
        onClick={() => (fromDashboard ? backToGrafik() : navigate('/dashboard'))}
        className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {fromDashboard ? 'Kembali ke Grafik Total' : 'Dashboard'}
      </button>
    </div>
  ) : null;

  // History: show CREATE entry
  const lastEdit = (historyData || []).find((h) => String(h.action).toUpperCase().includes('CREATE')) || (historyData || [])[0] || null;
  const formatHistoryStamp = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(d);
  };

  const currentIndex = visibleDocs.findIndex((d) => d.id === activeDocId);

  // Klik kartu yang sedang aktif menutup detailnya, sama seperti tombol Kembali.
  const selectDoc = (id) => {
    if (activeDocId === id) {
      setDetailClosed(true);
      setActiveDocId(null);
    } else {
      setDetailClosed(false);
      setActiveDocId(id);
    }
  };

  // ==================== RENDER ====================
  return (
    <div className="min-h-screen bg-[var(--bg)]">
      {/* ===== DESKTOP LAYOUT ===== */}
      {!isMobile && (
      <div className="flex flex-col min-h-screen">
        {/* Page Header + Top Filter Bar */}
        <header className="bg-[var(--bg)] border-b border-[var(--line)] px-0 py-2">
          <div className="max-w-full">
            <div className="flex items-center justify-between gap-4 mb-2">
              <div>
                <h1 className="text-[clamp(22px,2.5vw,26px)] font-bold tracking-[-0.02em] leading-[1.2]">
                  Dokumen Tersimpan
                </h1>
                <p className="mt-0.5 text-[13px] text-[var(--ink-2)] leading-[1.5]">
                  Cari, filter, dan buka dokumen lama untuk dilanjutkan.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={exportSelected}
                  disabled={exporting || (exportMode && !checkedIds.length)}
                  className="h-9 px-4 gap-1.5"
                >
                  {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                  <span>{exportMode ? `Export Excel (${checkedIds.length})` : 'Export Excel'}</span>
                </Button>
                {exportMode && (
                  <Button variant="ghost" size="sm" type="button" onClick={cancelExport} className="h-9 px-3">
                    Batal
                  </Button>
                )}
                {canCreateDoc && (
                  <Button
                    variant="default"
                    size="sm"
                    type="button"
                    onClick={onNewDoc}
                    className="h-9 px-4 gap-1.5"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    <span>Dokumen Baru</span>
                  </Button>
                )}
              </div>
            </div>

            <TopFilterBar
              search={search} onSearch={setSearch}
              areaId={areaId} onArea={setAreaId}
              branchId={branchId} onBranch={setBranchId}
              divisionId={divisionId} onDivision={setDivisionId} divisionOptions={divisionOptions}
              principal={principalFilter} onPrincipal={setPrincipalFilter} principalOptions={masterData.principals || []}
              areaOptions={areaOptions} branchOptions={branchOptions}
              spvId={spvId} onSpv={setSpvId} spvOptions={spvOptions}
              salesId={salesId} onSales={setSalesId} salesOptions={salesOptions}
              periodStart={periodStart} onPeriodStart={updatePeriodStart}
              periodEnd={periodEnd} onPeriodEnd={updatePeriodEnd}
              onReset={resetFilters}
              hasPeriod={hasPeriod}
            />
          </div>
        </header>

        {drillBanner}

        {/* Main Content: Sidebar + Detail (Master-Detail) */}
        <main className="flex-1 flex min-h-0">
          {/* LEFT: Daftar dokumen (full width in List-Only mode, 280px in Master-Detail) */}
          <aside
            className={`flex flex-col bg-white transition-all duration-300 ease-in-out ${
              activeDocId
                ? 'w-[280px] min-h-[360px] flex-shrink-0 overflow-hidden border-r border-[var(--line)]'
                : 'min-h-[420px] flex-1 flex-shrink-0 overflow-hidden rounded-[var(--radius)] border border-[var(--line)] shadow-[var(--shadow)]'
            }`}
            aria-label="Daftar dokumen"
          >
            <SidebarHeader
              title="Daftar Dokumen"
              count={visibleDocs.length}
              exportMode={exportMode}
              allPageChecked={allPageChecked}
              pageCount={pageIds.length}
              onToggleAll={togglePage}
            />

            <div className={`p-0 ${activeDocId ? 'flex-1 overflow-y-auto' : ''}`} ref={listRef}>
              {visibleDocs.length > 0 ? (
                <div className="flex flex-col gap-1.5 p-2" id="docList" aria-label="Daftar dokumen tersimpan" role="list">
                  {paginatedDocs.map((doc, idx) => {
                    const isSelected = doc.id === activeDocId;
                    return (
                      <DocumentCard
                        key={doc.id}
                        doc={doc}
                        isSelected={isSelected}
                        exportMode={exportMode}
                        compact={!activeDocId}
                        checked={checkedIds.includes(doc.id)}
                        onCheck={toggleCheck}
                        positionByName={positionByName}
                        positions={positions}
                        branchNameById={branchNameById}
                        divisionNameById={divisionNameById}
                        onClick={() => selectDoc(doc.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDoc(doc.id); }}}
                        ref={(el) => { cardRefs.current.set(doc.id, el); }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 border-t border-[var(--line)]">
                  <FolderOpen className="size-11 text-[var(--ink-3)]" aria-hidden="true" />
                  <h3 className="text-[15px] font-semibold text-[var(--ink)]">
                    {hasPeriod ? 'Tidak ada dokumen ditemukan' : 'Pilih periode terlebih dahulu'}
                  </h3>
                  <p className="text-[13px] text-[var(--ink-2)] text-center max-w-[220px] leading-[1.55]">
                    {hasPeriod
                      ? 'Coba ubah kata kunci pencarian atau filter yang dipilih untuk melihat dokumen lain.'
                      : 'Isi Periode Awal dan Periode Akhir untuk menampilkan dokumen tersimpan.'}
                  </p>
                  <Button variant="outline" size="sm" onClick={resetFilters}>
                    Hapus semua filter
                  </Button>
                </div>
              )}

              {/* Pagination */}
              {visibleDocs.length > 0 && (
                <div className="p-3 border-t border-[var(--line)] flex-shrink-0">
                  <ListPager
                    page={page}
                    pages={totalPages}
                    total={visibleDocs.length}
                    limit={limit}
                    onPage={setPage}
                    onLimit={setLimit}
                  />
                </div>
              )}
            </div>
          </aside>

          {/* RIGHT: Detail Panel (only visible when a document is selected) */}
          {activeDocId && (
            <section
              className="flex-1 flex flex-col min-w-0 bg-white"
              aria-label="Halaman detail dokumen"
              ref={detailRef}
            >
              {/* Detail Header with Navigation */}
              <header className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[var(--line)] bg-[var(--bg)] flex-shrink-0">
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    onClick={() => { setDetailClosed(true); setActiveDocId(null); }}
                    className="h-8 px-3 gap-1"
                    aria-label="Kembali ke daftar"
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                    <span>Kembali</span>
                  </Button>
                  <span className="text-[12px] text-[var(--ink-2)] px-2 py-1 rounded bg-[var(--bg)] border border-[var(--line)] font-mono">
                    {currentIndex + 1} / {visibleDocs.length}
                  </span>
                </div>
                <p className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)]">
                  Detail dokumen
                </p>
              </header>

                {/* Detail Content */}
                <div className="flex-1 p-5 lg:p-6">
                  <header className="flex items-center py-2.5 mb-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 id="detailHeading" className="min-w-0 truncate text-[17px] font-bold tracking-[-0.01em] leading-tight text-[var(--ink)]">
                          {activeSalesDisplay.code !== '-' && <span className="mr-1.5 rounded border border-[var(--line)] bg-[var(--bg)] px-1.5 py-px align-middle text-[10px] font-bold text-[var(--ink-2)]">{activeSalesDisplay.code}</span>}
                          {activeSalesDisplay.name === '-' ? 'Tanpa nama sales' : activeSalesDisplay.name}
                        </h2>
                        <RolePill label={activeDoc.doc_kind === 'spv' ? 'SPV' : 'SALES'} />
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--ink-2)]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={12} aria-hidden="true" />{docPeriodLabel(activeDoc)}
                        </span>
                        {activeDoc.wilayah && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} aria-hidden="true" />{activeDoc.wilayah}
                            </span>
                          </>
                        )}
                        {activeBranchName && activeBranchName !== activeDoc.wilayah && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Building2 size={12} aria-hidden="true" />{activeBranchName}
                            </span>
                          </>
                        )}
                        {(activeDoc.divisi || (activeDoc.division_id ? divisionNameById.get(String(activeDoc.division_id)) : '')) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{activeDoc.divisi || divisionNameById.get(String(activeDoc.division_id))}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="ml-2 shrink-0">{backButton()}</div>
                  </header>

                  {/* Document Preview */}
                  <section className="border-t border-[var(--line)] pt-5 mt-6" aria-labelledby="detailInfoTitle">
                    <h3 id="detailInfoTitle" className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)] mb-4">
                      Pratinjau dokumen (input officer)
                    </h3>
                    {fullLoading ? (
                      <p className="text-[13px] text-[var(--ink-2)] flex items-center gap-2">
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Memuat isi dokumen…
                      </p>
                    ) : fullDoc ? (
                      <FullDocPreview doc={fullDoc} positions={positions} positionByName={positionByName} />
                    ) : (
                      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 mt-4">
                        <div className="col-span-2">
                          <dt className="text-[11.5px] font-semibold tracking-[0.04em] uppercase text-[var(--ink-3)]">Principal</dt>
                          <dd className="mt-1 text-[14px] font-medium text-[var(--ink)] overflow-wrap-anywhere">{principalList(activeDoc).join(', ')}</dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-semibold tracking-[0.04em] uppercase text-[var(--ink-3)]">Periode</dt>
                          <dd className="mt-1 text-[14px] font-medium text-[var(--ink)]">{docPeriodLabel(activeDoc)}</dd>
                        </div>
                      </dl>
                    )}
                  </section>

                  {/* Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 mt-8 pt-4 border-t border-[var(--line)]">
                    {lastEdit ? (
                      <p className="text-[12px] text-[var(--ink-2)]">
                        Dibuat {formatHistoryStamp(lastEdit.created_at)} oleh {lastEdit.actor_name}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      {canEditDoc && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            onClick={() => onLoad?.(activeDoc)}
                          >
                            Edit
                          </Button>
                          {isDraft(activeDoc.status) && (
                            <Button
                              variant="outline"
                              size="sm"
                              type="button"
                              className="bg-white text-red-600 border-red-200 hover:bg-red-50"
                              style={{ borderColor: '#fecdd3' }}
                              onClick={() => {
                                if (!window.confirm(`Hapus dokumen ${activeDoc.salesman || activeDoc.id} periode ${docPeriodLabel(activeDoc)}?`)) return;
                                onDelete?.(activeDocId);
                              }}
                            >
                              Hapus
                            </Button>
                          )}
                        </>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => setHistoryOpen(true)}
                      >
                        Riwayat
                      </Button>
                    </div>
                  </div>
                </div>
              </section>
        )}
        </main>
      </div>
      )}

      {/* ===== MOBILE LAYOUT ===== */}
      {isMobile && (
      <div className="pb-20 px-4 py-4">
        <section className="card bg-white border border-[var(--line)] rounded-[var(--radius)] shadow-[var(--shadow)] overflow-hidden" aria-labelledby="page-title-mobile">
          <div className="flex flex-col items-start justify-between gap-3 p-4 border-b border-[var(--line)]">
            <div>
              <h2 id="page-title-mobile" className="text-[clamp(19px,2.2vw,22px)] font-bold tracking-[-0.015em] leading-[1.3]">
                Dokumen Tersimpan
              </h2>
              <p className="mt-1 text-[13px] text-[var(--ink-2)] leading-[1.5]">
                Cari, filter, dan buka dokumen lama untuk dilanjutkan.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 w-full">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={exportSelected}
                disabled={exporting || (exportMode && !checkedIds.length)}
                className="flex-1 gap-1.5 h-9 justify-center"
              >
                {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                {exportMode ? `Export (${checkedIds.length})` : 'Export'}
              </Button>
              {exportMode && (
                <Button variant="ghost" size="sm" type="button" onClick={cancelExport} className="h-9 px-3">
                  Batal
                </Button>
              )}
              {canCreateDoc && (
                <Button
                  variant="default"
                  size="sm"
                  type="button"
                  onClick={onNewDoc}
                  className="flex-1 gap-1.5 h-9 justify-center"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>Dokumen Baru</span>
                </Button>
              )}
            </div>
          </div>

          {drillBanner}

          {/* Filters Mobile */}
          <div className="p-4 border-b border-[var(--line)]" role="search" aria-label="Filter dokumen">
            <TopFilterBar
              search={search} onSearch={setSearch}
              areaId={areaId} onArea={setAreaId}
              branchId={branchId} onBranch={setBranchId}
              divisionId={divisionId} onDivision={setDivisionId} divisionOptions={divisionOptions}
              principal={principalFilter} onPrincipal={setPrincipalFilter} principalOptions={masterData.principals || []}
              areaOptions={areaOptions} branchOptions={branchOptions}
              spvId={spvId} onSpv={setSpvId} spvOptions={spvOptions}
              salesId={salesId} onSales={setSalesId} salesOptions={salesOptions}
              periodStart={periodStart} onPeriodStart={updatePeriodStart}
              periodEnd={periodEnd} onPeriodEnd={updatePeriodEnd}
              onReset={resetFilters}
              hasPeriod={hasPeriod}
            />
          </div>

          {exportMode && pageIds.length > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--line)] bg-[var(--bg)]">
              <label className="flex items-center gap-2 text-[12px] text-[var(--ink-2)]">
                <input
                  type="checkbox"
                  checked={allPageChecked}
                  onChange={togglePage}
                  style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
                  className="shrink-0 accent-[var(--primary)]"
                  aria-label="Pilih semua dokumen di halaman ini (mobile)"
                />
                Pilih semua di halaman ini ({pageIds.length})
              </label>
              <span className="text-[11px] text-[var(--ink-3)]">Terpilih: {checkedIds.length}</span>
            </div>
          )}

          {/* Document List Mobile */}
          <div className="min-h-[420px] p-0">
            {visibleDocs.length > 0 ? (
              <div className="flex flex-col gap-2 px-3 pb-4" id="docList" aria-label="Daftar dokumen tersimpan" role="list">
                {paginatedDocs.map((doc) => {
                  const isSelected = doc.id === activeDocId;
                  const pos = positionByName.get(doc.salesman);
                  const sd = salesDisplay(doc, positions, positionByName);
                  const posType = doc.doc_kind === 'spv' ? 'SPV' : (pos?.position_type || '');
                  const division = doc.divisi || (doc.division_id ? divisionNameById.get(String(doc.division_id)) : '') || '';
                  const products = principalList(doc);
                  const mBranchId = positionBranchId(docPosition(doc, positions, positionByName), positions);
                  const cardPlace = (mBranchId ? branchNameById.get(String(mBranchId)) : '') || doc.wilayah || '';
                  return (
                    <article
                      key={doc.id}
                      role="listitem"
                      className={`relative flex flex-col gap-1 rounded-md border border-[var(--line)] border-l-[3px] px-2.5 py-2 bg-white transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-l-[var(--primary)] bg-[var(--primary-soft)]'
                          : 'hover:bg-[var(--bg)]'
                      }`}
                      onClick={() => selectDoc(doc.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDoc(doc.id); }}}
                      tabIndex={0}
                      aria-current={isSelected ? 'true' : undefined}
                      aria-label={`Buka dokumen ${sd.name === '-' ? 'Tanpa nama sales' : sd.name}, periode ${docPeriodLabel(doc)}`}
                    >
                      <div className="flex items-center gap-2">
                        {exportMode && (
                          <input
                            type="checkbox"
                            checked={checkedIds.includes(doc.id)}
                            onChange={() => toggleCheck(doc.id)}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
                            className="shrink-0 accent-[var(--primary)]"
                            aria-label={`Pilih ${sd.name === '-' ? 'dokumen' : sd.name} untuk diekspor`}
                          />
                        )}
                        <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold leading-tight text-[var(--ink)]">
                          {sd.code !== '-' && <span className="mr-1.5 rounded border border-[var(--line)] bg-[var(--bg)] px-1 py-px text-[9.5px] font-bold text-[var(--ink-2)]">{sd.code}</span>}
                          {sd.name === '-' ? 'Tanpa nama sales' : sd.name}
                        </p>
                        <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--ink-3)]">{docPeriodLabel(doc)}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--ink-2)]">
                        <RolePill label={posType || (doc.doc_kind === 'spv' ? 'SPV' : 'SALES')} />
                        <span className="truncate">{division || 'Tanpa Divisi'}</span>
                        {cardPlace && <span aria-hidden="true">·</span>}
                        {cardPlace && <span className="truncate">{cardPlace}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 max-w-[58%] items-center gap-1" title={products.join(', ')}>
                          <span className="inline-flex min-w-0 items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg)] px-1.5 py-px text-[10px] font-semibold text-[var(--ink-2)]">
                            <Package size={11} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">{products[0]}</span>
                          </span>
                          {products.length > 1 && (
                            <span className="shrink-0 rounded border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-1 py-px text-[9.5px] font-bold text-[var(--primary)]">
                              +{products.length - 1}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[12px] font-bold tabular-nums text-[var(--primary)]">
                          {doc.insentif_total != null ? `Rp ${fmtMoney0(doc.insentif_total)}` : '-'}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 border-t border-[var(--line)]">
                <FolderOpen className="size-11 text-[var(--ink-3)]" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold text-[var(--ink)]">
                  {hasPeriod ? 'Tidak ada dokumen ditemukan' : 'Pilih periode terlebih dahulu'}
                </h3>
                <p className="text-[13px] text-[var(--ink-2)] text-center max-w-[340px] leading-[1.55]">
                  {hasPeriod
                    ? 'Coba ubah kata kunci pencarian atau filter yang dipilih untuk melihat dokumen lain.'
                    : 'Isi Periode Awal dan Periode Akhir untuk menampilkan dokumen tersimpan.'}
                </p>
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  Hapus semua filter
                </Button>
              </div>
            )}
            {visibleDocs.length > 0 && (
              <div className="p-4 border-t border-[var(--line)]">
                <ListPager
                  page={page}
                  pages={totalPages}
                  total={visibleDocs.length}
                  limit={limit}
                  onPage={setPage}
                  onLimit={setLimit}
                />
              </div>
            )}
          </div>
        </section>
      </div>
      )}

      {/* Mobile Detail Overlay */}
      {isMobile && activeDoc && (
        <div
          className="fixed inset-0 z-50 bg-[var(--bg)] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-detail-heading"
        >
          <div className="p-4 pb-20">
            <div className="card bg-white border border-[var(--line)] rounded-[var(--radius)] shadow-[var(--shadow)] overflow-hidden flex flex-col h-full min-h-[calc(100vh-32px)]">
              <header className="flex items-center justify-between gap-4 px-4 py-3 border-b border-[var(--line)] bg-[var(--bg)]">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => { window.dispatchEvent(new Event('insetif-expand')); setDetailClosed(true); setActiveDocId(null); }}
                  className="gap-1.5 h-9 px-3 min-h-[44px]"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span>Kembali</span>
                </Button>
                <p className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)]">Detail dokumen</p>
              </header>
              <div className="flex-1 overflow-y-auto p-4">
                <header className="flex items-center py-2.5 mb-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 id="mobile-detail-heading" className="min-w-0 truncate text-[17px] font-bold tracking-[-0.01em] leading-tight text-[var(--ink)]">
                        {activeSalesDisplay.code !== '-' && <span className="mr-1.5 rounded border border-[var(--line)] bg-[var(--bg)] px-1.5 py-px align-middle text-[10px] font-bold text-[var(--ink-2)]">{activeSalesDisplay.code}</span>}
                        {activeSalesDisplay.name === '-' ? 'Tanpa nama sales' : activeSalesDisplay.name}
                      </h2>
                      <RolePill label={activeDoc.doc_kind === 'spv' ? 'SPV' : 'SALES'} />
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--ink-2)]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={12} aria-hidden="true" />{docPeriodLabel(activeDoc)}
                      </span>
                      {activeDoc.wilayah && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={12} aria-hidden="true" />{activeDoc.wilayah}
                          </span>
                        </>
                      )}
                      {activeBranchName && activeBranchName !== activeDoc.wilayah && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Building2 size={12} aria-hidden="true" />{activeBranchName}
                          </span>
                        </>
                      )}
                      {(activeDoc.divisi || (activeDoc.division_id ? divisionNameById.get(String(activeDoc.division_id)) : '')) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeDoc.divisi || divisionNameById.get(String(activeDoc.division_id))}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="ml-2 shrink-0">{backButton()}</div>
                </header>

                <section className="border-t border-[var(--line)] pt-4 mt-5" aria-labelledby="detailInfoTitleMobile">
                  <h3 id="detailInfoTitleMobile" className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)] mb-4">
                    Pratinjau dokumen (input officer)
                  </h3>
                  {fullLoading ? (
                    <p className="text-[13px] text-[var(--ink-2)]">Memuat isi dokumen…</p>
                  ) : fullDoc ? (
                    <FullDocPreview doc={fullDoc} />
                  ) : null}
                </section>

                <div className="flex flex-wrap items-center justify-between gap-3 mt-8 pt-4 border-t border-[var(--line)]">
                  {lastEdit ? (
                    <p className="text-[12px] text-[var(--ink-2)]">
                      Dibuat {formatHistoryStamp(lastEdit.created_at)} oleh {lastEdit.actor_name}
                    </p>
                  ) : null}
                  <div className="flex gap-2">
                    {canEditDoc && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() => onLoad?.(activeDoc)}
                          className="min-h-[44px]"
                        >
                          Edit
                        </Button>
                        {isDraft(activeDoc.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            className="min-h-[44px] bg-white text-red-600 border-red-200 hover:bg-red-50"
                            style={{ borderColor: '#fecdd3' }}
                            onClick={() => {
                              if (!window.confirm(`Hapus dokumen ${activeDoc.salesman || activeDoc.id} periode ${docPeriodLabel(activeDoc)}?`)) return;
                              onDelete?.(activeDocId);
                              window.dispatchEvent(new Event('insetif-expand'));
                            }}
                          >
                            Hapus
                          </Button>
                        )}
                      </>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={() => setHistoryOpen(true)}
                    >
                      Riwayat
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          onClick={() => setHistoryOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-title"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-[var(--line)]">
              <h2 id="history-title" className="text-[16px] font-semibold text-[var(--ink)]">Riwayat Dokumen</h2>
              <button
                className="p-2 rounded-lg hover:bg-[var(--line-soft)] text-[var(--ink-2)] transition-colors"
                onClick={() => setHistoryOpen(false)}
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-4">
              <HistoryBlock data={historyData} loading={historyLoading} showTitle={false} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}