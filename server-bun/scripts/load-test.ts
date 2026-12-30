// Load test API: campuran endpoint nyata (daftar dokumen, ringkasan kriteria,
// detail, master, posisi, log, preview SPV) per user virtual, bertahap.
// Pakai: bun scripts/load-test.ts [--stages=10,25,50] [--seconds=15]
// Catatan: mengukur server lokal (loopback); angka jaringan nyata akan berbeda.
const BASE = process.env.BENCH_BASE || 'http://127.0.0.1:3012';
const stagesArg = process.argv.find((a) => a.startsWith('--stages='));
const secondsArg = process.argv.find((a) => a.startsWith('--seconds='));
const STAGES = (stagesArg ? stagesArg.split('=')[1] : '10,25,50').split(',').map(Number).filter((n) => n > 0);
const SECONDS = secondsArg ? Math.max(5, Number(secondsArg.split('=')[1]) || 15) : 15;

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'password123' }),
});
if (!login.ok) throw new Error(`login gagal: ${login.status}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const csrf = (cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
const headers = { Cookie: cookie, 'X-CSRF-Token': csrf };

const listRes = await (await fetch(`${BASE}/api/documents?limit=500`, { headers: { Cookie: cookie } })).json();
const ids: number[] = (listRes.documents || []).map((d: any) => d.id);
const allIdsParam = ids.join(',');
const pickId = () => ids[Math.floor(Math.random() * ids.length)];

// Posisi SPV dipilih dari database, bukan ditulis mati. Id lama (15) ikut
// terhapus saat pembersihan posisi, dan endpoint itu lalu403 untuk sekitar5%
// request campuran tanpa ada yang menunjuk kesalahannya.
const posList = await (await fetch(`${BASE}/api/positions`, { headers: { Cookie: cookie } })).json();
const spvPositionId = Number((posList.positions || []).find((p: any) => p.position_type === 'SPV')?.id || 0);
if (!spvPositionId) console.log('PERINGATAN: tidak ada posisi SPV, endpoint spv preview dikeluarkan dari journey');

type Endpoint = { name: string; path: () => string; init?: () => RequestInit; weight: number };
const JOURNEY: Endpoint[] = [
  { name: 'list documents 500', path: () => '/api/documents?limit=500', weight: 25 },
  { name: 'criteria-summary 105 ids', path: () => `/api/documents/criteria-summary?ids=${allIdsParam}`, weight: 20 },
  { name: 'document detail', path: () => `/api/documents/${pickId()}`, weight: 20 },
  { name: 'master-data', path: () => '/api/master-data', weight: 10 },
  { name: 'positions', path: () => '/api/positions', weight: 10 },
  { name: 'logs audit', path: () => '/api/logs?type=audit&limit=20', weight: 5 },
  { name: 'spv preview', path: () => `/api/documents/spv/preview?position_id=${spvPositionId}&period=2026-09&period_end=2026-09`, weight: 5 },
  { name: 'export 5 dokumen', path: () => '/api/documents/export-excel', init: () => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(0, 5) }) }), weight: 5 },
];
if (!spvPositionId) JOURNEY.splice(JOURNEY.findIndex((e) => e.name === 'spv preview'), 1);
const totalWeight = JOURNEY.reduce((a, e) => a + e.weight, 0);
function pickEndpoint(): Endpoint {
  let r = Math.random() * totalWeight;
  for (const e of JOURNEY) { r -= e.weight; if (r <= 0) return e; }
  return JOURNEY[0];
}

const pct = (arr: number[], p: number) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function runStage(concurrency: number, seconds: number, endpoints: Endpoint[], label: string, quiet = false) {
  const perEndpoint = new Map<string, number[]>();
  const errors = new Map<string, number>();
  let total = 0;
  const deadline = Date.now() + seconds * 1000;
  const startedAt = performance.now();

  async function vu() {
    while (Date.now() < deadline) {
      const ep = endpoints.length === JOURNEY.length ? pickEndpoint() : endpoints[0];
      const t0 = performance.now();
      try {
        const res = await fetch(BASE + ep.path(), { ...ep.init?.(), headers: { ...headers, ...(ep.init?.().headers || {}) } });
        await res.arrayBuffer();
        const ms = performance.now() - t0;
        if (!perEndpoint.has(ep.name)) perEndpoint.set(ep.name, []);
        perEndpoint.get(ep.name)!.push(ms);
        total += 1;
        if (!res.ok) errors.set(ep.name, (errors.get(ep.name) || 0) + 1);
      } catch (err: any) {
        errors.set(ep.name, (errors.get(ep.name) || 0) + 1);
        total += 1;
        if (!perEndpoint.has(ep.name)) perEndpoint.set(ep.name, []);
        perEndpoint.get(ep.name)!.push(performance.now() - t0);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => vu()));
  const elapsed = (performance.now() - startedAt) / 1000;
  const errTotal = [...errors.values()].reduce((a, b) => a + b, 0);
  if (quiet) {
    console.log(`--- ${label}: ${total} req, ${errTotal} error ---`);
    return { total, errTotal, elapsed };
  }
  console.log(`\n--- ${label}: ${concurrency} VU x ${seconds}s | req=${total} err=${errTotal} (${total ? ((errTotal / total) * 100).toFixed(2) : 0}%) throughput=${(total / elapsed).toFixed(1)} req/s ---`);
  for (const [name, times] of [...perEndpoint.entries()].sort((a, b) => pct(b[1], 95) - pct(a[1], 95))) {
    const avg = Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10;
    const err = errors.get(name) || 0;
    console.log(`  ${name.padEnd(28)} n=${String(times.length).padStart(5)} err=${String(err).padStart(4)} avg=${String(avg).padStart(7)}ms p50=${pct(times, 50).toFixed(1).padStart(7)} p95=${pct(times, 95).toFixed(1).padStart(8)} p99=${pct(times, 99).toFixed(1).padStart(8)} max=${Math.max(...times).toFixed(0)}`);
  }
  return { total, errTotal, elapsed };
}

console.log(`Load test -> ${BASE} | dokumen tersedia: ${ids.length}`);

// Pemanasan: JIT, cache master-data/positions, dan pool koneksi belum hangat
// di menit pertama setelah restart. Tanpa pemanasan, tahap pertama terukur
// jauh lebih lambat dan menyesatkan (pernah terbaca 136 req/s, hangat 828).
const WARMUP_SECONDS = Math.max(1, Number((process.argv.find((a) => a.startsWith('--warmup=')) || '--warmup=8').split('=')[1]) || 8);
await runStage(Math.min(5, STAGES[0] || 5), WARMUP_SECONDS, JOURNEY, `pemanasan ${WARMUP_SECONDS}s (tidak diukur)`, true);

for (const stage of STAGES) {
  await runStage(stage, SECONDS, JOURNEY, `tahap ${stage} VU (campuran)`);
}
// Fase khusus export (CPU-bound): 10 VU khusus export 10 dokumen.
const exportOnly: Endpoint[] = [{ name: 'export 10 dokumen', path: () => '/api/documents/export-excel', init: () => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(0, 10) }) }), weight: 1 }];
await runStage(Math.min(10, STAGES[0] || 10), SECONDS, exportOnly, 'fase export');
console.log('\nSelesai.');
