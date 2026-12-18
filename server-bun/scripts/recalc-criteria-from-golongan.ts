// Sesuaikan baris kriteria dokumen lama dengan aturan sekarang:
//   TOTAL OMZET          = persentase capaian total golongan
//   GOLONGAN PRODUK      = target jumlah brand, tercapai brand yang tercapai
//   GOL YG GUGUR <50%    = tercapai jumlah brand gugur (<50%), target tetap manual
//   CALL COMPLIANCE      = tanpa target/tercapai, status dari persen yang diisi
// Insentif (uang) TIDAK diubah. Aman dijalankan berulang.
//
// Jalankan: cd server-bun; bun scripts/recalc-criteria-from-golongan.ts
import mysql from 'mysql2/promise';
import { golonganStats, omzetAchievement } from '../../client/src/lib/golongan.js';

const url = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';
const conn = await mysql.createConnection(url);

// Baris DB -> bentuk baris tabel golongan di client (type diturunkan dari label).
function toClientRow(r: any) {
  const label = String(r.label || '').toUpperCase();
  let type = 'brand';
  if (r.is_group) {
    if (label.startsWith('TOTALDIVISI:')) type = 'total-divisi';
    else if (label.startsWith('DIVISI:')) type = 'divisi';
    else if (label.includes('TOTAL DIVISI')) type = 'total-divisi';
    else if (label === 'TOTAL') type = 'total';
    else type = 'principal';
  }
  return { ...r, type };
}

const [docs] = await conn.query('SELECT id FROM incentive_documents ORDER BY id');
let changed = 0;
for (const { id } of docs as any[]) {
  const [gol] = await conn.query('SELECT label, target, achievement, is_group FROM golongan_rows WHERE document_id = ? ORDER BY sort_order, id', [id]);
  const rows = (gol as any[]).map(toClientRow);
  const stats = golonganStats(rows);
  const omzet = omzetAchievement(rows);
  const [crit] = await conn.query('SELECT id, label, target_value, achievement_value, percentage_value FROM document_criteria_rows WHERE document_id = ?', [id]);
  for (const c of crit as any[]) {
    const label = String(c.label || '').trim().toUpperCase();
    let target = c.target_value;
    let achievement = c.achievement_value;
    if (label === 'TOTAL OMZET') {
      target = 100;
      achievement = omzet ? Number(omzet.toFixed(2)) : null;
    } else if (label === 'GOLONGAN PRODUK') {
      target = stats.brandCount;
      achievement = stats.achieved;
    } else if (label === 'GOL YG GUGUR KURANG DARI 50%') {
      achievement = stats.below50;
    } else if (label === 'CALL COMPLIANCE') {
      target = null;
      achievement = null;
    } else {
      continue;
    }
    const t = Number(target) || 0;
    const a = Number(achievement) || 0;
    const pct = label === 'CALL COMPLIANCE' ? (Number(c.percentage_value) || 0) : (t > 0 ? (a / t) * 100 : 0);
    const status = pct >= 100 && (label === 'CALL COMPLIANCE' || t > 0) ? 'Tercapai' : 'Gugur';
    await conn.query(
      'UPDATE document_criteria_rows SET target_value = ?, achievement_value = ?, percentage = ?, status = ? WHERE id = ?',
      [target, achievement, pct, status, c.id],
    );
    changed += 1;
  }
}
console.log(`baris kriteria disesuaikan: ${changed} (dokumen: ${(docs as any[]).length})`);
await conn.end();
