// Pisahkan biaya per request jadi tiga bagian: query DB mentah, lookup sesi
// (auth yang jalan di semua request), dan antrian pool koneksi.
// Jalankan: bun scripts/bench-overhead.ts
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const u = new URL(url);
const base = {
  host: u.hostname,
  port: Number(u.port || 3306),
  user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password),
  database: decodeURIComponent(u.pathname.replace(/^\//, '')),
  dateStrings: true as const,
};

const pct = (arr: number[], p: number) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function sequential(label: string, fn: () => Promise<unknown>, n = 80) {
  const t: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = performance.now();
    await fn();
    t.push(performance.now() - a);
  }
  console.log(`${label.padEnd(44)} p50=${pct(t, 50).toFixed(2)}ms  p95=${pct(t, 95).toFixed(2)}ms`);
}

async function parallel(label: string, fn: () => Promise<unknown>, n: number) {
  const a = performance.now();
  await Promise.all(Array.from({ length: n }, () => fn()));
  const el = performance.now() - a;
  console.log(`${label.padEnd(44)} total=${el.toFixed(0)}ms  -> ${(n / (el / 1000)).toFixed(0)} q/s`);
}

const pool10 = mysql.createPool({ ...base, connectionLimit: 10 });
const pool64 = mysql.createPool({ ...base, connectionLimit: 64 });

console.log('=== SEQUENTIAL (tidak ada antrian) ===');
await sequential('SELECT 1', () => pool10.query('SELECT 1'));
await sequential('lookup sesi JOIN users (auth tiap request)', () =>
  pool10.query("SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = 'x' AND s.expires_at > NOW() LIMIT 1"));
await sequential('2 query: position_branches + position_criteria', async () => {
  await pool10.query('SELECT * FROM position_branches');
  await pool10.query('SELECT * FROM position_criteria');
});
await sequential('1 query besar: documents limit=500', () =>
  pool10.query('SELECT * FROM incentive_documents ORDER BY id DESC LIMIT 500'));

console.log('\n=== PARALEL (di sinilah pool diuji) ===');
for (const n of [10, 25, 50]) {
  await parallel(`SELECT 1 x${String(n).padEnd(3)} | pool limit=10`, () => pool10.query('SELECT 1'), n);
}
console.log('');
for (const n of [10, 25, 50]) {
  await parallel(`SELECT 1 x${String(n).padEnd(3)} | pool limit=64`, () => pool64.query('SELECT 1'), n);
}

// Auth adalah1 query di setiap request; dengan50 VU itu50 lookup serentak.
console.log('\n=== AUTH x jumlah VU (yang benar-benar dipakai load test) ===');
for (const n of [10, 25, 50]) {
  const auth = () => pool10.query("SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = 'x' AND s.expires_at > NOW() LIMIT 1");
  await parallel(`auth x${String(n).padEnd(3)} | pool limit=10`, auth, n);
}

await pool10.end();
await pool64.end();

// Query yang benar-benar dieksekusi tiap request, diukur satu per satu.
const pool = mysql.createPool({ ...base, connectionLimit: 10 });
console.log('\n=== QUERY PER ENDPOINT (sequential, p50) ===');
await sequential('positions: scan position_branches', () => pool.query('SELECT * FROM position_branches'));
await sequential('positions: scan position_criteria', () => pool.query('SELECT * FROM position_criteria'));
await sequential('positions: utama + join spv', () =>
  pool.query(`SELECT p.id, p.name, p.position_type, spv.name AS parent_position_name
              FROM positions p LEFT JOIN positions spv ON spv.id = p.parent_position_id`));
await sequential('master-data: divisions+principals+brands', async () => {
  await pool.query('SELECT * FROM divisions');
  await pool.query('SELECT * FROM principals');
  await pool.query('SELECT * FROM brands');
});
await sequential('master-data: regions+branches', async () => {
  await pool.query('SELECT * FROM regions');
  await pool.query('SELECT * FROM branches');
});
await sequential('master-data: junction branch_divisions+regions', async () => {
  await pool.query('SELECT * FROM branch_divisions');
  await pool.query('SELECT * FROM branch_regions');
});
await sequential('documents list (dengan subquery per baris)', () =>
  pool.query(`SELECT d.id, d.salesman, d.period, d.insentif_total,
                     (SELECT GROUP_CONCAT(DISTINCT p.name ORDER BY p.name SEPARATOR ',')
                        FROM golongan_rows g JOIN principals p ON p.id = g.principal_id
                       WHERE g.document_id = d.id) AS principal_names
                FROM incentive_documents d ORDER BY d.id DESC LIMIT 500`));
await pool.end();
