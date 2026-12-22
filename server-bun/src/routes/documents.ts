import { Elysia } from 'elysia';
import { sql, type SQL } from 'drizzle-orm';
import { authDerive, requirePage, requireUser } from '../middleware.ts';
import { forbidden, notFound, conflict, unprocessable, badRequest, ApiError } from '../http.ts';
import { db, resolveSalesmanPositionId } from '../db.ts';
import { parseIncentiveWorkbook } from '../excel-import.ts';
import ExcelJS from 'exceljs';
import { spvScopeError, computeSpvRows, spvCriteriaRows, storeSpvCriteriaRows, parseMoney, safeIncentiveAmount } from '../spv.ts';
import { docKindPage } from '../pageAccess.ts';
import type { AuthUser } from '../types.ts';

type Executor = { execute: (query: SQL) => Promise<any> };

async function rowsX(x: Executor, chunk: SQL): Promise<any[]> {
  return (await x.execute(chunk))[0] as any[];
}
async function rowX(x: Executor, chunk: SQL): Promise<any | null> {
  return (await rowsX(x, chunk))[0] ?? null;
}
async function execX(x: Executor, chunk: SQL): Promise<any> {
  return (await x.execute(chunk))[0];
}
const rows = (chunk: SQL) => rowsX(db, chunk);
const row = (chunk: SQL) => rowX(db, chunk);
const exec = (chunk: SQL) => execX(db, chunk);

export function documentsRoutes() {
  return new Elysia({ prefix: '/api/documents' })
    .derive(authDerive())
    .get('/', async ({ authUser, query }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const wide = ['superadmin', 'observer'].includes(user.role);
      const limitParam = query.limit === undefined ? null : Number(query.limit);
      const limit = limitParam === null ? null : Math.min(Math.max(Math.trunc(limitParam) || 1, 1), 500);
      const offset = Math.max(Math.trunc(Number(query.offset)) || 0, 0);
      const where = wide ? sql`` : sql`WHERE d.owner_id = ${user.id}`;
      const total = (await row(sql`SELECT COUNT(*) c FROM incentive_documents d ${where}`))?.c;
      const limitSql = limit === null ? sql`` : sql`LIMIT ${limit} OFFSET ${offset}`;
      // insentif_total NULL berarti gunakan auto-sum dari document_criteria_rows
      const documents = await rows(sql`
        SELECT d.*, COALESCE(d.insentif_total, COALESCE((SELECT SUM(c.incentive_amount) FROM document_criteria_rows c WHERE c.document_id = d.id), 0)) AS insentif_total,
          (SELECT GROUP_CONCAT(DISTINCT p.name ORDER BY p.name SEPARATOR ',') FROM golongan_rows g JOIN principals p ON p.id = g.principal_id WHERE g.document_id = d.id) AS principal_names
        FROM incentive_documents d ${where}
        ORDER BY d.updated_at DESC ${limitSql}
      `);
      return { documents, total };
    })
    .post('/', async ({ authUser, body, set }) => {
      const user = requireUser(authUser);
      if (!['officer', 'superadmin'].includes(user.role)) {
        throw forbidden('AUTH_FORBIDDEN', 'Read-only role cannot create documents');
      }
      const input = (body || {}) as any;
      // Guard memakai jenis yang benar-benar disimpan (sales/spv), bukan body:
      // doc_kind lain tetap tersimpan sebagai sales.
      await requirePage(user, docKindPage(input.doc_kind === 'spv' ? 'spv' : 'sales'));
      if (!isValidPeriod(input.period) || !Number.isInteger(Number(input.format_id))) {
        throw unprocessable('Valid format_id and period required');
      }
      const format = await row(sql`SELECT id FROM document_formats WHERE id = ${Number(input.format_id)} AND active = 1`);
      if (!format) throw unprocessable('Invalid document format');

      const isSpv = input.doc_kind === 'spv';
      let spvPeriodEnd: string | null = null;
      if (isSpv) {
        const scopeMsg = await spvScopeError(user, input.position_id);
        if (scopeMsg) throw forbidden('AUTH_FORBIDDEN', scopeMsg);
        spvPeriodEnd = input.period_end || input.period;
        if (!isValidPeriod(spvPeriodEnd)) throw unprocessable('period_end harus valid (YYYY-MM)');
        if (spvPeriodEnd! < input.period) throw unprocessable('Bulan akhir tidak boleh sebelum bulan mulai');
        if (await findDuplicateSpvDoc(input.position_id, input.period, spvPeriodEnd)) {
          throw conflict('DUPLICATE_SPV_PERIOD', 'SPV ini sudah punya dokumen untuk rentang tersebut');
        }
      }
      if (!validateGolonganRows(input.golongan_rows || [])) throw unprocessable('Invalid Golongan rows');
      if (!isSpv) {
        const dup = await findDuplicateDoc(input.salesman, input.period, null, await resolveSalesmanPositionId(input.salesman));
        if (dup) throw conflict('DUPLICATE_SALES_PERIOD', `Sales ${dup.salesman} sudah menerima insentif pada periode ${dup.period}`);
      }

      let created: any;
      try {
        created = await db.transaction(async (tx) => {
        const spvRow = isSpv ? await rowX(tx, sql`SELECT name FROM positions WHERE id = ${Number(input.position_id)}`) : null;
        const info = await execX(tx, sql`
          INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
          VALUES (${user.id}, ${input.format_id}, ${input.division_id || null}, ${isSpv ? (spvRow?.name ?? null) : (input.salesman || null)}, ${isSpv ? null : await resolveSalesmanPositionId(input.salesman)}, ${input.product || null}, ${input.period}, ${spvPeriodEnd}, ${isSpv ? 'spv' : 'sales'}, ${isSpv ? Number(input.position_id) : null}, ${isSpv ? 'Draft' : 'Final'}, ${input.wilayah || null}, ${encodeNumber(input.insentif_total)}, ${encodeKwitansi(input.kwitansi)}, ${input.divisi || null})
        `);
        const documentId = Number(info.insertId);
        if (!isSpv) {
          const criteria = await rowsX(tx, sql`
            SELECT id, label, target_unit, formula, sort_order
            FROM criteria_definitions WHERE active = 1 ORDER BY sort_order, id
          `);
          for (const c of criteria) {
            await execX(tx, sql`
              INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, sort_order)
              VALUES (${documentId}, ${c.id}, ${c.label}, ${c.target_unit}, ${c.formula}, ${c.sort_order})
            `);
          }
          await insertGolonganRows(tx, documentId, input.golongan_rows || []);
          await upsertCriteriaRows(tx, documentId, input.criteria_rows || []);
        } else {
          const spvRows = await spvCriteriaRows(
            { id: documentId, position_id: Number(input.position_id), period: input.period, period_end: spvPeriodEnd },
            Array.isArray(input.criteria_rows) ? input.criteria_rows : null,
          );
          await storeSpvCriteriaRows(documentId, spvRows, tx);
        }
          const createdRow = await rowX(tx, sql`SELECT * FROM incentive_documents WHERE id = ${documentId}`);
          await writeAudit(user.id, 'CREATE', 'incentive_document', documentId, null, documentScalars(createdRow), tx);
          return createdRow;
        });
      } catch (error: any) {
        if (isDupEntry(error)) throw conflict(isSpv ? 'DUPLICATE_SPV_PERIOD' : 'DUPLICATE_SALES_PERIOD', 'Dokumen untuk periode ini sudah ada.');
        throw error;
      }

      set.status = 201;
      return { document: created };
    })
    .get('/spv/preview', async ({ authUser, query }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'documents_spv');
      const scopeMsg = await spvScopeError(user, query.position_id);
      if (scopeMsg) throw forbidden('AUTH_FORBIDDEN', scopeMsg);
      const start = String(query.period || '');
      const end = String(query.period_end || start);
      if (!isValidPeriod(start) || !isValidPeriod(end)) throw unprocessable('Periode harus valid (YYYY-MM)');
      const positionId = Number(query.position_id);
      const computed = await computeSpvRows(positionId, start, end);
      const existing = await row(sql`
        SELECT id FROM incentive_documents
        WHERE doc_kind = 'spv' AND status = 'Draft' AND position_id = ${positionId} AND period = ${start} AND ifnull(period_end, period) = ${end}
        LIMIT 1
      `);
      const criteria = existing
        ? await spvCriteriaRows(await getDocument(existing.id))
        : computed.criteria_rows;
      return { ...computed, criteria_rows: criteria };
    })
    // Baca file laporan insentif Excel dan kembalikan nilai siap isi form.
    .post('/parse-excel', async ({ authUser, body }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'documents_sales', 'documents_spv', 'documents_bm');
      const file = (body as any)?.file as File | undefined;
      if (!file || typeof (file as any).arrayBuffer !== 'function') {
        throw badRequest('File Excel wajib diunggah (field: file).');
      }
      const buffer = await file.arrayBuffer();
      if (!buffer.byteLength) throw badRequest('File Excel kosong.');
      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.load(Buffer.from(buffer) as any);
      } catch {
        throw new ApiError(400, 'IMPORT_INVALID_FILE', 'File tidak valid atau bukan .xlsx yang benar.');
      }
      return parseIncentiveWorkbook(workbook);
    })
    .get('/:id/history', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const document = await getReadableDocument(user, params.id);
      if (!document) throw notFound('Document not found');
      const history = await rows(sql`
        SELECT a.id, a.action, a.created_at,
               COALESCE(p.name, u.username) AS actor_name, u.role AS actor_role
        FROM audit_logs a
        JOIN users u ON u.id = a.actor_id
        LEFT JOIN positions p ON p.id = u.position_id
        WHERE a.entity_type = 'incentive_document' AND a.entity_id = ${document.id}
        ORDER BY a.created_at DESC, a.id DESC
      `);
      if (history.length) return { history };

      const owner = await row(sql`
        SELECT COALESCE(p.name, u.username) AS actor_name
        FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ${document.owner_id}
      `);
      const fallback: any[] = [{ id: document.id, action: 'SUBMIT', created_at: document.created_at, actor_name: owner?.actor_name || 'Officer', actor_role: 'officer' }];
      if (document.updated_at && document.updated_at !== document.created_at) {
        fallback.unshift({ id: document.id, action: 'UPDATE', created_at: document.updated_at, actor_name: owner?.actor_name || 'Officer', actor_role: 'officer' });
      }
      return { history: fallback };
    })
    .get('/:id', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const document = await getReadableDocument(user, params.id);
      if (!document) throw notFound('Document not found');
      return { document: await withLiveRows(document) };
    })
    .patch('/:id', async ({ authUser, params, body }) => {
      const user = requireUser(authUser);
      const document = await getReadableDocument(user, params.id);
      if (!document) throw notFound('Document not found');
      await requirePage(user, docKindPage(document.doc_kind));
      const ownerCanEdit = Number(document.owner_id) === Number(user.id) && (document.doc_kind !== 'spv' || document.status === 'Draft');
      if (user.role !== 'superadmin' && !ownerCanEdit) {
        throw conflict('DOCUMENT_LOCKED', 'Only owner can edit this document');
      }
      const input = (body || {}) as any;
      if (document.doc_kind === 'spv') {
        if (Array.isArray(input.golongan_rows)) {
          throw unprocessable('Baris SPV dihitung dari dokumen sales, tidak bisa diisi manual');
        }
        input.salesman = document.salesman;
        if (document.status === 'Final') {
          const locked = ['period', 'period_end', 'position_id'].filter((field) => input[field] !== undefined);
          if (locked.length) throw conflict('DOCUMENT_LOCKED', `Rentang periode dan SPV terkunci pada dokumen Final (${locked.join(', ')})`);
          if (input.criteria_rows !== undefined) throw conflict('DOCUMENT_LOCKED', 'Baris kriteria SPV terkunci pada dokumen Final');
        } else {
          const nextPosition = input.position_id !== undefined ? Number(input.position_id) : document.position_id;
          const scopeMsg = await spvScopeError(user, nextPosition);
          if (scopeMsg) throw forbidden('AUTH_FORBIDDEN', scopeMsg);
          const nextPeriod = input.period !== undefined ? input.period : document.period;
          const nextEnd = input.period_end !== undefined ? input.period_end : (document.period_end || document.period);
          if (!isValidPeriod(nextPeriod) || !isValidPeriod(nextEnd)) throw unprocessable('Periode harus valid (YYYY-MM)');
          if (nextEnd < nextPeriod) throw unprocessable('Bulan akhir tidak boleh sebelum bulan mulai');
          if (await findDuplicateSpvDoc(nextPosition, nextPeriod, nextEnd, document.id)) {
            throw conflict('DUPLICATE_SPV_PERIOD', 'SPV ini sudah punya dokumen untuk rentang tersebut');
          }
          if (input.position_id !== undefined && Number(input.position_id) !== Number(document.position_id)) {
            const spvRow = await row(sql`SELECT name FROM positions WHERE id = ${Number(input.position_id)}`);
            if (spvRow) input.salesman = spvRow.name;
          }
        }
      }
      try {
        const nextSalesman = input.salesman !== undefined ? input.salesman : document.salesman;
        const nextPeriod = input.period !== undefined ? input.period : document.period;
        if (document.doc_kind !== 'spv') {
          const dup = await findDuplicateDoc(nextSalesman, nextPeriod, document.id, await resolveSalesmanPositionId(nextSalesman));
          if (dup) throw conflict('DUPLICATE_SALES_PERIOD', `Sales ${dup.salesman} sudah menerima insentif pada periode ${dup.period}`);
        }
        await updateDocument(document, input, user.id);
        if (document.doc_kind === 'spv' && document.status !== 'Final') {
          const refreshed = await getDocument(document.id);
          const spvRows = await spvCriteriaRows(refreshed, Array.isArray(input.criteria_rows) ? input.criteria_rows : null);
          await storeSpvCriteriaRows(document.id, spvRows);
        }
      } catch (error: any) {
        if (error instanceof ApiError) throw error;
        if (isDupEntry(error)) throw conflict('DUPLICATE_SALES_PERIOD', 'Dokumen untuk periode ini sudah ada.');
        if (error.message === 'Invalid period' || error.message === 'Invalid Golongan rows') throw unprocessable(error.message);
        throw error;
      }
      return { document: await withLiveRows(await getDocument(document.id)) };
    })
    .delete('/:id', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      const document = await getReadableDocument(user, params.id);
      if (!document) throw notFound('Document not found');
      await requirePage(user, docKindPage(document.doc_kind));
      if (user.role !== 'superadmin' && Number(document.owner_id) !== Number(user.id)) {
        throw forbidden('AUTH_FORBIDDEN', 'Cannot delete this document');
      }
      // anak (golongan/criteria) ikut terhapus via ON DELETE CASCADE
      await exec(sql`DELETE FROM incentive_documents WHERE id = ${document.id}`);
      return { success: true };
    })
    .post('/:id/finalize', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      const document = await getReadableDocument(user, params.id);
      if (!document) throw notFound('Document not found');
      await requirePage(user, docKindPage(document.doc_kind));
      if (!['observer', 'superadmin'].includes(user.role)) throw forbidden('AUTH_FORBIDDEN', 'Cannot finalize this document');
      if (document.status !== 'Draft') throw conflict('DOCUMENT_LOCKED', 'Document is already Final');
      if (document.doc_kind === 'spv') await snapshotSpvRows(document);
      await db.transaction(async (tx) => {
        await execX(tx, sql`UPDATE incentive_documents SET status = 'Final', updated_at = NOW() WHERE id = ${document.id}`);
        await writeAudit(user.id, 'FINALIZE', 'incentive_document', document.id, documentScalars(document), documentScalars({ ...document, status: 'Final' }), tx);
      });
      return { document: await getDocument(document.id) };
    });
}

async function getReadableDocument(user: AuthUser, id: unknown): Promise<any> {
  const document = await getDocument(id);
  if (!document || (user.role === 'officer' && Number(document.owner_id) !== Number(user.id))) return null;
  return document;
}

export async function getDocument(id: unknown): Promise<any> {
  const document = await row(sql`SELECT * FROM incentive_documents WHERE id = ${Number(id)}`);
  if (!document) return null;
  const golonganRows = await rows(sql`SELECT * FROM golongan_rows WHERE document_id = ${Number(id)} ORDER BY sort_order, id`);
  const principalIds = [...new Set(golonganRows.map((r: any) => r.principal_id).filter(Boolean).map(Number))];
  const principalNames = principalIds.length
    ? (await rows(sql`SELECT name FROM principals WHERE id IN (${sql.join(principalIds.map((pid) => sql`${pid}`), sql`, `)}) ORDER BY name`)).map((r: any) => r.name)
    : [];
  return {
    ...document,
    kwitansi: decodeKwitansi(document.kwitansi),
    golongan_rows: golonganRows,
    criteria_rows: await rows(sql`SELECT * FROM document_criteria_rows WHERE document_id = ${Number(id)} ORDER BY sort_order, id`),
    principal_names: principalNames.join(',') || null,
  };
}

// Dokumen SPV Draft: baris dihitung ulang dari dokumen sales Final terbaru.
async function withLiveRows(document: any): Promise<any> {
  if (document.doc_kind !== 'spv' || document.status !== 'Draft') return document;
  const computed = await computeSpvRows(document.position_id, document.period, document.period_end || document.period);
  return { ...document, golongan_rows: computed.golongan_rows, criteria_rows: await spvCriteriaRows(document) };
}

// Finalisasi SPV: beku angka saat ini sebagai snapshot baris dokumen.
async function snapshotSpvRows(document: any): Promise<void> {
  const computed = await computeSpvRows(document.position_id, document.period, document.period_end || document.period);
  const criteria = await spvCriteriaRows(document);
  await db.transaction(async (tx) => {
    await execX(tx, sql`DELETE FROM golongan_rows WHERE document_id = ${document.id}`);
    await execX(tx, sql`DELETE FROM document_criteria_rows WHERE document_id = ${document.id}`);
    let index = 0;
    for (const r of computed.golongan_rows as any[]) {
      await execX(tx, sql`
        INSERT INTO golongan_rows (document_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
        VALUES (${document.id}, ${r.label ?? r.brand_name ?? null}, ${r.principal_id}, ${r.brand_id}, ${r.target}, ${r.achievement}, ${index++}, 0)
      `);
    }
    for (const c of criteria) {
      const target = Number(c.target_value) || 0;
      const achievement = Number(c.achievement_value) || 0;
      const percentage = target > 0 ? (achievement / target) * 100 : 0;
      await execX(tx, sql`
        INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, status, incentive_amount, sort_order)
        VALUES (${document.id}, ${c.criteria_id}, ${c.label}, ${c.target_unit}, ${c.formula}, ${target}, ${achievement}, ${percentage}, ${target > 0 && percentage >= 100 ? 'Tercapai' : 'Gugur'}, ${c.incentive_amount}, ${c.sort_order})
      `);
    }
  });
}

async function updateDocument(document: any, input: any, actorId?: unknown): Promise<void> {
  const fields: SQL[] = [];
  const col = (name: string, value: unknown) => {
    fields.push(sql`${sql.raw(name)} = ${value}`);
  };
  for (const field of ['division_id', 'salesman', 'product', 'period', 'period_end', 'position_id', 'format_id', 'wilayah', 'divisi']) {
    if (input[field] !== undefined) {
      if ((field === 'period' || field === 'period_end') && !isValidPeriod(input[field])) throw new Error('Invalid period');
      col(field, input[field]);
    }
  }
  if (input.insentif_total !== undefined) col('insentif_total', encodeNumber(input.insentif_total));
  if (input.salesman !== undefined && document.doc_kind !== 'spv') {
    col('salesman_position_id', await resolveSalesmanPositionId(input.salesman));
  }
  if (input.kwitansi !== undefined) col('kwitansi', encodeKwitansi(input.kwitansi));
  if (document.doc_kind !== 'spv') col('status', 'Final');

  await db.transaction(async (tx) => {
    if (fields.length) {
      await execX(tx, sql`UPDATE incentive_documents SET ${sql.join(fields, sql`, `)}, updated_at = NOW() WHERE id = ${document.id}`);
    }
    if (Array.isArray(input.golongan_rows)) {
      if (!validateGolonganRows(input.golongan_rows)) throw new Error('Invalid Golongan rows');
      await execX(tx, sql`DELETE FROM golongan_rows WHERE document_id = ${document.id}`);
      await insertGolonganRows(tx, document.id, input.golongan_rows);
    }
    if (Array.isArray(input.criteria_rows)) {
      await upsertCriteriaRows(tx, document.id, input.criteria_rows);
    }
    if (actorId !== undefined) {
      const fresh = await rowX(tx, sql`SELECT * FROM incentive_documents WHERE id = ${document.id}`);
      await writeAudit(actorId, 'UPDATE', 'incentive_document', document.id, documentScalars(document), documentScalars(fresh), tx);
    }
  });
}

function validateGolonganRows(rows: unknown): rows is any[] {
  if (!Array.isArray(rows) || rows.length > 50) return false;
  return rows.every((row, index) => {
    if (!row) return false;
    if (row.parent_index !== undefined && !(Number.isInteger(row.parent_index) && row.parent_index >= 0 && row.parent_index < index)) return false;
    if (row.label != null && String(row.label).length > 80) return false;
    if (row.target != null && !(Number.isFinite(Number(row.target)) && Number(row.target) >= 0)) return false;
    if (row.achievement != null && !(Number.isFinite(Number(row.achievement)) && Number(row.achievement) >= 0)) return false;
    return true;
  });
}

async function insertGolonganRows(tx: Executor, documentId: number, golongan: any[]): Promise<void> {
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

async function upsertCriteriaRows(tx: Executor, documentId: number, criteria: any[]): Promise<void> {
  if (!Array.isArray(criteria)) return;
  const existing = await rowsX(tx, sql`SELECT criteria_id, label FROM document_criteria_rows WHERE document_id = ${documentId}`);
  const existingIds = new Set(existing.map((r) => Number(r.criteria_id)));
  const omzetIds = new Set(existing.filter((r) => r.label === 'TOTAL OMZET').map((r) => Number(r.criteria_id)));
  for (const r of criteria) {
    if (!existingIds.has(Number(r.criteria_id))) continue;
    // Call compliance tidak punya target/tercapai, hanya persen.
    const isCall = String(r.label || '').trim().toUpperCase() === 'CALL COMPLIANCE';
    const target = isCall ? null : omzetIds.has(Number(r.criteria_id)) ? 100 : parseMoney(r.target_value);
    const achievement = isCall ? null : parseMoney(r.achievement_value);
    const pctTarget = target ?? 0;
    const pctAchievement = achievement ?? 0;
    const percentage = pctTarget > 0 ? (pctAchievement / pctTarget) * 100 : 0;
    const effectivePct = isCall ? (parseMoney(r.percentage_value) ?? 0) : percentage;
    const incentive = safeIncentiveAmount(r.label, parseMoney(r.incentive_amount), effectivePct);
    const status = pctTarget > 0 && effectivePct >= 100 ? 'Tercapai' : 'Gugur';
    await execX(tx, sql`
      UPDATE document_criteria_rows SET target_value = ${target}, achievement_value = ${achievement}, percentage = ${percentage}, percentage_value = ${parseMoney(r.percentage_value)}, status = ${status}, incentive_amount = ${incentive}
      WHERE document_id = ${documentId} AND criteria_id = ${Number(r.criteria_id)}
    `);
  }
}

function isValidPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

// Batasan: satu sales = satu insentif per periode. Cek dua lapis: id posisi lalu nama.
async function findDuplicateDoc(salesman: unknown, period: unknown, excludeId: unknown = null, positionId: number | null = null): Promise<any> {
  const name = String(salesman || '').trim().toLowerCase();
  if (!name || !period) return null;
  const exclude = excludeId === null || excludeId === undefined ? sql`` : sql`AND id != ${Number(excludeId)}`;
  if (Number.isInteger(Number(positionId)) && Number(positionId) > 0) {
    const byId = await row(sql`
      SELECT id, salesman, period FROM incentive_documents
      WHERE doc_kind = 'sales' AND salesman_position_id = ${Number(positionId)} AND period = ${period} ${exclude}
      LIMIT 1
    `);
    if (byId) return byId;
  }
  return await row(sql`
    SELECT id, salesman, period FROM incentive_documents
    WHERE doc_kind = 'sales' AND lower(trim(salesman)) = ${name} AND period = ${period} ${exclude}
    LIMIT 1
  `);
}

// Batasan: satu SPV satu dokumen untuk satu rentang periode.
async function findDuplicateSpvDoc(positionId: unknown, period: unknown, periodEnd: unknown, excludeId: unknown = null): Promise<any> {
  const id = Number(positionId);
  if (!Number.isInteger(id) || !period) return null;
  const exclude = excludeId === null || excludeId === undefined ? sql`` : sql`AND id != ${Number(excludeId)}`;
  return await row(sql`
    SELECT id FROM incentive_documents
    WHERE doc_kind = 'spv' AND position_id = ${id} AND period = ${period} AND ifnull(period_end, period) = ${periodEnd} ${exclude}
    LIMIT 1
  `);
}

// Insentif total stored as REAL; null/invalid → NULL (null = use auto-sum on the client)
function encodeNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function encodeKwitansi(k: any): string | null {
  if (!k || typeof k !== 'object') return null;
  const clean = {
    penerima: typeof k.penerima === 'string' ? k.penerima : '',
    jumlahUang: typeof k.jumlahUang === 'string' ? k.jumlahUang : '',
    keterangan: typeof k.keterangan === 'string' ? k.keterangan : '',
    terbilang: typeof k.terbilang === 'string' ? k.terbilang : '',
    nominal: typeof k.nominal === 'string' ? k.nominal : '',
  };
  return JSON.stringify(clean);
}

function decodeKwitansi(value: unknown): any {
  if (!value) return null;
  try { return JSON.parse(String(value)); } catch { return null; }
}

async function writeAudit(actorId: unknown, action: string, entityType: string, entityId: unknown, oldValue: unknown, newValue: unknown, executor?: Executor): Promise<void> {
  await execX(executor ?? db, sql`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
    VALUES (${Number(actorId)}, ${action}, ${entityType}, ${Number(entityId)}, ${JSON.stringify(oldValue)}, ${JSON.stringify(newValue)})
  `);
}

function isDupEntry(error: any): boolean {
  return error?.errno === 1062 || String(error?.code || '').includes('ER_DUP_ENTRY') || /duplicate entry/i.test(String(error?.sqlMessage || error?.message || ''));
}

function documentScalars(d: any) {
  return {
    id: d.id, salesman: d.salesman, product: d.product, period: d.period,
    status: d.status, wilayah: d.wilayah, divisi: d.divisi ?? null,
    insentif_total: d.insentif_total, kwitansi: d.kwitansi ?? null,
  };
}
