import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { renderToString } from 'react-dom/server';
import Documents from './Documents';
import MonthPicker from '../components/MonthPicker';

// Regression guard for "set periode" (MonthPicker) being unusable.
//
// Root cause (commit 3460112): App.jsx passed `period={period => setPeriod(period)}`
// to <Documents>. Documents expects `period` to be the period VALUE ("November 2026")
// and `setPeriod` to be the setter. Passing a function made MonthPicker receive a
// function as `value`, so the trigger rendered empty and picking a month could
// never display the selection (React child error: "Functions are not valid as a
// React child").

const noop = () => {};
const baseProps = {
  docType: 'sales',
  user: { id: 1, role: 'superadmin', criteria_ids: null, branch_ids: [1] },
  documents: [],
  onRefresh: noop,
  setDocuments: noop,
  onCreate: noop,
  onUpdate: noop,
  onLoad: noop,
  onCancel: noop,
  documentId: null,
  golonganRows: [],
  updateGolonganRow: noop,
  removeGolonganRow: noop,
  addGolonganRow: noop,
  criteria: [],
  criteriaRows: [],
  updateCriteriaRow: noop,
  updateSales: noop,
  sales: { name: '', region: '', product: '', branch: '', divisi: '' },
  setPeriod: noop,
  kwitansi: {},
  setKwitansi: noop,
  documentStatus: '',
  saved: false,
};

describe('Documents: set periode (MonthPicker)', () => {
  it('menampilkan nilai periode di tombol MonthPicker (bukan fungsi)', () => {
    const html = renderToString(<Documents {...baseProps} period="November 2026" />);
    const trigger = html.match(/<button[^>]*class="month-picker-trigger"[^>]*>([\s\S]*?)<\/button>/)?.[0] ?? '';
    expect(trigger).toContain('November 2026');
    expect(html).not.toContain('Functions are not valid as a React child');
  });

  it('bulan yang dipilih tampil di ringkasan dokumen', () => {
    const html = renderToString(<Documents {...baseProps} period="Oktober 2026" />);
    expect(html).toContain('Oktober 2026');
  });

  it('MonthPicker menampilkan daftar bulan dan meneruskan nilai terpilih', () => {
    const html = renderToString(<MonthPicker value="November 2026" onChange={noop} />);
    expect(html).toContain('November 2026');
    expect(html).toContain('aria-haspopup="dialog"');
  });
});

describe('App wiring guard: period harus dikirim sebagai NILAI', () => {
  const appPath = resolve(dirname(fileURLToPath(import.meta.url)), '../App.jsx');
  const source = readFileSync(appPath, 'utf8');

  it('App.jsx tidak mengirim fungsi sebagai prop period', () => {
    // Pola salah: period={period => setPeriod(period)} / period={(p) => setPeriod(p)}
    const arrowProps = source.match(/period=\{\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>[^}]*\}/g) ?? [];
    expect(arrowProps, 'App.jsx harus mengirim nilai periode, bukan callback').toEqual([]);
  });

  it('setiap pemakaian <Documents> menerima nilai periode', () => {
    const start = source.indexOf('const renderDocuments');
    const end = source.indexOf('if (authLoading)');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const renderDocumentsBlock = source.slice(start, end);

    const documentsUsages = renderDocumentsBlock.match(/<Documents\b/g) ?? [];
    const valueProps = renderDocumentsBlock.match(/period=\{period\}/g) ?? [];
    const setterProps = renderDocumentsBlock.match(/setPeriod=\{setPeriod\}/g) ?? [];

    expect(documentsUsages.length).toBeGreaterThan(0);
    expect(valueProps.length, 'setiap <Documents> harus punya period={period}').toBe(documentsUsages.length);
    expect(setterProps.length, 'setiap <Documents> harus punya setPeriod={setPeriod}').toBe(documentsUsages.length);
  });
});
