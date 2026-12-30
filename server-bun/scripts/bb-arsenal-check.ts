// Uji arsenal lanjutan di instance lokal sendiri: XSS tersimpan, SQLi
// (boolean + time-based), XXE pada upload XLSX, path traversal, formula
// injection di export. Data buangan ZZSEC2*, dibersihkan di akhir/di SQL.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

const BASE = 'http://127.0.0.1:3012';
type Session = { cookie: string; csrf: string; role?: string };

async function login(username: string, password: string): Promise<Session> {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
  const j: any = await r.json().catch(() => null);
  return { cookie, csrf, role: j?.user?.role };
}
async function req(sess: Session | null, method: string, path: string, body?: any) {
  const headers: Record<string, string> = {};
  if (sess) headers.Cookie = sess.cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (sess && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) headers['X-CSRF-Token'] = sess.csrf;
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* biner */ }
  return { status: r.status, json, text, headers: r.headers };
}
const results: Array<{ test: string; expect: string; got: string; pass: boolean }> = [];
function check(test: string, expect: string, got: string, pass: boolean) {
  results.push({ test, expect, got, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${test} | expect=${expect} got=${got}`);
}

const admin = await login('admin', 'password123');
// Cabang acuan dipilih dari database: id lama (1) sudah tidak ada (cabang demo
// dihapus), dan FK user_branches menjatuhkan setup dengan 500.
const masterRes = await (await fetch(`${BASE}/api/master-data`, { headers: { Cookie: admin.cookie } })).json();
const ANY_BRANCH_ID = (masterRes.branches || []).find((b: any) => b.is_active !== 0)?.id;
if (!ANY_BRANCH_ID) throw new Error('tidak ada cabang aktif untuk setup officer');
async function ensureUser(username: string, role = 'officer'): Promise<number | null> {
  const list = await req(admin, 'GET', '/api/users');
  const found = (list.json?.users || []).find((u: any) => u.username === username);
  if (found) return found.id;
  const c = await req(admin, 'POST', '/api/users', { username, password: 'Test12345!', role, ...(role === 'officer' ? { branch_ids: [ANY_BRANCH_ID] } : {}) });
  return c.json?.user?.id ?? null;
}
const userAId = await ensureUser('zzsec2a');
const userBId = await ensureUser('zzsec2b');
const A = await login('zzsec2a', 'Test12345!');
const B = await login('zzsec2b', 'Test12345!');

// Aturan input: salesman wajib ada sebagai jabatan SALES aktif, jadi ketiga
// dokumen uji butuh posisi SALES dulu (cabang yang sama dengan officer).
// Idempoten: run yang crash di tengah tidak boleh meninggalkan duplikat,
// karena nama ambigu membuat resolveSalesmanPositionId mengembalikan null.
async function ensureSalesman(name: string): Promise<number | null> {
  const list = await req(admin, 'GET', '/api/positions');
  const found = (list.json?.positions || []).find((p: any) => p.position_type === 'SALES' && String(p.name).trim().toLowerCase() === name.trim().toLowerCase());
  if (found) return found.id;
  const p = await req(admin, 'POST', '/api/positions', { name, position_type: 'SALES', branch_ids: [ANY_BRANCH_ID] });
  return p.json?.position?.id ?? null;
}

// ---------- X1: payload XSS tersimpan (diverifikasi render di browser terpisah) ----------
const xssSalesman = 'ZZXSS<img src=x onerror=alert(1)>';
const salesmanPosIds = [
  await ensureSalesman(xssSalesman),
  await ensureSalesman('ZZSEC2OWN'),
  await ensureSalesman('=2+5+cmd'),
];
console.log('setup salesmanPos=', salesmanPosIds.join(','));
const xssDoc = await req(B, 'POST', '/api/documents', {
  format_id: 2, salesman: xssSalesman, period: '2026-12', wilayah: 'BANJARMASIN',
  product: '<svg onload=alert(2)>',
  golongan_rows: [{ label: '<b onclick=alert(3)>BRAND</b>', target: 100, achievement: 120, sort_order: 0 }],
  criteria_rows: [],
});
const xssDocId = xssDoc.json?.document?.id;
check('X1 dokumen berpestisida XSS tersimpan sbg data', '201', String(xssDoc.status), xssDoc.status === 201);
console.log('XSS doc id:', xssDocId, '(verifikasi DOM via browser setelah script)');

// ---------- S1-S3: SQL injection ----------
// SQLi boolean: properti keamanannya adalah login TIDAK berhasil (tidak ada
// sesi diterbitkan). 400 = username ditolak validasi sebelum auth, 401 = auth
// gagal; keduanya aman, yang berbahaya bila sesi lahir dari payload.
const s1 = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: "admin' OR 1=1--", password: 'x' }) });
const s1Session = s1.headers.getSetCookie().join(' ');
check('S1 SQLi login boolean', 'ditolak tanpa sesi (401/400)', `status=${s1.status} set-cookie=${/session=/.test(s1Session) ? 'ADA' : 'tidak'}`, (s1.status === 401 || s1.status === 400) && !/session=/.test(s1Session));

async function timeLogin(username: string): Promise<number> {
  const t0 = performance.now();
  await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'salah-total' }) });
  return performance.now() - t0;
}
const ctrl: number[] = [], test: number[] = [];
for (let i = 0; i < 6; i++) {
  ctrl.push(await timeLogin('zzsec2a'));
  test.push(await timeLogin("zzsec2a' AND SLEEP(2)--"));
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`S2 timing: kontrol avg=${mean(ctrl).toFixed(0)}ms | payload avg=${mean(test).toFixed(0)}ms`);
check('S2 SQLi login time-based (SLEEP)', 'selisih < 500ms', `selisih ${Math.abs(mean(test) - mean(ctrl)).toFixed(0)}ms`, Math.abs(mean(test) - mean(ctrl)) < 500);

async function timeLogs(q: string): Promise<number> {
  const t0 = performance.now();
  await req(admin, 'GET', `/api/logs?type=audit&limit=5&q=${encodeURIComponent(q)}`);
  return performance.now() - t0;
}
const ctrl2: number[] = [], test2: number[] = [];
for (let i = 0; i < 4; i++) {
  ctrl2.push(await timeLogs('zzz-tidakada'));
  test2.push(await timeLogs("' OR SLEEP(2)--"));
}
console.log(`S3 timing logs: kontrol avg=${mean(ctrl2).toFixed(0)}ms | payload avg=${mean(test2).toFixed(0)}ms`);
check('S3 SQLi parameter q (log) time-based', 'selisih < 500ms', `selisih ${Math.abs(mean(test2) - mean(ctrl2)).toFixed(0)}ms`, Math.abs(mean(test2) - mean(ctrl2)) < 500);

const ownDoc = await req(A, 'POST', '/api/documents', { format_id: 2, salesman: 'ZZSEC2OWN', period: '2026-12', golongan_rows: [], criteria_rows: [] });
const ownId = ownDoc.json?.document?.id;
const tS = performance.now();
const s4 = await req(A, 'GET', `/api/documents/criteria-summary?ids=1) OR SLEEP(2)--,${ownId}`);
const s4ms = performance.now() - tS;
check('S4 SQLi ids criteria-summary', 'hanya ringkasan own, cepat', `status=${s4.status} summaries=${(s4.json?.summaries || []).length} ${s4ms.toFixed(0)}ms`, s4.status === 200 && (s4.json?.summaries || []).length === 1 && s4ms < 1500);

// ---------- X2: XXE pada upload XLSX ----------
async function buildSalesXlsx(entityDecl: string, marker: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.getCell('A1').value = 'PERHITUNGAN  INSENTIVE';
  ws.getCell('A2').value = 'WILAYAH : BANJARMASIN';
  ws.getCell('A3').value = 'SALESMAN : ZZXXE';
  ws.getCell('A5').value = 'BULAN : DESEMBER 2026';
  ws.getCell('A7').value = 'GOLONGAN';
  ws.getCell('A8').value = 'ZZBRAND'; ws.getCell('B8').value = 1000; ws.getCell('C8').value = 1200; ws.getCell('D8').value = 1.2;
  const buf: any = await wb.xlsx.writeBuffer();
  const zip = await JSZip.loadAsync(buf);
  const entryName = zip.files['xl/sharedStrings.xml'] ? 'xl/sharedStrings.xml' : 'xl/worksheets/sheet1.xml';
  let xml = await zip.file(entryName)!.async('string');
  xml = xml.replace(/<\?xml[^>]*\?>/, (m) => `${m}<!DOCTYPE sst [<!ENTITY xxe ${entityDecl}>]>`);
  xml = xml.replace('ZZXXE', marker);
  zip.file(entryName, xml);
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}
async function uploadParse(buf: Buffer, name: string) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  const r = await fetch(`${BASE}/api/documents/parse-excel`, { method: 'POST', headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf }, body: form });
  const j: any = await r.json().catch(() => null);
  return { status: r.status, text: JSON.stringify(j || '').slice(0, 400) };
}
const extBuf = await buildSalesXlsx('SYSTEM "file:///C:/Windows/win.ini"', '&xxe;');
const ext = await uploadParse(extBuf, 'xxe-ext.xlsx');
const extLeaked = /for 16-bit|\\[fonts\\]|\\[extensions\\]/i.test(ext.text);
check('X2a XXE eksternal (file://) tidak terbaca', 'tidak ada isi win.ini', `status=${ext.status} leaked=${extLeaked}`, !extLeaked);
console.log('  X2a response:', ext.text.slice(0, 200));

const intBuf = await buildSalesXlsx('"PWNEDXXE"', '&xxe;');
const intRes = await uploadParse(intBuf, 'xxe-int.xlsx');
const intExpanded = intRes.text.includes('PWNEDXXE');
console.log('  X2b entitas internal:', intRes.status, 'expanded=', intExpanded, intRes.text.slice(0, 160));
check('X2b XXE internal tidak diekspansi', 'PWNEDXXE tidak muncul', `expanded=${intExpanded}`, !intExpanded);

// ---------- T1: path traversal ----------
for (const p of ['/../.env', '/%2e%2e/.env', '/assets/../.env', '/..%2f.env']) {
  const r = await fetch(BASE + p, { redirect: 'manual' });
  const body = await r.text();
  const leaked = body.includes('MARIADB_PASSWORD') || body.includes('SUPERADMIN_PASSWORD');
  check(`T1 traversal ${p}`, 'isi .env tidak bocor', `status=${r.status} leaked=${leaked}`, !leaked);
}

// ---------- F1: formula injection di export ----------
const fDoc = await req(B, 'POST', '/api/documents', { format_id: 2, salesman: '=2+5+cmd', period: '2026-12', product: '+SUM(1,1)', golongan_rows: [{ label: '@SUM(1,1)', target: 100, achievement: 50, sort_order: 0 }], criteria_rows: [] });
const fId = fDoc.json?.document?.id;
let fPass = false;
let fDetail = `create=${fDoc.status}`;
if (fId) {
  const ex = await fetch(`${BASE}/api/documents/export-excel`, { method: 'POST', headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [fId] }) });
  const buf: any = Buffer.from(await ex.arrayBuffer());
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(buf);
  const ws2 = wb2.worksheets.find((w) => w.name.startsWith('Sales')) || wb2.worksheets[1];
  const salesmanCell: any = ws2?.getCell(4, 4);
  const brandCell: any = ws2?.getCell(11, 4);
  const sv = salesmanCell?.value;
  const bv = brandCell?.value;
  const svIsFormula = !!(sv && typeof sv === 'object' && sv.formula);
  const bvIsFormula = !!(bv && typeof bv === 'object' && bv.formula);
  fDetail = `salesman=${JSON.stringify(sv)} brand=${JSON.stringify(bv)}`;
  fPass = ex.status === 200 && !svIsFormula && !bvIsFormula;
}
check('F1 formula injection ternetralisir (safeText)', 'sel bukan formula', fDetail, fPass);

// ---------- H1: header keamanan (info saja) ----------
const homeRes = await fetch(`${BASE}/`);
const hdrs = Object.fromEntries(['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'strict-transport-security'].map((h) => [h, homeRes.headers.get(h)]));
console.log('H1 headers:', JSON.stringify(hdrs));

console.log('\nRingkasan:', results.filter((r) => r.pass).length + '/' + results.length, 'PASS');
for (const r of results.filter((x) => !x.pass)) console.log('GAGAL:', r.test, '| expect', r.expect, '| got', r.got);

// ---------- Cleanup ----------
// req tidak melempar saat status error: cek status supaya kegagalan terlihat.
async function cleanupDelete(path: string, label: string): Promise<void> {
  try {
    const r = await req(admin, 'DELETE', path);
    if (r.status !== 200 && r.status !== 204) {
      console.log(`cleanup GAGAL [${label}] ${path} ->`, r.status, r.json?.error?.message || String(r.text || '').slice(0, 120));
    }
  } catch (err: any) {
    console.log(`cleanup GAGAL [${label}] ${path} ->`, err?.message);
  }
}
for (const [i, id] of [xssDocId, ownId, fId].entries()) if (id) await cleanupDelete(`/api/documents/${id}`, `doc ${i}`);
for (const [i, id] of salesmanPosIds.entries()) if (id) await cleanupDelete(`/api/positions/${id}`, `pos salesman ${i}`);
if (userAId) await cleanupDelete(`/api/users/${userAId}`, 'user A');
if (userBId) await cleanupDelete(`/api/users/${userBId}`, 'user B');
console.log('cleanup selesai');
console.log('XSS_DOC_ID=' + xssDocId);
