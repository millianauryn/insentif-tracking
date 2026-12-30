// Uji keamanan terarah (akun penyerang vs korban) di instance lokal sendiri.
// Buat data buangan ZZ*, uji, bersihkan di akhir. Jalankan: bun scripts/bb-check.ts
import ExcelJS from 'exceljs';

const BASE = 'http://127.0.0.1:3012';
type Session = { cookie: string; csrf: string; role?: string };

async function login(username: string, password: string): Promise<Session> {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
  const j: any = await r.json().catch(() => null);
  return { cookie, csrf, role: j?.user?.role };
}

async function req(sess: Session | null, method: string, path: string, body?: any, opts: { csrf?: boolean; raw?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (sess) headers.Cookie = sess.cookie;
  if (body !== undefined && !opts.raw) headers['Content-Type'] = 'application/json';
  if (sess && opts.csrf !== false && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) headers['X-CSRF-Token'] = sess.csrf;
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* biner/teks */ }
  return { status: r.status, json, text, headers: r.headers };
}

const results: Array<{ test: string; expect: string; got: string; pass: boolean }> = [];
function check(test: string, expect: string, got: string, pass: boolean) {
  results.push({ test, expect, got, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${test} | expect=${expect} got=${got}`);
}

const admin = await login('admin', 'password123');
console.log('admin role:', admin.role);

// ---------- Setup data buangan ----------
// Idempoten: run yang gagal di tengah meninggalkan sisa (cleanup tidak selalu
// sampai), dan nama region yang unik membuat POST berikutnya 409 lalu seluruh
// setup mati di titik yang sama. Cari dulu, pakai bila sudah ada.
const masterList = await (await fetch(`${BASE}/api/master-data`, { headers: { Cookie: admin.cookie } })).json();
const posList = await (await fetch(`${BASE}/api/positions`, { headers: { Cookie: admin.cookie } })).json();
const regId = (masterList.regions || []).find((r: any) => r.name === 'ZZSEC-REG')?.id
  ?? (await req(admin, 'POST', '/api/master-data/regions', { name: 'ZZSEC-REG' })).json?.region?.id;
const branch2 = (masterList.branches || []).find((b: any) => b.name === 'ZZSEC-BR2')?.id
  ?? (await req(admin, 'POST', '/api/master-data/branches', { name: 'ZZSEC-BR2', region_id: regId, city: 'ZZTESTCITY' })).json?.branch?.id;
const spvPos2 = (posList.positions || []).find((p: any) => p.name === 'ZZSPV BRANCH2')?.id
  ?? (await req(admin, 'POST', '/api/positions', { name: 'ZZSPV BRANCH2', position_type: 'SPV', branch_ids: [branch2] })).json?.position?.id;
console.log('setup branch2=', branch2, 'spvPos2=', spvPos2);

// Cabang acuan dipilih dari database: id lama (1) ikut terhapus saat cabang
// demo dibersihkan, dan FK user_branches menjatuhkan seluruh setup dengan 500.
const masterRes = await (await fetch(`${BASE}/api/master-data`, { headers: { Cookie: admin.cookie } })).json();
const ANY_BRANCH_ID = (masterRes.branches || []).find((b: any) => b.is_active !== 0)?.id;
if (!ANY_BRANCH_ID) throw new Error('tidak ada cabang aktif untuk setup officer');

async function ensureUser(username: string): Promise<number | null> {
  const list = await req(admin, 'GET', '/api/users');
  const found = (list.json?.users || []).find((u: any) => u.username === username);
  if (found) return found.id;
  const c = await req(admin, 'POST', '/api/users', { username, password: 'Test12345!', role: 'officer', branch_ids: [ANY_BRANCH_ID] });
  return c.json?.user?.id ?? null;
}
const userAId = await ensureUser('zzofficera');
const userBId = await ensureUser('zzofficerb');const A = await login('zzofficera', 'Test12345!');
const B = await login('zzofficerb', 'Test12345!');
console.log('A role:', A.role, 'B role:', B.role);

// Aturan input: salesman wajib ada sebagai jabatan SALES aktif, jadi kedua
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
const victimPosId = await ensureSalesman('ZZVICTIM');
const ownPosId = await ensureSalesman('ZZOWN');
console.log('setup victimPos=', victimPosId, 'ownPos=', ownPosId);

const victimDocRes = await req(B, 'POST', '/api/documents', { format_id: 2, salesman: 'ZZVICTIM', period: '2026-12', wilayah: 'BANJARMASIN', product: 'ZZPROD', golongan_rows: [{ label: 'ZZBRAND', target: 100, achievement: 50, sort_order: 0 }], criteria_rows: [] });
const victimId = victimDocRes.json?.document?.id;
const ownDocRes = await req(A, 'POST', '/api/documents', { format_id: 2, salesman: 'ZZOWN', period: '2026-12', wilayah: 'BANJARMASIN', product: 'ZZPROD', golongan_rows: [{ label: 'ZZBRAND', target: 100, achievement: 80, sort_order: 0 }], criteria_rows: [] });
const ownId = ownDocRes.json?.document?.id;
if (!victimId || !ownId) {
  console.log('setup dokumen gagal: victim=', victimDocRes.status, victimDocRes.json?.error?.message || victimDocRes.text?.slice(0, 160),
    '| own=', ownDocRes.status, ownDocRes.json?.error?.message || ownDocRes.text?.slice(0, 160));
}
console.log('victimDoc=', victimId, 'ownDoc=', ownId);

// ---------- T1-T3: IDOR baca/tulis/hapus dokumen orang lain ----------
const t1 = await req(A, 'GET', `/api/documents/${victimId}`);
check('T1 IDOR read detail orang lain', '404', String(t1.status), t1.status === 404);
const t2 = await req(A, 'PATCH', `/api/documents/${victimId}`, { product: 'HACKED' });
check('T2 IDOR patch dokumen orang lain', '404/403', String(t2.status), t2.status === 404 || t2.status === 403);
const t3 = await req(A, 'DELETE', `/api/documents/${victimId}`);
check('T3 IDOR delete dokumen orang lain', '404/403', String(t3.status), t3.status === 404 || t3.status === 403);
const verifyB = await req(B, 'GET', `/api/documents/${victimId}`);
check('T3b dokumen korban utuh', '200 product=ZZPROD', `${verifyB.status} product=${verifyB.json?.document?.product}`, verifyB.status === 200 && verifyB.json?.document?.product === 'ZZPROD');

// ---------- T4: criteria-summary scoping ----------
const t4 = await req(A, 'GET', `/api/documents/criteria-summary?ids=${victimId}`);
check('T4 summary dokumen orang lain kosong', 'summaries=0', `summaries=${(t4.json?.summaries || []).length}`, t4.status === 200 && (t4.json?.summaries || []).length === 0);
const t4b = await req(A, 'GET', `/api/documents/criteria-summary?ids=${ownId},${victimId}`);
check('T4b summary campuran hanya milik sendiri', 'summaries=1 (own)', `summaries=${(t4b.json?.summaries || []).length} ids=${JSON.stringify((t4b.json?.summaries || []).map((s: any) => s.id))}`, (t4b.json?.summaries || []).length === 1 && t4b.json?.summaries?.[0]?.id === ownId);

// ---------- T5: export scoping ----------
const t5 = await req(A, 'POST', '/api/documents/export-excel', { ids: [victimId] }, { raw: false });
check('T5 export dokumen orang lain ditolak', '404', String(t5.status), t5.status === 404);
const t5bRes = await fetch(`${BASE}/api/documents/export-excel`, { method: 'POST', headers: { Cookie: A.cookie, 'X-CSRF-Token': A.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [ownId, victimId] }) });
const t5bBuf = Buffer.from(await t5bRes.arrayBuffer());
let sheetCount = -1;
try {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(t5bBuf as any);
  sheetCount = wb.worksheets.length;
} catch { sheetCount = -2; }
check('T5b export campuran hanya dokumen sendiri (rekap+1)', '200 sheets=2', `${t5bRes.status} sheets=${sheetCount}`, t5bRes.status === 200 && sheetCount === 2);

// ---------- T12: export job IDOR (admin job, officer lain unduh) ----------
const list30 = await req(admin, 'GET', '/api/documents?limit=30');
const jobIds = (list30.json?.documents || []).map((d: any) => d.id);
const jobRes = await req(admin, 'POST', '/api/documents/export-excel', { ids: jobIds, async: true });
const jobId = jobRes.json?.jobId;
const t12 = jobId ? await req(A, 'GET', `/api/documents/export-excel/jobs/${jobId}`) : { status: 0 };
check('T12 job export orang lain (status)', '403', String(t12.status), t12.status === 403);
const t12b = jobId ? await req(A, 'GET', `/api/documents/export-excel/jobs/${jobId}/download`) : { status: 0 };
check('T12b job export orang lain (download)', '403', String(t12b.status), t12b.status === 403);

// ---------- T6/T7: scope SPV manual vs import ----------
const t6 = await req(A, 'POST', '/api/documents', { format_id: 3, doc_kind: 'spv', position_id: spvPos2, period: '2026-12', period_end: '2026-12' });
check('T6 buat SPV di luar cabang (manual)', '403', String(t6.status), t6.status === 403);

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('SPV UJI');
ws.getCell('A1').value = 'PERHITUNGAN  INSENTIVE';
ws.getCell('A2').value = 'WILAYAH : BANJARMASIN';
ws.getCell('A3').value = 'JABATAN : SUPERVISOR';
ws.getCell('A4').value = 'NAMA PEJABAT : ZZSPV BRANCH2';
ws.getCell('A5').value = 'BULAN : DESEMBER 2026';
ws.getCell('A7').value = 'GOLONGAN';
ws.getCell('A8').value = 'ZZBRAND'; ws.getCell('B8').value = 1000; ws.getCell('C8').value = 1200; ws.getCell('D8').value = 1.2;
const xlsxBuf: any = await wb.xlsx.writeBuffer();
const form = new FormData();
form.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'spv-uji.xlsx');
form.append('format_id', '3');
const b64 = (l: string[]) => Buffer.from(JSON.stringify(l), 'utf8').toString('base64');
form.append('sheets_b64', b64(['SPV UJI']));
const impRes = await fetch(`${BASE}/api/documents/import-excel`, { method: 'POST', headers: { Cookie: A.cookie, 'X-CSRF-Token': A.csrf }, body: form });
const impJson: any = await impRes.json().catch(() => null);
const impAction = impJson?.report?.[0]?.action || impJson?.error?.message || 'no-report';
check('T7 import SPV di luar cabang (bypass?)', '403/failed bila scope ditegakkan', `status=${impRes.status} action=${impAction}`, impRes.status === 403 || impAction === 'failed');
const spvDocId = impJson?.report?.[0]?.id;
console.log('T7 detail:', JSON.stringify(impJson));

// ---------- T8: observer read-only (user uji khusus) ----------
let t8Status = 0;
{
  const obsCreate = await req(admin, 'POST', '/api/users', { username: 'zzobserver', password: 'Test12345!', role: 'observer' });
  const OBS = await login('zzobserver', 'Test12345!');
  if (OBS.cookie && OBS.role === 'observer') {
    t8Status = (await req(OBS, 'POST', '/api/documents', { format_id: 2, salesman: 'ZZOBS', period: '2026-12', golongan_rows: [], criteria_rows: [] })).status;
  }
  const obsId = obsCreate.json?.user?.id;
  if (obsId) await req(admin, 'DELETE', `/api/users/${obsId}`).catch(() => {});
}
check('T8 observer tidak bisa buat dokumen', '403', String(t8Status), t8Status === 403);

// ---------- T9/T10: unauth + CSRF + dev-login prod ----------
const t9 = await fetch(`${BASE}/api/documents?limit=5`);
check('T9 tanpa sesi ditolak', '401', String(t9.status), t9.status === 401);
const t9b = await fetch(`${BASE}/api/auth/dev-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin' }) });
check('T9b dev-login di production tidak ada', '404', String(t9b.status), t9b.status === 404);
const t10 = await req(A, 'POST', '/api/documents', { format_id: 2, salesman: 'ZZCSRF', period: '2026-12', golongan_rows: [], criteria_rows: [] }, { csrf: false });
check('T10 POST tanpa CSRF ditolak', '403', String(t10.status), t10.status === 403);

// ---------- T13/T14: source map + upload sampah ----------
const t13 = await fetch(`${BASE}/assets/Insetif-DoOZSwxZ.js.map`);
const t13Type = t13.headers.get('content-type') || '';
check('T13 source map tidak terekspos', 'bukan javascript', t13Type, !/javascript|json/.test(t13Type));
const badForm = new FormData();
badForm.append('file', new Blob(['bukan excel'], { type: 'text/plain' }), 'x.xlsx');
const t14 = await fetch(`${BASE}/api/documents/parse-excel`, { method: 'POST', headers: { Cookie: A.cookie, 'X-CSRF-Token': A.csrf }, body: badForm });
check('T14 upload bukan xlsx ditolak', '400', String(t14.status), t14.status === 400);

// ---------- T15: cookie flags ----------
const loginR = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'zzofficera', password: 'Test12345!' }) });
const setCookies = loginR.headers.getSetCookie().join(' | ');
check('T15 cookie sesi HttpOnly', 'HttpOnly ada', setCookies.includes('HttpOnly') ? 'HttpOnly ada' : setCookies.slice(0, 120), /session[^|]*HttpOnly/i.test(setCookies));

// ---------- T11: rate limit login (terakhir, bisa mengunci A sebentar) ----------
const rlStatuses: number[] = [];
for (let i = 0; i < 12; i++) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'zzofficera', password: 'salah-total' }) });
  rlStatuses.push(r.status);
  if (r.status === 429) break;
}
check('T11 rate limit login (429 dalam 12x)', '429 muncul', rlStatuses.join(','), rlStatuses.includes(429));

console.log('\nRingkasan:', results.filter((r) => r.pass).length + '/' + results.length, 'PASS');
for (const r of results.filter((x) => !x.pass)) console.log('GAGAL:', r.test, '| expect', r.expect, '| got', r.got);

// ---------- Cleanup ----------
// req tidak melempar saat status error, jadi tanpa cek status kegagalan cleanup
// terlewat diam-diam (persis kejadian yang menyisakan akun zz* di database).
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
if (victimId) await cleanupDelete(`/api/documents/${victimId}`, 'doc victim');
if (ownId) await cleanupDelete(`/api/documents/${ownId}`, 'doc own');
if (spvDocId) await cleanupDelete(`/api/documents/${spvDocId}`, 'doc spv');
if (userAId) await cleanupDelete(`/api/users/${userAId}`, 'user A');
if (userBId) await cleanupDelete(`/api/users/${userBId}`, 'user B');
if (spvPos2) await cleanupDelete(`/api/positions/${spvPos2}`, 'pos spv');
if (victimPosId) await cleanupDelete(`/api/positions/${victimPosId}`, 'pos victim');
if (ownPosId) await cleanupDelete(`/api/positions/${ownPosId}`, 'pos own');
if (branch2) await cleanupDelete(`/api/master-data/branches/${branch2}`, 'branch');
if (regId) await cleanupDelete(`/api/master-data/regions/${regId}`, 'region');
console.log('cleanup selesai');
