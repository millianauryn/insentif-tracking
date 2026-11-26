import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '../components/ui/select';
import { Badge } from '../components/ui/badge';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { toApiPeriod } from '../lib/period';
import { docPeriodLabel, docMatchesSpv } from '../lib/docFilters';
import { docMatchesScope, docMatchesPeriodeRange, positionBranchId, sortDocsByHierarchy } from '../lib/docHierarchy';
import { branchRegionIds } from '../lib/orgTree';
import MonthPicker from '../components/MonthPicker';
import { downloadExcel, errMsg, getDocument, getDocumentHistory } from '../api';
import ListPager from '../components/ListPager';
import { Search, ChevronLeft, ChevronRight, Plus, Loader2, FolderOpen, RotateCcw, Download } from 'lucide-react';

const fmtNum = (n) => (n === null || n === undefined || n === '' ? '-' : Number(n).toLocaleString('id-ID'));
const parseMoney = (v) => { if (!v && v !== 0) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const pctOf = (a, t) => (Number(t) > 0 ? (Number(a) / Number(t)) * 100 : 0);
const ketOf = (a, t) => (Number(t) > 0 && pctOf(a, t) >= 100 ? 'Tercapai' : Number(t) > 0 ? 'Gugur' : '');

function isDivisiLabel(label) {
  return String(label || '').toUpperCase().startsWith('DIVISI:');
}
function isTotalDivisiLabel(label) {
  return String(label || '').toUpperCase().startsWith('TOTAL DIVISI');
}
function displayLabel(label) {
  if (isDivisiLabel(label)) return label.slice(7);
  if (isTotalDivisiLabel(label)) return 'TOTAL DIVISI';
  return label || '';
}
function isGugurCriteria(row) {
  return row.label === 'GOL YG GUGUR KURANG DARI 50%';
}
function isCallCompliance(row) {
  return row.label === 'CALL COMPLIANCE';
}
function isTotalOmzet(row) {
  return row.label === 'TOTAL OMZET';
}

function FullDocPreview({ doc }) {
  const golongan = doc.golongan_rows || [];
  const kriteria = doc.criteria_rows || [];
  const kw = doc.kwitansi || {};
  const tujuan = kw.keterangan || kw.jumlahUang || (doc.period ? `Incentive penjualan bulan ${docPeriodLabel(doc)}` : '');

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
      <p>PRODUK : {doc.product || '-'}</p>
    </>
  );

  const sectionDivisi = (() => {
    const out = [];
    let current = null;
    golongan.forEach((r) => {
      out.push(current);
      if (isDivisiLabel(r.label)) current = r.divisi ? String(r.divisi) : null;
      else if (isTotalDivisiLabel(r.label)) current = null;
    });
    return out;
  })();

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
            <col className="w-[28%]" />
            <col className="w-[130px]" />
            <col />
            <col className="w-[16%]" />
            <col className="w-[16%]" />
            <col className="w-[50px]" />
          </colgroup>
          <thead>
            <tr className="bg-[#e8eef3] text-left">
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">GOLONGAN</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-center break-words">JENIS</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TARGET</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (%)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KET</th>
              <th className="border border-[var(--line)] px-1 py-0.5" aria-label="Aksi" />
            </tr>
          </thead>
          <tbody>
            {golongan.map((r, idx) => {
              const label = displayLabel(r.label);
              const divisiRow = isDivisiLabel(r.label);
              const groupRow = !!r.is_group || isTotalDivisiLabel(r.label);
              const activeDivisi = sectionDivisi[idx] || null;
              if (divisiRow) {
                return (
                  <tr key={r.id} className="bg-[#f3e2c7] font-bold">
                    <td colSpan={6} className="border border-[var(--line)] px-1.5 py-1 text-center">{label}</td>
                  </tr>
                );
              }
              const pct = pctOf(r.achievement, r.target);
              const ket = ketOf(r.achievement, r.target);
              return (
                <tr key={r.id} className={groupRow ? 'font-bold bg-[#f0f4f8]' : ''}>
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">{label}</td>
                  <td className="border border-[var(--line)] px-1 py-0.5 text-center break-words">
                    {r.jenis || (activeDivisi ? (
                      <select value={activeDivisi || ''} disabled className="input text-[10px] w-full">
                        <option value="">-- Pilih Divisi --</option>
                        {r.divisi_options?.map?.((d) => <option key={d} value={d}>{d}</option>)}
                        {activeDivisi && !r.divisi_options?.includes(activeDivisi) && (
                          <option value={activeDivisi}>{activeDivisi}</option>
                        )}
                      </select>
                    ) : '-')}
                  </td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{fmtNum(r.target)}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{Number(r.target) > 0 ? `${pct.toFixed(0)}%` : ''}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 whitespace-nowrap">{ket}</td>
                  <td />
                </tr>
              );
            })}
            {!golongan.length && (
              <tr>
                <td colSpan={6} className="border border-[var(--line)] px-1.5 py-2 text-center text-[var(--ink-3)]">Golongan kosong.</td>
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
              const isOmzet = isTotalOmzet(r);
              const isGugur50 = isGugurCriteria(r);
              const isCall = isCallCompliance(r);
              const target = isOmzet ? 100 : (parseMoney(r.target_value) ?? 0);
              const achievement = parseMoney(r.achievement_value) ?? 0;
              const percentage = target > 0 ? (achievement / target) * 100 : 0;
              const status = target > 0 && percentage >= 100 ? 'Tercapai' : 'Gugur';
              const gugur = isGugur50;
              const incentive = gugur ? 0 : (parseMoney(r.incentive_amount) ?? 0);

              return (
                <tr key={r.criteria_id || r.id} className="kriteria-row">
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">- {r.label}</td>
                  {isOmzet ? (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">100%</td>
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtNum(r.target_value)}</td>
                  )}
                  {isOmzet ? (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">
                      <span className="text-[var(--ink-2)]">{Number(r.achievement_value ?? 0).toFixed(2)}%</span>
                    </td>
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtNum(r.achievement_value)}</td>
                  )}
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : isCall ? (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">
                      <span className="text-[var(--ink-2)]">{Number(r.percentage_value ?? percentage).toFixed(1)}%</span>
                    </td>
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{target > 0 ? `${percentage.toFixed(1)}%` : ''}</td>
                  )}
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 whitespace-nowrap">
                      <span className={`result-badge ${status === 'Tercapai' ? 'success' : 'warning'}`}>{target > 0 ? status : ''}</span>
                    </td>
                  )}
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtNum(incentive)}</td>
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
              <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtNum(effectiveInsentif)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="border border-[var(--line)] rounded-lg px-4 py-3">
        <p className="text-center font-bold underline mb-3">KWITANSI</p>
        <div className="space-y-2">
          <p><span className="inline-block w-40 text-[var(--ink-3)]">Sudah terima dari :</span> {kw.penerima || 'PT. BINTANG SINAR JAYA'}</p>
          <p><span className="inline-block w-40 text-[var(--ink-3)]">Jumlah Uang</span> {tujuan}</p>
          <p><span className="inline-block w-40 text-[var(--ink-3)]">Buat Pembayaran</span> {tujuan}</p>
          <p><span className="inline-block w-40 text-[var(--ink-3)]">Terbilang Rp.</span> <strong>{Number(effectiveInsentif) !== 0 ? fmtNum(effectiveInsentif) : '-'}</strong></p>
        </div>
        <div className="mt-6 text-right">
          <p className="font-bold uppercase">{doc.salesman || '-'}</p>
          <p className="text-[var(--ink-3)] text-[11px] uppercase">SALES</p>
        </div>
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

function makeBadge(status) {
  if (String(status).toLowerCase() === 'final') {
    return (
      <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 gap-1.5 px-2 py-0.5">
        <span className="w-1.5 h-1.5 rounded-full bg-blue-700" aria-hidden="true" />
        Final
      </Badge>
    );
  }
  return null;
}

function TopFilterBar({
  search, onSearch,
  areaId, onArea,
  branchId, onBranch,
  divisionId, onDivision, divisionOptions,
  areaOptions, branchOptions,
  spvId, onSpv, spvOptions,
  salesId, onSales, salesOptions,
  periodStart, onPeriodStart,
  periodEnd, onPeriodEnd,
  onReset,
  hasPeriod,
}) {
  const pickStart = useCallback((value) => {
    onPeriodStart(value);
    if (periodEnd && toApiPeriod(value) > toApiPeriod(periodEnd)) onPeriodEnd(value);
  }, [onPeriodStart, onPeriodEnd, periodEnd]);

  return (
    <div className="bg-white border border-[var(--line)] rounded-[var(--radius)] p-2.5 shadow-[var(--shadow)]">
      <div className="flex flex-col gap-2">
        {/* Search row */}
        <div className="relative w-full">
          <label htmlFor="top-search" className="sr-only">Cari dokumen</label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />
          <Input
            id="top-search"
            type="search"
            placeholder="Cari sales, produk, periode..."
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            className="h-10 pr-3"
            style={{ paddingLeft: 44 }}
            autoComplete="off"
          />
        </div>

        {/* Filter dropdowns row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
          <div>
            <label htmlFor="top-area" className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Area</label>
            <Select value={areaId} onValueChange={(v) => { onArea(v); onBranch(''); onSpv(''); onSales(''); }}>
              <SelectTrigger id="top-area" className="h-10 w-full">
                <SelectValue placeholder="Semua area">{areaId ? areaOptions.find((a) => String(a.id) === areaId)?.name : 'Semua area'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Semua area</SelectItem>
                {areaOptions.map((a) => <SelectItem key={a.id} value={String(a.id)}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="top-cabang" className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Cabang</label>
            <Select value={branchId} onValueChange={(v) => { onBranch(v); onSpv(''); onSales(''); }}>
              <SelectTrigger id="top-cabang" className="h-10 w-full">
                <SelectValue placeholder="Semua cabang">{branchId ? branchOptions.find((b) => String(b.id) === branchId)?.name : 'Semua cabang'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Semua cabang</SelectItem>
                {branchOptions.map((b) => <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="top-spv" className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">SPV</label>
            <Select value={spvId} onValueChange={(v) => { onSpv(v); onSales(''); }}>
              <SelectTrigger id="top-spv" className="h-10 w-full">
                <SelectValue placeholder="Semua SPV">{spvId ? spvOptions.find((p) => String(p.id) === spvId)?.name : 'Semua SPV'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Semua SPV</SelectItem>
                {spvOptions.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="top-sales" className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Sales</label>
            <Select value={salesId} onValueChange={onSales}>
              <SelectTrigger id="top-sales" className="h-10 w-full">
                <SelectValue placeholder="Semua sales">{salesId ? salesOptions.find((p) => String(p.id) === salesId)?.name : 'Semua sales'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Semua sales</SelectItem>
                {salesOptions.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Periode row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
          <div>
            <span className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Periode Awal</span>
            <MonthPicker value={periodStart} onChange={pickStart} placeholder="Pilih bulan awal" />
          </div>
          <div>
            <label htmlFor="top-divisi" className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Divisi</label>
            <Select value={divisionId} onValueChange={onDivision}>
              <SelectTrigger id="top-divisi" className="h-10 w-full">
                <SelectValue placeholder="Semua divisi">{divisionId ? divisionOptions.find((d) => String(d.id) === divisionId)?.name : 'Semua divisi'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Semua divisi</SelectItem>
                {divisionOptions.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <span className="block text-[12px] font-medium text-[var(--ink-2)] mb-0.5">Periode Akhir</span>
            <MonthPicker value={periodEnd} onChange={onPeriodEnd} placeholder="Pilih bulan akhir" />
          </div>
        </div>

        {/* Reset button */}
        {(search || areaId || branchId || divisionId || spvId || salesId || periodStart || periodEnd) && (
          <div className="pt-1.5 border-t border-[var(--line)] flex justify-end">
            <Button variant="ghost" size="sm" onClick={onReset} className="text-[var(--ink-2)] hover:text-[var(--ink)]">
              Hapus semua filter
            </Button>
          </div>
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
  divisionNameById,
  onClick,
  onKeyDown,
  ref,
}) {
  const pos = positionByName.get(doc.salesman);
  const posType = doc.doc_kind === 'spv' ? 'SPV' : (pos?.position_type || '');
  const division = doc.divisi || (doc.division_id ? divisionNameById?.get(String(doc.division_id)) : '') || '';

  return (
    <div
      ref={ref}
      role="listitem"
      className={`group relative flex flex-col ${compact ? 'px-3 py-2' : 'p-3'} cursor-pointer transition-all duration-200 border-b border-[var(--line)] last:border-b-0 ${
        isSelected
          ? 'bg-[var(--primary-soft)] ring-inset ring-2 ring-[var(--primary)] shadow-[var(--shadow-sm)]'
          : 'hover:bg-[var(--bg)]'
      }`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={0}
      aria-current={isSelected ? 'true' : undefined}
      aria-label={`Buka dokumen ${doc.salesman || 'Tanpa nama sales'}, periode ${docPeriodLabel(doc)}, status ${String(doc.status).toLowerCase() === 'final' ? 'Final' : 'Draft'}`}
    >
      {/* Baris 1: Checkbox hanya saat mode export + nama lengkap */}
      <div className="flex items-start gap-2">
        {exportMode && (
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onCheck(doc.id)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
            className="mt-0.5 shrink-0 accent-[var(--primary)]"
            aria-label={`Pilih ${doc.salesman || 'dokumen'} untuk diekspor`}
          />
        )}
        <p className="min-w-0 flex-1 font-medium text-[13px] leading-[1.3] text-[var(--ink)] group-hover:text-[var(--primary)] transition-colors truncate">
          {doc.salesman || 'Tanpa nama sales'}
        </p>
      </div>

      {/* Baris 2: Periode */}
      <p className={`${compact ? 'mt-0.5' : 'mt-1'} text-[12px] text-[var(--ink-2)] whitespace-nowrap truncate`}>
        {docPeriodLabel(doc)}
      </p>

      {/* Baris 3: Badge role/produk kiri, status kanan */}
      <div className={`${compact ? 'mt-1' : 'mt-1.5'} flex items-center justify-between gap-2`}>
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          {posType ? (
            <span className={`shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
              posType === 'BM' ? 'bg-blue-100 text-blue-700' :
              posType === 'SPV' ? 'bg-emerald-100 text-emerald-700' :
              'bg-amber-100 text-amber-700'
            }`}>
              {posType}
            </span>
          ) : null}
          {division && (
            <span className="shrink-0 text-[10px] text-[var(--ink-2)] truncate max-w-[140px]">
              {division}
            </span>
          )}
        </div>
        <div className="shrink-0">{makeBadge(doc.status)}</div>
      </div>
    </div>
  );
}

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
  const nameParam = searchParams.get('name') || '';
  const openDocParam = searchParams.get('openDoc') || '';

  // Filter states
  const [search, setSearch] = useState(nameParam);
  const [areaId, setAreaId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [spvId, setSpvId] = useState('');
  const [salesId, setSalesId] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');

  // UI states
  const [refreshing, setRefreshing] = useState(false);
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

  // Open doc from dashboard
  useEffect(() => {
    if (!openDocParam || !documents.length) return;
    if (documents.some((d) => String(d.id) === openDocParam)) {
      setDetailClosed(false);
      setActiveDocId(openDocParam);
    }
  }, [openDocParam, documents]);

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
  const spvOptions = positions.filter((p) => p.position_type === 'SPV' && inScope(p));
  const salesScope = spvId ? childrenOf(positions, Number(spvId)) : positions.filter(inScope);
  const salesOptions = salesScope.filter((p) => p.position_type === 'SALES');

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
  }, [documents, positions, positionByName, branches, areaId, branchId, divisionId, divisionNameById, salesId, spvId, startApi, endApi, hasPeriod, search]);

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
    setSearch(''); setAreaId(''); setBranchId(''); setDivisionId(''); setSpvId(''); setSalesId('');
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

  const refreshList = async () => {
    setRefreshing(true);
    try {
      const { documents: next } = await onRefresh();
      setDocuments(next);
      toast('success', 'Daftar dokumen dimuat ulang.');
    } catch (err) {
      toast('error', errMsg(err));
    } finally {
      setRefreshing(false);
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
  const canEditDoc = !!activeDoc && ['officer', 'superadmin'].includes(user?.role);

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
      <div className={`hidden lg:flex lg:flex-col ${activeDocId ? 'lg:h-screen' : 'lg:min-h-screen'}`}>
        {/* Page Header + Top Filter Bar */}
        <header className="sticky top-0 z-10 bg-[var(--bg)] border-b border-[var(--line)] px-0 py-2">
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
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={refreshList}
                  disabled={refreshing}
                  className="h-9 px-4 gap-1.5"
                >
                  {refreshing ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Memuat...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" aria-hidden="true" />
                      <span>Muat Ulang</span>
                    </>
                  )}
                </Button>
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
              </div>
            </div>

            <TopFilterBar
              search={search} onSearch={setSearch}
              areaId={areaId} onArea={setAreaId}
              branchId={branchId} onBranch={setBranchId}
              divisionId={divisionId} onDivision={setDivisionId} divisionOptions={divisionOptions}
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

        {/* Main Content: Sidebar + Detail (Master-Detail) */}
        <main className={`flex-1 flex min-h-0 ${activeDocId ? 'overflow-hidden' : 'overflow-visible'}`}>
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
                <div className="flex flex-col" id="docList" aria-label="Daftar dokumen tersimpan" role="list">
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
              className="flex-1 flex flex-col min-w-0 bg-white overflow-hidden"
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
                <div className="flex-1 overflow-y-auto p-5 lg:p-6">
                  <header className="flex items-start gap-4 mb-6">
                    <span className="flex shrink-0 items-center justify-center size-11 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)]" aria-hidden="true">
                      <FolderOpen className="size-5.5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)]">
                        {activeDoc.doc_kind === 'spv' ? 'Rekap Insentif SPV' : 'Dokumen penjualan'}
                      </p>
                      <h2 id="detailHeading" className="mt-1 text-[clamp(20px,2.4vw,24px)] font-bold tracking-[-0.02em] leading-[1.25] overflow-wrap-anywhere">
                        {activeDoc.salesman || 'Tanpa nama sales'}
                      </h2>
                      <p className="mt-1 text-[13px] text-[var(--ink-2)]">{docPeriodLabel(activeDoc)}</p>
                    </div>
                    <div className="flex-shrink-0 mt-1 flex flex-col items-end gap-1.5">
                      {activeDoc.doc_kind === 'spv' && (
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1.5 px-2 py-0.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" aria-hidden="true" />
                          SPV
                        </Badge>
                      )}
                      {makeBadge(activeDoc.status)}
                    </div>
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
                          <dt className="text-[11.5px] font-semibold tracking-[0.04em] uppercase text-[var(--ink-3)]">Produk</dt>
                          <dd className="mt-1 text-[14px] font-medium text-[var(--ink)] overflow-wrap-anywhere">{activeDoc.product || '-'}</dd>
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
              <h1 id="page-title-mobile" className="text-[clamp(19px,2.2vw,22px)] font-bold tracking-[-0.015em] leading-[1.3]">
                Dokumen Tersimpan
              </h1>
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
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={refreshList}
                disabled={refreshing}
                className="flex-1 gap-1.5 h-9 justify-center"
              >
                {refreshing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Memuat...
                  </>
                ) : (
                  <>
                    <RotateCcw className="size-4" aria-hidden="true" />
                    <span>Muat Ulang</span>
                  </>
                )}
              </Button>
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
            </div>
          </div>

          {/* Filters Mobile */}
          <div className="p-4 border-b border-[var(--line)]" role="search" aria-label="Filter dokumen">
            <TopFilterBar
              search={search} onSearch={setSearch}
              areaId={areaId} onArea={setAreaId}
              branchId={branchId} onBranch={setBranchId}
              divisionId={divisionId} onDivision={setDivisionId} divisionOptions={divisionOptions}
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
                  return (
                    <article
                      key={doc.id}
                      role="listitem"
                      className={`relative flex flex-col p-3 bg-white border border-[var(--line)] rounded-[var(--radius)] transition-all duration-200 cursor-pointer ${
                        isSelected
                          ? 'ring-2 ring-[var(--primary)] shadow-[var(--shadow-md)] bg-[var(--primary-soft)]'
                          : 'hover:ring-[var(--primary)]/50 hover:shadow-[var(--shadow-md)]'
                      }`}
                      onClick={() => selectDoc(doc.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDoc(doc.id); }}}
                      tabIndex={0}
                      aria-current={isSelected ? 'true' : undefined}
                      aria-label={`Buka dokumen ${doc.salesman || 'Tanpa nama sales'}, periode ${docPeriodLabel(doc)}, status ${String(doc.status).toLowerCase() === 'final' ? 'Final' : 'Draft'}`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="flex min-w-0 items-center gap-2">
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
                          <p className="min-w-0 font-semibold text-[14px] text-[var(--ink)] truncate hover:text-[var(--primary)] transition-colors">
                            {doc.salesman || 'Tanpa nama sales'}
                          </p>
                        </div>
                        <p className="shrink-0 text-[12px] text-[var(--ink-2)] whitespace-nowrap">{docPeriodLabel(doc)}</p>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        {posType ? (
                          <span className={`shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${posType === 'BM' ? 'bg-blue-100 text-blue-700' : posType === 'SPV' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{posType}</span>
                        ) : <span />}
                        <div className="flex-shrink-0">{makeBadge(doc.status)}</div>
                      </div>
                      <div className="flex items-center justify-between mt-auto pt-2 border-t border-[var(--line-soft)]">
                        <span className="text-[12px] font-medium text-[var(--link)] hover:underline transition-colors">
                          Buka detail
                        </span>
                        <ChevronRight className="size-4 text-[var(--ink-3)] hover:text-[var(--primary)] transition-colors" aria-hidden="true" />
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
              <header className="flex items-center justify-between gap-4 px-4 py-3 border-b border-[var(--line)] bg-[var(--bg)] sticky top-0 z-10">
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
                <header className="flex items-start gap-3 mb-5">
                  <span className="flex shrink-0 items-center justify-center size-11 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)]" aria-hidden="true">
                    <FolderOpen className="size-5.5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)]">
                      {activeDoc.doc_kind === 'spv' ? 'Rekap Insentif SPV' : 'Dokumen penjualan'}
                    </p>
                    <h2 id="mobile-detail-heading" className="mt-1 text-[clamp(20px,2.4vw,24px)] font-bold tracking-[-0.02em] leading-[1.25] overflow-wrap-anywhere">
                      {activeDoc.salesman || 'Tanpa nama sales'}
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--ink-2)]">{docPeriodLabel(activeDoc)}</p>
                  </div>
                  <div className="flex-shrink-0 mt-1 flex flex-col items-end gap-1.5">
                    {activeDoc.doc_kind === 'spv' && (
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1.5 px-2 py-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" aria-hidden="true" />
                        SPV
                      </Badge>
                    )}
                    {makeBadge(activeDoc.status)}
                  </div>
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