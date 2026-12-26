import { useEffect, useId, useMemo, useState, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { toApiPeriod, fromApiPeriod } from '../lib/period';
import { fmtNum, fmtMoney0, fmtPct } from '../lib/format';

import { docPeriodLabel, docMatchesSpv } from '../lib/docFilters';
import { docMatchesScope, docMatchesPeriodeRange, docPosition, positionBranchId, sortDocsByHierarchy } from '../lib/docHierarchy';
import { branchRegionIds } from '../lib/orgTree';
import { isPositionActive } from '../lib/positionFilters';
import MonthPicker from '../components/MonthPicker';
import ComboSelect from '../components/ComboSelect';
import { downloadExcel, errMsg, getDocument, getDocumentHistory } from '../api';
import ListPager from '../components/ListPager';
import { canCreateDocument } from '../access';
import { Search, ChevronLeft, ChevronRight, Plus, Loader2, FolderOpen, Download, SlidersHorizontal, X, Calendar, MapPin, Package, Building2, ArrowLeft, ChartLine } from 'lucide-react';

const parseMoney = (v) => { if (!v && v !== 0) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const pctOf = (a, t) => (Number(t) > 0 ? (Number(a) / Number(t)) * 100 : 0);
const ketOf = (a, t) => (Number(t) > 0 && pctOf(a, t) >= 100 ? 'Tercapai' : Number(t) > 0 ? 'Gugur' : '');

function isDivisiLabel(label) {
  return String(label || '').toUpperCase().startsWith('DIVISI:');
}
function isTotalDivisiLabel(label) {
  const up = String(label || '').toUpperCase();
  return up.startsWith('TOTAL DIVISI') || up.startsWith('TOTALDIVISI:');
}
// Warna baris pratinjau golongan: putih brand, hijau principal, kuning grand
// total, biru total divisi, krem divisi.
function golonganRowTone(row) {
  const up = String(row?.label || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!row?.is_group) return 'bg-white';
  if (up.startsWith('DIVISI:')) return 'bg-[#F3E2C7]';
  if (up.startsWith('TOTALDIVISI:') || up.includes('TOTAL DIVISI')) return 'bg-[#D6E9F8]';
  if (up === 'TOTAL' || up === 'T O T A L') return 'bg-[#FFF3B0]';
  return 'bg-[#E2F0E4]';
}

function displayLabel(label) {
  if (isDivisiLabel(label)) return label.slice(7);
  if (String(label || '').toUpperCase().startsWith('TOTALDIVISI:')) return `TOTAL DIVISI ${String(label).slice(12)}`;
  if (isTotalDivisiLabel(label)) return label;
  return label || '';
}
function isGugurCriteria(row) {
  return row.label === 'GOL YG GUGUR KURANG DARI 50%';
}
function isCallCompliance(row) {
  return row.label === 'CALL COMPLIANCE';
}


function FullDocPreview({ doc }) {
  const golongan = doc.golongan_rows || [];
  // Hanya baris yang punya angka yang tampil: baris tanpa target maupun
  // tercapai (termasuk total/principal kosong) disembunyikan. Header divisi
  // tetap tampil bila seksinya punya baris bernilai.
  const hasGolonganValue = (r) => r.target != null || r.achievement != null;
  const visibleGolongan = golongan.filter((r, i) => {
    if (!String(r.label || '').trim()) return false;
    if (isDivisiLabel(r.label)) {
      // Seksi berakhir di baris TOTALDIVISI-nya; sub-header divisi di antaranya
      // tidak memutus pencarian baris bernilai.
      for (let j = i + 1; j < golongan.length; j += 1) {
        const x = golongan[j];
        if (hasGolonganValue(x)) return true;
        if (isTotalDivisiLabel(x.label)) break;
      }
      return false;
    }
    return hasGolonganValue(r);
  });
  const kriteria = doc.criteria_rows || [];
  const autoSum = kriteria.reduce((s, r) => s + (parseMoney(r.incentive_amount) ?? 0), 0);
  const effectiveInsentif = doc.insentif_total ?? autoSum;

  const headerRows = doc.doc_kind === 'spv' ? (
    <>
      <p>SUPERVISOR : SPV</p>
      <p>NAMA PEJABAT : {doc.salesman || '-'}</p>
    </>
  ) : (
    <>
      <p>SALES : {doc.salesman || '-'}</p>
      <p>PRINCIPAL : {principalList(doc).join(', ')}</p>
    </>
  );

  return (
    <div className="space-y-5 text-[13px]">
      <div className="text-center border border-[var(--line)] rounded-lg px-3 py-3 bg-[#fbfdfc]">
        <p className="font-bold tracking-wide text-[14px]">PERHITUNGAN INSENTIF</p>
        <p className="mt-1">WILAYAH : {doc.wilayah || '-'}</p>
        {headerRows}
        <p>BULAN : {docPeriodLabel(doc)}</p>
      </div>

      <div className="overflow-x-auto border border-[var(--line)] rounded-lg">
        <table className="w-full table-fixed text-[10.5px] leading-[1.25]">
          <colgroup>
            <col className="w-[38%]" />
            <col className="w-[17%]" />
            <col className="w-[18%]" />
            <col className="w-[12%]" />
            <col className="w-[15%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#e8eef3] text-left">
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">GOLONGAN</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TARGET (Rp)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (Rp)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (%)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KET</th>
            </tr>
          </thead>
          <tbody>
            {visibleGolongan.map((r) => {
              const label = displayLabel(r.label);
              const divisiRow = isDivisiLabel(r.label);
              const groupRow = !!r.is_group || isTotalDivisiLabel(r.label);
              const tone = golonganRowTone(r);
              if (divisiRow) {
                return (
                  <tr key={r.id} className={`${tone} font-bold`}>
                    <td colSpan={5} className="border border-[var(--line)] px-1.5 py-1 text-center">{label}</td>
                  </tr>
                );
              }
              const pct = pctOf(r.achievement, r.target);
              const ket = ketOf(r.achievement, r.target);
              return (
                <tr key={r.id} className={`${tone}${groupRow ? ' font-bold' : ''}`}>
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">{label}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{fmtMoney0(r.target)}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{fmtMoney0(r.achievement)}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{Number(r.target) > 0 ? `${pct.toFixed(0)}%` : ''}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 whitespace-nowrap">{ket}</td>
                </tr>
              );
            })}
            {!visibleGolongan.length && (
              <tr>
                <td colSpan={5} className="border border-[var(--line)] px-1.5 py-2 text-center text-[var(--ink-3)]">Golongan kosong.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto border border-[var(--line)] rounded-lg">
        <table className="w-full table-fixed text-[10.5px] leading-[1.25]">
          <colgroup>
            <col className="w-[28%]" />
            <col className="w-[12%]" />
            <col className="w-[19%]" />
            <col className="w-[9%]" />
            <col className="w-[13%]" />
            <col className="w-[19%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#e8eef3] text-left">
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KRITERIA</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TARGET</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (JUMLAH)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">%</th>
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KET</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">INSENTIVE YG DIBERI</th>
            </tr>
          </thead>
          <tbody>
            {kriteria.map((r) => {
              const isGugur50 = isGugurCriteria(r);
              const isCall = isCallCompliance(r);
              const target = parseMoney(r.target_value) ?? 0;
              const achievement = parseMoney(r.achievement_value) ?? 0;
              const percentage = target > 0 ? (achievement / target) * 100 : 0;
              const status = target > 0 && percentage >= 100 ? 'Tercapai' : 'Gugur';
              const gugur = isGugur50;
              const incentive = gugur ? 0 : (parseMoney(r.incentive_amount) ?? 0);

              return (
                <tr key={r.criteria_id || r.id} className="kriteria-row">
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">- {r.label}</td>
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{/rp/i.test(r.target_unit || '') ? fmtMoney0(r.target_value) : fmtNum(r.target_value)}</td>
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{/rp/i.test(r.target_unit || '') ? fmtMoney0(r.achievement_value) : fmtNum(r.achievement_value)}</td>
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : isCall ? (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">
                      <span className="text-[var(--ink-2)]">{fmtPct(r.percentage_value ?? percentage)}</span>
                    </td>
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{target > 0 ? fmtPct(percentage) : ''}</td>
                  )}
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 whitespace-nowrap">
                      <span className={`result-badge ${status === 'Tercapai' ? 'success' : 'warning'}`}>{target > 0 ? status : ''}</span>
                    </td>
                  )}
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtMoney0(incentive)}</td>
                </tr>
              );
            })}
            {!kriteria.length && (
              <tr>
                <td colSpan={6} className="border border-[var(--line)] px-1.5 py-2 text-center text-[var(--ink-3)]">Kriteria kosong.</td>
              </tr>
            )}
            <tr className="font-semibold bg-slate-50">
              <td className="border border-[var(--line)] px-1 py-0.5">TOTAL INSENTIVE</td>
              <td className="border border-[var(--line)]" colSpan={4} />
              <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtMoney0(effectiveInsentif)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HistoryBlock({ data, loading, showTitle = true }) {
  return (
    <section className={showTitle ? 'border-t border-[var(--line)] pt-5 mt-8' : ''} aria-label="Riwayat dokumen">
      {showTitle && (
        <h3 className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)] mb-4">
          Riwayat Dokumen
        </h3>
      )}
      {loading ? (
        <p className="text-[13px] text-[var(--ink-2)] flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Memuat riwayat…
        </p>
      ) : !data?.length ? (
        <p className="text-[13px] text-[var(--ink-2)]">Belum ada riwayat untuk dokumen ini.</p>
      ) : (
        <ol className="space-y-2">
          {data.map((item, idx) => (
            <li key={`${item.id}-${idx}`} className="p-3 bg-[var(--bg)] rounded-xl border border-[var(--line)]">
              <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--ink)]">
                <span className="font-semibold text-[var(--ink-2)]">{item.action}</span>
                <span className="text-[var(--ink-2)]">oleh</span>
                <span className="font-semibold">{item.actor_name}</span>
                <span className="font-semibold text-[var(--ink-2)]">{item.actor_role}</span>
              </div>
              <p className="mt-2 text-[12px] text-[var(--ink-2)]">
                {new Date(item.created_at).toLocaleString('id-ID', {
                  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                  hour: '2-digit', minute: '2-digit', second: '2-digit',
                })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const childrenOf = (positions, id) => positions.filter((p) => p.parent_position_id === id);
const parentOf = (positions, p) => positions.find((x) => x.id === p.parent_position_id);

// Pill jenis dokumen (SALES/SPV/BM) untuk kartu sidebar dan header detail.
function RolePill({ label }) {
  const cls = label === 'SPV'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : label === 'BM'
      ? 'border-blue-200 bg-blue-50 text-blue-700'
      : 'border-amber-200 bg-amber-50 text-amber-700';
  return (
    <span className={`shrink-0 rounded border px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide ${cls}`}>
      {label}
    </span>
  );
}

// Badge kartu sidebar menampilkan nama principal dari golongan dokumen
// (principal_names dari API daftar). Lebih dari satu principal: badge pertama
// + "+N" sisanya supaya tetap satu baris. Tanpa principal, pakai teks produk.
function principalList(doc) {
  const principals = String(doc?.principal_names || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (principals.length) return principals;
  const products = String(doc?.product || '').split(',').map((s) => s.trim()).filter(Boolean);
  return products.length ? products : ['-'];
}

function TopFilterBar({
  search, onSearch,
  areaId, onArea,
  branchId, onBranch,
  divisionId, onDivision, divisionOptions,
  principal, onPrincipal, principalOptions,
  areaOptions, branchOptions,
  spvId, onSpv, spvOptions,
  salesId, onSales, salesOptions,
  periodStart, onPeriodStart,
  periodEnd, onPeriodEnd,
  onReset,
  hasPeriod,
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef(null);
  const popoverId = useId();

  // Popover tertutup saat klik di luar atau menekan Escape.
  useEffect(() => {
    if (!filterOpen) return undefined;
    const onPointer = (e) => { if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [filterOpen]);

  const pickStart = useCallback((value) => {
    onPeriodStart(value);
    if (periodEnd && toApiPeriod(value) > toApiPeriod(periodEnd)) onPeriodEnd(value);
  }, [onPeriodStart, onPeriodEnd, periodEnd]);

  const labelOf = (items, id, fallback) => (id ? (items.find((it) => String(it.id) === String(id))?.name || fallback) : fallback);
  const comboOf = (items, allLabel) => [{ value: allLabel, data: { id: '' } }, ...items.map((it) => ({ value: it.name, hint: it.hint || '', data: it }))];
  const areaLabel = labelOf(areaOptions, areaId, 'Semua area');
  const branchLabel = labelOf(branchOptions, branchId, 'Semua cabang');
  const spvLabel = labelOf(spvOptions, spvId, 'Semua SPV');
  const salesLabel = labelOf(salesOptions, salesId, 'Semua sales');
  const divisionLabel = labelOf(divisionOptions, divisionId, 'Semua divisi');
  const principalLabel = principal || 'Semua principal';

  // Chip filter aktif: hanya tampil di layar lebar supaya toolbar tetap satu baris.
  const activeChips = [
    areaId && { key: 'area', label: areaLabel, clear: () => { onArea(''); onBranch(''); onSpv(''); onSales(''); } },
    branchId && { key: 'cabang', label: branchLabel, clear: () => { onBranch(''); onSpv(''); onSales(''); } },
    spvId && { key: 'spv', label: spvLabel, clear: () => { onSpv(''); onSales(''); } },
    salesId && { key: 'sales', label: salesLabel, clear: () => onSales('') },
    divisionId && { key: 'divisi', label: divisionLabel, clear: () => onDivision('') },
    principal && { key: 'principal', label: principal, clear: () => onPrincipal('') },
    periodStart && { key: 'periode-awal', label: `Awal ${periodStart}`, clear: () => onPeriodStart('') },
    periodEnd && { key: 'periode-akhir', label: `Akhir ${periodEnd}`, clear: () => onPeriodEnd('') },
  ].filter(Boolean);
  const activeCount = [areaId, branchId, divisionId, principal, spvId, salesId, periodStart, periodEnd].filter(Boolean).length;

  return (
    <div className="bg-white border border-[var(--line)] rounded-[var(--radius)] px-2 py-1 shadow-[var(--shadow)]">
      <div className="flex items-center gap-2">
        {/* Search: selalu tampil, mengisi lebar tersisa */}
        <div className="relative min-w-0 flex-1">
          <label htmlFor="top-search" className="sr-only">Cari dokumen</label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />
          <Input
            id="top-search"
            type="search"
            placeholder="Cari sales, produk, periode..."
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            className="h-9 pr-3"
            style={{ paddingLeft: 44 }}
            autoComplete="off"
          />
        </div>

        {/* Chip filter aktif (bonus): hanya di layar lebar agar bar tetap satu baris */}
        {activeChips.length > 0 && (
          <div className="hidden lg:flex min-w-0 max-w-[40%] items-center gap-1 overflow-hidden" aria-label="Filter aktif">
            {activeChips.slice(0, 3).map((c) => (
              <span key={c.key} className="inline-flex h-6 min-w-0 max-w-[170px] items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--primary-soft)] pl-2 pr-1 text-[11px] font-medium text-[var(--primary)]">
                <span className="truncate">{c.label}</span>
                <button type="button" onClick={c.clear} aria-label={`Hapus filter ${c.key}`} className="shrink-0 rounded-full p-0.5 hover:bg-white/80">
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ))}
            {activeChips.length > 3 && (
              <span
                className="shrink-0 rounded-full border border-[var(--line)] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[var(--ink-3)]"
                title={activeChips.slice(3).map((c) => c.label).join(', ')}
              >
                +{activeChips.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Tombol Filter + popover absolut: tidak mendorong DAFTAR/PRATINJAU */}
        <div ref={filterRef} className="relative shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={`h-9 gap-1.5 px-3 ${filterOpen ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/25' : ''}`}
            aria-expanded={filterOpen}
            aria-haspopup="dialog"
            aria-controls={popoverId}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>Filter</span>
            {activeCount > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-bold leading-none text-white">{activeCount}</span>
            )}
          </Button>

          {filterOpen && (
            <div
              id={popoverId}
              role="dialog"
              aria-label="Filter Dokumen"
              className="absolute right-0 top-full z-40 mt-2 w-[520px] max-w-[calc(100vw-32px)] rounded-xl border border-[var(--line)] bg-white shadow-[var(--shadow-md)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
                <h2 className="text-[13px] font-bold text-[var(--ink)]">Filter Dokumen</h2>
                <button type="button" onClick={() => setFilterOpen(false)} aria-label="Tutup filter" className="rounded-md p-1 text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)]">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="top-area" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Area</label>
                  <ComboSelect
                    id="top-area"
                    displayValue={areaLabel}
                    value={areaLabel}
                    options={comboOf(areaOptions, 'Semua area')}
                    placeholder="Semua area"
                    onChange={(_n, _p, opt) => { onArea(String(opt?.data?.id ?? '')); onBranch(''); onSpv(''); onSales(''); }}
                  />
                </div>
                <div>
                  <label htmlFor="top-cabang" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Cabang</label>
                  <ComboSelect
                    id="top-cabang"
                    displayValue={branchLabel}
                    value={branchLabel}
                    options={comboOf(branchOptions.map((b) => ({ ...b, hint: b.city || '' })), 'Semua cabang')}
                    placeholder="Semua cabang"
                    onChange={(_n, _p, opt) => { onBranch(String(opt?.data?.id ?? '')); onSpv(''); onSales(''); }}
                  />
                </div>
                <div>
                  <label htmlFor="top-spv" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">SPV</label>
                  <ComboSelect
                    id="top-spv"
                    displayValue={spvLabel}
                    value={spvLabel}
                    options={comboOf(spvOptions, 'Semua SPV')}
                    placeholder="Semua SPV"
                    onChange={(_n, _p, opt) => { onSpv(String(opt?.data?.id ?? '')); onSales(''); }}
                  />
                </div>
                <div>
                  <label htmlFor="top-sales" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Sales</label>
                  <ComboSelect
                    id="top-sales"
                    displayValue={salesLabel}
                    value={salesLabel}
                    options={comboOf(salesOptions.map((p) => ({ ...p, hint: p.sales_code || '' })), 'Semua sales')}
                    placeholder="Semua sales"
                    onChange={(_n, _p, opt) => onSales(String(opt?.data?.id ?? ''))}
                  />
                </div>
                <div>
                  <label htmlFor="top-principal" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Principal</label>
                  <ComboSelect
                    id="top-principal"
                    displayValue={principalLabel}
                    value={principalLabel}
                    options={[{ value: 'Semua principal', data: { name: '' } }, ...(principalOptions || []).map((p) => ({ value: p.name, data: p }))]}
                    placeholder="Semua principal"
                    onChange={(_n, _p, opt) => onPrincipal(String(opt?.data?.name ?? ''))}
                  />
                </div>
                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Periode Awal</span>
                  <MonthPicker value={periodStart} onChange={pickStart} placeholder="Pilih bulan awal" />
                </div>
                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Periode Akhir</span>
                  <MonthPicker value={periodEnd} onChange={onPeriodEnd} placeholder="Pilih bulan akhir" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="top-divisi" className="block text-[11.5px] font-medium text-[var(--ink-2)] mb-1">Divisi</label>
                  <ComboSelect
                    id="top-divisi"
                    displayValue={divisionLabel}
                    value={divisionLabel}
                    options={comboOf(divisionOptions, 'Semua divisi')}
                    placeholder="Semua divisi"
                    onChange={(_n, _p, opt) => onDivision(String(opt?.data?.id ?? ''))}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2.5">
                <Button type="button" variant="ghost" size="sm" onClick={onReset} className="text-[var(--ink-2)] hover:text-[var(--ink)]">
                  Hapus semua filter
                </Button>
                <Button type="button" size="sm" onClick={() => setFilterOpen(false)}>Selesai</Button>
              </div>
            </div>
          )}
        </div>

        {(activeCount > 0 || search) && (
          <Button type="button" variant="ghost" size="sm" onClick={onReset} className="h-9 shrink-0 px-2.5 text-[var(--ink-2)] hover:text-[var(--ink)]">
            Reset
          </Button>
        )}
      </div>
    </div>
  );
}

function SidebarHeader({ title, count, exportMode, allPageChecked, pageCount, onToggleAll }) {
  return (
    <div className="px-4 py-2.5 border-b border-[var(--line)] bg-[var(--bg)] flex-shrink-0">
      <h3 className="text-[12px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)] truncate">
        {title} <span className="font-normal text-[var(--ink-2)]">({count})</span>
      </h3>
      {exportMode && pageCount > 0 && (
        <label className="mt-2 flex items-center gap-2 text-[11px] text-[var(--ink-2)] cursor-pointer">
          <input
            type="checkbox"
            checked={allPageChecked}
            onChange={onToggleAll}
            style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
            className="shrink-0 accent-[var(--primary)]"
            aria-label="Pilih semua dokumen di halaman ini"
          />
          Pilih semua di halaman ini ({pageCount})
        </label>
      )}
    </div>
  );
}

function DocumentCard({
  doc,
  isSelected,
  exportMode,
  compact,
  checked,
  onCheck,
  positionByName,
  positions = [],
  branchNameById,
  divisionNameById,
  onClick,
  onKeyDown,
  ref,
}) {
  const pos = positionByName.get(doc.salesman);
  const posType = doc.doc_kind === 'spv' ? 'SPV' : (pos?.position_type || '');
  const division = doc.divisi || (doc.division_id ? divisionNameById?.get(String(doc.division_id)) : '') || '';
  // Kartu sidebar menampilkan nama cabang (dari posisi sales/SPV); wilayah hanya cadangan.
  const branchId = positionBranchId(docPosition(doc, positions, positionByName), positions);
  const branchName = branchId ? (branchNameById?.get(String(branchId)) || '') : '';
  const cardPlace = branchName || doc.wilayah || '';

  return (
    <div
      ref={ref}
      role="listitem"
      className={`group relative flex flex-col gap-1 rounded-md border border-transparent border-l-[3px] px-2.5 py-2 cursor-pointer transition-colors ${
        isSelected
          ? 'border-l-[var(--primary)] bg-[var(--primary-soft)]'
          : 'border-l-transparent hover:bg-[var(--bg)]'
      }`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={0}
      aria-current={isSelected ? 'true' : undefined}
      aria-label={`Buka dokumen ${doc.salesman || 'Tanpa nama sales'}, periode ${docPeriodLabel(doc)}`}
    >
      {/* Baris 1: nama sales kiri, periode kanan */}
      <div className="flex items-center gap-2">
        {exportMode && (
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onCheck(doc.id)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
            className="shrink-0 accent-[var(--primary)]"
            aria-label={`Pilih ${doc.salesman || 'dokumen'} untuk diekspor`}
          />
        )}
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold leading-tight text-[var(--ink)] group-hover:text-[var(--primary)] transition-colors">
          {doc.salesman || 'Tanpa nama sales'}
        </p>
        <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--ink-3)]">{docPeriodLabel(doc)}</span>
      </div>

      {/* Baris 2: pill role + divisi + wilayah */}
      <div className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--ink-2)]">
        <RolePill label={posType || (doc.doc_kind === 'spv' ? 'SPV' : 'SALES')} />
        {division && <span className="truncate">{division}</span>}
        {division && cardPlace && <span aria-hidden="true">·</span>}
        {cardPlace && <span className="truncate">{cardPlace}</span>}
      </div>

      {/* Baris 3: produk kiri, total insentif kanan */}
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 max-w-[58%] items-center gap-1" title={principalList(doc).join(', ')}>
          <span className="inline-flex min-w-0 items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg)] px-1.5 py-px text-[10px] font-semibold text-[var(--ink-2)]">
            <Package size={11} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{principalList(doc)[0]}</span>
          </span>
          {principalList(doc).length > 1 && (
            <span className="shrink-0 rounded border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-1 py-px text-[9.5px] font-bold text-[var(--primary)]">
              +{principalList(doc).length - 1}
            </span>
          )}
        </span>
        <span className="shrink-0 whitespace-nowrap text-[12px] font-bold tabular-nums text-[var(--primary)]">
          {doc.insentif_total != null ? `Rp ${fmtMoney0(doc.insentif_total)}` : '-'}
        </span>
      </div>
    </div>
  );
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
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openDocParam, setDocuments]);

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
      .catch(() => { if (!cancelled) setFullDoc(null); })
      .finally(() => { if (!cancelled) setFullLoading(false); });
    return () => { cancelled = true; };
  }, [activeDocId]);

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
      .catch(() => { if (!cancelled) setHistoryData([]); })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [activeDocId]);

  const activeDoc = documents.find((d) => d.id === activeDocId);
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
      <div className="hidden lg:flex lg:flex-col lg:min-h-screen">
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
                          {activeDoc.salesman || 'Tanpa nama sales'}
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
                      <FullDocPreview doc={fullDoc} />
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

      {/* ===== MOBILE LAYOUT ===== */}
      <div className="lg:hidden pb-20 px-4 py-4">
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
                      aria-label={`Buka dokumen ${doc.salesman || 'Tanpa nama sales'}, periode ${docPeriodLabel(doc)}`}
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
                            aria-label={`Pilih ${doc.salesman || 'dokumen'} untuk diekspor`}
                          />
                        )}
                        <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold leading-tight text-[var(--ink)]">
                          {doc.salesman || 'Tanpa nama sales'}
                        </p>
                        <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--ink-3)]">{docPeriodLabel(doc)}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--ink-2)]">
                        <RolePill label={posType || (doc.doc_kind === 'spv' ? 'SPV' : 'SALES')} />
                        {division && <span className="truncate">{division}</span>}
                        {division && cardPlace && <span aria-hidden="true">·</span>}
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

      {/* Mobile Detail Overlay */}
      {activeDoc && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[var(--bg)] overflow-y-auto"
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
                        {activeDoc.salesman || 'Tanpa nama sales'}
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