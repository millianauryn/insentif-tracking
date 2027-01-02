import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import ComboSelect from '../components/ComboSelect';
import { Button } from '../components/ui/button';
import { errMsg, getCriteriaSummary, listDocuments } from '../api';
import { docPosition, positionBranchId } from '../lib/docHierarchy';
import {
  CONTINUOUS_LABELS, MONTHS_SHORT, averageOf, continuousSeries, hasAny,
  monthlyCapaian, monthlyTotals, niceTicks, shortMoney, shortPercent, yearSeries,
} from '../lib/omzetSeries';
import { fmtMoney0 } from '../lib/format';

const MONTHS_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// Filter bertahan antar halaman (per tab); hanya tombol Reset yang mengosongkan.
const FILTERS_KEY = 'analisa-grafik-filters';
const loadChartFilters = () => {
  try { return JSON.parse(window.sessionStorage.getItem(FILTERS_KEY)) || {}; } catch { return {}; }
};
const saveChartFilters = (value) => {
  try { window.sessionStorage.setItem(FILTERS_KEY, JSON.stringify(value)); } catch { /* storage penuh/diblokir: abaikan */ }
};
const clearChartFilters = () => {
  try { window.sessionStorage.removeItem(FILTERS_KEY); } catch { /* abaikan */ }
};
const W = 760;
const CURRENT_YEAR = new Date().getFullYear();

// Pecah deret menjadi segmen tanpa nilai null: garis terputus, bukan turun ke 0.
function segments(values) {
  const out = [];
  let cur = [];
  (values || []).forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) {
      if (cur.length) out.push(cur);
      cur = [];
      return;
    }
    cur.push({ i, v: Number(v) });
  });
  if (cur.length) out.push(cur);
  return out;
}

// Grafik garis SVG: nilai null memutus garis, sumbu Y kelipatan bulat,
// opsional garis rata-rata putus-putus dan sorotan bulan.
export function LineChart({
  labels, lines, average = null, averageLabel = '', height = 270, ariaLabel,
  highlightIndex = null, unit = 'money', showStartBand = false, onPointClick = null,
  tooltipTitleFor = null,
}) {
  // Tooltip kustom: kolom yang di-hover menampilkan kartu gelap berisi nilai.
  const [hover, setHover] = useState(null);
  const H = height;
  const P = { l: 52, r: 14, t: 16, b: 26 };
  const all = lines.flatMap((l) => l.values || [])
    .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
    .map(Number);
  if (average !== null) all.push(Number(average));
  // Lebih banyak garis bantu supaya skala tegak lebih detail.
  const { top, ticks } = niceTicks(Math.max(1, ...all), 8);
  const n = labels.length;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / Math.max(1, n - 1);
  const y = (v) => P.t + (H - P.t - P.b) * (1 - (Number(v) || 0) / top);
  const fmt = unit === 'pct' ? shortPercent : shortMoney;
  // Nilai data (tooltip/judul titik) selalu rupiah penuh; sumbu tetap singkatan.
  const fmtFull = (v) => {
    if (unit === 'pct') return shortPercent(v);
    const n = Number(v);
    return `${n < 0 ? '-Rp ' : 'Rp '}${fmtMoney0(Math.abs(n))}`;
  };
  const linePath = (seg) => seg.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const areaPath = (seg) => {
    if (seg.length < 2) return '';
    const base = y(0);
    return `${linePath(seg)} L${x(seg[seg.length - 1].i).toFixed(1)},${base} L${x(seg[0].i).toFixed(1)},${base} Z`;
  };

  const stepX = (W - P.l - P.r) / Math.max(1, n - 1);
  const title = (i) => (tooltipTitleFor ? tooltipTitleFor(i) : labels[i]);
  const tipValues = hover === null ? [] : lines
    .filter((l) => l.values?.[hover] !== null && l.values?.[hover] !== undefined && Number.isFinite(Number(l.values[hover])))
    .map((l) => ({ label: l.tipLabel || l.label, color: l.color, value: Number(l.values[hover]) }));
  const tipY = hover === null ? 0 : Math.min(
    H - P.b,
    ...lines
      .filter((l) => l.values?.[hover] !== null && l.values?.[hover] !== undefined)
      .map((l) => y(l.values[hover])),
  );
  const tipLeft = hover === null ? 0 : Math.min(86, Math.max(14, (x(hover) / W) * 100));

  return (
    <div className="relative">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="w-full" onMouseLeave={() => setHover(null)}>
      {showStartBand && (
        <g>
          <rect x={P.l} y={P.t} width={Math.max(0, x(0.5) - P.l)} height={H - P.t - P.b} fill="#F1F5F9" />
          <line x1={x(0.5)} x2={x(0.5)} y1={P.t} y2={H - P.b} stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 3" />
        </g>
      )}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#EDF1EF" strokeWidth="1" />
          <text x={P.l - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#7B8985">{fmt(t)}</text>
        </g>
      ))}
      {labels.map((label, i) => (
        <text key={`${label}-${i}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="9" fill="#7B8985">{label}</text>
      ))}
      {hover !== null && hover !== highlightIndex && (
        <g>
          <rect x={x(hover) - stepX / 2} y={P.t} width={stepX} height={H - P.t - P.b} fill="#1F6B50" opacity="0.05" />
          <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="#1F6B50" strokeWidth="1" strokeDasharray="3 3" opacity="0.3" />
        </g>
      )}
      {highlightIndex !== null && highlightIndex >= 0 && highlightIndex < n && (
        <g>
          <rect x={x(highlightIndex) - 10} y={P.t} width={20} height={H - P.t - P.b} fill="#1F6B50" opacity="0.07" />
          <line x1={x(highlightIndex)} x2={x(highlightIndex)} y1={P.t} y2={H - P.b} stroke="#1F6B50" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
        </g>
      )}
      {average !== null && (
        <g>
          <line x1={P.l} x2={W - P.r} y1={y(average)} y2={y(average)} stroke="#D97706" strokeWidth="1.5" strokeDasharray="6 5" />
          <text x={W - P.r} y={y(average) - 5} textAnchor="end" fontSize="9.5" fill="#B45309">{averageLabel}</text>
        </g>
      )}
      {lines.map((line) => segments(line.values).map((seg, si) => (
        <g key={`${line.label}-${si}`}>
          {line.area && areaPath(seg) && <path d={areaPath(seg)} fill={line.color} opacity="0.08" />}
          <path
            d={linePath(seg)}
            fill="none"
            stroke={line.color}
            strokeWidth={line.dashed ? 1.4 : 2}
            strokeDasharray={line.dashed ? '6 5' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {seg.map((p) => {
            const prev = seg.find((q) => q.i === p.i - 1);
            const parts = [`${labels[p.i]}: ${fmtFull(p.v)}`];
            if (prev) parts.push(`Transisi: ${p.v - prev.v >= 0 ? '+' : ''}${fmtFull(p.v - prev.v)}`);
            if (average !== null) parts.push(`vs rata-rata: ${p.v - average >= 0 ? '+' : ''}${fmtFull(p.v - average)}`);
            return (
              <circle
                key={p.i}
                cx={x(p.i)}
                cy={y(p.v)}
                r="2.6"
                fill="#fff"
                stroke={line.color}
                strokeWidth="1.6"
                onClick={onPointClick ? () => onPointClick(p.i) : undefined}
                style={onPointClick ? { cursor: 'pointer' } : undefined}
              >
                <title>{`${line.label} · ${parts.join(' · ')}`}</title>
              </circle>
            );
          })}
        </g>
      )))}
      {/* Kolom transparan untuk hover per bulan. */}
      {labels.map((_, i) => (
        <rect
          key={`hit-${i}`}
          x={x(i) - stepX / 2}
          y={P.t}
          width={stepX}
          height={H - P.t - P.b}
          fill="transparent"
          onMouseEnter={() => setHover(i)}
          onClick={onPointClick ? () => onPointClick(i) : undefined}
          style={onPointClick ? { cursor: 'pointer' } : undefined}
        />
      ))}
    </svg>
    {hover !== null && tipValues.length > 0 && (
      <div
        className="pointer-events-none absolute z-10 w-max max-w-[230px] -translate-x-1/2 -translate-y-full rounded-lg bg-[#0F172A] px-3 py-2 text-white shadow-xl"
        style={{ left: `${tipLeft}%`, top: `${Math.max(10, (tipY / H) * 100)}%` }}
        role="status"
      >
        <p className="text-[11.5px] font-bold">{title(hover)}</p>
        {tipValues.map((t) => (
          <p key={t.label} className="mt-1 flex items-center gap-1.5 text-[10.5px] text-slate-300">
            <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden="true" />
            <span className="flex-1">{t.label}</span>
            <span className="font-bold text-white">{fmtFull(t.value)}</span>
          </p>
        ))}
        {onPointClick && (
          <p className="mt-1 text-[9.5px] font-semibold text-emerald-400">Klik titik untuk buka Dokumen Tersimpan</p>
        )}
      </div>
    )}
    </div>
  );
}

export function Legend({ items }) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-ink-500">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            style={{ display: 'inline-block', width: 16, height: 0, borderTop: `${it.dashed ? '1.5px dashed' : '2.5px solid'} ${it.color}` }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export default function AnalisaDokumen({ positions = [], masterData = {} }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // URL: ?cabang=ALL|<id|nama>&sales=ALL|<id|nama>&bulan=<0..11>
  const rawMonth = searchParams.get('bulan') ?? searchParams.get('month');
  const monthParam = rawMonth === null ? NaN : Number(rawMonth);
  const cabangParam = searchParams.get('cabang') || '';
  const salesParam = searchParams.get('sales') || '';
  // URL menang; bila tidak ada, filter terakhir dari sessionStorage dipakai lagi.
  const [savedFilters] = useState(loadChartFilters);
  const initialBranch = (() => {
    if (cabangParam) {
      if (cabangParam === 'ALL') return '';
      const b = (masterData.branches || []).find((x) => String(x.id) === cabangParam || String(x.name).toLowerCase() === cabangParam.toLowerCase());
      return b ? String(b.id) : '';
    }
    return savedFilters.branchId || '';
  })();
  const initialSales = (() => {
    if (salesParam) {
      if (salesParam === 'ALL') return '';
      const pos = (positions || []).find((p) => String(p.id) === salesParam);
      return pos ? pos.name : salesParam;
    }
    return savedFilters.salesName || '';
  })();
  const initialMonth = rawMonth !== null
    ? (Number.isInteger(monthParam) && monthParam >= 0 && monthParam <= 11 ? monthParam : null)
    : (Number.isInteger(savedFilters.month) ? savedFilters.month : null);
  const [month, setMonth] = useState(initialMonth);
  const [docs, setDocs] = useState([]);
  const [detailById, setDetailById] = useState(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branchId, setBranchId] = useState(initialBranch);
  const [salesName, setSalesName] = useState(initialSales);
  const [metric, setMetric] = useState(savedFilters.metric === 'pct' ? 'pct' : 'nominal');
  // Tahun grafik bisa dipilih seperti di Dashboard; ikut filter tersimpan.
  const [year, setYear] = useState(
    Number.isInteger(savedFilters.year) && savedFilters.year >= 2000 && savedFilters.year <= 2100
      ? savedFilters.year
      : CURRENT_YEAR,
  );
  const [reloadKey, setReloadKey] = useState(0);

  // Simpan filter tiap berubah supaya tidak hilang saat pindah halaman.
  useEffect(() => {
    saveChartFilters({ branchId, salesName, month, metric, year });
  }, [branchId, salesName, month, metric, year]);

  const resetChartFilters = () => {
    clearChartFilters();
    setBranchId('');
    setSalesName('');
    setMonth(null);
    setMetric('nominal');
    setYear(CURRENT_YEAR);
  };

  const positionByName = useMemo(() => new Map((positions || []).map((p) => [p.name, p])), [positions]);

  // Daftar dokumen lalu detail per dokumen (criteria_rows berisi TOTAL OMZET).
  // shortcut: satu request detail per dokumen, sama seperti Dashboard.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    listDocuments()
      .then(async (res) => {
        if (!alive) return;
        const list = res.documents || [];
        setDocs(list);
        const relevant = list.filter((d) => {
          const yr = Number(String(d.period || '').slice(0, 4));
          return yr >= year - 1 && yr <= year + 1;
        });
        const summaries = await getCriteriaSummary(relevant.map((d) => d.id));
        if (!alive) return;
        const next = new Map();
        summaries.forEach((s) => next.set(s.id, { id: s.id, criteria_rows: s.criteria_rows }));
        setDetailById(next);
      })
      .catch((err) => { if (alive) setError(errMsg(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [year, reloadKey]);

  const branchOf = (doc) => positionBranchId(docPosition(doc, positions, positionByName), positions);
  // Mendukung Gabungan: "Semua cabang" dan "Semua sales".
  const branchOptions = useMemo(
    () => [
      { value: 'Semua cabang', data: { id: '' } },
      ...(masterData.branches || []).filter((b) => b.is_active !== 0 && b.active !== 0).map((b) => ({ value: b.name, hint: b.city || '', data: b })),
    ],
    [masterData.branches],
  );

  const branchDocs = useMemo(
    () => (branchId ? docs.filter((d) => String(branchOf(d) || '') === String(branchId)) : docs),
    [docs, branchId, positions, positionByName],
  );
  // Semua sales/SPV aktif ikut masuk daftar (walau belum punya dokumen),
  // plus nama lama dari dokumen; filter cabang mengikuti posisi.
  const salesList = useMemo(() => {
    const names = new Set();
    for (const p of positions || []) {
      if (p.active === 0) continue;
      if (p.position_type !== 'SALES' && p.position_type !== 'SPV') continue;
      if (branchId) {
        const ids = (Array.isArray(p.branch_ids) && p.branch_ids.length
          ? p.branch_ids
          : (p.branch_id ? [p.branch_id] : [])).map(Number);
        if (!ids.includes(Number(branchId))) continue;
      }
      const n = String(p.name || '').trim();
      if (n) names.add(n);
    }
    branchDocs.forEach((d) => {
      const n = String(d.salesman || '').trim();
      if (n) names.add(n);
    });
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [positions, branchDocs, branchId]);

  // Opsi tahun dari dokumen yang ada + tahun berjalan (seperti Dashboard).
  const yearOptions = useMemo(() => {
    const years = new Set([String(CURRENT_YEAR)]);
    docs.forEach((d) => {
      [d.period, d.period_end].forEach((p) => {
        const y = String(p || '').slice(0, 4);
        if (/^\d{4}$/.test(y)) years.add(y);
      });
    });
    return [...years].sort((a, b) => b.localeCompare(a)).map((y) => ({ value: y }));
  }, [docs]);

  const myDocs = useMemo(
    () => (salesName ? branchDocs.filter((d) => d.salesman === salesName) : branchDocs),
    [branchDocs, salesName],
  );

  const monthly = useMemo(
    () => (metric === 'nominal' ? monthlyTotals(myDocs, detailById) : monthlyCapaian(myDocs, detailById)),
    [myDocs, detailById, metric],
  );
  const thisYear = useMemo(() => yearSeries(monthly, year), [monthly, year]);
  const lastYear = useMemo(() => yearSeries(monthly, year - 1), [monthly, year]);
  const hasPrevYear = useMemo(() => hasAny(lastYear), [lastYear]);
  const avg = useMemo(() => averageOf(lastYear), [lastYear]);
  const continuous = useMemo(
    () => (hasPrevYear ? continuousSeries(monthly, year) : [null, ...yearSeries(monthly, year), null]),
    [monthly, year, hasPrevYear],
  );

  const branchLabel = branchOptions.find((o) => String(o.data?.id || '') === String(branchId))?.value || 'Semua cabang';
  const salesIndex = salesList.indexOf(salesName);
  const salesOptions = [
    { value: 'Semua sales', data: { name: '' } },
    ...salesList.map((name) => ({ value: name, hint: positionByName.get(name)?.position_type || '', data: { name } })),
  ];
  const moveSales = (delta) => {
    if (!salesList.length) return;
    const next = salesList[(salesIndex + delta + salesList.length) % salesList.length];
    setSalesName(next);
    setMonth(null);
  };

  const monthKey = month !== null ? `${year}-${String(month + 1).padStart(2, '0')}` : null;
  const targetDoc = monthKey ? myDocs.find((d) => String(d.period || '').slice(0, 7) === monthKey) : null;
  const openMonthDoc = () => {
    if (month === null) return;
    const q = new URLSearchParams();
    if (targetDoc) q.set('id', String(targetDoc.id));
    else {
      if (salesName) q.set('name', salesName);
      q.set('periode', `${year}-${String(month + 1).padStart(2, '0')}`);
    }
    if (branchId) q.set('cabang', String(branchId));
    if (salesName) q.set('salesName', salesName);
    navigate(`/analisa/dokumen-tersimpan?${q.toString()}`);
  };

  // Klik titik bulan: buka dokumen bulan itu bila ada, selain itu pilih bulan.
  const onMonthPoint = (mi) => {
    const key = `${year}-${String(mi + 1).padStart(2, '0')}`;
    const doc = myDocs.find((d) => String(d.period || '').slice(0, 7) === key);
    if (!doc) { setMonth(mi); return; }
    const q = new URLSearchParams({ id: String(doc.id) });
    if (branchId) q.set('cabang', String(branchId));
    q.set('salesName', doc.salesman || '');
    navigate(`/analisa/dokumen-tersimpan?${q.toString()}`);
  };

  const unit = metric === 'nominal' ? 'money' : 'pct';
  const metricLabel = metric === 'nominal' ? 'Nominal (Jt)' : 'Capaian (%)';
  const empty = !loading && !error && !hasAny(thisYear) && !hasPrevYear;

  return (
    <article className="card space-y-3">
      {/* Seleksi cascading: 1 cabang, 1 sales, tanpa opsi "Semua". */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[170px] flex-1">
          <label htmlFor="an-cabang" className="mb-1 block text-[11px] font-semibold text-ink-500">Cabang</label>
          <ComboSelect
            id="an-cabang"
            compact
            displayValue={branchLabel}
            value={branchLabel}
            options={branchOptions}
            onChange={(_n, _p, opt) => { setBranchId(String(opt?.data?.id ?? '')); setMonth(null); }}
            placeholder="Pilih cabang"
          />
        </div>
        <div className="min-w-[190px] flex-[2]">
          <label htmlFor="an-sales" className="mb-1 block text-[11px] font-semibold text-ink-500">Sales</label>
          <ComboSelect
            id="an-sales"
            compact
            displayValue={salesName}
            value={salesName}
            options={salesOptions}
            onChange={(_n, _p, opt) => { setSalesName(String(opt?.data?.name ?? '')); setMonth(null); }}
            placeholder="Pilih sales"
          />
        </div>
        <div className="flex items-center gap-1 pb-0.5">
          <button type="button" aria-label="Sales sebelumnya" onClick={() => moveSales(-1)} disabled={salesList.length < 2} className="grid h-8 w-8 place-items-center rounded-md border border-[var(--line)] bg-white text-ink-600 hover:bg-slate-50 disabled:opacity-40">
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <span className="min-w-[44px] text-center text-[11.5px] tabular-nums text-ink-500">{salesIndex >= 0 ? salesIndex + 1 : '-'} / {salesList.length}</span>
          <button type="button" aria-label="Sales berikutnya" onClick={() => moveSales(1)} disabled={salesList.length < 2} className="grid h-8 w-8 place-items-center rounded-md border border-[var(--line)] bg-white text-ink-600 hover:bg-slate-50 disabled:opacity-40">
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="seg pb-0.5" role="group" aria-label="Metrik grafik">
          {[['nominal', 'Nominal (Jt)'], ['pct', 'Capaian (%)']].map(([id, label]) => (
            <button key={id} type="button" className="seg-btn" aria-pressed={metric === id} onClick={() => setMetric(id)}>{label}</button>
          ))}
        </div>
        <div className="min-w-[86px] pb-0.5">
          <label htmlFor="an-tahun" className="mb-1 block text-[11px] font-semibold text-ink-500">Tahun</label>
          <ComboSelect
            id="an-tahun"
            compact
            displayValue={String(year)}
            value={String(year)}
            options={yearOptions}
            onChange={(_n, _v, opt) => { setYear(Number(opt.value)); setMonth(null); }}
            placeholder="Pilih tahun"
          />
        </div>
        <button
          type="button"
          onClick={resetChartFilters}
          className="mb-0.5 inline-flex h-8 items-center gap-1 rounded-md border border-[var(--line)] bg-white px-2.5 text-[11.5px] font-semibold text-[var(--ink-2)] transition-colors hover:bg-slate-50"
        >
          <X size={12} aria-hidden="true" /> Reset
        </button>
      </div>

      {/* Bar konteks 1 baris. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-y border-[var(--line)] py-1.5 text-[11.5px] text-ink-500">
        <span className="font-semibold text-ink-900">{salesName || '-'}</span>
        <span aria-hidden="true">·</span>
        <span>{branchLabel || '-'}</span>
        <span aria-hidden="true">·</span>
        <span>{positionByName.get(salesName)?.position_type || '-'}</span>
        {month !== null ? (
          <span className="ml-auto flex items-center gap-1.5">
            <span className="inline-flex items-center gap-0.5 rounded-md border border-[var(--line)] bg-white px-1">
              <button type="button" aria-label="Bulan sebelumnya" onClick={() => setMonth((m) => (m + 11) % 12)} className="grid h-6 w-6 place-items-center rounded text-ink-500 hover:bg-slate-50"><ChevronLeft size={12} aria-hidden="true" /></button>
              <strong className="px-1 text-[11.5px] tabular-nums text-ink-800">{MONTHS_SHORT[month]} {year}</strong>
              <button type="button" aria-label="Bulan berikutnya" onClick={() => setMonth((m) => (m + 1) % 12)} className="grid h-6 w-6 place-items-center rounded text-ink-500 hover:bg-slate-50"><ChevronRight size={12} aria-hidden="true" /></button>
            </span>
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11.5px]" onClick={openMonthDoc}>Buka Dokumen [{MONTHS_SHORT[month]}] →</Button>
            <button type="button" aria-label="Lepas pilihan bulan" onClick={() => setMonth(null)} className="grid h-6 w-6 place-items-center rounded text-ink-400 hover:bg-slate-100 hover:text-ink-700"><X size={12} aria-hidden="true" /></button>
          </span>
        ) : (
          <span className="ml-auto text-ink-400">Klik titik bulan pada grafik untuk membuka dokumen.</span>
        )}
      </div>

      {loading ? (
        <p role="status" className="flex items-center gap-2 py-10 text-[13px] text-ink-400">
          <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Memuat data omzet...
        </p>
      ) : error ? (
        <div className="py-10 text-center" role="alert">
          <p className="mb-2 text-[13px] text-[var(--danger)]">{error}</p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>Coba lagi</Button>
        </div>
      ) : empty ? (
        <div className="py-10 text-center">
          <p className="text-[13px] font-semibold text-ink-700">Belum ada omzet untuk {year} atau {year - 1}</p>
          <p className="mt-1 text-[12px] text-ink-400">Buat dokumen dengan kriteria TOTAL OMZET untuk melihat grafik.</p>
        </div>
      ) : (
        <>
          {!hasPrevYear && (
            <p className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-600">
              Data {year - 1} belum tersedia
            </p>
          )}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <section>
              <h2 className="text-[12.5px] font-bold text-ink-900">
                Tren Omzet {year}
                <span className="ml-1 align-middle rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">{metric === 'nominal' ? 'Juta Rp' : 'Persen (%)'}</span>
              </h2>
              <p className="mb-0.5 text-[10.5px] text-ink-500">Disambung dari Desember {year - 1} sampai Januari {year + 1}.</p>
              <Legend items={[
                { label: `${year}`, color: '#047857' },
                ...(avg.value !== null ? [{ label: `Rata-rata ${year - 1}: Rp ${fmtMoney0(avg.value)} (${avg.count} bln)`, color: '#D97706', dashed: true }] : []),
              ]} />
              <LineChart
                labels={CONTINUOUS_LABELS}
                lines={[{ label: String(year), tipLabel: `${salesName ? 'Omzet' : 'Total Omzet'} ${year}`, color: '#047857', values: continuous }]}
                tooltipTitleFor={(i) => (i === 0 ? `Desember ${year - 1}` : i === 13 ? `Januari ${year + 1}` : `${MONTHS_FULL[i - 1]} ${year}`)}
                average={avg.value}
                averageLabel={avg.value !== null ? `Rata-rata ${year - 1}: Rp ${fmtMoney0(avg.value)} (${avg.count} bln)` : ''}
                unit={unit}
                showStartBand={hasPrevYear}
                highlightIndex={month !== null ? month + 1 : null}
                onPointClick={(i) => { if (i >= 1 && i <= 12) onMonthPoint(i - 1); }}
                ariaLabel={`Tren omzet ${year} untuk ${salesName || 'sales terpilih'}`}
              />
            </section>
            <section>
              <h2 className="text-[12.5px] font-bold text-ink-900">
                Perbandingan Omzet
                <span className="ml-1 align-middle rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">{metric === 'nominal' ? 'Juta Rp' : 'Persen (%)'}</span>
              </h2>
              <p className="mb-0.5 text-[10.5px] text-ink-500">Bulan yang sama, {year - 1} dibanding {year}.</p>
              <Legend items={[
                { label: String(year), color: '#047857' },
                ...(hasPrevYear ? [{ label: String(year - 1), color: '#64748B', dashed: true }] : []),
              ]} />
              <LineChart
                labels={MONTHS_SHORT}
                lines={[
                  { label: String(year), tipLabel: `${salesName ? 'Omzet' : 'Total Omzet'} ${year}`, color: '#047857', values: thisYear, area: true },
                  ...(hasPrevYear ? [{ label: String(year - 1), tipLabel: `${salesName ? 'Omzet' : 'Total Omzet'} ${year - 1}`, color: '#64748B', values: lastYear, dashed: true }] : []),
                ]}
                tooltipTitleFor={(i) => `${MONTHS_FULL[i]} ${year}`}
                unit={unit}
                highlightIndex={month}
                onPointClick={onMonthPoint}
                ariaLabel={`Perbandingan omzet bulanan ${year - 1} dan ${year} untuk ${salesName || 'sales terpilih'}`}
              />
            </section>
          </div>
        </>
      )}
    </article>
  );
}
