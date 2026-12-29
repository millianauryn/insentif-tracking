import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import ComboSelect from '../components/ComboSelect';
import MonthPicker from '../components/MonthPicker';
import { Search, X, SlidersHorizontal, Package } from 'lucide-react';
import { fmtMoney0 } from '../lib/format';
import { docPeriodLabel } from '../lib/docFilters';
import { docPosition, positionBranchId, salesDisplay } from '../lib/docHierarchy';
import { principalList } from './DocPreview';

// Bagian halaman Analisa Dokumen: pill jenis, filter atas, header sidebar, kartu dokumen.

// Pill jenis dokumen (SALES/SPV/BM) untuk kartu sidebar dan header detail.
export function RolePill({ label }) {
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


export function TopFilterBar({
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
    salesId && { key: 'sales', label: salesLabel.replace(/^[A-Za-z]+-/, ''), clear: () => onSales('') },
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

export function SidebarHeader({ title, count, exportMode, allPageChecked, pageCount, onToggleAll }) {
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

export function DocumentCard({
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
  const sd = salesDisplay(doc, positions, positionByName);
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
      aria-label={`Buka dokumen ${sd.name === '-' ? 'Tanpa nama sales' : sd.name}, periode ${docPeriodLabel(doc)}`}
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
            aria-label={`Pilih ${sd.name === '-' ? 'dokumen' : sd.name} untuk diekspor`}
          />
        )}
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold leading-tight text-[var(--ink)] group-hover:text-[var(--primary)] transition-colors">
          {sd.code !== '-' && <span className="mr-1.5 rounded border border-[var(--line)] bg-[var(--bg)] px-1 py-px text-[9.5px] font-bold text-[var(--ink-2)]">{sd.code}</span>}
          {sd.name === '-' ? 'Tanpa nama sales' : sd.name}
        </p>
        <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--ink-3)]">{docPeriodLabel(doc)}</span>
      </div>

      {/* Baris 2: pill role + divisi + wilayah */}
      <div className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--ink-2)]">
        <RolePill label={posType || (doc.doc_kind === 'spv' ? 'SPV' : 'SALES')} />
        <span className="truncate">{division || 'Tanpa Divisi'}</span>
        {cardPlace && <span aria-hidden="true">·</span>}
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
