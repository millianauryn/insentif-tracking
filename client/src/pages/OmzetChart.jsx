import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import ComboSelect from '../components/ComboSelect';
import { Button } from '../components/ui/button';
import { errMsg, getDocument, listDocuments } from '../api';
import { docPosition, positionBranchId } from '../lib/docHierarchy';
import {
  CONTINUOUS_LABELS, MONTHS_SHORT, average, continuousSeries, monthlyTotals, shortMoney, yearSeries,
} from '../lib/omzetSeries';

const W = 760;

// Grafik garis sederhana (SVG): sumbu Y nominal, sumbu X label bulan.
// lines: [{ color, values, label, dashed? }]; dashedAt = garis putus-putus horizontal.
export function LineChart({ labels, lines, dashedAt = null, dashedLabel = '', height = 180, ariaLabel, highlightIndex = null }) {
  const H = height;
  const P = { l: 46, r: 12, t: 12, b: 24 };
  const all = [...lines.flatMap((l) => l.values), ...(dashedAt ? [dashedAt] : [])].map(Number).filter(Number.isFinite);
  const max = Math.max(1, ...all) * 1.1;
  const n = labels.length;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / Math.max(1, n - 1);
  const y = (v) => P.t + (H - P.t - P.b) * (1 - (Number(v) || 0) / max);
  const path = (values) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="w-full max-w-[760px]">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#EDF1EF" strokeWidth="1" />
          <text x={P.l - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#7B8985">{shortMoney(t)}</text>
        </g>
      ))}
      {labels.map((label, i) => (
        <text key={`${label}-${i}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="9" fill="#7B8985">{label}</text>
      ))}
      {highlightIndex !== null && highlightIndex >= 0 && highlightIndex < n && (
        <g>
          <rect x={x(highlightIndex) - 10} y={P.t} width={20} height={H - P.t - P.b} fill="#1F6B50" opacity="0.07" />
          <line x1={x(highlightIndex)} x2={x(highlightIndex)} y1={P.t} y2={H - P.b} stroke="#1F6B50" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
        </g>
      )}
      {dashedAt !== null && (
        <g>
          <line x1={P.l} x2={W - P.r} y1={y(dashedAt)} y2={y(dashedAt)} stroke="#B45309" strokeWidth="1.5" strokeDasharray="6 5" />
          <text x={W - P.r} y={y(dashedAt) - 5} textAnchor="end" fontSize="10" fill="#B45309">
            {dashedLabel} {shortMoney(dashedAt)}
          </text>
        </g>
      )}
      {lines.map((line) => (
        <g key={line.label}>
          <path
            d={path(line.values)}
            fill="none"
            stroke={line.color}
            strokeWidth={line.dashed ? 1.3 : 1.8}
            strokeDasharray={line.dashed ? '6 5' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {line.values.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r="2.4" fill="#fff" stroke={line.color} strokeWidth="1.5">
              <title>{`${line.label} · ${labels[i]}: Rp ${(Number(v) || 0).toLocaleString('id-ID')}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}

function Legend({ items }) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-500">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block', width: 18, height: 0,
              borderTop: `${it.dashed ? '1.5px dashed' : '2.5px solid'} ${it.color}`,
            }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export default function OmzetChart({ positions = [], masterData = {} }) {
  const year = new Date().getFullYear();
  const [searchParams] = useSearchParams();
  // Filter awal dari URL (dipakai tombol "Kembali ke Grafik").
  const monthParam = Number(searchParams.get('month'));
  const highlightMonth = Number.isInteger(monthParam) && monthParam >= 0 && monthParam <= 11 ? monthParam : null;
  const [docs, setDocs] = useState([]);
  const [detailById, setDetailById] = useState(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branchId, setBranchId] = useState(searchParams.get('cabang') || '');
  const [salesName, setSalesName] = useState(searchParams.get('sales') || '');
  const [reloadKey, setReloadKey] = useState(0);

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
          const y = Number(String(d.period || '').slice(0, 4));
          return y >= year - 1 && y <= year + 1;
        });
        const pairs = await Promise.all(relevant.map((d) => getDocument(d.id)
          .then((r) => [d.id, r.document])
          .catch(() => [d.id, null])));
        if (!alive) return;
        const next = new Map();
        pairs.forEach(([id, doc]) => { if (doc) next.set(id, doc); });
        setDetailById(next);
      })
      .catch((err) => { if (alive) setError(errMsg(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [year, reloadKey]);

  const branchOptions = useMemo(
    () => [{ value: 'Semua cabang', data: { id: '' } }, ...(masterData.branches || []).map((b) => ({ value: b.name, hint: b.city || '', data: b }))],
    [masterData.branches],
  );
  const salesOptions = useMemo(() => {
    const names = [...new Set(docs.map((d) => d.salesman).filter(Boolean))].sort();
    return [{ value: 'Semua sales', data: { name: '' } }, ...names.map((n) => ({ value: n, data: { name: n } }))];
  }, [docs]);

  const filteredDocs = useMemo(() => docs.filter((d) => {
    if (salesName && d.salesman !== salesName) return false;
    if (branchId) {
      const pos = docPosition(d, positions, positionByName);
      const bid = positionBranchId(pos, positions);
      if (String(bid || '') !== String(branchId)) return false;
    }
    return true;
  }), [docs, salesName, branchId, positions, positionByName]);

  const monthly = useMemo(() => monthlyTotals(filteredDocs, detailById), [filteredDocs, detailById]);
  const thisYear = useMemo(() => yearSeries(monthly, year), [monthly, year]);
  const lastYear = useMemo(() => yearSeries(monthly, year - 1), [monthly, year]);
  const continuous = useMemo(() => continuousSeries(monthly, year), [monthly, year]);
  const lastYearAvg = useMemo(() => average(lastYear), [lastYear]);
  const hasData = filteredDataHasValues(thisYear) || filteredDataHasValues(lastYear);

  return (
    <article className="card">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="min-w-[170px] flex-1">
          <label htmlFor="chart-cabang" className="mb-1 block text-[11px] font-semibold text-ink-500">Cabang</label>
          <ComboSelect
            id="chart-cabang"
            compact
            displayValue={branchOptions.find((o) => String(o.data?.id || '') === String(branchId))?.value || 'Semua cabang'}
            value={branchOptions.find((o) => String(o.data?.id || '') === String(branchId))?.value || 'Semua cabang'}
            options={branchOptions}
            onChange={(_n, _p, opt) => setBranchId(String(opt?.data?.id ?? ''))}
            placeholder="Semua cabang"
          />
        </div>
        <div className="min-w-[170px] flex-1">
          <label htmlFor="chart-sales" className="mb-1 block text-[11px] font-semibold text-ink-500">Sales</label>
          <ComboSelect
            id="chart-sales"
            compact
            displayValue={salesName || 'Semua sales'}
            value={salesName || 'Semua sales'}
            options={salesOptions}
            onChange={(_n, _p, opt) => setSalesName(String(opt?.data?.name ?? ''))}
            placeholder="Semua sales"
          />
        </div>
        <span className="pb-1.5 text-[11.5px] tabular-nums text-ink-400">{filteredDocs.length} dokumen</span>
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
      ) : !hasData ? (
        <div className="py-10 text-center">
          <p className="text-[13px] font-semibold text-ink-700">Belum ada omzet untuk {year} atau {year - 1}</p>
          <p className="mt-1 text-[12px] text-ink-400">Buat dokumen dengan kriteria TOTAL OMZET untuk melihat grafik.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <section>
            <h2 className="text-[12.5px] font-bold text-ink-900">Tren omzet {year}</h2>
            <p className="mb-0.5 text-[11px] text-ink-500">
              Disambung dari Desember {year - 1} sampai Januari {year + 1}. Putus-putus = rata-rata omzet {year - 1}.
            </p>
            <Legend items={[
              { label: `Omzet ${year}`, color: '#1F6B50' },
              { label: `Rata-rata ${year - 1}`, color: '#B45309', dashed: true },
            ]} />
            <LineChart
              labels={CONTINUOUS_LABELS}
              lines={[{ label: `Omzet`, color: '#1F6B50', values: continuous }]}
              dashedAt={lastYearAvg || null}
              dashedLabel="rata-rata lalu"
              ariaLabel={`Tren omzet ${year} dengan garis rata-rata omzet ${year - 1}`}
              highlightIndex={highlightMonth !== null ? highlightMonth + 1 : null}
            />
          </section>

          <section className="border-t border-[var(--line)] pt-4">
            <h2 className="text-[12.5px] font-bold text-ink-900">Apples to Apples</h2>
            <p className="mb-0.5 text-[11px] text-ink-500">Omzet per bulan, {year - 1} dibanding {year}.</p>
            <Legend items={[
              { label: `${year - 1}`, color: '#1D4ED8' },
              { label: `${year}`, color: '#B42318' },
            ]} />
            <LineChart
              labels={MONTHS_SHORT}
              lines={[
                { label: String(year - 1), color: '#1D4ED8', values: lastYear },
                { label: String(year), color: '#B42318', values: thisYear },
              ]}
              ariaLabel={`Perbandingan omzet bulanan ${year - 1} dan ${year}`}
              highlightIndex={highlightMonth}
            />
          </section>
        </div>
      )}
    </article>
  );
}

function filteredDataHasValues(series) {
  return (series || []).some((v) => Number(v) > 0);
}
