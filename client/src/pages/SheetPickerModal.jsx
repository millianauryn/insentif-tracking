import { useEffect, useRef } from 'react';
import { Button } from '../components/ui/button';
import { fmtMoney0 } from '../lib/format';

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
  if (/#,##0|,##0|#,##0/.test(fmt)) return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(cell.n));
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(cell.n);
};

// Popup pemilih sheet Excel: daftar sheet | preview grid | hasil import (50/25/25).
export default function SheetPickerModal({
  open,
  parsedSheets, isSalesSheet, isImportableSheet, selectedSheets, toggleSheet, onImportExcel, handleLoadSheet,
  previewSheet, setPreviewSheet, previewCache, previewLoading, previewError,
  showPreview, setShowPreview, closePicker, duplicateGroups,
  leftPct, midPct, startResize, splitterKey, resetSplitter, pickerBodyRef,
  importReport, overwriteSheets, toggleOverwrite, importing,
  handleImportSelected, handleOverwriteAll, onImportSheets,
}) {
  const modalRef = useRef(null);
  // Focus trap: Tab berputar di dalam dialog; fokus awal ke elemen pertama,
  // dikembalikan ke pemicu saat dialog ditutup.
  useEffect(() => {
    if (!open || !modalRef.current) return undefined;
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
  }, [open]);
  if (!open) return null;
  return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={closePicker}
            role="dialog"
            aria-modal="true"
            aria-label="Pilih sheet Excel"
          >
            <div
              ref={modalRef}
              className="flex max-h-[90vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] p-4">
                <h2 className="text-[16px] font-semibold text-[var(--ink)]">Pilih Sheet Excel</h2>
                <p className="text-[11.5px] text-[var(--ink-2)]">
                  <strong>{parsedSheets.filter(isSalesSheet).length} sheet sales</strong>
                  {parsedSheets.filter((s) => s.type === 'spv').length > 0 && (
                    <> · <strong>{parsedSheets.filter((s) => s.type === 'spv').length} sheet SPV</strong></>
                  )}
                  {' '}terdeteksi dari {parsedSheets.length} sheet.
                </p>
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    className="text-button"
                    aria-pressed={showPreview}
                    onClick={() => setShowPreview((v) => !v)}
                  >
                    Preview: {showPreview ? 'Tampil' : 'Sembunyi'}
                  </button>
                  <button type="button" className="text-button" onClick={closePicker} aria-label="Tutup">✕</button>
                </div>
              </div>
              {duplicateGroups.length > 0 && (
                <div className="border-b border-[var(--line)] bg-[var(--bg)] px-4 py-2 text-[11.5px] text-[var(--ink)]" role="alert">
                  <strong>Nama sales sama muncul lebih dari satu kali.</strong>{' '}
                  {duplicateGroups.map((g) => (
                    <span key={g[0].salesman + g[0].period} className="mr-3 whitespace-nowrap">
                      {g.map((s) => `${s.sheet} (Rp ${fmtMoney0(s.insentif_total)}, ${s.golongan_count ?? '?'} baris)`).join(' vs ')}
                    </span>
                  ))}{' '}
                  Import hanya satu sheet per sales; sisanya dilewati. Hilangkan centang sheet yang tidak dipakai, atau pilih pemenangnya lewat Timpa setelah import pertama.
                </div>
              )}
              <div
                className="grid min-h-0 flex-1"
                ref={pickerBodyRef}
                style={{ gridTemplateColumns: showPreview ? `${leftPct}fr 10px ${midPct}fr 10px ${100 - leftPct - midPct}fr` : `${leftPct}fr 10px ${100 - leftPct}fr` }}
              >
                <div className="min-w-0 overflow-y-auto">
                  <table className="data-table w-full">
                    <thead>
                      <tr>
                        <th className="w-[34px]" aria-label="Pilih" />
                        <th>Sheet</th>
                        <th>Sales</th>
                        <th>Periode</th>
                        <th className="right">Total Insentif</th>
                        <th>Status</th>
                        <th aria-label="Aksi" />
                      </tr>
                    </thead>
                    <tbody>
                      {parsedSheets.map((s) => (
                        <tr
                          key={s.sheet}
                          onClick={() => setPreviewSheet(s.sheet)}
                          className={previewSheet === s.sheet ? 'cursor-pointer bg-[var(--bg)]' : 'cursor-pointer'}
                        >
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedSheets.has(s.sheet)}
                              disabled={!isImportableSheet(s)}
                              onChange={(e) => toggleSheet(s.sheet, e.target.checked)}
                              style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
                              aria-label={`Pilih sheet ${s.sheet}`}
                              className="accent-[var(--primary)]"
                            />
                          </td>
                          <td className="cell-main">{s.sheet}</td>
                          <td>{s.type === 'spv' ? (s.spv_name || '-') : (s.salesman || '-')}</td>
                          <td>{s.period || '-'}</td>
                          <td className="num right">{s.insentif_total != null ? fmtMoney0(s.insentif_total) : '-'}</td>
                          <td className="text-[11px] text-[var(--ink-2)]">
                            {s.hidden ? 'Hidden' : s.error ? 'Error' : s.type}
                          </td>
                          <td>
                            {isSalesSheet(s) && onImportExcel && (
                              <button type="button" className="text-button" onClick={(e) => { e.stopPropagation(); handleLoadSheet(s); }}>Muat</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Ubah ukuran kolom daftar sheet"
                  title="Geser untuk mengubah lebar kolom (klik dua kali untuk atur ulang 50/25/25)"
                  tabIndex={0}
                  onPointerDown={startResize('left')}
                  onKeyDown={splitterKey('left')}
                  onDoubleClick={resetSplitter}
                  className="w-[10px] cursor-col-resize touch-none bg-[var(--line)] hover:bg-[var(--primary)]"
                />
                {showPreview && (
                  <>
                    <div className="flex min-w-0 flex-col">
                    <div className="border-b border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[11.5px] font-semibold text-[var(--ink)]">
                      {previewSheet || '-'}
                    </div>
                    <div className="min-h-0 flex-1 overflow-auto">
                      {previewLoading ? (
                        <p className="p-3 text-[11.5px] text-[var(--ink-2)]">Memuat preview...</p>
                      ) : previewError ? (
                        <p className="form-error p-3" role="alert">{previewError}</p>
                      ) : (previewCache.get(previewSheet) || []).length ? (
                        <table style={{ borderCollapse: 'collapse', fontSize: 11 }}>
                          <thead>
                            <tr>
                              <th style={{ border: '1px solid var(--line)', background: 'var(--bg)', padding: '2px 6px', position: 'sticky', left: 0, zIndex: 1 }} />
                              {[...new Set((previewCache.get(previewSheet) || []).flatMap((r) => r.cells.map((c) => c.col || 0)))].filter(Boolean).sort((a, b) => a - b).map((col) => (
                                <th key={col} style={{ border: '1px solid var(--line)', background: 'var(--bg)', padding: '2px 6px', fontWeight: 600, color: 'var(--ink-2)' }}>
                                  {colLetter(col)}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(previewCache.get(previewSheet) || []).map((row) => (
                              <tr key={row.r}>
                                <th style={{ border: '1px solid var(--line)', background: 'var(--bg)', padding: '2px 6px', fontWeight: 600, color: 'var(--ink-2)', textAlign: 'right', position: 'sticky', left: 0, zIndex: 1 }}>{row.r}</th>
                                {row.cells.map((cell, ci) => (
                                  <td
                                    key={ci}
                                    title={cell.v || undefined}
                                    style={{
                                      border: '1px solid var(--line)', padding: '2px 6px', whiteSpace: 'nowrap',
                                      maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis',
                                      ...(cell.c ? { backgroundColor: cell.c } : {}),
                                    }}
                                  >
                                    {row.spacer ? '\u00A0' : previewCellText(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <p className="p-3 text-[11.5px] text-[var(--ink-2)]">Klik baris sheet untuk melihat preview.</p>
                      )}
                    </div>
                    </div>
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Ubah ukuran preview"
                      title="Geser untuk memperbesar/memperkecil preview (klik dua kali untuk atur ulang 50/25/25)"
                      tabIndex={0}
                      onPointerDown={startResize('mid')}
                      onKeyDown={splitterKey('mid')}
                      onDoubleClick={resetSplitter}
                      className="w-[10px] cursor-col-resize touch-none bg-[var(--line)] hover:bg-[var(--primary)]"
                    />
                  </>
                )}
                <div className="flex min-w-0 flex-col text-[11.5px]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--line)] bg-[var(--bg)] px-3 py-2">
                    <span className="font-semibold text-[var(--ink)]">Hasil import</span>
                    {importReport.length > 0 && (
                      <span className="text-[11px] text-[var(--ink-2)]">
                        {importReport.filter((r) => r.action === 'created').length} dibuat ·{' '}
                        {importReport.filter((r) => r.action === 'overwritten').length} ditimpa ·{' '}
                        {importReport.filter((r) => r.action === 'skipped').length} dilewati ·{' '}
                        {importReport.filter((r) => r.action === 'failed').length} gagal
                      </span>
                    )}
                    {importReport.some((r) => r.action === 'skipped') && (
                      <Button size="sm" type="button" disabled={importing} onClick={handleOverwriteAll} className="ml-auto shrink-0">
                        Timpa Semua
                      </Button>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 divide-y divide-[var(--line)] overflow-y-auto">
                    {importReport.length === 0 ? (
                      <p className="p-3 text-[var(--ink-2)]">Hasil import akan muncul di sini setelah import pertama. Sheet yang dilewati bisa ditimpa satu per satu atau sekaligus.</p>
                    ) : importReport.map((r) => (
                      <div key={r.sheet} className="px-3 py-[5px] leading-tight">
                        <div className="flex items-baseline gap-2">
                          <span className="min-w-0 flex-1 truncate font-semibold text-[var(--ink)]">{r.sheet}</span>
                          <span className={r.action === 'failed' ? 'shrink-0 text-[var(--danger)]' : r.action === 'skipped' ? 'shrink-0 text-[var(--ink-2)]' : 'shrink-0 font-medium text-[var(--primary)]'}>
                            {r.action === 'created' ? 'Dibuat'
                              : r.action === 'overwritten' ? 'Ditimpa'
                                : r.action === 'skipped' ? 'Sudah ada, dilewati'
                                  : `Gagal: ${r.error || 'tidak diketahui'}`}
                          </span>
                        </div>
                        {r.duplicate_of && (
                          <div className="text-[11px] text-[var(--danger)]">duplikat dari {r.duplicate_of}</div>
                        )}
                        {r.action === 'skipped' && (
                          <div className="mt-0.5 flex items-center gap-2">
                            <span className="tnum whitespace-nowrap text-[var(--ink-2)]">
                              Baru Rp {fmtMoney0(r.incoming)} · Lama Rp {fmtMoney0(r.existing?.insentif_total)}
                            </span>
                            <label className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap">
                              <input
                                type="checkbox"
                                checked={overwriteSheets.has(r.sheet)}
                                onChange={(e) => toggleOverwrite(r.sheet, e.target.checked)}
                                style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
                                aria-label={`Timpa sheet ${r.sheet}`}
                                className="accent-[var(--primary)]"
                              />
                              Timpa
                            </label>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] p-3">
                <button type="button" className="text-button" onClick={closePicker}>Batal</button>
                {overwriteSheets.size > 0 && (
                  <Button size="sm" type="button" disabled={importing} onClick={() => handleImportSelected()}>
                    Terapkan timpa ({overwriteSheets.size})
                  </Button>
                )}
                <div className="ml-auto">
                  <Button size="sm" type="button" disabled={importing || !selectedSheets.size || !onImportSheets} onClick={() => handleImportSelected()}>
                    {importing ? 'Memproses...' : `Import ${selectedSheets.size} terpilih`}
                  </Button>
                </div>
              </div>
            </div>
          </div>
  );
}
