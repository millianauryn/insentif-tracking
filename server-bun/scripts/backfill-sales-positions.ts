// Backfill jabatan SALES di master dari nama salesman yang sudah ada di dokumen/file.
// Nama posisi = nama salesman penuh (mis. "PBJ-NAFISAH") agar cocok persis dengan file.
const BASE = 'http://127.0.0.1:3012';
const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'password123' }) });
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const csrf = (cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
const headers = { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
const req = async (method: string, path: string, body?: any) => {
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
};

// Nama dari dokumen yang sudah tersimpan.
const docs = await (await fetch(`${BASE}/api/documents?limit=500`, { headers: { Cookie: cookie } })).json();
const names = [...new Set((docs.documents || []).map((d: any) => String(d.salesman || '').trim()).filter(Boolean))].sort();

// Nama dari file September (termasuk yang dokumennya belum pernah masuk: LIPB51-AYIK).
const extraFromFile = ['LIPB51-AYIK'];
for (const n of extraFromFile) if (!names.includes(n)) names.push(n);

// Jabatan aktif yang sudah ada (untuk cek kecocokan persis maupun suffix unik).
const posList = await (await fetch(`${BASE}/api/positions`, { headers: { Cookie: cookie } })).json();
const salesPositions = (posList.positions || []).filter((p: any) => p.position_type === 'SALES' && p.active !== 0);
const upperNames = new Set(salesPositions.map((p: any) => String(p.name).trim().toUpperCase()));
const suffixOf = (n: string) => { const i = n.indexOf('-'); return i > 0 ? n.slice(i + 1).trim().toUpperCase() : null; };
const suffixCounts = new Map<string, number>();
for (const p of salesPositions) {
  const k = String(p.name).trim().toUpperCase();
  suffixCounts.set(k, (suffixCounts.get(k) || 0) + 1);
}
const alreadyMatched = (name: string) => {
  const up = name.toUpperCase();
  if (upperNames.has(up)) return true;
  const suf = suffixOf(up);
  return !!suf && suffixCounts.get(suf) === 1;
};

const created: string[] = [];
const skipped: string[] = [];
for (const name of names) {
  if (alreadyMatched(name)) { skipped.push(name); continue; }
  const r = await req('POST', '/api/positions', { name, position_type: 'SALES' });
  if (r.status === 201 || r.status === 200) created.push(name);
  else console.log('gagal buat', name, r.status, JSON.stringify(r.json)?.slice(0, 160));
}
console.log(`nama unik di dokumen/file: ${names.length}`);
console.log(`sudah ada jabatan cocok: ${skipped.length} -> ${JSON.stringify(skipped)}`);
console.log(`jabatan SALES baru dibuat: ${created.length} -> ${JSON.stringify(created)}`);
