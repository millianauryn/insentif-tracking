// Benchmark: parse Excel asli, latency endpoint API (per sentil), throughput
// paralel, query DB + pemakaian index, export. Baca-saja (kecuali login).
// Jalankan: bun scripts/bench.ts [file.xlsx]
import mysql from 'mysql2/promise';
import ExcelJS from 'exceljs';
import { parseIncentiveWorkbookAll, previewSheetGrid } from '../src/excel-import.ts';

const BASE = process.env.BENCH_BASE || 'http://127.0.0.1:3012';
const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const file = process.argv[2] || 'C:/Users/pbj/AppData/Local/Temp/opencode/09-insentif-september.xlsx';

const pct = (arr: number[], p: number) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const stats = (name: string, ms: number[], extra = '') => {
  const avg = Math.round((ms.reduce((a, b) => a + b, 0) / ms.length) * 10) / 10;
  console.log(`${name.padEnd(28)} n=${ms.length} avg=${avg}ms p50=${pct(ms, 50).toFixed(1)} p95=${pct(ms, 95).toFixed(1)} max=${Math.max(...ms).toFixed(1)}${extra}`);
};

// ---------- Parse Excel ----------
console.log('=== PARSE EXCEL (file asli) ===');
const tLoad0 = performance.now();
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(Buffer.from(await (await import('node:fs/promises')).readFile(file)) as any);
const loadMs = performance.now() - tLoad0;
const tParse0 = performance.now();
const sheets = parseIncentiveWorkbookAll(wb);
const parseMs = performance.now() - tParse0;
const sales = sheets.filter((s) => s.type === 'sales');
console.log(`load workbook      ${loadMs.toFixed(1)}ms | parse ${sheets.length} sheet ${parseMs.toFixed(1)}ms (${(parseMs / sheets.length).toFixed(1)}ms/sheet) | sales=${sales.length} golongan total=${sales.reduce((a, s) => a + s.golongan_rows.length, 0)}`);
for (const name of ['NAFISAH', 'DIDIK', 'SITI UTAMI']) {
  const ws = wb.getWorksheet(name);
  if (!ws) continue;
  const t0 = performance.now();
  const grid = previewSheetGrid(ws);
  console.log(`preview ${name.padEnd(12)} ${(performance.now() - t0).toFixed(1)}ms -> ${grid.length} baris`);
}

// ---------- HTTP ----------
console.log('\n=== HTTP API ===');
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'password123' }),
});
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const csrf = (cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
console.log(`login              status=${login.status}`);

async function timed(path: string, init?: RequestInit, n = 30): Promise<number[]> {
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const r = await fetch(BASE + path, { ...init, headers: { Cookie: cookie, ...(init?.headers || {}) } });
    await r.arrayBuffer();
    times.push(performance.now() - t0);
    if (!r.ok && i === 0) console.log(`  !! ${path} status=${r.status}`);
  }
  return times;
}
stats('GET dokumen limit=5', await timed('/api/documents?limit=5'));
const big = await timed('/api/documents?limit=500', undefined, 10);
const bigRes = await fetch(`${BASE}/api/documents?limit=500`, { headers: { Cookie: cookie } });
const bigBytes = (await bigRes.arrayBuffer()).byteLength;
stats('GET dokumen limit=500', big, ` bytes=${bigBytes} (${Math.round(bigBytes / 1024)}KB)`);
stats('GET detail dokumen besar', await timed('/api/documents/247'));
const mdRes = await fetch(`${BASE}/api/master-data`, { headers: { Cookie: cookie } });
const mdBytes = (await mdRes.arrayBuffer()).byteLength;
stats('GET master-data', await timed('/api/master-data'), ` bytes=${mdBytes} (${Math.round(mdBytes / 1024)}KB)`);
stats('GET positions', await timed('/api/positions'));
stats('GET logs audit limit=20', await timed('/api/logs?type=audit&limit=20'));
stats('GET spv preview', await timed('/api/documents/spv/preview?position_id=1&period=2026-09&period_end=2026-09', undefined, 15));

// Export 10 dokumen
const listRes = await fetch(`${BASE}/api/documents?limit=10`, { headers: { Cookie: cookie } });
const ids = ((await listRes.json()) as any).documents.map((d: any) => d.id);
const expTimes: number[] = [];
let expBytes = 0;
for (let i = 0; i < 10; i++) {
  const t0 = performance.now();
  const r = await fetch(`${BASE}/api/documents/export-excel`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ ids }),
  });
  expBytes = (await r.arrayBuffer()).byteLength;
  expTimes.push(performance.now() - t0);
}
stats('POST export 10 dokumen', expTimes, ` bytes=${expBytes} (${Math.round(expBytes / 1024)}KB)`);

// Throughput paralel
for (const conc of [10, 25, 50]) {
  const t0 = performance.now();
  const res = await Promise.all(Array.from({ length: conc }, async () => {
    const r = await fetch(`${BASE}/api/documents?limit=5`, { headers: { Cookie: cookie } });
    await r.arrayBuffer();
    return r.ok;
  }));
  const total = performance.now() - t0;
  console.log(`paralel ${String(conc).padEnd(4)}       ok=${res.filter(Boolean).length}/${conc} total=${total.toFixed(0)}ms throughput=${(conc / (total / 1000)).toFixed(1)} req/s`);
}

// ---------- DB ----------
console.log('\n=== DATABASE ===');
const conn = await mysql.createConnection(url);
async function qTime(label: string, sqlText: string, params: any[] = []) {
  const times: number[] = [];
  let rows: any = null;
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    const [r] = await conn.query(sqlText, params);
    times.push(performance.now() - t0);
    rows = r;
  }
  const count = Array.isArray(rows) ? rows.length : 0;
  stats(label, times, ` rows=${count}`);
  return rows;
}
await qTime('list dokumen 500', 'SELECT * FROM incentive_documents ORDER BY updated_at DESC LIMIT 500');
await qTime('cari sales+periode', "SELECT * FROM incentive_documents WHERE doc_kind='sales' AND salesman=? AND period='2026-09'", ['PBJ-NAFISAH']);
await qTime('golongan dokumen besar', 'SELECT * FROM golongan_rows WHERE document_id=247 ORDER BY sort_order');
await qTime('agregat omzet per sales', 'SELECT salesman, SUM(target) t, SUM(achievement) a FROM golongan_rows g JOIN incentive_documents d ON d.id=g.document_id GROUP BY salesman');
const [explain] = await conn.query("EXPLAIN SELECT * FROM incentive_documents WHERE doc_kind='sales' AND salesman='PBJ-NAFISAH' AND period='2026-09'");
console.log('EXPLAIN lookup sales+periode:', JSON.stringify((explain as any[]).map((e) => ({ key: e.key, type: e.type, rows: e.rows }))));
const [slow] = await conn.query("SHOW STATUS LIKE 'Slow_queries'");
const [threads] = await conn.query("SHOW STATUS LIKE 'Threads_connected'");
console.log(`Slow_queries=${(slow as any[])[0]?.Value} Threads_connected=${(threads as any[])[0]?.Value}`);
const [counts] = await conn.query('SELECT (SELECT COUNT(*) FROM incentive_documents) docs, (SELECT COUNT(*) FROM golongan_rows) golongan, (SELECT COUNT(*) FROM document_criteria_rows) kriteria, (SELECT COUNT(*) FROM audit_logs) audit');
console.log('isi tabel:', JSON.stringify(counts));
await conn.end();
