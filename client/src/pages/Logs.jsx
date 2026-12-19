import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';
import { getLogs, errMsg } from '../api';
import { Button } from '../components/ui/button';
import ListPager from '../components/ListPager';

const TABS = [
  { id: 'audit', label: 'Audit' },
  { id: 'login', label: 'Login' },
  { id: 'input', label: 'Input' },
];

const fmtStamp = (value) => {
  if (!value) return '-';
  const d = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(d);
};

// Tabel log bisa dirender terpisah supaya mudah diuji.
export function LogTable({ type, rows, loading, error, onRetry }) {
  const isLogin = type === 'login';
  const headers = isLogin
    ? ['Waktu', 'Username', 'Status', 'IP']
    : ['Waktu', 'Aktor', 'Aksi', 'Entitas', 'Detail'];
  const cols = headers.length;

  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={cols} className="py-6 text-center text-[var(--ink-2)]"><Loader2 size={14} className="mr-1.5 inline animate-spin" aria-hidden="true" />Memuat log...</td></tr>
          ) : error ? (
            <tr>
              <td colSpan={cols} className="py-6 text-center">
                <p className="mb-2 text-[var(--danger)]">{error}</p>
                <Button variant="outline" size="sm" onClick={onRetry}>Coba lagi</Button>
              </td>
            </tr>
          ) : rows.length ? rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-[var(--ink-2)]">{fmtStamp(r.created_at)}</td>
              {isLogin ? (
                <>
                  <td className="cell-main">{r.username}</td>
                  <td>
                    <span className={`text-[11px] font-semibold ${Number(r.success) ? 'text-emerald-700' : 'text-[var(--danger)]'}`}>
                      {Number(r.success) ? 'Berhasil' : 'Gagal'}
                    </span>
                  </td>
                  <td className="text-[var(--ink-2)]">{r.ip || '-'}</td>
                </>
              ) : (
                <>
                  <td className="cell-main">{r.actor || '-'}</td>
                  <td>{r.action}</td>
                  <td className="text-[var(--ink-2)]">{r.entity_type} #{r.entity_id}</td>
                  <td className="text-[var(--ink-2)]">{r.salesman || r.period ? `${r.salesman || '-'} · ${r.period || '-'}` : '-'}</td>
                </>
              )}
            </tr>
          )) : (
            <tr><td colSpan={cols} className="py-6 text-center text-[var(--ink-3)]">Belum ada log.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function Logs() {
  const [searchParams] = useSearchParams();
  const typeParam = searchParams.get('type');
  const [type, setType] = useState(TABS.some((t) => t.id === typeParam) ? typeParam : 'audit');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Submenu drawer mengubah ?type= tanpa remount halaman.
  useEffect(() => {
    if (typeParam && TABS.some((t) => t.id === typeParam) && typeParam !== type) {
      setType(typeParam);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeParam]);

  // Ketik dulu, kirim setelah 300ms supaya tidak satu request per huruf.
  useEffect(() => {
    const t = setTimeout(() => { setQ(qInput); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [qInput]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    getLogs({ type, q, limit, offset: (page - 1) * limit })
      .then((res) => { if (!alive) return; setRows(res.rows || []); setTotal(Number(res.total) || 0); })
      .catch((err) => { if (alive) { setRows([]); setError(errMsg(err)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, q, limit, page]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <article className="card">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="seg" role="group" aria-label="Jenis log">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="seg-btn"
              aria-pressed={type === t.id}
              onClick={() => { setType(t.id); setPage(1); }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[180px] flex-1">
          <label htmlFor="log-search" className="sr-only">Cari log</label>
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-3)]" aria-hidden="true" />
          <input
            id="log-search"
            type="search"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder={type === 'login' ? 'Cari username...' : 'Cari aktor atau aksi...'}
            className="input h-8 w-full text-[12.5px]"
            style={{ paddingLeft: 30 }}
          />
        </div>
        <span className="text-[11.5px] tabular-nums text-[var(--ink-3)]">{total} baris</span>
      </div>

      <LogTable type={type} rows={rows} loading={loading} error={error} onRetry={() => setPage((p) => p)} />

      {total > limit && (
        <div className="mt-2">
          <ListPager page={page} pages={totalPages} total={total} limit={limit} onPage={setPage} onLimit={(v) => { setLimit(v); setPage(1); }} />
        </div>
      )}
    </article>
  );
}
