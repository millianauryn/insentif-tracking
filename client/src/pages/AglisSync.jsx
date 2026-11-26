import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { apiRequest, errMsg } from '../api';
import PickerChips from '../components/PickerChips';

const formatDate = (value) => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const formatDuration = (value) => value == null ? '-' : value < 1000 ? `${value} ms` : `${(value / 1000).toFixed(1)} detik`;
const actionLabel = (action) => action === 'apply' ? 'Terapkan master' : action === 'apply-selected' ? 'Terapkan terpilih' : action === 'criteria' ? 'Ambil kriteria bulanan' : 'Ambil master';

const MASTER_TABLES = [
  { key: 'divisions', label: 'Divisi', countKey: 'divisions' },
  { key: 'regions', label: 'Region', countKey: 'regions' },
  { key: 'branches', label: 'Cabang / Distributor', countKey: 'branches' },
  { key: 'principals', label: 'Principal / Produsen', countKey: 'principals' },
  { key: 'brands', label: 'Brand', countKey: 'brands' },
  { key: 'positions', label: 'Jabatan User (BM/SPV/SALES)', countKey: 'positions' },
];

const CompactCheckbox = ({ checked, onChange, disabled, className = '' }) => (
  <input
    type="checkbox"
    checked={checked}
    onChange={onChange}
    disabled={disabled}
    className={`h-3 w-3 rounded border-border text-brand-600 focus:ring-brand-500 ${className}`}
  />
);

const TableRow = ({ rows, columns, title, emptyLabel, onRowClick }) => (
  <div className="table-wrap">
    <table>
      <thead>
        <tr className="border-b border-border">
          {columns.map((col) => <th key={col.key || col} className="px-2 py-1.5 text-left font-semibold text-ink-700 text-[12px]">{col.label || col}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={columns.length} className="px-2 py-3 text-center text-ink-400 text-[12px]">{emptyLabel || 'Tidak ada data'}</td></tr>
        ) : (
          rows.map((row, index) => (
            <tr key={index} className={onRowClick ? 'cursor-pointer hover:bg-slate-50' : ''} onClick={() => onRowClick?.(row)}>
              {columns.map((col) => <td key={col.key || col} className="px-2 py-1.5 text-ink-600 text-[12px]">{col.key ? row[col.key] ?? '-' : row[col] ?? '-'}</td>)}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
);

const CompactTableWithCheckbox = ({ rows, columns, onRowSelect }) => (
  <div className="table-wrap overflow-x-auto">
    <table>
      <thead>
        <tr className="border-b border-border">
          <th className="px-2 py-1.5 text-left w-8"></th>
          {columns.map((col) => <th key={col.key || col} className="px-2 py-1.5 text-left font-semibold text-ink-700 text-[12px]">{col.label || col}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={columns.length + 1} className="px-2 py-3 text-center text-ink-400 text-[12px]">Tidak ada data</td></tr>
        ) : (
          rows.map((row, index) => (
            <tr key={index} className="hover:bg-slate-50">
              <td className="px-2 py-1.5">
                <CompactCheckbox checked={onRowSelect?.(index)} onChange={() => onRowSelect(index)} />
              </td>
              {columns.map((col) => <td key={col.key || col} className="px-2 py-1.5 text-ink-600 text-[12px]">{col.key ? row[col.key] ?? '-' : row[col] ?? '-'}</td>)}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
);

const ProgressBar = ({ progress, message, stage, status, duration }) => (
  <div className="rounded-lg border border-border bg-white p-3" aria-live="polite" aria-busy={status === 'running'}>
    <div className="mb-2 flex items-center justify-between gap-3 text-[12px]">
      <span className="font-semibold text-ink-800">{message || 'Memproses…'}</span>
      <span className="tabular-nums text-ink-500">{progress}%</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
      <div className="h-full rounded-full bg-brand-600 transition-all duration-300" style={{ width: `${progress}%` }} />
    </div>
    <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-ink-500">
      <span>Tahap: {stage || 'starting'}</span>
      <span>{status === 'running' ? 'Sedang berjalan' : `Selesai ${formatDuration(duration)}`}</span>
    </div>
  </div>
);

const RunLogTable = ({ runs }) => (
  <div className="table-wrap">
    <table>
      <thead>
        <tr>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Aksi</th>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Status</th>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Mulai</th>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Durasi</th>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Baris</th>
          <th className="px-3 py-2 text-left font-semibold text-ink-700 text-[12px]">Pesan</th>
        </tr>
      </thead>
      <tbody>
        {runs.length ? runs.map((run) => (
          <tr key={run.run_id}>
            <td className="px-3 py-1.5 text-[12px]">{actionLabel(run.action)}</td>
            <td className="px-3 py-1.5 text-[12px]"><span className={run.status === 'success' ? 'text-emerald-700' : run.status === 'error' ? 'text-red-700' : 'text-amber-700'}>{run.status}</span></td>
            <td className="px-3 py-1.5 text-[12px]">{formatDate(run.started_at)}</td>
            <td className="px-3 py-1.5 text-[12px]">{formatDuration(run.duration_ms)}</td>
            <td className="px-3 py-1.5 text-[12px] tabular-nums">{run.row_count || 0}</td>
            <td className="px-3 py-1.5 text-[12px] text-ink-400">{run.error_message || run.message || '-'}</td>
          </tr>
        )) : (
          <tr><td colSpan="6" className="text-center py-4 text-ink-400 text-[12px]">Belum ada pengambilan data.</td></tr>
        )}
      </tbody>
    </table>
  </div>
);

// Hanya akses dari localhost, bukan dari Tailscale/production
function isLocalhost() {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

export default function AglisSync() {
  if (!isLocalhost()) {
    return (
      <div className="content-card info-card p-8">
        <h2 className="text-red-700 font-semibold">Akses Ditolak</h2>
        <p className="mt-2 text-ink-600">Halaman Sinkron AGLiS hanya dapat diakses dari komputer lokal (localhost). Tidak tersedia melalui Tailscale atau production.</p>
      </div>
    );
  }

  const [preview, setPreview] = useState(null);
  const [criteriaPreview, setCriteriaPreview] = useState(null);
  const [currentRun, setCurrentRun] = useState(null);
  const [runs, setRuns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selectedTables, setSelectedTables] = useState([]);
  const [appliedTables, setAppliedTables] = useState(new Set());
  const [expandedTable, setExpandedTable] = useState(null);
  // Per-table selected item indices: { tableKey: Set<number> }
  const [selectedItems, setSelectedItems] = useState(new Map());
  const pollTimer = useRef(null);

  const loadRuns = async () => {
    const data = await apiRequest('/api/aglis/runs');
    const nextRuns = data.runs || [];
    setRuns(nextRuns);
    const applied = new Set();
    nextRuns.filter(r => r.action === 'apply-selected' && r.status === 'success' && r.counts)
      .forEach(r => Object.keys(r.counts).forEach(k => { if (r.counts[k] > 0) applied.add(k); }));
    setAppliedTables(applied);
  };

  useEffect(() => {
    loadRuns().catch((err) => setError(errMsg(err)));
    return () => { if (pollTimer.current) window.clearTimeout(pollTimer.current); };
  }, []);

  const pollRun = async (runId, retry = 0) => {
    try {
      const run = await apiRequest(`/api/aglis/runs/${runId}`);
      setCurrentRun(run);
      if (run.result) {
        if (run.action === 'criteria') setCriteriaPreview(run.result);
        else setPreview(run.result);
      }
      if (run.status === 'running') {
        pollTimer.current = window.setTimeout(() => pollRun(runId), 600);
        return;
      }
      setBusy(false);
      await loadRuns();
      if (run.status === 'success') setMessage(`${actionLabel(run.action)} selesai dalam ${formatDuration(run.duration_ms)}.`);
      else setError(run.error_message || run.message || 'Sinkronisasi AGLiS gagal.');
    } catch (err) {
      if (retry < 10) {
        setError(`Menghubungkan kembali ke API… (${retry + 1}/10)`);
        pollTimer.current = window.setTimeout(() => pollRun(runId, retry + 1), 1000);
        return;
      }
      setBusy(false);
      try { await loadRuns(); } catch { /* ignore */ }
      setError(errMsg(err));
    }
  };

  const start = async (action) => {
    if (action === 'apply' && !preview) return;
    if (action === 'apply' && !window.confirm('Terapkan SEMUA master data AGLiS ke Data Master lokal? Kriteria tidak ikut serta dan database AGLiS tetap tidak ditulis.')) return;
    if (action === 'apply-selected') {
      const tableSel = selectedTables.length > 0;
      const itemSel = expandedTable && selectedItems.get(expandedTable)?.size > 0;
      if (!tableSel && !itemSel) return;
      if (!window.confirm(`Terapkan data terpilih ke Data Master lokal?`)) return;
    }
    setBusy(true); setError(''); setMessage(''); setCurrentRun(null);
    try {
      // Build body: selected tables OR individual items from expanded table
      const body = {
        action: 'apply-selected',
        tables: selectedTables,
        items: expandedTable ? Array.from(selectedItems.get(expandedTable) || []).map(i => ({ ...preview[expandedTable]?.[i], __tableKey: expandedTable })) : [],
      };
      const { runId } = await apiRequest('/api/aglis/sync', { method: 'POST', body: JSON.stringify(body) });
      await pollRun(runId);
    } catch (err) { setBusy(false); setError(errMsg(err)); }
  };

  const toggleTable = (tableKey) => {
    setSelectedTables(prev => prev.includes(tableKey) ? prev.filter(k => k !== tableKey) : [...prev, tableKey]);
  };

  const selectAllTables = () => {
    const allKeys = MASTER_TABLES.map(t => t.key).filter(k => !appliedTables.has(k));
    setSelectedTables(allKeys);
  };

  const clearSelection = () => setSelectedTables([]);

  const toggleExpanded = (tableKey) => {
    setExpandedTable(prev => prev === tableKey ? null : tableKey);
    if (prev !== tableKey) {
      setSelectedItems(prev => { const n = new Map(prev); n.delete(tableKey); return n; });
    }
  };

  const toggleItem = (tableKey, index) => {
    setSelectedItems(prev => {
      const n = new Map(prev);
      const s = new Set(n.get(tableKey) || []);
      if (s.has(index)) s.delete(index);
      else s.add(index);
      n.set(tableKey, s);
      return n;
    });
  };

  const toggleAllItems = (tableKey, selectAll) => {
    setSelectedItems(prev => {
      const n = new Map(prev);
      if (selectAll) {
        const rows = preview[tableKey] || [];
        n.set(tableKey, new Set(rows.map((_, i) => i)));
      } else {
        n.delete(tableKey);
      }
      return n;
    });
  };

  const hasPreview = !!preview;

  return (
    <div className="flex flex-col gap-4">
      <section className="content-card info-card">
        <div className="section-heading">
          <div>
            <h2>Sinkronisasi AGLiS</h2>
            <p>Ambil data dari AGLiS (READ-ONLY), lihat progress, lalu pilih data master yang disimpan lokal.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => start('master')} disabled={busy}>
            {busy ? 'Mengambil data…' : 'Ambil Master dari AGLiS'}
          </Button>
          <Button variant="outline" onClick={() => start('criteria')} disabled={busy}>
            Ambil Kriteria Bulan Ini
          </Button>
        </div>
        <p className="mt-2 text-[12px] text-ink-500">Master bisa diambil berkali-kali. Setelah di-fetch, pilih tabel atau item data yang ingin diterapkan ke Data Master lokal.</p>

        {currentRun && <ProgressBar progress={currentRun.progress || 0} message={currentRun.message} stage={currentRun.stage} status={currentRun.status} duration={currentRun.duration_ms} />}
        {message && <p className="mt-3 text-[13px] text-emerald-700">{message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {preview && <p className="mt-3 text-[12px] text-ink-500">{preview.note}</p>}
        {criteriaPreview?.period && <p className="mt-2 text-[12px] text-ink-500">Kriteria terakhir: {criteriaPreview.period.year}-{String(criteriaPreview.period.month).padStart(2, '0')} ({criteriaPreview.criteria?.length || 0} baris).</p>}
      </section>

      {hasPreview && (
        <section className="content-card info-card">
          <div className="section-heading">
            <div>
              <h2>Pilih Tabel Master untuk Diterapkan</h2>
              <p>Data dari AGLiS sudah di-fetch. Centang tabel untuk mengambil semua, atau klik nama tabel untuk pilih item per baris.</p>
            </div>
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={selectAllTables} disabled={busy || selectedTables.length === MASTER_TABLES.filter(t => !appliedTables.has(t.key)).length}>Pilih Semua Tabel</Button>
            <Button variant="ghost" size="sm" onClick={clearSelection} disabled={busy || selectedTables.length === 0}>Bersihkan</Button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr className="border-b border-border">
                  <th className="px-2 py-1.5 text-left font-semibold text-ink-700 text-[12px]">Pilih</th>
                  <th className="px-2 py-1.5 text-left font-semibold text-ink-700 text-[12px]">Tabel Master</th>
                  <th className="px-2 py-1.5 text-right font-semibold text-ink-700 text-[12px]">Jumlah Data</th>
                  <th className="px-2 py-1.5 text-left font-semibold text-ink-700 text-[12px]">Status</th>
                </tr>
              </thead>
              <tbody>
                {MASTER_TABLES.map((table) => {
                  const count = preview[table.key]?.length || 0;
                  const isApplied = appliedTables.has(table.key);
                  const checked = selectedTables.includes(table.key);
                  const isExpanded = expandedTable === table.key;
                  const itemCount = selectedItems.get(table.key)?.size || 0;
                  return (
                    <tr key={table.key} className={isApplied ? 'opacity-50' : ''}>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1.5 cursor-pointer" onClick={() => toggleExpanded(table.key)}>
                          <CompactCheckbox checked={checked} onChange={() => toggleTable(table.key)} disabled={isApplied} />
                          <span className="font-medium text-ink-900 flex-1 truncate" onClick={() => toggleExpanded(table.key)}>{table.label}</span>
                          <span className="text-[10px] text-ink-400">{isExpanded ? '▼' : '▶'}</span>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right text-ink-600 tabular-nums text-[12px]">{count.toLocaleString()} baris</td>
                      <td className="px-2 py-1.5 text-[11px] text-ink-400">{isApplied ? 'Sudah diterapkan' : itemCount > 0 ? `${itemCount} item dipilih` : 'Belum dipilih'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {expandedTable && preview[expandedTable] && (
            <div className="mt-3 border-t border-border pt-3">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[13px] font-semibold text-ink-800">{MASTER_TABLES.find(t => t.key === expandedTable)?.label} — Pilih Item</h3>
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => toggleAllItems(expandedTable, true)}>Pilih Semua</Button>
                  <Button variant="outline" size="sm" onClick={() => toggleAllItems(expandedTable, false)}>Kosongkan</Button>
                </div>
              </div>
              <CompactTableWithCheckbox
                rows={preview[expandedTable]}
                columns={[
                  { key: 'name', label: 'Nama' },
                  { key: 'code', label: 'Kode' },
                  { key: 'division', label: 'Divisi' },
                  { key: 'principal', label: 'Principal' },
                  { key: 'branch_abbrev', label: 'Singkatan Cabang' },
                  { key: 'position_type', label: 'Jabatan' },
                  { key: 'isBM', label: 'BM?' },
                ].filter(c => preview[expandedTable][0]?.[c.key] !== undefined)}
                onRowSelect={(index) => {
                  const s = selectedItems.get(expandedTable) || new Set();
                  return s.has(index);
                }}
              />
              <p className="mt-1 text-[11px] text-ink-500">
                {selectedItems.get(expandedTable)?.size || 0} item dipilih dari {preview[expandedTable].length} baris.
              </p>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="default" onClick={() => start('apply-selected')} disabled={busy || (!hasPreview && !selectedTables.length) || (selectedTables.length === 0 && (!expandedTable || (selectedItems.get(expandedTable)?.size || 0) === 0))}>
              Terapkan Terpilih
            </Button>
            <Button variant="outline" onClick={() => start('apply')} disabled={busy || !hasPreview}>
              Terapkan Semua (Full)
            </Button>
          </div>
        </section>
      )}

      <section className="content-card info-card">
        <div className="section-heading"><div><h2>Log Pengambilan Data</h2><p>Riwayat run terakhir dari AGLiS.</p></div></div>
        <RunLogTable runs={runs} />
      </section>

      {preview && (
        <>
          <TableRow title="Divisi" rows={preview.divisions} columns={[{key:'name',label:'Nama'}]} emptyLabel="Tidak ada divisi" />
          <TableRow title="Principal / Produsen" rows={preview.principals} columns={[{key:'name',label:'Nama'}]} emptyLabel="Tidak ada principal" note="Dari master vendor PVMA." />
          <TableRow title="Brand" rows={preview.brands} columns={[{key:'division',label:'Divisi'},{key:'name',label:'Brand'},{key:'principal',label:'Principal'}]} emptyLabel="Tidak ada brand" note="Divisi → brand, dengan produsen dari PVMA." />
          <TableRow title="Cabang / Distributor" rows={preview.branches} columns={[{key:'code',label:'Kode'},{key:'name',label:'Nama'}]} emptyLabel="Tidak ada cabang" />
          <TableRow title="Region" rows={preview.regions} columns={[{key:'name',label:'Nama'}]} emptyLabel="Tidak ada region" note="Hanya 4 provinsi Kalimantan." />
          <TableRow title="Jabatan User (BM/SPV/SALES)" rows={preview.positions} columns={[
            {key:'name',label:'Nama'},
            {key:'sales_code',label:'Kode Sales'},
            {key:'position_type',label:'Jabatan'},
            {key:'branch_abbrev',label:'Singkatan Cabang'},
            {key:'isBM',label:'BM?'},
          ]} emptyLabel="Tidak ada jabatan user" note="Placeholder XXXX/VACANT dibuang. (BM) di nama = jabatan BM." />
        </>
      )}
      {criteriaPreview && <TableRow title="Kriteria Bulanan (terpisah)" rows={criteriaPreview.criteria || []} columns={[{key:'code',label:'Kode'},{key:'name',label:'Nama'},{key:'effective_calls',label:'Effective Calls'},{key:'item_faktur',label:'Item/Faktur'},{key:'langganan_transaksi',label:'Langganan Transaksi'},{key:'call_compliance',label:'Call Compliance'}]} emptyLabel="Tidak ada kriteria" note="Diproses satu kali per bulan dan tidak masuk master data." />}
    </div>
  );
}