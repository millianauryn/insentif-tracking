// Agregasi dokumen SPV: golongan + kriteria dijumlah dari dokumen sales Final
// milik anak sales di bawah SPV, untuk rentang periode tertentu.
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db, all, one } from './db.ts';
import { positionBranches, positions, userBranches, principals, brands } from './schema.ts';
import type { AuthUser } from './types.ts';

async function branchesOfPosition(positionId: unknown): Promise<number[]> {
  const id = Number(positionId);
  const ids = (await db.select({ branchId: positionBranches.branchId }).from(positionBranches).where(eq(positionBranches.positionId, id)))
    .map((r) => Number(r.branchId));
  const primary = await one<{ branch_id: number | null }>(sql`SELECT branch_id FROM positions WHERE id = ${id}`);
  if (primary?.branch_id && !ids.includes(Number(primary.branch_id))) ids.push(Number(primary.branch_id));
  return ids;
}

async function userBranchIds(userId: unknown): Promise<number[]> {
  if (!userId) return [];
  return (await db.select({ branchId: userBranches.branchId }).from(userBranches).where(eq(userBranches.userId, Number(userId))))
    .map((r) => Number(r.branchId));
}

// Cakupan: SPV harus ada, bertipe SPV, dan punya cabang yang sama dengan officer.
export async function spvScopeError(user: AuthUser | null, positionId: unknown): Promise<string | null> {
  const id = Number(positionId);
  if (!Number.isInteger(id)) return 'Pilih SPV terlebih dahulu.';
  const position = await one<{ id: number; position_type: string }>(sql`SELECT id, position_type FROM positions WHERE id = ${id}`);
  if (!position) return 'SPV tidak ditemukan.';
  if (position.position_type !== 'SPV') return 'Posisi yang dipilih bukan SPV.';
  if (user && user.role === 'superadmin') return null;
  const own = await userBranchIds(user && user.id);
  const scopes = await branchesOfPosition(id);
  if (!scopes.some((b) => own.includes(b))) return 'SPV di luar cabang yang di-assign ke akun Anda.';
  return null;
}

// Dokumen sales Final milik anak SPV dalam rentang periode.
async function sourceDocuments(positionId: unknown, periodStart: string, periodEnd: string): Promise<any[]> {
  const sales = await all<{ id: number; name: string }>(sql`SELECT id, name FROM positions WHERE parent_position_id = ${positionId} AND position_type = 'SALES'`);
  if (!sales.length) return [];
  const ids = sales.map((s) => s.id);
  const nameCounts: Record<string, number> = {};
  for (const s of sales) {
    const n = String(s.name).toLowerCase();
    nameCounts[n] = (nameCounts[n] || 0) + 1;
  }
  const ambiguousNames = new Set(Object.keys(nameCounts).filter((n) => nameCounts[n] > 1));
  const safeNames = sales.map((s) => String(s.name).toLowerCase()).filter((n) => !ambiguousNames.has(n));
  if (ambiguousNames.size > 0) {
    console.warn(`[SPV sourceDocuments] Ambiguous sales names excluded from name fallback: ${[...ambiguousNames].join(', ')}`);
  }
  const idList = sql.join(ids.map((id) => sql`${id}`), sql`, `);
  const nameFallback = safeNames.length
    ? sql`OR (salesman_position_id IS NULL AND lower(trim(salesman)) IN (${sql.join(safeNames.map((n) => sql`${n}`), sql`, `)}))`
    : sql``;
  return all(sql`
    SELECT * FROM incentive_documents
    WHERE doc_kind = 'sales' AND status = 'Final'
      AND period >= ${periodStart} AND period <= ${periodEnd}
      AND (salesman_position_id IN (${idList}) ${nameFallback})
  `);
}

export async function computeSpvRows(positionId: unknown, periodStart: string, periodEnd: string) {
  const documents = await sourceDocuments(positionId, periodStart, periodEnd);
  const ids = documents.map((d) => Number(d.id));
  const golonganRows: any[] = [];
  const criteriaRows: any[] = [];
  const criteriaAcc = new Map<number, { target_value: number; achievement_value: number }>();

  if (ids.length) {
    const idList = sql.join(ids.map((id) => sql`${id}`), sql`, `);
    const leaf = await all(sql`
      SELECT principal_id, brand_id, label, target, achievement FROM golongan_rows
      WHERE is_group = 0 AND document_id IN (${idList})
    `);
    const groups = new Map<string, any>();
    for (const row of leaf) {
      const key = `${row.principal_id ?? 0}|${row.brand_id ?? 0}|${String(row.label || '').trim().toLowerCase()}`;
      const acc = groups.get(key) || {
        principal_id: row.principal_id ?? null,
        brand_id: row.brand_id ?? null,
        label: row.label ?? null,
        target: 0,
        achievement: 0,
      };
      acc.target += Number(row.target) || 0;
      acc.achievement += Number(row.achievement) || 0;
      groups.set(key, acc);
    }
    const principalIds = [...new Set([...groups.values()].map((a) => a.principal_id).filter(Boolean).map(Number))];
    const brandIds = [...new Set([...groups.values()].map((a) => a.brand_id).filter(Boolean).map(Number))];
    const principalName = new Map<number, string>(principalIds.length
      ? (await db.select({ id: principals.id, name: principals.name }).from(principals).where(inArray(principals.id, principalIds))).map((p) => [Number(p.id), p.name])
      : []);
    const brandName = new Map<number, string>(brandIds.length
      ? (await db.select({ id: brands.id, name: brands.name }).from(brands).where(inArray(brands.id, brandIds))).map((b) => [Number(b.id), b.name])
      : []);
    for (const acc of groups.values()) {
      golonganRows.push({
        principal_id: acc.principal_id,
        principal_name: acc.principal_id ? (principalName.get(Number(acc.principal_id)) ?? null) : null,
        brand_id: acc.brand_id,
        brand_name: acc.brand_id ? (brandName.get(Number(acc.brand_id)) ?? null) : null,
        label: acc.label,
        target: acc.target,
        achievement: acc.achievement,
      });
    }
    golonganRows.sort((a, b) =>
      `${a.principal_name || ''}|${a.brand_name || a.label || ''}`.localeCompare(`${b.principal_name || ''}|${b.brand_name || b.label || ''}`),
    );

    const critRows = await all<{ criteria_id: number; target_value: number; achievement_value: number }>(sql`
      SELECT criteria_id, target_value, achievement_value FROM document_criteria_rows
      WHERE document_id IN (${idList})
    `);
    for (const row of critRows) {
      const id = Number(row.criteria_id);
      const cur = criteriaAcc.get(id) || { target_value: 0, achievement_value: 0 };
      cur.target_value += Number(row.target_value) || 0;
      cur.achievement_value += Number(row.achievement_value) || 0;
      criteriaAcc.set(id, cur);
    }
  }

  const definitions = await all<{ id: number; label: string; target_unit: string; formula: string; sort_order: number }>(sql`
    SELECT id, label, target_unit, formula, sort_order FROM criteria_definitions WHERE active = 1 ORDER BY sort_order, id
  `);
  for (const def of definitions) {
    const hit = criteriaAcc.get(Number(def.id));
    criteriaRows.push({
      criteria_id: def.id,
      label: def.label,
      target_unit: def.target_unit,
      formula: def.formula,
      target_value: hit ? hit.target_value : 0,
      achievement_value: hit ? hit.achievement_value : 0,
      incentive_amount: null,
      sort_order: def.sort_order,
    });
  }

  return { golongan_rows: golonganRows, criteria_rows: criteriaRows };
}

function mergeIncentives(rows: any[], clientRows: any[] | null, storedRows: any[] | null): any[] {
  const stored = new Map((storedRows || []).map((r) => [Number(r.criteria_id), r.incentive_amount]));
  const fromClient = new Map((clientRows || []).map((r) => [Number(r.criteria_id), r.incentive_amount]));
  return rows.map((row) => {
    const id = Number(row.criteria_id);
    const incentive = fromClient.has(id) ? fromClient.get(id) : (stored.has(id) ? stored.get(id) : null);
    return { ...row, incentive_amount: incentive === undefined ? null : incentive };
  });
}

// Baris kriteria SPV untuk satu dokumen: hitung ulang dari sales, insentif dari dokumen/payload.
export async function spvCriteriaRows(document: any, clientRows: any[] | null = null): Promise<any[]> {
  const computed = (await computeSpvRows(document.position_id, document.period, document.period_end || document.period)).criteria_rows;
  const stored = await all<{ criteria_id: number; incentive_amount: number }>(sql`
    SELECT criteria_id, incentive_amount FROM document_criteria_rows WHERE document_id = ${document.id}
  `);
  return mergeIncentives(computed, clientRows, stored);
}

export function parseMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Insentif hanya untuk kriteria tercapai; baris Penalti (GOL YG GUGUR) boleh
// negatif sebagai pengurang. Nilai lain di luar itu dipaksa 0.
export function safeIncentiveAmount(label: unknown, incentive: number | null, effectivePct: number): number | null {
  if (incentive === null) return null;
  if (String(label || '').trim().toUpperCase() === 'GOL YG GUGUR KURANG DARI 50%') return incentive;
  return incentive > 0 && effectivePct >= 100 ? incentive : 0;
}

// Simpan baris kriteria SPV (target/tercapai dari server, insentif dari officer).
type Executor = { execute: (query: SQL) => Promise<any> };

export async function storeSpvCriteriaRows(documentId: number | bigint, rows: any[], tx?: Executor): Promise<void> {
  const write = async (x: Executor) => {
    await x.execute(sql`DELETE FROM document_criteria_rows WHERE document_id = ${documentId}`);
    for (const row of rows) {
      const target = Number(row.target_value) || 0;
      const achievement = Number(row.achievement_value) || 0;
      const percentage = target > 0 ? (achievement / target) * 100 : 0;
      const effectivePct = String(row.label || '').trim().toUpperCase() === 'CALL COMPLIANCE'
        ? (parseMoney(row.percentage_value) ?? percentage)
        : percentage;
      const incentive = safeIncentiveAmount(row.label, parseMoney(row.incentive_amount), effectivePct);
      await x.execute(sql`
        INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, status, incentive_amount, sort_order)
        VALUES (${documentId}, ${row.criteria_id}, ${row.label}, ${row.target_unit}, ${row.formula}, ${target}, ${achievement}, ${percentage}, ${target > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur'}, ${incentive}, ${row.sort_order})
      `);
    }
  };
  if (tx) await write(tx);
  else await db.transaction(write);
}

export { mergeIncentives };
