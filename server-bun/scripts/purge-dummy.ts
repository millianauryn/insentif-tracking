// Hapus data dummy: SALES DUMMY 1/2/3, SPV DUMMY, beserta seluruh dokumennya.
// Lewat API supaya jejak audit tercatat. Posisi DEMO tidak disentuh.
//
// Jalankan: cd server-bun; bun scripts/purge-dummy.ts
const BASE = 'http://127.0.0.1:3012';
const DUMMY = new Set(['SALES DUMMY 1', 'SALES DUMMY 2', 'SALES DUMMY 3', 'SPV DUMMY']);

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'password123' }),
});
if (!login.ok) throw new Error(`login gagal: ${login.status}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const csrf = /csrf_token=([^;]+)/.exec(cookie)?.[1] || '';
const headers = { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };

const del = async (path: string) => {
  const r = await fetch(BASE + path, { method: 'DELETE', headers });
  return r.status;
};

// 1. Dokumen dulu supaya posisi tidak lagi dirujuk.
const docs = await (await fetch(`${BASE}/api/documents?limit=500`, { headers: { Cookie: cookie } })).json();
const dummyDocs = (docs.documents || []).filter((d: any) => DUMMY.has(String(d.salesman || '').trim()));
let docOk = 0;
const docFail: string[] = [];
for (const d of dummyDocs) {
  const status = await del(`/api/documents/${d.id}`);
  if (status === 200 || status === 204) docOk += 1;
  else docFail.push(`${d.id}/${d.salesman}=${status}`);
}
console.log(`dokumen dummy: ${dummyDocs.length} | terhapus ${docOk} | gagal ${docFail.length}${docFail.length ? ' -> ' + docFail.join(', ') : ''}`);

// 2. Baru posisinya.
const positions = await (await fetch(`${BASE}/api/positions`, { headers: { Cookie: cookie } })).json();
const dummyPos = (positions.positions || []).filter((p: any) => DUMMY.has(String(p.name || '').trim()));
let posOk = 0;
const posFail: string[] = [];
for (const p of dummyPos) {
  const status = await del(`/api/positions/${p.id}`);
  if (status === 200 || status === 204) posOk += 1;
  else posFail.push(`${p.id}/${p.name}=${status}`);
}
console.log(`posisi dummy: ${dummyPos.length} | terhapus ${posOk} | gagal ${posFail.length}${posFail.length ? ' -> ' + posFail.join(', ') : ''}`);

// 3. Sisa: pastikan tidak ada yang tertinggal.
const docsAfter = await (await fetch(`${BASE}/api/documents?limit=500`, { headers: { Cookie: cookie } })).json();
const posAfter = await (await fetch(`${BASE}/api/positions`, { headers: { Cookie: cookie } })).json();
const leftDocs = (docsAfter.documents || []).filter((d: any) => DUMMY.has(String(d.salesman || '').trim()));
const leftPos = (posAfter.positions || []).filter((p: any) => DUMMY.has(String(p.name || '').trim()));
const byType: Record<string, number> = {};
for (const p of posAfter.positions || []) byType[p.position_type] = (byType[p.position_type] || 0) + 1;
console.log(`sisa dokumen dummy: ${leftDocs.length}, sisa posisi dummy: ${leftPos.length}`);
console.log(`posisi tersisa: ${(posAfter.positions || []).length} (${Object.entries(byType).map(([k, v]) => `${k}=${v}`).join(', ')})`);
console.log(`dokumen tersisa: ${(docsAfter.documents || []).length}`);
if (leftDocs.length || leftPos.length || docFail.length || posFail.length) process.exit(1);
console.log('Selesai.');
