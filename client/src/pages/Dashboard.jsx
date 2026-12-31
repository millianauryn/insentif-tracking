import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Minus, Search, ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import ComboSelect from '../components/ComboSelect';
import { cn } from 'cn';
import { errMsg, getCriteriaSummary, listDocuments } from '../api';
import { branchRegionIds, cityOf } from '../lib/orgTree';
import { docMatchesYear } from '../lib/docFilters';
import { paginateByBranch } from '../lib/dashboardPaging';
import { apiMonthsInRange } from '../lib/period';
import { fmtNum, fmtMoney0 } from '../lib/format';

import { divisiColor } from '../lib/divisiColor';
import { canCreateDocument } from '../access';
import { parseMoney } from '../lib/money';
const isFinal = (s) => String(s || '').toLowerCase() === 'final';
const isDraft = (s) => String(s || '').toLowerCase() === 'draft';

// Urutan tampil sesuai permintaan pemilik: area KALSEL dulu, lalu cabang
// PBJ/PBJ 2/PBJ 3 di atas cabang lain. Cabang berikutnya menyusul alfabetis
// menurut nama panjang, lalu jenis (SPV sebelum Sales), lalu nama orang.
const AREA_ORDER = ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA'];
// Dicocokkan terhadap branches.code (bukan nama), karena nama kini nama panjang PT.
const BRANCH_HEAD = ['PBJ', 'PBJ 2', 'PBJ 3'];
const orgRank = (branchCode, branchName, areaName) => {
  const area = AREA_ORDER.indexOf(String(areaName || '').trim().toUpperCase());
  const head = BRANCH_HEAD.indexOf(String(branchCode || '').trim().toUpperCase());
  return [
    area < 0 ? AREA_ORDER.length : area,
    head < 0 ? BRANCH_HEAD.length : head,
    String(branchName || branchCode || '').trim().toUpperCase(),
  ];
};
const rp = (n) => (n === null || n === undefined || n === '' ? '-' : `Rp ${fmtMoney0(n)}`);

// Matriks bulanan: label pendek seperti lembar rekap, label asli tetap di title.
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const CRITERIA_SHORT = {
  'LANGGANAN TRANSAKSI': 'Langganan Transaksi',
  'EFFECTIVE CALLS': 'Effective Calls',
  'ITEM / FAKTOR': 'Lines',
  'TOTAL OMZET': 'Omzet',
  'GOLONGAN PRODUK': 'Golongan',
  'GOL YG GUGUR KURANG DARI 50%': 'Penalti',
  'CALL COMPLIANCE': 'Call Compliance',
};
const CRITERIA_FALLBACK = Object.keys(CRITERIA_SHORT);
// Urutan baris matriks yang disepakati; kriteria lain menyusul di belakang.
const MATRIX_CRITERIA_ORDER = [
  'LANGGANAN TRANSAKSI',
  'EFFECTIVE CALLS',
  'ITEM / FAKTOR',
  'TOTAL OMZET',
  'GOLONGAN PRODUK',
  'GOL YG GUGUR KURANG DARI 50%',
];

// Sparkline mini tren 12 bulan; nilai null dilewati (bulan tanpa dokumen).
function Sparkline({ values, width = 66, height = 16 }) {
  const nums = (values || []).map((v) => (v === null || v === undefined ? null : Number(v)));
  const max = Math.max(1, ...nums.filter((v) => v !== null && Number.isFinite(v)));
  const step = width / Math.max(1, nums.length - 1);
  const segments = [];
  let cur = [];
  nums.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { if (cur.length) segments.push(cur); cur = []; return; }
    cur.push(`${(i * step).toFixed(1)},${(height - (v / max) * height).toFixed(1)}`);
  });
  if (cur.length) segments.push(cur);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0 text-[var(--primary)]">
      {segments.map((seg, i) => (
        <polyline key={i} points={seg.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </svg>
  );
}

function EmptyState({ title, copy }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{copy}</p>
    </div>
  );
}

// Satu lembar kriteria, read-only: kolom sama dengan form dokumen.
export default function Dashboard({ documents = [], user, positions = [], masterData = {}, onNewDoc }) {
  // Dashboard memuat daftarnya sendiri: prop `documents` hanya nilai awal (dipakai SSR/test).
  const [docs, setDocs] = useState(documents);

  const [query, setQuery] = useState('');
  // Dropdown saran nama di searchbar: hanya aktif saat cabang/distributor terisi.
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [areaId, setAreaId] = useState('');
  const [city, setCity] = useState('');
  const [branchId, setBranchId] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [formatMode, setFormatMode] = useState('check'); // check | pct | nilai
  const [divisiFilter, setDivisiFilter] = useState([]);
  const [jabatanFilter, setJabatanFilter] = useState('all'); // all | sales | spv
  const [detailById, setDetailById] = useState(() => new Map());
  const [hoverMonthCol, setHoverMonthCol] = useState(null);
  // Matriks per orang default tertutup (dirender hanya saat dibuka) agar halaman ringan.
  // Keadaan terbuka disimpan di sessionStorage: tetap terbuka saat pindah halaman
  // dan kembali; reset lewat tombol melayang di kanan bawah.
  const [expandedPeople, setExpandedPeople] = useState(() => {
    try {
      const raw = sessionStorage.getItem('dashboard-expanded-people');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
    } catch { return new Set(); }
  });
  const [resetLabelOpen, setResetLabelOpen] = useState(false);
  useEffect(() => {
    try {
      if (expandedPeople.size) sessionStorage.setItem('dashboard-expanded-people', JSON.stringify([...expandedPeople]));
      else sessionStorage.removeItem('dashboard-expanded-people');
    } catch { /* storage penuh/diblokir: state tetap jalan sesi ini */ }
  }, [expandedPeople]);
  const resetExpanded = () => setExpandedPeople(new Set());

  const navigate = useNavigate();

  const yearOptions = useMemo(() => {
    const years = new Set([String(new Date().getFullYear())]);
    docs.forEach((d) => {
      [d.period, d.period_end].forEach((p) => {
        const y = String(p || '').slice(0, 4);
        if (/^\d{4}$/.test(y)) years.add(y);
      });
    });
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [docs]);

  // Muat daftar dokumen sekali saat halaman dibuka (list hanya berisi header).
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let alive = true;
    listDocuments()
      .then((res) => { if (alive) { setDocs(res.documents || []); setLoadError(''); } })
      .catch((err) => { if (alive) setLoadError(errMsg(err)); });
    return () => { alive = false; };
  }, []);

  const divisionList = masterData.divisions || [];
  const regions = useMemo(() => (masterData.regions || []).filter((r) => r.is_active !== 0), [masterData.regions]);
  const branches = useMemo(() => (masterData.branches || []).filter((b) => b.is_active !== 0), [masterData.branches]);

  // Pilihan dropdown berjenjang: area → wilayah → cabang.
  const areaBranches = useMemo(
    () => (areaId ? branches.filter((b) => branchRegionIds(b).includes(Number(areaId))) : branches),
    [branches, areaId],
  );
  const cityOptions = useMemo(() => [...new Set(areaBranches.map(cityOf))].sort(), [areaBranches]);
  const branchOptions = useMemo(
    () => (city ? areaBranches.filter((b) => cityOf(b) === city) : areaBranches),
    [areaBranches, city],
  );

  // Dokumen terfilter (tahun + teks + area/wilayah/cabang), dipakai tabel Sales/SPV dan KPI.
  const positionById = useMemo(() => new Map(positions.map((p) => [Number(p.id), p])), [positions]);
  const branchById = useMemo(() => new Map(branches.map((b) => [Number(b.id), b])), [branches]);

  const branchIdsOf = (pos) => (Array.isArray(pos?.branch_ids) && pos.branch_ids.length
    ? pos.branch_ids.map(Number)
    : (pos?.branch_id ? [Number(pos.branch_id)] : []));

  // Cabang milik dokumen: lewat posisi salesman, fallback kolom wilayah lama.
  const branchOf = (doc) => {
    const pos = positionById.get(Number(doc?.salesman_position_id || doc?.position_id || 0));
    const bid = pos?.branch_id || pos?.branch_ids?.[0];
    return branchById.get(Number(bid)) || null;
  };

  // Cabang milik satu orang: pakai dokumen dulu; sales tanpa dokumen jatuh ke
  // cabang pada posisinya.
  const personBranch = (person) => {
    const fromDoc = person.docs.length ? branchOf(person.docs[0]) : null;
    if (fromDoc) return fromDoc;
    const ids = branchIdsOf(person.position);
    return ids.length ? branchById.get(ids[0]) || null : null;
  };

  // Divisi sebuah posisi diturunkan dari divisi cabangnya. Dokumen memakai kolom
  // teks divisi, posisi tidak, jadi filter divisi perlu jalan dua arah.
  const divisionNamesOf = (pos) => {
    const names = new Set();
    for (const id of branchIdsOf(pos)) {
      for (const d of branchById.get(id)?.divisions || []) names.add(String(d.name || '').trim().toUpperCase());
    }
    return [...names];
  };

  const areaNameOfBranch = (b) => {
    if (!b) return '';
    const regionIds = branchRegionIds(b);
    return regions.find((r) => regionIds.includes(Number(r.id)))?.name || '';
  };

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const docBranch = (d) => {
      const pos = positionById.get(Number(d.salesman_position_id || d.position_id || 0));
      const bid = pos?.branch_id || pos?.branch_ids?.[0];
      return branchById.get(Number(bid)) || null;
    };
    const matchesText = (d) => !q || [d.salesman, d.product, d.divisi, d.wilayah, d.period, d.status]
      .some((v) => String(v || '').toLowerCase().includes(q));
    const matchesDivisi = (d) => !divisiFilter.length
      || divisiFilter.some((name) => String(name).toLowerCase() === String(d.divisi || '').toLowerCase());
    const matchesJabatan = (d) => jabatanFilter === 'all'
      || (jabatanFilter === 'spv' ? d.doc_kind === 'spv' : d.doc_kind !== 'spv');
    const matchesOrg = (d) => {
      if (!areaId && !city && !branchId) return true;
      const b = docBranch(d);
      const cityName = b?.city || d.wilayah || '';
      if (branchId) {
        const target = branchById.get(Number(branchId));
        return String(b?.id || '') === String(branchId) || (!b && cityName === target?.city);
      }
      if (city) return String(cityName).toLowerCase() === String(city).toLowerCase();
      if (areaId) return b ? branchRegionIds(b).includes(Number(areaId)) : false;
      return true;
    };
    return docs.filter((d) => docMatchesYear(d, year) && matchesText(d) && matchesDivisi(d) && matchesJabatan(d) && matchesOrg(d));
  }, [docs, query, year, areaId, city, branchId, divisiFilter, jabatanFilter, positionById, branchById]);

  // Jabatan (aktif + nonaktif) yang lolos filter teks, jabatan, cabang/area, dan divisi.
  // Tahun sengaja tidak dipakai: sales yang belum punya dokumen sama sekali
  // tetap harus tampil di tahun berapa pun yang dipilih.
  // Posisi nonaktif tetap ikut (namanya dicoret di render), supaya sales yang
  // dinonaktifkan tidak hilang dari daftar dashboard.
  const positionMatches = (p) => {
    if (!p) return false;
    if (p.position_type !== 'SALES' && p.position_type !== 'SPV') return false;
    if (jabatanFilter === 'spv' && p.position_type !== 'SPV') return false;
    if (jabatanFilter === 'sales' && p.position_type === 'SPV') return false;
    const q = query.trim().toLowerCase();
    if (q && !String(p.name || '').toLowerCase().includes(q)) return false;
    if (divisiFilter.length && !divisiFilter.some((n) => divisionNamesOf(p).includes(String(n).trim().toUpperCase()))) return false;
    const ids = branchIdsOf(p);
    if (branchId) return ids.includes(Number(branchId));
    if (city) return ids.some((id) => String(branchById.get(id)?.city || '').toLowerCase() === String(city).toLowerCase());
    if (areaId) return ids.some((id) => branchRegionIds(branchById.get(id) || {}).includes(Number(areaId)));
    return true;
  };

  const divisiOptions = useMemo(
    () => [...new Set(docs.map((d) => String(d.divisi || '').trim()).filter(Boolean))].sort(),
    [docs],
  );

  // Rincian kriteria per dokumen untuk matriks, satu request ringkasan untuk
  // semua dokumen pending. Cache per id supaya tidak menembak ulang saat filter berubah.
  const detailRef = useRef(detailById);
  useEffect(() => { detailRef.current = detailById; }, [detailById]);
  useEffect(() => {
    // Hanya dokumen milik orang yang dibuka yang perlu rincian kriterianya.
    const pending = filteredDocs.filter((d) => expandedPeople.has(d.salesman || '-') && !detailRef.current.has(d.id));
    if (!pending.length) return undefined;
    let alive = true;
    getCriteriaSummary(pending.map((d) => d.id))
      .then((summaries) => {
        if (!alive) return;
        setDetailById((prev) => {
          const next = new Map(prev);
          summaries.forEach((s) => next.set(s.id, { id: s.id, criteria_rows: s.criteria_rows }));
          return next;
        });
      })
      .catch((err) => { if (alive) setLoadError(`Rincian kriteria gagal dimuat: ${errMsg(err)}`); });
    return () => { alive = false; };
  }, [filteredDocs, expandedPeople]);

  // Urutan baris kriteria: urutan tetap di atas, sisanya menyusul sesuai sort_order.
  // Call Compliance hanya tampil di detail dokumen, bukan di matriks.
  const criteriaOrder = useMemo(() => {
    const seen = new Map();
    detailById.forEach((doc) => (doc.criteria_rows || []).forEach((r) => {
      if (!seen.has(r.label)) seen.set(r.label, Number(r.sort_order) || 0);
    }));
    const labels = [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
    const rank = (label) => {
      const i = MATRIX_CRITERIA_ORDER.indexOf(label);
      return i === -1 ? MATRIX_CRITERIA_ORDER.length : i;
    };
    return (labels.length ? labels : CRITERIA_FALLBACK)
      .filter((label) => label !== 'CALL COMPLIANCE')
      .sort((a, b) => rank(a) - rank(b));
  }, [detailById]);

  // Satu blok per orang. Daftar lahir dari JABATAN (termasuk nonaktif — dicoret),
  // bukan dari dokumen, supaya sales yang belum punya dokumen tetap tampil
  // dengan matriks kosong. Dokumen melengkapi yang sudah ada, atau menambah
  // nama lama yang sudah tidak ada di master.
  const matrixPeople = useMemo(() => {
    const people = new Map();
    for (const p of positions) {
      if (!positionMatches(p)) continue;
      const name = String(p.name || '').trim();
      if (name) people.set(name, { name, docs: [], position: p });
    }
    filteredDocs.forEach((d) => {
      // Taut ke posisi lewat salesman_position_id: ganti nama di Data Master
      // otomatis mengganti nama di dashboard. Fallback kolom teks lama untuk
      // dokumen yang belum punya tautan posisi.
      const linked = d.salesman_position_id ? positionById.get(Number(d.salesman_position_id)) : null;
      const name = (linked && String(linked.name || '').trim()) || String(d.salesman || '-').trim();
      if (!people.has(name)) people.set(name, { name, docs: [], position: linked || null });
      else if (!people.get(name).position && linked) people.get(name).position = linked;
      people.get(name).docs.push(d);
    });

    return [...people.values()]
      .map((person) => {
        const b = personBranch(person);
        const hasSpvDoc = person.docs.some((d) => d.doc_kind === 'spv');
        return {
          ...person,
          divisis: person.docs.length
            ? [...new Set(person.docs.map((d) => String(d.divisi || 'TANPA DIVISI').trim().toUpperCase()))].sort()
            : divisionNamesOf(person.position),
          kind: hasSpvDoc || person.position?.position_type === 'SPV' ? 'SPV' : 'Sales',
          branchName: b?.name || person.docs[0]?.wilayah || '-',
          branchCode: String(b?.code || '').trim(),
          areaName: areaNameOfBranch(b),
        };
      })
      // Kelompok per cabang (KALSEL dulu, PBJ 1/2/3 di atas), lalu SPV dulu
      // Sales sesudahnya; nama alfabetis di dalam kelompok yang sama.
      .sort((a, b) => {
        const ra = orgRank(a.branchCode, a.branchName, a.areaName);
        const rb = orgRank(b.branchCode, b.branchName, b.areaName);
        return ra[0] - rb[0]
          || ra[1] - rb[1]
          || ra[2].localeCompare(rb[2])
          || (a.kind === b.kind ? 0 : a.kind === 'SPV' ? -1 : 1)
          || a.name.localeCompare(b.name);
      });
  }, [positions, filteredDocs, regions, query, jabatanFilter, divisiFilter, areaId, city, branchId, branchById]);

  // Saran nama untuk searchbar: nama unik dari matriks, yang sudah terfilter
  // cabang terpilih (lewat branch_ids posisi) plus query yang sedang diketik.
  // Tag jabatan (Sales/SPV) ikut disertakan untuk tiap nama.
  const suggestNames = useMemo(() => {
    if (!branchId) return [];
    const seen = new Set();
    const names = [];
    matrixPeople.forEach((p) => {
      if (!seen.has(p.name)) {
        seen.add(p.name);
        names.push({ name: p.name, kind: p.kind, inactive: !!p.position && p.position.active === 0 });
      }
    });
    return names;
  }, [matrixPeople, branchId]);

  // Pemisah halaman dihitung per CABANG, bukan per sales (lihat dashboardPaging),
  // supaya satu cabang tidak terpotong di dua halaman. Jumlahnya bisa diubah.
  const [branchPageSize, setBranchPageSize] = useState(5);
  const [page, setPage] = useState(0);
  // Kelompok cabang default tertutup (pola sama dengan matriks per orang);
  // hanya cabang yang dibuka yang disimpan di sessionStorage, jadi keadaan
  // tidak reset saat pindah halaman. Orangnya tetap dihitung untuk paginasi.
  const [expandedBranches, setExpandedBranches] = useState(() => {
    try {
      const raw = sessionStorage.getItem('dashboard-expanded-branches');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
    } catch { return new Set(); }
  });
  useEffect(() => {
    try {
      if (expandedBranches.size) sessionStorage.setItem('dashboard-expanded-branches', JSON.stringify([...expandedBranches]));
      else sessionStorage.removeItem('dashboard-expanded-branches');
    } catch { /* storage diblokir: state tetap jalan sesi ini */ }
  }, [expandedBranches]);
  const toggleBranch = (name) => setExpandedBranches((prev) => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  });
  const { people: visiblePeople, pageCount, page: safePage, groupCount: branchCount } = useMemo(
    () => paginateByBranch(matrixPeople, branchPageSize, page),
    [matrixPeople, branchPageSize, page],
  );

  const monthKeys = useMemo(
    () => MONTH_LABELS.map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`),
    [year],
  );

  // Filter toolbar: nilai tampil = nama, nilai simpan = id (lihat pick handler).
  const areaLabel = regions.find((r) => String(r.id) === String(areaId))?.name || '';
  const branchLabel = branchOptions.find((b) => String(b.id) === String(branchId))?.name || '';
  const areaOptions = useMemo(() => [{ value: 'Semua area' }, ...regions.map((r) => ({ value: r.name, data: r }))], [regions]);
  const citySelectOptions = useMemo(() => [{ value: 'Semua wilayah' }, ...cityOptions.map((c) => ({ value: c }))], [cityOptions]);
  const branchSelectOptions = useMemo(
    () => [{ value: 'Semua cabang' }, ...branchOptions.map((b) => ({ value: b.name, hint: b.city || '', data: b }))],
    [branchOptions],
  );
  const yearSelectOptions = useMemo(() => yearOptions.map((y) => ({ value: y })), [yearOptions]);

  const toggleDivisi = (name) => setDivisiFilter((cur) => (
    cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]
  ));

  // Isi satu sel matriks: centang / persen / nilai mentah, sesuai format yang dipilih.
  // Mode centang: tiap sel (baris x bulan) selalu terisi ✓ atau ✗, dinilai independen per bulan.
  const gugurMark = (aria = 'gugur') => <span className="mark gugur" aria-label={aria}>✗</span>;
  const matrixCell = (doc, label) => {
    const row = (detailById.get(doc.id)?.criteria_rows || []).find((r) => r.label === label);
    if (!row) return formatMode === 'check' ? gugurMark() : '';
    const isCall = label === 'CALL COMPLIANCE';
    const target = parseMoney(row.target_value) ?? 0;
    const ach = parseMoney(row.achievement_value) ?? 0;
    const pct = isCall
      ? (parseMoney(row.percentage_value) ?? (target > 0 ? (ach / target) * 100 : 0))
      : (target > 0 ? (ach / target) * 100 : 0);
    if (formatMode === 'pct') {
      return <span className={target > 0 && pct >= 100 ? 'matrix-ok' : 'matrix-muted'}>{target > 0 ? `${pct.toFixed(0)}%` : '-'}</span>;
    }
    if (formatMode === 'nilai') {
      return <span className="num">{label === 'TOTAL OMZET' ? fmtMoney0(row.achievement_value) : fmtNum(row.achievement_value)}</span>;
    }
    if (target <= 0 && pct < 100) return gugurMark();
    return pct >= 100
      ? <span className="mark ok" aria-label="tercapai">✓</span>
      : gugurMark();
  };

  // Klik sel bulan di matriks: bulan berdokumen membuka rinciannya di halaman Analisa Dokumen,
  // bulan kosong langsung membuka form dokumen baru.
  // Asal drill-down ikut di URL agar tombol "Kembali ke Grafik" tahu tujuannya
  // (dan tetap benar setelah refresh).
  const drillQuery = () => {
    const q = new URLSearchParams({ origin: 'dashboard' });
    if (branchId) q.set('cabang', String(branchId));
    if (divisiFilter.length) q.set('divisi', divisiFilter.join(','));
    if (jabatanFilter !== 'all') q.set('jabatan', jabatanFilter);
    return q.toString();
  };
  const selectMatrixDoc = (doc) => navigate(`/analisa/dokumen-tersimpan?id=${doc.id}&${drillQuery()}`);
  const selectEmptyMonth = () => { if (user?.role === 'observer') navigate(`/analisa/dokumen-tersimpan?${drillQuery()}`); else onNewDoc?.(); };
  const matrixCellBtn = (monthLabel, content, onClick, hint) => (
    <button
      type="button"
      className="matrix-cell-btn"
      title={hint || `Detail dokumen ${monthLabel} ${year}`}
      aria-label={hint ? `Lihat bulan ${monthLabel} ${year}: ${hint}` : `Lihat detail dokumen bulan ${monthLabel} ${year}`}
      onClick={onClick}
    >
      {content}
    </button>
  );
  const matrixDocCell = (doc, monthLabel, content) => matrixCellBtn(monthLabel, content, () => selectMatrixDoc(doc));
  const matrixEmptyCell = (monthLabel, content) => matrixCellBtn(monthLabel, content, selectEmptyMonth, 'belum ada dokumen');

  // Drill ke grafik Analisa Dokumen untuk sales tersebut (opsional satu bulan).
  const drillToChart = (salesman, monthIdx = null) => {
    const q = new URLSearchParams({ sales: salesman });
    if (monthIdx !== null) q.set('bulan', String(monthIdx));
    if (branchId) q.set('cabang', String(branchId));
    navigate(`/analisa/grafik-omzet?${q.toString()}`);
  };
  const canCreateDoc = canCreateDocument(user);

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <h1>Dashboard</h1>
          <p>Ringkasan dokumen, kriteria insentif, dan struktur tim.</p>
        </div>
        <div className="page-head-actions">
          <Link className={cn(buttonVariants({ variant: 'outline' }), 'h-8 px-3 text-[12.5px]')} to={`/analisa/dokumen-tersimpan?${drillQuery()}`}>Semua dokumen</Link>
          {canCreateDoc && (
            <Button onClick={onNewDoc} className="h-8 px-3 text-[12.5px]">
              <Plus size={15} />Tambah Dokumen
            </Button>
          )}
        </div>
      </div>

      {loadError && <p className="form-error mb-3" role="alert">Gagal memuat data: {loadError}</p>}

      <article className="card">
        {/* Filter berjenjang + pencarian */}
        <div className="console-toolbar mb-3">
          <div>
            <label htmlFor="dash-search" className="block text-[11px] font-semibold text-ink-500 mb-1">Cari</label>
            <div
              className="dash-search relative flex h-8 items-center gap-2 rounded-md border border-input px-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSuggestOpen(false); }}
            >
              <Search size={14} className="shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
              <input
                id="dash-search"
                value={query}
                onChange={(e) => { setQuery(e.target.value); if (branchId) setSuggestOpen(true); }}
                onFocus={() => { if (branchId) setSuggestOpen(true); }}
                onKeyDown={(e) => { if (e.key === 'Escape') setSuggestOpen(false); }}
                placeholder="Cari cabang, distributor, atau nama jabatan..."
                className="w-full min-w-0 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
                aria-label="Cari struktur jabatan"
                aria-expanded={suggestOpen && !!branchId}
                aria-controls={suggestOpen && branchId ? 'dash-suggest' : undefined}
              />
              {suggestOpen && branchId && (
                <div
                  id="dash-suggest"
                  role="listbox"
                  aria-label="Saran nama jabatan di cabang ini"
                  className="absolute left-0 right-0 top-full z-20 mt-1 max-h-[180px] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg"
                >
                  {suggestNames.length ? suggestNames.map((sug) => (
                    <button
                      key={sug.name}
                      type="button"
                      role="option"
                      aria-selected={sug.name === query}
                      onMouseDown={(e) => { e.preventDefault(); setQuery(sug.name); setSuggestOpen(false); }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[12.5px] hover:bg-slate-50 ${sug.name === query ? 'bg-[#F0F5F2] font-medium' : ''}`}
                    >
                      <span className={`min-w-0 truncate${sug.inactive ? ' line-through' : ''}`}>{sug.name}</span>
                      <span
                        className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                        style={sug.kind === 'SPV'
                          ? { background: '#E8EEFD', color: '#1D4ED8', borderColor: '#A9BEEF' }
                          : { background: '#E7F4EE', color: '#0C5848', borderColor: '#9CC9B8' }}
                      >
                        {sug.kind}
                      </span>
                    </button>
                  )) : (
                    <span className="block px-3 py-2.5 text-[12px] text-ink-400">Tidak ada nama yang cocok di cabang ini.</span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div>
            <label htmlFor="dash-tahun" className="block text-[11px] font-semibold text-ink-500 mb-1">Tahun</label>
            <ComboSelect id="dash-tahun" compact displayValue={year} value={year} options={yearSelectOptions} onChange={setYear} placeholder="Pilih tahun" />
          </div>
          <div>
            <label htmlFor="dash-cabang" className="block text-[11px] font-semibold text-ink-500 mb-1">Cabang / Distributor</label>
            <ComboSelect
              id="dash-cabang"
              compact
              displayValue={branchLabel}
              value={branchLabel}
              options={branchSelectOptions}
              onChange={(_name, _picked, opt) => setBranchId(opt?.data?.id ? String(opt.data.id) : '')}
              placeholder="Semua cabang"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 mb-3" aria-label="Filter divisi">
          <span className="text-[11px] font-semibold text-ink-500 mr-1">Divisi</span>
          {divisiOptions.map((name) => {
            const c = divisiColor(name, divisionList);
            const on = divisiFilter.includes(name);
            return (
              <button
                key={name}
                type="button"
                className={`filter-chip div-chip${on ? ' is-on' : ''}`}
                aria-pressed={on}
                onClick={() => toggleDivisi(name)}
                style={on ? { background: c.bg, color: c.fg, borderColor: c.dot } : undefined}
              >
                <span className="chip-dot" style={{ background: c.dot }} />{name}
              </button>
            );
          })}
          <span className="text-[11px] font-semibold text-ink-500 ml-3 mr-1">Jabatan</span>
          {[
            { id: 'all', label: 'Semua' },
            { id: 'sales', label: 'Sales', style: { background: '#E7F4EE', color: '#0C5848', borderColor: '#9CC9B8' }, dot: '#1F6B50' },
            { id: 'spv', label: 'SPV', style: { background: '#E8EEFD', color: '#1D4ED8', borderColor: '#A9BEEF' }, dot: '#1D4ED8' },
          ].map((j) => {
            const on = jabatanFilter === j.id;
            return (
              <button
                key={j.id}
                type="button"
                className={`filter-chip${on ? ' is-on' : ''}`}
                aria-pressed={on}
                onClick={() => setJabatanFilter(j.id)}
                style={on && j.style ? j.style : undefined}
              >
                {j.dot && <span className="chip-dot" style={{ background: j.dot }} />}{j.label}
              </button>
            );
          })}
        </div>

        <div>
            <div className="matrix-toolbar">
              <p className="matrix-note">Ringkasan capaian per sales, per bulan · tahun {year}</p>
              <div className="seg" role="group" aria-label="Format nilai">
                {[['check', 'Centang'], ['pct', 'Persen'], ['nilai', 'Nilai']].map(([id, label]) => (
                  <button key={id} type="button" className="seg-btn" aria-pressed={formatMode === id} onClick={() => setFormatMode(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {matrixPeople.length > 0 && (
              <div className="matrix-pager">
                <label htmlFor="dash-cabang-per-halaman" className="text-[11px] font-semibold text-ink-500">Cabang per halaman</label>
                <select
                  id="dash-cabang-per-halaman"
                  value={branchPageSize}
                  onChange={(e) => { setBranchPageSize(Number(e.target.value)); setPage(0); }}
                >
                  {[1, 3, 5, 10].map((n) => <option key={n} value={n}>{n} cabang</option>)}
                  <option value={0}>Semua</option>
                </select>
                <span className="pager-status">Halaman {safePage + 1}/{pageCount} · {branchCount} cabang</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Halaman sebelumnya"
                  title="Halaman sebelumnya"
                  disabled={safePage <= 0}
                  onClick={() => setPage(safePage - 1)}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Halaman berikutnya"
                  title="Halaman berikutnya"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage(safePage + 1)}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            {matrixPeople.length ? (
              <section className="matrix-group" aria-label="Ringkasan per sales">
                {visiblePeople.map((person, personIdx) => {
                    const prevPerson = visiblePeople[personIdx - 1];
                    const newBranchGroup = !prevPerson || prevPerson.branchName !== person.branchName;
                    const monthDoc = new Map();
                    person.docs.forEach((d) => {
                      if (d.doc_kind === 'spv') {
                        apiMonthsInRange(d.period, d.period_end || d.period).forEach((m) => monthDoc.set(m, d));
                      } else {
                        monthDoc.set(d.period, d);
                      }
                    });
                    const kind = person.kind;
                    const kindStyle = kind === 'SPV'
                      ? { bg: '#E8EEFD', fg: '#1D4ED8', border: '#A9BEEF', dot: '#1D4ED8' }
                      : { bg: '#E7F4EE', fg: '#0C5848', border: '#9CC9B8', dot: '#1F6B50' };
                    const personKey = person.name;
                    const collapsed = !expandedPeople.has(personKey);
                    const branchCollapsed = !expandedBranches.has(person.branchName);
                    // Sales/SPV nonaktif: satu garis melintang selebar baris.
                    const inactivePerson = !!person.position && person.position.active === 0;
                    return (
                      <Fragment key={person.name}>
                        {newBranchGroup && (
                          <button
                            type="button"
                            className="matrix-branch-head"
                            aria-expanded={!branchCollapsed}
                            onClick={() => toggleBranch(person.branchName)}
                          >
                            <strong>{person.branchName}</strong>
                            {person.areaName ? <span>{person.areaName}</span> : null}
                            <ChevronDown
                              size={14}
                              className="branch-chevron"
                              aria-hidden="true"
                              style={{ transform: branchCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
                            />
                          </button>
                        )}
                        {!branchCollapsed && (
                        <article className="matrix-block">
                        <div className={`flex items-center gap-1 pr-1.5${inactivePerson ? ' matrix-row-struck' : ''}`}>
                        <button
                          type="button"
                          className="matrix-head matrix-head-btn min-w-0 flex-1"
                          aria-expanded={!collapsed}
                          title={collapsed ? 'Tampilkan matriks' : 'Sembunyikan matriks'}
                          onClick={() => setExpandedPeople((prev) => {
                            const next = new Set(prev);
                            if (next.has(personKey)) next.delete(personKey);
                            else next.add(personKey);
                            return next;
                          })}
                        >
                          <strong>{person.name}</strong>
                          <span className="div-tag role-tag" style={{ background: kindStyle.bg, color: kindStyle.fg, borderColor: kindStyle.border }}>
                            <span className="chip-dot" style={{ background: kindStyle.dot }} />{kind}
                          </span>
                          {person.divisis.map((divisi) => {
                            const c = divisiColor(divisi, divisionList);
                            return (
                              <span key={divisi} className="div-tag divisi-tag" style={{ background: c.bg, color: c.fg, borderColor: c.dot }}>
                                <span className="chip-dot" style={{ background: c.dot }} />{divisi}
                              </span>
                            );
                          })}
                          <span className="matrix-meta">{person.branchName} · {person.docs.length} dokumen · Total insentif 1 tahun: {rp(person.docs.reduce((s, d) => s + Number(d.insentif_total || 0), 0))}</span>
                          <Sparkline values={monthKeys.map((k) => (monthDoc.get(k) ? Number(monthDoc.get(k).insentif_total) || 0 : null))} />
                          <span className="matrix-head-chevron" style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }} aria-hidden="true"><ChevronDown size={16} /></span>
                        </button>
                        <button
                          type="button"
                          onClick={() => drillToChart(person.name)}
                          title={`Buka grafik ${person.name}`}
                          aria-label={`Buka grafik ${person.name}`}
                          className="shrink-0 rounded-md border border-[var(--line)] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[var(--primary)] transition-colors hover:bg-[var(--primary-soft)]"
                        >
                          Grafik
                        </button>
                        </div>
                        {!collapsed && (
                        <div className="table-wrap">
                          <table className="data-table matrix-table" onMouseLeave={() => setHoverMonthCol(null)}>
                            <thead>
                              <tr>
                                <th>Kriteria</th>
                                {MONTH_LABELS.map((m, mi) => (
                                  <th key={m} className={`has-doc${hoverMonthCol === `${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${person.name}|${mi}`)}>
                                    <button type="button" className="matrix-cell-btn" title={`Grafik ${m} ${year}`} aria-label={`Buka grafik ${m} ${year} untuk ${person.name}`} onClick={() => drillToChart(person.name, mi)}>{m}</button>
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {criteriaOrder.map((label) => (
                                <tr key={label}>
                                  <td title={label}>{CRITERIA_SHORT[label] || label}</td>
                                  {monthKeys.map((mk, mi) => {
                                    const doc = monthDoc.get(mk);
                                    return <td key={mk} className={`matrix-cell has-doc${hoverMonthCol === `${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${person.name}|${mi}`)}>{doc ? matrixDocCell(doc, MONTH_LABELS[mi], matrixCell(doc, label)) : matrixEmptyCell(MONTH_LABELS[mi], <span className="matrix-muted" aria-label="belum ada dokumen">–</span>)}</td>;
                                  })}
                                </tr>
                              ))}
                              <tr className="matrix-total">
                                <td>Insentif yang didapat</td>
                                {monthKeys.map((mk, mi) => {
                                  const doc = monthDoc.get(mk);
                                  return <td key={mk} className={`matrix-cell num has-doc${hoverMonthCol === `${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${person.name}|${mi}`)}>{doc ? matrixDocCell(doc, MONTH_LABELS[mi], rp(doc.insentif_total)) : matrixEmptyCell(MONTH_LABELS[mi], <span className="matrix-muted" aria-label="belum ada dokumen">–</span>)}</td>;
                                })}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                        )}
                        </article>
                        )}
                      </Fragment>
                    );
                })}
              </section>
            ) : <EmptyState title="Belum ada data" copy="Dokumen sales atau SPV akan tampil di sini setelah dibuat." />}
          </div>
      </article>

      {/* Reset matriks terbuka: tombol melayang kanan bawah, hanya tampil bila ada yang terbuka. */}
      {expandedPeople.size > 0 && (
        <div
          className="fixed bottom-5 right-5 z-30 flex items-center gap-2"
          onMouseEnter={() => setResetLabelOpen(true)}
          onMouseLeave={() => setResetLabelOpen(false)}
          onFocus={() => setResetLabelOpen(true)}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setResetLabelOpen(false); }}
        >
          {resetLabelOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none whitespace-nowrap rounded-full border border-[var(--line)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] shadow-md"
            >
              Tutup Semua
            </span>
          )}
          <button
            type="button"
            aria-label="Tutup semua matriks (reset)"
            title="Tutup semua matriks (reset)"
            onClick={resetExpanded}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[#18563F] shadow-lg transition hover:bg-[#F0F5F2] hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F6B50] focus-visible:ring-offset-2"
          >
            <RotateCcw size={20} aria-hidden="true" />
          </button>
        </div>
      )}

    </>
  );
}
