// Penulisan baris golongan ke DB: validasi bersama + insert satu-per-satu
// (manual) dan bulk multi-baris dua fase (import batch).
import { sql, type SQL } from 'drizzle-orm';

export type GolonganExecutor = { execute: (query: SQL) => Promise<any> };

async function execX(x: GolonganExecutor, chunk: SQL): Promise<any> {
  return (await x.execute(chunk))[0];
}

export function validateGolonganRows(rows: unknown): rows is any[] {
  // Batas jumlah baris: file asli bisa ~183 baris (3 divisi penuh), 500 cukup sebagai penjaga.
  if (!Array.isArray(rows) || rows.length > 500) return false;
  return rows.every((row, index) => {
    if (!row) return false;
    if (row.parent_index !== undefined && !(Number.isInteger(row.parent_index) && row.parent_index >= 0 && row.parent_index < index)) return false;
    // Sama dengan panjang kolom label di schema (varchar 120).
    if (row.label != null && String(row.label).length > 120) return false;
    // Nilai boleh negatif: file asli memuat baris koreksi/retur (mis. -129194).
    if (row.target != null && !Number.isFinite(Number(row.target))) return false;
    if (row.achievement != null && !Number.isFinite(Number(row.achievement))) return false;
    return true;
  });
}

export async function insertGolonganRows(tx: GolonganExecutor, documentId: number, golongan: any[]): Promise<void> {
  if (!validateGolonganRows(golongan)) throw new Error('Invalid Golongan rows');
  const ids: number[] = [];
  for (let index = 0; index < golongan.length; index += 1) {
    const r = golongan[index];
    const parentId = r.parent_index === undefined ? null : ids[r.parent_index];
    if (r.parent_index !== undefined && !parentId) throw new Error('Invalid Golongan parent');
    const info = await execX(tx, sql`
      INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
      VALUES (${documentId}, ${parentId}, ${r.label || null}, ${r.principal_id || null}, ${r.brand_id || null}, ${r.target ?? null}, ${r.achievement ?? null}, ${r.sort_order ?? index}, ${r.is_group ? 1 : 0})
    `);
    ids[index] = Number(info.insertId);
  }
}

// Bulk insert golongan untuk import batch: fase induk (tanpa parent) lalu anak,
// masing-masing satu INSERT multi-baris per chunk. Id dalam satu statement
// INSERT berurutan (insertId chunk pertama + offset).
export async function bulkInsertGolonganRows(tx: GolonganExecutor, documentId: number, golongan: any[]): Promise<void> {
  if (!validateGolonganRows(golongan)) throw new Error('Invalid Golongan rows');
  if (!golongan.length) return;
  const entries = golongan.map((r, i) => ({ i, r }));
  const roots = entries.filter((e) => e.r.parent_index === undefined);
  const children = entries.filter((e) => e.r.parent_index !== undefined);
  const rootIds = new Map<number, number>();
  const cols = sql`INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group) VALUES `;
  async function insertChunk(list: Array<{ i: number; r: any; parentId: number | null }>): Promise<number> {
    const values = sql.join(list.map((e) => sql`(${documentId}, ${e.parentId}, ${e.r.label || null}, ${e.r.principal_id || null}, ${e.r.brand_id || null}, ${e.r.target ?? null}, ${e.r.achievement ?? null}, ${e.r.sort_order ?? e.i}, ${e.r.is_group ? 1 : 0})`), sql`, `);
    const info = await execX(tx, sql`${cols}${values}`);
    return Number(info.insertId);
  }
  for (let s = 0; s < roots.length; s += 200) {
    const chunk = roots.slice(s, s + 200);
    const base = await insertChunk(chunk.map((e) => ({ ...e, parentId: null })));
    chunk.forEach((e, off) => rootIds.set(e.i, base + off));
  }
  for (let s = 0; s < children.length; s += 200) {
    const chunk = children.slice(s, s + 200).map((e) => {
      const parentId = rootIds.get(Number(e.r.parent_index));
      if (!parentId) throw new Error('Invalid Golongan parent');
      return { ...e, parentId };
    });
    await insertChunk(chunk);
  }
}
