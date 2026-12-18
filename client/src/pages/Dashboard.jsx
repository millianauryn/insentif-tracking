import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Minus, Search, ChevronDown } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import ComboSelect from '../components/ComboSelect';
import { cn } from 'cn';
import { getDocument, listDocuments } from '../api';
import { branchRegionIds, cityOf } from '../lib/orgTree';
import { docMatchesYear } from '../lib/docFilters';
import { apiMonthsInRange } from '../lib/period';
import { fmtNum } from '../lib/format';
import { canCreateDocument } from '../access';

const parseMoney = (v) => { if (!v && v !== 0) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const isFinal = (s) => String(s || '').toLowerCase() === 'final';
const isDraft = (s) => String(s || '').toLowerCase() === 'draft';
// 0 = SPV, 1 = Sales: dipakai untuk urutan matriks (SPV selalu di atas).
const kindRank = (docs) => (docs.some((d) => d.doc_kind === 'spv') ? 0 : 1);
const rp = (n) => (n === null || n === undefined || n === '' ? '-' : `Rp ${fmtNum(n)}`);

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

// Satu warna per divisi, dipilih deterministik dari nama (divisi campur tetap kebaca).
const DIVISI_COLORS = [
  { bg: '#E7F3EC', fg: '#1D5A45', dot: '#2F8064' },
  { bg: '#EAF1FB', fg: '#1D3F73', dot: '#3B6FB5' },
  { bg: '#FDF1E4', fg: '#8A4A0E', dot: '#C77A25' },
  { bg: '#F5EBFA', fg: '#5B2C77', dot: '#8E5BB0' },
  { bg: '#FBEDEE', fg: '#8A2732', dot: '#C4535F' },
  { bg: '#EEF0E5', fg: '#4E5A1B', dot: '#7C8B33' },
];
const divisiColor = (name) => {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return DIVISI_COLORS[h % DIVISI_COLORS.length];
};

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
  const [areaId, setAreaId] = useState('');
  const [city, setCity] = useState('');
  const [branchId, setBranchId] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [formatMode, setFormatMode] = useState('check'); // check | pct | nilai
  const [divisiFilter, setDivisiFilter] = useState([]);
  const [jabatanFilter, setJabatanFilter] = useState('all'); // all | sales | spv
  const [detailById, setDetailById] = useState(() => new Map());
  const [hoverMonthCol, setHoverMonthCol] = useState(null);
  const [collapsedPeople, setCollapsedPeople] = useState(() => new Set());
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
  useEffect(() => {
    let alive = true;
    listDocuments()
      .then((res) => { if (alive) setDocs(res.documents || []); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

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

  const branchNameOf = (doc) => {
    const pos = positionById.get(Number(doc?.salesman_position_id || doc?.position_id || 0));
    const bid = pos?.branch_id || pos?.branch_ids?.[0];
    return branchById.get(Number(bid))?.name || doc?.wilayah || '-';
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

  const divisiOptions = useMemo(
    () => [...new Set(docs.map((d) => String(d.divisi || '').trim()).filter(Boolean))].sort(),
    [docs],
  );

  // Rincian per dokumen (baris kriteria) untuk matriks. Cache per id supaya tidak
  // menembak ulang saat filter berubah.
  // shortcut: satu request per dokumen; pindah ke endpoint ringkasan kalau dokumen > ~200.
  const detailRef = useRef(detailById);
  useEffect(() => { detailRef.current = detailById; }, [detailById]);
  useEffect(() => {
    const pending = filteredDocs.filter((d) => !detailRef.current.has(d.id));
    if (!pending.length) return undefined;
    let alive = true;
    Promise.all(pending.map((d) => getDocument(d.id)
      .then((res) => [d.id, res.document])
      .catch(() => [d.id, null])))
      .then((pairs) => {
        if (!alive) return;
        setDetailById((prev) => {
          const next = new Map(prev);
          pairs.forEach(([id, doc]) => { if (doc) next.set(id, doc); });
          return next;
        });
      });
    return () => { alive = false; };
  }, [filteredDocs]);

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

  // Kelompokkan per divisi lalu per orang. Satu orang bisa punya banyak dokumen (per bulan).
  const matrixGroups = useMemo(() => {
    const groups = new Map();
    filteredDocs.forEach((d) => {
      const divisi = String(d.divisi || 'TANPA DIVISI').trim().toUpperCase();
      const name = d.salesman || '-';
      if (!groups.has(divisi)) groups.set(divisi, new Map());
      const people = groups.get(divisi);
      if (!people.has(name)) people.set(name, []);
      people.get(name).push(d);
    });
    return [...groups.entries()]
      .map(([divisi, people]) => ({
        divisi,
        people: [...people.entries()]
          .map(([name, list]) => ({ name, docs: list }))
          // SPV dulu, Sales sesudahnya; nama alfabetis di dalam jenis yang sama.
          .sort((a, b) => kindRank(a.docs) - kindRank(b.docs) || a.name.localeCompare(b.name)),
      }))
      // Grup divisi yang punya SPV tampil lebih dulu, lalu alfabetis.
      .sort((a, b) => kindRank(a.people[0].docs) - kindRank(b.people[0].docs) || a.divisi.localeCompare(b.divisi));
  }, [filteredDocs]);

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
    const isOmzet = label === 'TOTAL OMZET';
    const isCall = label === 'CALL COMPLIANCE';
    const target = isOmzet ? 100 : (parseMoney(row.target_value) ?? 0);
    const ach = parseMoney(row.achievement_value) ?? 0;
    const pct = isCall
      ? (parseMoney(row.percentage_value) ?? (target > 0 ? (ach / target) * 100 : 0))
      : isOmzet ? ach : (target > 0 ? (ach / target) * 100 : 0);
    if (formatMode === 'pct') {
      return <span className={target > 0 && pct >= 100 ? 'matrix-ok' : 'matrix-muted'}>{target > 0 ? `${pct.toFixed(0)}%` : '-'}</span>;
    }
    if (formatMode === 'nilai') {
      return <span className="num">{isOmzet ? `${ach.toFixed(1)}%` : fmtNum(row.achievement_value)}</span>;
    }
    if (target <= 0 && pct < 100) return gugurMark();
    return pct >= 100
      ? <span className="mark ok" aria-label="tercapai">✓</span>
      : gugurMark();
  };

  // Klik sel bulan di matriks: bulan berdokumen membuka rinciannya di halaman Analisa Dokumen,
  // bulan kosong langsung membuka form dokumen baru.
  const selectMatrixDoc = (doc) => navigate(`/insetif?openDoc=${doc.id}`);
  const selectEmptyMonth = () => { if (user?.role === 'observer') navigate('/insetif'); else onNewDoc?.(); };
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

  const canCreateDoc = canCreateDocument(user);

  return (
    <>
      <div className="page-head">
        <div className="page-head-copy">
          <h1>Dashboard</h1>
          <p>Ringkasan dokumen, kriteria insentif, dan struktur tim.</p>
        </div>
        <div className="page-head-actions">
          <Link className={cn(buttonVariants({ variant: 'outline' }), 'h-8 px-3 text-[12.5px]')} to="/insetif">Semua dokumen</Link>
          {canCreateDoc && (
            <Button onClick={onNewDoc} className="h-8 px-3 text-[12.5px]">
              <Plus size={15} />Tambah Dokumen
            </Button>
          )}
        </div>
      </div>

      <article className="card">
        {/* Filter berjenjang + pencarian */}
        <div className="console-toolbar mb-3">
          <div>
            <label htmlFor="dash-search" className="block text-[11px] font-semibold text-ink-500 mb-1">Cari</label>
            <div className="dash-search flex h-8 items-center gap-2 rounded-md border border-input px-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
              <Search size={14} className="shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
              <input
                id="dash-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari cabang, distributor, atau nama jabatan..."
                className="w-full min-w-0 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
                aria-label="Cari struktur jabatan"
              />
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
          <button type="button" className={`filter-chip${!divisiFilter.length ? ' is-on' : ''}`} aria-pressed={!divisiFilter.length} onClick={() => setDivisiFilter([])}>
            Semua
          </button>
          {divisiOptions.map((name) => {
            const c = divisiColor(name);
            const on = divisiFilter.includes(name);
            return (
              <button
                key={name}
                type="button"
                className={`filter-chip${on ? ' is-on' : ''}`}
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
            {matrixGroups.length ? matrixGroups.map((group) => {
              const c = divisiColor(group.divisi);
              return (
                <section key={group.divisi} className="matrix-group" aria-label={`Divisi ${group.divisi}`}>
                  <div className="matrix-group-head">
                    <span className="div-tag" style={{ background: c.bg, color: c.fg, borderColor: c.dot }}>
                      <span className="chip-dot" style={{ background: c.dot }} />{group.divisi}
                    </span>
                    <span className="matrix-note">{group.people.length} orang</span>
                  </div>
                  {group.people.map((person) => {
                    const monthDoc = new Map();
                    person.docs.forEach((d) => {
                      if (d.doc_kind === 'spv') {
                        apiMonthsInRange(d.period, d.period_end || d.period).forEach((m) => monthDoc.set(m, d));
                      } else {
                        monthDoc.set(d.period, d);
                      }
                    });
                    const kind = person.docs.some((d) => d.doc_kind === 'spv') ? 'SPV' : 'Sales';
                    const kindStyle = kind === 'SPV'
                      ? { bg: '#E8EEFD', fg: '#1D4ED8', border: '#A9BEEF', dot: '#1D4ED8' }
                      : { bg: '#E7F4EE', fg: '#0C5848', border: '#9CC9B8', dot: '#1F6B50' };
                    const personKey = `${group.divisi}|${person.name}`;
                    const collapsed = collapsedPeople.has(personKey);
                    return (
                      <article key={person.name} className="matrix-block">
                        <button
                          type="button"
                          className="matrix-head matrix-head-btn"
                          aria-expanded={!collapsed}
                          title={collapsed ? 'Tampilkan matriks' : 'Sembunyikan matriks'}
                          onClick={() => setCollapsedPeople((prev) => {
                            const next = new Set(prev);
                            if (next.has(personKey)) next.delete(personKey);
                            else next.add(personKey);
                            return next;
                          })}
                        >
                          <strong>{person.name}</strong>
                          <span className="div-tag" style={{ background: kindStyle.bg, color: kindStyle.fg, borderColor: kindStyle.border }}>
                            <span className="chip-dot" style={{ background: kindStyle.dot }} />{kind}
                          </span>
                          <span className="div-tag" style={{ background: c.bg, color: c.fg, borderColor: c.dot }}>
                            <span className="chip-dot" style={{ background: c.dot }} />{group.divisi}
                          </span>
                          <span className="matrix-meta">{branchNameOf(person.docs[0])} · {person.docs.length} dokumen · Total insentif 1 tahun: {rp(person.docs.reduce((s, d) => s + Number(d.insentif_total || 0), 0))}</span>
                          <span className="matrix-head-chevron" style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }} aria-hidden="true"><ChevronDown size={16} /></span>
                        </button>
                        {!collapsed && (
                        <div className="table-wrap">
                          <table className="data-table matrix-table" onMouseLeave={() => setHoverMonthCol(null)}>
                            <thead>
                              <tr>
                                <th>Kriteria</th>
                                {MONTH_LABELS.map((m, mi) => {
                                  const doc = monthDoc.get(monthKeys[mi]);
                                  return <th key={m} className={`has-doc${hoverMonthCol === `${group.divisi}|${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${group.divisi}|${person.name}|${mi}`)}>{doc ? matrixDocCell(doc, m, m) : matrixEmptyCell(m, m)}</th>;
                                })}
                              </tr>
                            </thead>
                            <tbody>
                              {criteriaOrder.map((label) => (
                                <tr key={label}>
                                  <td title={label}>{CRITERIA_SHORT[label] || label}</td>
                                  {monthKeys.map((mk, mi) => {
                                    const doc = monthDoc.get(mk);
                                    return <td key={mk} className={`matrix-cell has-doc${hoverMonthCol === `${group.divisi}|${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${group.divisi}|${person.name}|${mi}`)}>{doc ? matrixDocCell(doc, MONTH_LABELS[mi], matrixCell(doc, label)) : matrixEmptyCell(MONTH_LABELS[mi], formatMode === 'check' ? gugurMark() : '')}</td>;
                                  })}
                                </tr>
                              ))}
                              <tr className="matrix-total">
                                <td>Insentif yang didapat</td>
                                {monthKeys.map((mk, mi) => {
                                  const doc = monthDoc.get(mk);
                                  return <td key={mk} className={`matrix-cell num has-doc${hoverMonthCol === `${group.divisi}|${person.name}|${mi}` ? ' col-hover' : ''}`} onMouseEnter={() => setHoverMonthCol(`${group.divisi}|${person.name}|${mi}`)}>{doc ? matrixDocCell(doc, MONTH_LABELS[mi], rp(doc.insentif_total)) : matrixEmptyCell(MONTH_LABELS[mi], rp(0))}</td>;
                                })}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              );
            }) : <EmptyState title="Belum ada data" copy="Dokumen sales atau SPV akan tampil di sini setelah dibuat." />}
          </div>
      </article>

    </>
  );
}
