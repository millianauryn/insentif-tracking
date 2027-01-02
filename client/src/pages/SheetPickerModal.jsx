import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PanelLeft, Loader2 } from 'lucide-react';
import { Button } from '../components/ui/button';
import { useToast } from '../components/Toast';
import { fmtMoney0 } from '../lib/format';
import { previewIncentiveSheet } from '../api';
import ComboSelect from '../components/ComboSelect';

// Huruf kolom Excel dari indeks (1->A, 27->AA).
const colLetter = (n) => {
  let s = '';
  let x = n;
  while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); }
  return s;
};

// Nilai preview: uang ribuan dibulatkan, persen dibulatkan ke bulat, angka lain maks 2 desimal.
const previewCellText = (cell) => {
  if (!cell || typeof cell.n !== 'number') return cell?.v || '';
  const fmt = cell.fmt || '';
  if (fmt.includes('%')) return `${Math.round(cell.n * 100)}%`;
  if (/#,##0/.test(fmt)) return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(cell.n));
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(cell.n);
};

const TOTAL_RE = /^T\s*O\s*T\s*A\s*L/i;
const cellOf = (row, col) => row.cells.find((c) => c.col === col);
const cellNum = (row, col) => cellOf(row, col)?.n ?? null;
const cellTextOf = (row, col) => (cellOf(row, col)?.v || '').trim();

// Status golongan mengikuti aturan aplikasi (golonganStats): target > 0 dan
// capaian >= target = Tercapai, capaian di bawahnya = Gugur. Kata di kolom KET
// dipakai sebagai cadangan bila angkanya tidak ada.
function statusOfGolongan(row) {
  if (row.total) return 'total';
  if (row.target > 0) return row.tercapai >= row.target ? 'tercapai' : 'gugur';
  if (/gugur/i.test(row.ket)) return 'gugur';
  if (/tercapai/i.test(row.ket)) return 'tercapai';
  return '';
}

// Baris tabel golongan dari grid preview: diawali header GOLONGAN, berakhir
// sebelum spacer / seksi KRITERIA. Kolom A label, B target, C tercapai,
// D persen (pecahan), E KET.
function golonganRowsFrom(previewRows) {
  const headerIdx = previewRows.findIndex((r) => /GOLONGAN/i.test(cellTextOf(r, 1)));
  if (headerIdx < 0) return [];
  const out = [];
  for (let i = headerIdx + 1; i < previewRows.length; i += 1) {
    const row = previewRows[i];
    if (row.spacer) break;
    if (/KRITERIA/i.test(cellTextOf(row, 1))) break;
    const label = cellTextOf(row, 1);
    // Header kolom bisa muncul dua lapis (judul seksi + header berisi angka
    // kosong); baris murni bernama GOLONGAN bukan data, buang.
    if (!label || /^GOLONGAN$/i.test(label)) continue;
    out.push({
      r: row.r,
      label,
      target: cellNum(row, 2),
      tercapai: cellNum(row, 3),
      pct: cellNum(row, 4),
      ket: cellTextOf(row, 5),
      total: TOTAL_RE.test(label),
    });
  }
  return out;
}

function Skel() {
  return (
    <div className="space-y-2 p-3" aria-label="Memuat preview sheet">
      {[92, 78, 85, 60, 88, 72, 66].map((w, i) => (
        <div key={i} className="spm-skel" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function FilterPills({ options, value, onChange, label }) {
  return (
    <div className="flex min-w-0 items-center gap-1 overflow-x-auto" role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`filter-chip cursor-pointer whitespace-nowrap ${value === opt.id ? ' is-on' : ''}`}
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function StatusPill({ status }) {
  if (status === 'total') return null;
  if (status === 'tercapai') {
    return <span className="status-pill success sm"><span className="sr-only">Status: </span>Tercapai</span>;
  }
  if (status === 'gugur') {
    return <span className="status-pill danger sm"><span className="sr-only">Status: </span>Gugur</span>;
  }
  return <span className="text-[11px] text-[var(--grey)]">-</span>;
}

// Popup pemilih sheet Excel, layout master-detail: daftar sheet di kiri
// (bisa dilipat), preview sheet aktif di kanan, hasil import di tab sendiri.
// Wrapper tanpa hook supaya merender null saat tertutup tidak butuh konteks
// Router/Toast; seluruh hook hidup di Inner yang hanya ter-remount saat buka.
export default function SheetPickerModal(props) {
  if (!props.open) return null;
  return <SheetPickerModalInner {...props} />;
}

function SheetPickerModalInner({
  parsedSheets, isSalesSheet, isImportableSheet, selectedSheets, toggleSheet, onSetSelection,
  onImportExcel, handleLoadSheet,
  previewSheet, setPreviewSheet, previewCache, previewLoading, previewError, onRetryPreview, pendingFile,
  closePicker,
  importReport, overwriteSheets, toggleOverwrite, importing,
  handleImportSelected, handleOverwriteAll, onImportSheets,
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const modalRef = useRef(null);
  const [view, setView] = useState('pick');
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches);
  const [sheetQuery, setSheetQuery] = useState('');
  const [sheetFilter, setSheetFilter] = useState('all');
  const [previewMode, setPreviewMode] = useState('tabel');
  const [golQuery, setGolQuery] = useState('');
  const [golFilter, setGolFilter] = useState('all');
  const [reportQuery, setReportQuery] = useState('');
  const [reportFilter, setReportFilter] = useState('all');

  const salesCount = parsedSheets.filter(isSalesSheet).length;
  const spvCount = parsedSheets.filter((s) => s.type === 'spv').length;
  const importableCount = parsedSheets.filter(isImportableSheet).length;
  const activeSheet = parsedSheets.find((s) => s.sheet === previewSheet) || null;

  // Seluruh pasangan konflik (nama orang + periode sama), tidak tergantung
  // pilihan centang; penyelesaian dilakukan di halaman konflik.
  const conflictGroups = useMemo(() => {
    const groups = new Map();
    for (const s of parsedSheets) {
      if (!isImportableSheet(s)) continue;
      const person = s.type === 'spv' ? `SPV:${s.spv_name || ''}` : (s.salesman || '');
      const key = `${person}|${s.period || ''}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return [...groups.values()].filter((g) => g.length > 1);
  }, [parsedSheets, isImportableSheet]);

  const conflictedSheets = useMemo(() => new Set(conflictGroups.flatMap((g) => g.map((s) => s.sheet))), [conflictGroups]);
  // Konflik yang dua-duanya tercentang: import hanya memakai salah satu, jadi
  // ini peringatan aktif di footer, bukan sekadar informasi.
  const activeConflicts = conflictGroups.filter((g) => g.filter((s) => selectedSheets.has(s.sheet)).length > 1);

  const pickWinner = (group, winner) => {
    const next = new Set(selectedSheets);
    for (const s of group) {
      if (s.sheet === winner) next.add(s.sheet);
      else next.delete(s.sheet);
    }
    onSetSelection(next);
  };

  // Grup konflik yang ikut terpilih: tampil di halaman konflik dan
  // pemenangnya bisa diganti kapan saja sebelum import dijalankan.
  const visibleConflictGroups = conflictGroups.filter((g) => g.some((s) => selectedSheets.has(s.sheet)));

  // Klik Import: bila masih ada pasang tercentang dua-duanya, buka halaman
  // konflik dulu; import hanya jalan bila semua pasang sudah satu pilihan.
  // Satu pasang konflik per halaman: indeks pasang aktif + label orangnya.
  const [activeConflictIdx, setActiveConflictIdx] = useState(0);
  const safeConflictIdx = visibleConflictGroups.length
    ? Math.min(Math.max(activeConflictIdx, 0), visibleConflictGroups.length - 1)
    : 0;
  const personLabelOf = (g) => (g[0].type === 'spv' ? `SPV: ${g[0].spv_name || '-'}` : (g[0].salesman || '-'));
  const openConflictPage = () => {
    const idx = visibleConflictGroups.findIndex((g) => g.filter((s) => selectedSheets.has(s.sheet)).length !== 1);
    setActiveConflictIdx(idx >= 0 ? idx : 0);
    setView('konflik');
  };

  const handleImportClick = () => {
    if (activeConflicts.length > 0) { openConflictPage(); return; }
    handleImportSelected();
  };

  // Grid A-B di halaman konflik memakai preview yang sama dengan mode Grid
  // di halaman pilih; yang belum ada di cache dimuat di sini sekali per sheet.
  const [conflictPreviews, setConflictPreviews] = useState(() => new Map());
  const [conflictPreviewError, setConflictPreviewError] = useState('');
  const [conflictRetry, setConflictRetry] = useState(0);
  const conflictRequestedRef = useRef(new Set());
  useEffect(() => {
    if (view !== 'konflik' || !pendingFile) return undefined;
    const needed = visibleConflictGroups.flatMap((g) => g.map((s) => s.sheet))
      .filter((name) => !previewCache.has(name) && !conflictPreviews.has(name) && !conflictRequestedRef.current.has(name));
    if (!needed.length) return undefined;
    needed.forEach((name) => conflictRequestedRef.current.add(name));
    let cancelled = false;
    Promise.allSettled(needed.map((name) => previewIncentiveSheet(pendingFile, name).then((res) => [name, res.rows || []])))
      .then((results) => {
        if (cancelled) return;
        if (results.some((r) => r.status === 'rejected')) setConflictPreviewError('Sebagian preview gagal dimuat.');
        const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        if (ok.length) {
          setConflictPreviews((prev) => {
            const next = new Map(prev);
            ok.forEach(([name, rows]) => next.set(name, rows));
            return next;
          });
        }
      });
    return () => { cancelled = true; };
  }, [view, pendingFile, visibleConflictGroups, previewCache, conflictPreviews, conflictRetry]);

  const visibleSheets = useMemo(() => {
    const q = sheetQuery.trim().toLowerCase();
    return parsedSheets.filter((s) => {
      if (q && !`${s.sheet} ${s.salesman || ''} ${s.spv_name || ''}`.toLowerCase().includes(q)) return false;
      if (sheetFilter === 'sales') return s.type === 'sales';
      if (sheetFilter === 'spv') return s.type === 'spv';
      if (sheetFilter === 'konflik') return conflictedSheets.has(s.sheet);
      if (sheetFilter === 'diabaikan') return !isImportableSheet(s);
      return true;
    });
  }, [parsedSheets, sheetQuery, sheetFilter, conflictedSheets, isImportableSheet]);

  const previewRows = previewCache.get(previewSheet) || [];
  const tableRows = useMemo(() => golonganRowsFrom(previewRows), [previewRows]);
  const totalCards = tableRows.filter((r) => r.total);
  const visibleTableRows = useMemo(() => {
    const q = golQuery.trim().toLowerCase();
    return tableRows.filter((r) => {
      if (q && !r.label.toLowerCase().includes(q)) return false;
      const st = statusOfGolongan(r);
      if (golFilter === 'tercapai') return st === 'tercapai';
      if (golFilter === 'gugur') return st === 'gugur';
      if (golFilter === 'total') return r.total;
      return true;
    });
  }, [tableRows, golQuery, golFilter]);

  const failedCount = importReport.filter((r) => r.action === 'failed').length;
  const sheetType = (name) => parsedSheets.find((p) => p.sheet === name)?.type;
  const visibleReport = useMemo(() => {
    const q = reportQuery.trim().toLowerCase();
    return importReport.filter((r) => {
      if (q && !`${r.sheet}`.toLowerCase().includes(q)) return false;
      if (reportFilter === 'gagal') return r.action === 'failed';
      if (reportFilter === 'sales') return sheetType(r.sheet) === 'sales';
      if (reportFilter === 'spv') return sheetType(r.sheet) === 'spv';
      if (reportFilter === 'sukses') return r.action === 'created' || r.action === 'overwritten';
      return true;
    });
  }, [importReport, reportQuery, reportFilter, parsedSheets]);

  const copyFailedNames = async () => {
    const failed = importReport.filter((r) => r.action === 'failed');
    const names = [...new Set(failed.map((r) => {
      const s = parsedSheets.find((p) => p.sheet === r.sheet);
      return s?.salesman || s?.spv_name || r.sheet;
    }))];
    if (!names.length) {
      toast('info', 'Tidak ada sheet yang gagal.');
      return;
    }
    try {
      await navigator.clipboard.writeText(names.join('\n'));
      toast('success', `${names.length} nama gagal tersalin ke clipboard.`);
    } catch {
      toast('error', 'Clipboard tidak tersedia di browser ini.');
    }
  };

  // Selesai import: tampilkan hasilnya langsung; popup tetap menutup dirinya
  // bila bersih (logika di Documents.jsx tidak berubah).
  useEffect(() => {
    if (importReport.length > 0) setView('report');
  }, [importReport]);

  // Focus trap: Tab berputar di dalam dialog; fokus awal ke elemen pertama,
  // dikembalikan ke pemicu saat dialog ditutup.
  useEffect(() => {
    if (!modalRef.current) return undefined;
    const modal = modalRef.current;
    const previouslyFocused = document.activeElement;
    const focusables = () => [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabIndex]:not([tabIndex="-1"])')]
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    const first = focusables()[0];
    if (first) first.focus();
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    modal.addEventListener('keydown', onKey);
    return () => {
      modal.removeEventListener('keydown', onKey);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
  }, []);

  const meta = activeSheet?.meta || {};
  const metaChips = [
    ['WILAYAH', meta.WILAYAH || activeSheet?.wilayah],
    [activeSheet?.type === 'spv' ? 'NAMA PEJABAT' : 'SALESMAN', activeSheet?.type === 'spv' ? (activeSheet?.spv_name || meta['NAMA PEJABAT']) : (meta.SALESMAN || activeSheet?.salesman)],
    ['PRODUK', meta.PRODUK || activeSheet?.product],
    ['BULAN', meta.BULAN || activeSheet?.period],
  ].filter(([, v]) => v);

  const reportMetrics = [
    ['Dibuat', importReport.filter((r) => r.action === 'created').length],
    ['Ditimpa', importReport.filter((r) => r.action === 'overwritten').length],
    ['Dilewati', importReport.filter((r) => r.action === 'skipped').length],
    ['Gagal', failedCount],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-0 backdrop-blur-sm md:p-4"
      onClick={closePicker}
      role="dialog"
      aria-modal="true"
      aria-label="Pilih sheet Excel"
    >
      <div
        ref={modalRef}
        // Source Sans 3 diminta pemilik untuk popup ini; angka memakai
        // tabular-nums (kelas tnum) agar kolom sejajar.
        style={{ fontFamily: "'Source Sans 3', Inter, ui-sans-serif, system-ui, sans-serif" }}
        className="relative flex h-[92vh] w-full max-w-[1280px] flex-col overflow-hidden rounded-none bg-white text-[var(--ink)] shadow-xl md:h-[90vh] md:max-h-[860px] md:w-[96vw] md:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ---------- Header ---------- */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--line)] px-3 py-2.5 md:px-4">
          <h2 className="text-[16px] font-semibold">Pilih Sheet Excel</h2>
          <p className="min-w-0 flex-1 text-[11.5px] text-[var(--grey)]">
            <strong className="text-[var(--ink)] tnum">{salesCount} sheet sales</strong>
            {spvCount > 0 && <> · <strong className="text-[var(--ink)] tnum">{spvCount} sheet SPV</strong></>}
            {' '}terdeteksi dari <span className="tnum">{parsedSheets.length}</span> sheet.
          </p>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Tampilan popup">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'pick'}
              className={`seg-btn cursor-pointer ${view === 'pick' ? 'is-on' : ''}`}
              onClick={() => setView('pick')}
            >
              Pilih &amp; Preview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'report'}
              className={`seg-btn cursor-pointer ${view === 'report' ? 'is-on' : ''}`}
              onClick={() => setView('report')}
            >
              Hasil Import
              {importReport.length > 0 && (
                <span className={`ml-1.5 rounded-full px-1.5 py-px text-[10px] font-bold tnum ${failedCount > 0 ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : 'bg-[var(--green-soft)] text-[#0b6b4b]'}`}>
                  {failedCount > 0 ? `${failedCount} gagal` : `${importReport.length} selesai`}
                </span>
              )}
            </button>
            {view === 'pick' && (
              <button
                type="button"
                className="icon-button cursor-pointer"
                aria-label={sidebarOpen ? 'Sembunyikan daftar sheet' : 'Tampilkan daftar sheet'}
                aria-expanded={sidebarOpen}
                title={sidebarOpen ? 'Sembunyikan daftar sheet' : 'Tampilkan daftar sheet'}
                onClick={() => setSidebarOpen((v) => !v)}
              >
                <PanelLeft size={17} />
              </button>
            )}
            <button type="button" className="icon-button cursor-pointer" onClick={closePicker} aria-label="Tutup">✕</button>
          </div>
        </div>

        {/* Konflik ditangani di halaman konflik (view === 'konflik') sesudah klik Import. */}

        {/* ---------- Body ---------- */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Backdrop drawer mobile (tidak di halaman konflik) */}
          {view !== 'konflik' && sidebarOpen && (
            <div
              className="absolute inset-0 z-20 bg-black/30 md:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          {/* Sidebar daftar sheet */}
          <aside
            className={`absolute inset-y-0 left-0 z-30 flex w-[300px] shrink-0 flex-col border-r border-[var(--line)] bg-white transition-[width,transform] duration-200 md:static md:z-auto md:translate-y-0 md:overflow-hidden ${
              sidebarOpen ? 'translate-x-0 md:w-[300px]' : '-translate-x-full md:w-0 md:translate-x-0'
            }${view === 'konflik' ? ' hidden' : ''}`}
            aria-label="Daftar sheet"
          >
            <div className="shrink-0 space-y-1.5 border-b border-[var(--line)] p-2">
              <input
                type="search"
                className="input w-full"
                placeholder="Cari nama sheet / salesman..."
                value={sheetQuery}
                onChange={(e) => setSheetQuery(e.target.value)}
                aria-label="Cari nama sheet atau salesman"
              />
              <FilterPills
                label="Filter daftar sheet"
                value={sheetFilter}
                onChange={setSheetFilter}
                options={[
                  { id: 'all', label: 'Semua' },
                  { id: 'sales', label: 'Sales' },
                  { id: 'spv', label: 'SPV' },
                  { id: 'konflik', label: 'Konflik' },
                  { id: 'diabaikan', label: 'Diabaikan' },
                ]}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="button secondary flex-1 cursor-pointer px-2 py-1 text-[11px]"
                  onClick={() => onSetSelection(new Set(parsedSheets.filter(isImportableSheet).map((s) => s.sheet)))}
                >
                  Pilih Valid
                </button>
                <button
                  type="button"
                  className="button secondary flex-1 cursor-pointer px-2 py-1 text-[11px]"
                  onClick={() => onSetSelection(new Set())}
                >
                  Kosongkan
                </button>
              </div>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-[var(--line)] overflow-y-auto">
              {visibleSheets.length === 0 && (
                <li className="px-3 py-4 text-center text-[11.5px] text-[var(--grey)]">
                  Tidak ada sheet yang cocok dengan pencarian atau filter.
                </li>
              )}
              {visibleSheets.map((s) => {
                const active = previewSheet === s.sheet;
                const disabled = !isImportableSheet(s);
                return (
                  <li key={s.sheet} className={`flex items-center gap-1.5 px-2 py-1 ${active ? 'bg-[var(--green-soft)]' : ''}`}>
                    <input
                      type="checkbox"
                      checked={selectedSheets.has(s.sheet)}
                      disabled={disabled}
                      onChange={(e) => toggleSheet(s.sheet, e.target.checked)}
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[var(--primary)] disabled:cursor-not-allowed"
                      aria-label={`Pilih sheet ${s.sheet}`}
                    />
                    <button
                      type="button"
                      onClick={() => setPreviewSheet(s.sheet)}
                      aria-current={active ? 'true' : undefined}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      {/* Satu baris: nama besar + badge; baris bawah sales/SPV · periode. */}
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`min-w-0 truncate text-[13px] leading-snug ${active ? 'font-bold text-[var(--ink)]' : 'font-semibold text-[var(--ink)]'}`}
                          title={s.sheet}
                        >
                          {s.sheet}
                        </span>
                        {s.type === 'spv' && <span className="shrink-0 rounded bg-[var(--bg)] px-1 py-px text-[9.5px] font-bold text-[var(--grey)]">SPV</span>}
                        {conflictedSheets.has(s.sheet) && <span className="shrink-0 rounded bg-[#FFF7E6] px-1 py-px text-[9.5px] font-bold text-[#92600A]">Konflik</span>}
                        {s.error && <span className="shrink-0 rounded bg-[var(--danger-soft)] px-1 py-px text-[9.5px] font-bold text-[var(--danger)]">Gagal</span>}
                        {disabled && !s.error && <span className="shrink-0 rounded bg-[var(--bg)] px-1 py-px text-[9.5px] font-bold text-[var(--grey)]">Diabaikan</span>}
                      </span>
                      <span className="block truncate text-[11px] leading-snug text-[var(--grey)]">
                        {s.type === 'spv' ? (s.spv_name || 'SPV') : (s.salesman || '-')}
                        {s.period ? ` · ${s.period}` : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Area utama: preview (tab Pilih & Preview) */}
          {view === 'pick' && (
            <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Preview sheet">
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--line)] px-3 py-2">
                <span className="min-w-0 truncate text-[13px] font-bold">{previewSheet || 'Belum ada sheet dipilih'}</span>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--grey)]">
                  {metaChips.map(([label, value]) => (
                    <span key={label} className="whitespace-nowrap rounded bg-[var(--bg)] px-1.5 py-px">
                      <strong className="font-semibold text-[var(--ink-2)]">{label}:</strong> {value}
                    </span>
                  ))}
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <div className="seg" role="group" aria-label="Mode tampilan preview">
                    <button type="button" className={`seg-btn cursor-pointer ${previewMode === 'tabel' ? 'is-on' : ''}`} aria-pressed={previewMode === 'tabel'} onClick={() => setPreviewMode('tabel')}>Tabel</button>
                    <button type="button" className={`seg-btn cursor-pointer ${previewMode === 'grid' ? 'is-on' : ''}`} aria-pressed={previewMode === 'grid'} onClick={() => setPreviewMode('grid')}>Grid A–E</button>
                  </div>
                  {activeSheet && isSalesSheet(activeSheet) && onImportExcel && (
                    <button
                      type="button"
                      className="button secondary cursor-pointer px-2 py-1 text-[11px]"
                      onClick={() => handleLoadSheet(activeSheet)}
                    >
                      Muat ke Form
                    </button>
                  )}
                </div>
              </div>

              {previewSheet && (
                <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--line)] bg-[var(--bg)] px-3 py-1.5">
                  <input
                    type="search"
                    className="input h-[26px] w-[170px] px-2 text-[11.5px]"
                    placeholder="Cari nama golongan..."
                    value={golQuery}
                    onChange={(e) => setGolQuery(e.target.value)}
                    aria-label="Cari nama golongan"
                  />
                  <FilterPills
                    label="Filter baris golongan"
                    value={golFilter}
                    onChange={setGolFilter}
                    options={[
                      { id: 'all', label: 'Semua' },
                      { id: 'tercapai', label: 'Tercapai' },
                      { id: 'gugur', label: 'Gugur' },
                      { id: 'total', label: 'Total Principal' },
                    ]}
                  />
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-auto">
                {!previewSheet ? (
                  <p className="p-4 text-[12px] text-[var(--grey)]">Pilih sheet dari daftar kiri untuk melihat preview isinya.</p>
                ) : previewLoading ? (
                  <Skel />
                ) : previewError ? (
                  <div className="space-y-2 p-4" role="alert">
                    <p className="form-error">Preview sheet gagal dimuat: {previewError}</p>
                    <button type="button" className="button secondary cursor-pointer px-2 py-1 text-[11px]" onClick={onRetryPreview}>Coba lagi</button>
                  </div>
                ) : previewMode === 'tabel' ? (
                  <div className="space-y-3 p-3">
                    {totalCards.length > 0 && (
                      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(190px, 1fr))` }}>
                        {totalCards.map((c) => {
                          const pct = c.target > 0 ? Math.round((c.tercapai / c.target) * 100) : null;
                          return (
                            <div key={c.r} className="rounded-lg border border-[var(--line)] bg-white p-2.5">
                              <p className="truncate text-[11.5px] font-bold" title={c.label}>{c.label}</p>
                              <p className="mt-1 text-[11px] text-[var(--grey)] tnum">Target Rp {fmtMoney0(c.target)}</p>
                              <p className="text-[13px] font-semibold tnum">Rp {fmtMoney0(c.tercapai)}</p>
                              <div className="mt-1.5 flex items-center gap-1.5">
                                <div className="h-1.5 flex-1 overflow-hidden rounded bg-[var(--bg)]">
                                  <div
                                    className="h-full rounded bg-[var(--primary)]"
                                    style={{ width: `${pct == null ? 0 : Math.max(0, Math.min(100, pct))}%` }}
                                  />
                                </div>
                                <span className="w-11 text-right text-[11px] font-semibold tnum">{pct == null ? '-' : `${pct}%`}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {visibleTableRows.length > 0 ? (
                      <div className="table-wrap">
                        <table className="data-table w-full">
                          <thead>
                            <tr>
                              <th>Golongan</th>
                              <th className="right">Target</th>
                              <th className="right">Tercapai (Rp.)</th>
                              <th className="right">Tercapai (%)</th>
                              <th>KET / Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleTableRows.map((r) => {
                              const st = statusOfGolongan(r);
                              const pct = r.pct != null ? Math.round(r.pct * 100) : (r.target > 0 ? Math.round((r.tercapai / r.target) * 100) : null);
                              return (
                                <tr key={r.r} className={r.total ? 'spm-totalrow' : ''}>
                                  <td className="cell-main" title={r.label}>{r.label}</td>
                                  <td className="num right tnum">{fmtMoney0(r.target)}</td>
                                  <td className="num right tnum">{fmtMoney0(r.tercapai)}</td>
                                  <td className="num right tnum">{pct == null ? '-' : `${pct}%`}</td>
                                  <td>
                                    <span className="inline-flex flex-wrap items-center gap-1.5">
                                      <StatusPill status={st} />
                                      {r.ket && !/^(tercapai|gugur)$/i.test(r.ket) && (
                                        <span className="text-[11px] text-[var(--grey)]" title={r.ket}>{r.ket}</span>
                                      )}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="py-2 text-center text-[12px] text-[var(--grey)]">
                        Tidak ada baris golongan yang cocok. Sheet ini mungkin bukan tabel golongan, coba mode Grid A–E.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="spm-gridwrap">
                    <table className="spm-grid">
                      <thead>
                        <tr>
                          <th className="rownum tnum" aria-label="Nomor baris">#</th>
                          {['A', 'B', 'C', 'D', 'E'].map((l) => <th key={l}>{l}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.length === 0 && (
                          <tr><td colSpan={6} className="text-center text-[var(--grey)]">Sheet ini tidak punya baris yang bisa dipratinjau.</td></tr>
                        )}
                        {previewRows.map((row, i) => {
                          const gaps = i > 0 ? row.r - previewRows[i - 1].r - 1 : 0;
                          return (
                            <RowGroup key={`${row.r}-${i}`} row={row} gaps={gaps} />
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Halaman konflik: muncul sesudah klik Import bila masih ada pasang
              tercentang dua-duanya. Grid A-E kedua sheet berdampingan, sama
              seperti mode Grid di preview halaman pilih. */}
          {view === 'konflik' && (
            <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Selesaikan konflik sheet">
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--line)] px-3 py-2 md:px-4">
                <h3 className="mr-0.5 text-[12px] font-bold">Konflik</h3>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Daftar nama konflik">
                  {visibleConflictGroups.map((g, gi) => {
                    const done = g.filter((s) => selectedSheets.has(s.sheet));
                    const aktif = gi === safeConflictIdx;
                    return (
                      <button
                        key={g[0].sheet}
                        type="button"
                        onClick={() => setActiveConflictIdx(gi)}
                        aria-current={aktif ? 'true' : undefined}
                        className={`cursor-pointer rounded-full border px-2 py-1 text-[11px] font-semibold transition-colors ${
                          aktif ? 'border-[var(--primary)] bg-[var(--green-soft)] text-[#0b6b4b]' : 'border-[var(--line)] bg-white text-[var(--ink-2)] hover:bg-[var(--bg)]'
                        }`}
                      >
                        {done.length === 1 ? `✓ ${personLabelOf(g)}: ${done[0].sheet}` : `• ${personLabelOf(g)}`}
                      </button>
                    );
                  })}
                </div>
                {visibleConflictGroups.length > 1 && (
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Konflik sebelumnya"
                      className="button secondary cursor-pointer px-2 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={safeConflictIdx === 0}
                      onClick={() => setActiveConflictIdx(safeConflictIdx - 1)}
                    >
                      Sebelumnya
                    </button>
                    <span className="tnum text-[11px] whitespace-nowrap text-[var(--grey)]">{safeConflictIdx + 1}/{visibleConflictGroups.length}</span>
                    <button
                      type="button"
                      aria-label="Konflik berikutnya"
                      className="button secondary cursor-pointer px-2 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={safeConflictIdx >= visibleConflictGroups.length - 1}
                      onClick={() => setActiveConflictIdx(safeConflictIdx + 1)}
                    >
                      Berikutnya
                    </button>
                  </span>
                )}
              </div>
              {conflictPreviewError && (
                <p className="flex shrink-0 items-center gap-2 border-b border-[var(--line)] px-3 py-1.5 text-[11.5px] text-[var(--danger)] md:px-4" role="alert">
                  {conflictPreviewError}
                  <button
                    type="button"
                    className="button secondary cursor-pointer px-1.5 py-0.5 text-[10.5px]"
                    onClick={() => { conflictRequestedRef.current.clear(); setConflictPreviewError(''); setConflictRetry((c) => c + 1); }}
                  >
                    Coba lagi
                  </button>
                </p>
              )}
              <div className="flex min-h-0 flex-1 flex-col px-3 py-2 md:px-4">
                {visibleConflictGroups.length === 0 && (
                  <p className="text-[12px] text-[var(--grey)]">Tidak ada konflik pada sheet yang terpilih.</p>
                )}
                {visibleConflictGroups.map((group, gi) => {
                  if (gi !== safeConflictIdx) return null;
                  const first = group[0];
                  const personLabel = personLabelOf(group);
                  const resolvedTo = group.filter((s) => selectedSheets.has(s.sheet));
                  const groupKey = group[0].sheet;
                  const winnerName = resolvedTo.length === 1 ? resolvedTo[0].sheet : first.sheet;
                  const chooseWinner = (sheet) => {
                    pickWinner(group, sheet);
                    // Loncat otomatis ke pasang belum dipilih berikutnya.
                    const nextIdx = visibleConflictGroups.findIndex((g, i) => i !== safeConflictIdx && g.filter((s) => selectedSheets.has(s.sheet)).length !== 1);
                    if (nextIdx >= 0) setActiveConflictIdx(nextIdx);
                  };
                  return (
                    <div key={groupKey} className="flex min-h-0 flex-1 flex-col">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-bold">{personLabel}</span>
                        <span className="tnum text-[11px] text-[var(--grey)]">{first.period || '-'}</span>
                        <div className="min-w-[240px] flex-1">
                          <ComboSelect
                            compact
                            ariaLabel={`Sheet pemenang ${personLabel}`}
                            displayValue={winnerName}
                            value={winnerName}
                            options={group.map((s) => ({
                              value: s.sheet,
                              hint: `Rp ${fmtMoney0(s.insentif_total)} · ${s.golongan_count ?? '?'} baris`,
                              data: s,
                            }))}
                            onChange={(_name, _picked, opt) => {
                              const sheet = opt?.data?.sheet;
                              if (sheet) chooseWinner(sheet);
                            }}
                            placeholder="Pilih sheet"
                          />
                        </div>
                        {resolvedTo.length === 1 ? (
                          <span className="shrink-0 rounded bg-[var(--green-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[#0b6b4b]">Sudah dipilih: {resolvedTo[0].sheet}</span>
                        ) : (
                          <span className="shrink-0 rounded bg-[#FFF7E6] px-1.5 py-0.5 text-[10px] font-bold text-[#92600A]">Belum dipilih</span>
                        )}
                      </div>
                      <div className="flex min-h-0 flex-1 gap-2 overflow-hidden">
                        {group.map((s, gi) => {
                          const isWinner = resolvedTo.length === 1 && resolvedTo[0].sheet === s.sheet;
                          const rows = previewCache.get(s.sheet) || conflictPreviews.get(s.sheet) || null;
                          return (
                            <div
                              key={s.sheet}
                              className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border ${
                                isWinner ? 'border-[var(--primary)]' : 'border-[var(--line)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => chooseWinner(s.sheet)}
                                aria-pressed={isWinner}
                                aria-label={`Pilih ${s.sheet}`}
                                title={`Jadikan ${s.sheet} pemenang`}
                                className={`flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-left transition-colors ${isWinner ? 'bg-[var(--green-soft)] hover:brightness-95' : 'bg-white hover:bg-[var(--bg)]'}`}
                              >
                                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white ${isWinner ? 'bg-[var(--primary)]' : 'bg-[var(--grey)]'}`}>{String.fromCharCode(65 + gi)}</span>
                                <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-[var(--ink)]" title={s.sheet}>{s.sheet}</span>
                                <span className="tnum hidden shrink-0 truncate text-[10.5px] text-[var(--grey)] sm:block">
                                  Rp {fmtMoney0(s.insentif_total)} · {s.golongan_count ?? '?'} baris
                                </span>
                                {isWinner
                                  ? <span className="shrink-0 rounded bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-bold text-white">Dipilih</span>
                                  : <span className="shrink-0 rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--grey)]">Pilih ini</span>}
                              </button>
                              <div className="spm-gridwrap min-h-0 flex-1 border-t border-[var(--line)]">
                                <table className="spm-grid" aria-label={`Grid ${s.sheet}`}>
                                  <thead>
                                    <tr>
                                      <th className="rownum tnum" aria-label="Nomor baris">#</th>
                                      {['A', 'B', 'C', 'D', 'E'].map((l) => <th key={l}>{l}</th>)}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {!rows && (
                                      <tr><td colSpan={6} className="text-center text-[var(--grey)]">Memuat preview...</td></tr>
                                    )}
                                    {rows && rows.length === 0 && (
                                      <tr><td colSpan={6} className="text-center text-[var(--grey)]">Sheet ini tidak punya baris yang bisa dipratinjau.</td></tr>
                                    )}
                                    {rows?.map((row, i) => {
                                      const gaps = i > 0 ? row.r - rows[i - 1].r - 1 : 0;
                                      return <RowGroup key={`${row.r}-${i}`} row={row} gaps={gaps} />;
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {/* Navigasi pasang ada di baris atas halaman konflik. */}
              </div>
            </section>
          )}

          {/* Area utama: hasil import (tab Hasil Import) */}
          {view === 'report' && (
            <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Hasil import">
              <div className="grid shrink-0 grid-cols-4 border-b border-[var(--line)]">
                {reportMetrics.map(([label, n]) => (
                  <div key={label} className={`border-r border-[var(--line)] px-3 py-2 last:border-r-0 ${label === 'Gagal' && n > 0 ? 'bg-[var(--danger-soft)]' : ''}`}>
                    <p className="text-[10.5px] font-semibold text-[var(--grey)]">{label}</p>
                    <p className={`text-[17px] font-bold tnum ${label === 'Gagal' && n > 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'}`}>{n}</p>
                  </div>
                ))}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--line)] bg-[var(--bg)] px-3 py-1.5">
                <input
                  type="search"
                  className="input h-[26px] w-[160px] px-2 text-[11.5px]"
                  placeholder="Cari nama / sheet..."
                  value={reportQuery}
                  onChange={(e) => setReportQuery(e.target.value)}
                  aria-label="Cari hasil import"
                />
                <FilterPills
                  label="Filter hasil import"
                  value={reportFilter}
                  onChange={setReportFilter}
                  options={[
                    { id: 'all', label: 'Semua' },
                    { id: 'gagal', label: 'Gagal' },
                    { id: 'sales', label: 'Sales' },
                    { id: 'spv', label: 'SPV' },
                    { id: 'sukses', label: 'Sukses' },
                  ]}
                />
                <button type="button" className="button secondary cursor-pointer px-2 py-1 text-[11px]" onClick={copyFailedNames}>
                  Salin Semua Nama Gagal
                </button>
                <button type="button" className="button secondary cursor-pointer px-2 py-1 text-[11px]" onClick={() => navigate('/master')}>
                  Buka Data Master
                </button>
                <span className="ml-auto flex items-center gap-1.5">
                  {importReport.some((r) => r.action === 'skipped') && (
                    <Button size="sm" type="button" disabled={importing} onClick={handleOverwriteAll}>Timpa Semua</Button>
                  )}
                  {overwriteSheets.size > 0 && (
                    <Button size="sm" type="button" disabled={importing} onClick={() => handleImportSelected()}>
                      Terapkan Timpa ({overwriteSheets.size})
                    </Button>
                  )}
                </span>
              </div>
              <div className="min-h-0 flex-1 divide-y divide-[var(--line)] overflow-y-auto">
                {importReport.length === 0 ? (
                  <p className="p-4 text-[12px] text-[var(--grey)]">
                    Hasil import muncul di sini setelah import dijalankan. Sheet yang dilewati bisa ditimpa satu per satu atau sekaligus.
                  </p>
                ) : visibleReport.length === 0 ? (
                  <p className="p-4 text-center text-[12px] text-[var(--grey)]">Tidak ada hasil yang cocok dengan pencarian atau filter.</p>
                ) : visibleReport.map((r) => {
                  const type = sheetType(r.sheet);
                  return (
                    <div key={r.sheet} className="px-3 py-2 leading-snug">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {type && (
                          <span className={`shrink-0 rounded px-1.5 py-px text-[9.5px] font-bold ${type === 'spv' ? 'bg-[#E8EEFD] text-[#1D4ED8]' : 'bg-[var(--green-soft)] text-[#0b6b4b]'}`}>
                            {type === 'spv' ? 'SPV' : 'SALES'}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 break-words font-semibold text-[var(--ink)]">{r.sheet}</span>
                        <span className={
                          r.action === 'failed' ? 'shrink-0 font-medium text-[var(--danger)]'
                            : r.action === 'skipped' ? 'shrink-0 text-[var(--grey)]'
                              : 'shrink-0 font-medium text-[var(--primary)]'
                        }>
                          {r.action === 'created' ? 'Dibuat'
                            : r.action === 'overwritten' ? 'Ditimpa'
                              : r.action === 'skipped' ? 'Sudah ada, dilewati'
                                : 'Gagal'}
                        </span>
                      </div>
                      {r.action === 'failed' && (
                        <p className="mt-0.5 whitespace-normal break-words text-[11px] text-[var(--danger)]">{r.error || 'Kesalahan tidak diketahui.'}</p>
                      )}
                      {r.duplicate_of && (
                        <p className="mt-0.5 text-[11px] text-[var(--danger)]">duplikat dari {r.duplicate_of}</p>
                      )}
                      {r.action === 'skipped' && (
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="tnum whitespace-nowrap text-[11px] text-[var(--grey)]">
                            Baru Rp {fmtMoney0(r.incoming)} · Lama Rp {fmtMoney0(r.existing?.insentif_total)}
                          </span>
                          <label className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[11px]">
                            <input
                              type="checkbox"
                              checked={overwriteSheets.has(r.sheet)}
                              onChange={(e) => toggleOverwrite(r.sheet, e.target.checked)}
                              className="h-3.5 w-3.5 cursor-pointer accent-[var(--primary)]"
                              aria-label={`Timpa sheet ${r.sheet}`}
                            />
                            Timpa
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* ---------- Footer ---------- */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--line)] px-3 py-2.5 md:px-4">
          {view === 'konflik' && (
            <button type="button" className="text-button cursor-pointer" onClick={() => setView('pick')}>Kembali</button>
          )}
          <span className="text-[12px] text-[var(--grey)]">
            <strong className="tnum text-[var(--ink)]">{selectedSheets.size}</strong> sheet terpilih dari <span className="tnum">{importableCount}</span> valid
          </span>
          {view === 'pick' && activeConflicts.length > 0 && (
            <button
              type="button"
              onClick={openConflictPage}
              className="cursor-pointer rounded bg-[#FFF7E6] px-2 py-0.5 text-[11px] font-semibold text-[#92600A] hover:brightness-95"
            >
              {activeConflicts.length} konflik masih tercentang dua-duanya, klik untuk menyelesaikan
            </button>
          )}
          {view === 'konflik' && (
            activeConflicts.length > 0 ? (
              <span className="rounded bg-[#FFF7E6] px-2 py-0.5 text-[11px] font-semibold text-[#92600A]">
                {activeConflicts.length} pasang belum dipilih
              </span>
            ) : (
              <span className="rounded bg-[var(--green-soft)] px-2 py-0.5 text-[11px] font-semibold text-[#0b6b4b]">
                Semua konflik selesai
              </span>
            )
          )}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className="text-button cursor-pointer" onClick={closePicker}>Batal</button>
            <Button
              size="sm"
              type="button"
              disabled={importing || !selectedSheets.size || !onImportSheets || (view === 'konflik' && activeConflicts.length > 0)}
              onClick={handleImportClick}
            >
              {importing ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Memproses...
                </span>
              ) : (
                `Import ${selectedSheets.size} terpilih`
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Baris grid preview (dipakai mode Grid dan halaman konflik).
function RowGroup({ row }) {
  const total = TOTAL_RE.test(cellTextOf(row, 1));
  return (
    <>
      <tr className={total ? 'spm-totalrow' : row.spacer ? 'spm-spacerrow' : ''}>
        <th className="rownum tnum">{row.r}</th>
        {[1, 2, 3, 4, 5].map((col) => {
          const cell = cellOf(row, col);
          const fill = total ? null : cell?.c;
          return (
            <td
              key={col}
              title={cell?.v || undefined}
              style={fill ? { backgroundColor: fill } : undefined}
            >
              {row.spacer ? '\u00A0' : (cell ? previewCellText(cell) : '')}
            </td>
          );
        })}
      </tr>
    </>
  );
}
