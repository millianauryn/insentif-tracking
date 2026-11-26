const { resolveSalesmanPositionId } = require('../db.js');
const { spvScopeError, findDuplicateSpvDoc, findDuplicateDoc, insertGolonganRows, upsertCriteriaRows, writeAudit } = require('./documents.js');

/**
 * Validates period format YYYY-MM
 */
function isValidPeriod(period) {
  return /^\d{4}-\d{2}$/.test(period);
}

/**
 * Core document creation transaction.
 * Owners: duplicate detection, Golongan row insertion, criteria upsert, audit logging.
 * Route handlers become thin adapters: parse input → call model → return JSON.
 */
function createDocument(db, input, user) {
  const { format_id, doc_kind, position_id, golongan_rows, criteria_rows, ...rest } = input;

  if (!isValidPeriod(rest.period) || !Number.isInteger(Number(format_id))) {
    const err = new Error('Valid format_id and period required');
    err.status = 422;
    throw err;
  }

  const format = db.prepare('SELECT id FROM document_formats WHERE id = ? AND active = 1').get(format_id);
  if (!format) {
    const err = new Error('Invalid document format');
    err.status = 422;
    throw err;
  }

  const isSpv = doc_kind === 'spv';
  let spvPeriodEnd = null;

  if (isSpv) {
    const scopeMsg = spvScopeError(db, user, position_id);
    if (scopeMsg) {
      const err = new Error(scopeMsg);
      err.status = 403;
      throw err;
    }
    spvPeriodEnd = rest.period_end || rest.period;
    if (!isValidPeriod(spvPeriodEnd)) {
      const err = new Error('period_end harus valid (YYYY-MM)');
      err.status = 422;
      throw err;
    }
    if (spvPeriodEnd < rest.period) {
      const err = new Error('Bulan akhir tidak boleh sebelum bulan mulai');
      err.status = 422;
      throw err;
    }
    if (findDuplicateSpvDoc(db, position_id, rest.period, spvPeriodEnd)) {
      const err = new Error('SPV ini sudah punya dokumen untuk rentang tersebut');
      err.status = 409;
      throw err;
    }
  }

  if (!golongan_rows || !Array.isArray(golongan_rows)) {
    const err = new Error('Invalid Golongan rows');
    err.status = 422;
    throw err;
  }

  if (!isSpv) {
    const salesman = rest.salesman || '';
    const dup = findDuplicateDoc(db, salesman, rest.period, null, resolveSalesmanPositionId(db, salesman));
    if (dup) {
      const err = new Error(`Sales ${dup.salesman} sudah menerima insentif pada periode ${dup.period}`);
      err.status = 409;
      throw err;
    }
  }

  return db.transaction(() => {
    const ownerId = user.id;
    const spvRow = isSpv ? db.prepare('SELECT name FROM positions WHERE id = ?').get(Number(position_id)) : null;

    const result = db.prepare(`
      INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ownerId, format_id, rest.division_id || null,
      isSpv ? (spvRow?.name ?? null) : (rest.salesman || null),
      isSpv ? null : resolveSalesmanPositionId(db, rest.salesman),
      rest.product || null, rest.period, spvPeriodEnd,
      isSpv ? 'spv' : 'sales',
      isSpv ? Number(position_id) : null,
      isSpv ? 'Draft' : 'Final',
      rest.wilayah || null, rest.insentif_total || null, rest.kwitansi || null, rest.divisi || null);

    const documentId = result.lastInsertRowid;

    if (!isSpv) {
      const criteria = db.prepare(`
        SELECT id, label, target_unit, formula, sort_order
        FROM criteria_definitions WHERE active = 1 ORDER BY sort_order, id
      `).all();
      const insertCriteria = db.prepare(`
        INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      criteria.forEach(row => insertCriteria.run(documentId, row.id, row.label, row.target_unit, row.formula, row.sort_order));
      insertGolonganRows(db, documentId, golongan_rows);
      upsertCriteriaRows(db, documentId, criteria_rows || []);
    } else {
      const rows = spvCriteriaRows(
        db,
        { id: documentId, position_id: Number(position_id), period: rest.period, period_end: spvPeriodEnd },
        Array.isArray(criteria_rows) ? criteria_rows : null
      );
      storeSpvCriteriaRows(db, documentId, rows);
    }

    return db.prepare('SELECT * FROM incentive_documents WHERE id = ?').get(documentId);
  });
}

/**
 * Core document update transaction.
 */
function updateDocument(db, input, user, documentId) {
  const { format_id, doc_kind, position_id, golongan_rows, criteria_rows, ...rest } = input;

  if (!isValidPeriod(rest.period) || !Number.isInteger(Number(format_id))) {
    const err = new Error('Valid format_id and period required');
    err.status = 422;
    throw err;
  }

  const format = db.prepare('SELECT id FROM document_formats WHERE id = ? AND active = 1').get(format_id);
  if (!format) {
    const err = new Error('Invalid document format');
    err.status = 422;
    throw err;
  }

  const isSpv = doc_kind === 'spv';
  let spvPeriodEnd = null;

  if (isSpv) {
    const scopeMsg = spvScopeError(db, user, position_id);
    if (scopeMsg) {
      const err = new Error(scopeMsg);
      err.status = 403;
      throw err;
    }
    spvPeriodEnd = rest.period_end || rest.period;
    if (!isValidPeriod(spvPeriodEnd)) {
      const err = new Error('period_end harus valid (YYYY-MM)');
      err.status = 422;
      throw err;
    }
    if (spvPeriodEnd < rest.period) {
      const err = new Error('Bulan akhir tidak boleh sebelum bulan mulai');
      err.status = 422;
      throw err;
    }
    if (findDuplicateSpvDoc(db, position_id, rest.period, spvPeriodEnd)) {
      const err = new Error('SPV ini sudah punya dokumen untuk rentang tersebut');
      err.status = 409;
      throw err;
    }
  }

  if (!golongan_rows || !Array.isArray(golongan_rows)) {
    const err = new Error('Invalid Golongan rows');
    err.status = 422;
    throw err;
  }

  return db.transaction(() => {
    const spvRow = isSpv ? db.prepare('SELECT name FROM positions WHERE id = ?').get(Number(position_id)) : null;

    const result = db.prepare(`
      UPDATE incentive_documents 
      SET format_id = ?, division_id = ?, salesman = ?, salesman_position_id = ?, product = ?, period = ?, period_end = ?, doc_kind = ?, position_id = ?, status = ?, wilayah = ?, insentif_total = encode(?, 'hex'), kwitansi = ?, divisi = ?
      WHERE id = ?
    `).run(format_id, rest.division_id || null,
      isSpv ? (spvRow?.name ?? null) : (rest.salesman || null),
      isSpv ? null : resolveSalesmanPositionId(db, rest.salesman),
      rest.product || null, rest.period, spvPeriodEnd,
      isSpv ? 'spv' : 'sales', isSpv ? Number(position_id) : null,
      isSpv ? 'Draft' : 'Final', rest.wilayah || null,
      rest.insentif_total || null, rest.kwitansi || null, rest.divisi || null, documentId);

    if (!isSpv) {
      const criteria = db.prepare(`
        SELECT id, label, target_unit, formula, sort_order
        FROM criteria_definitions WHERE active = 1 ORDER BY sort_order, id
      `).all();
      const insertCriteria = db.prepare(`
        INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      // Delete existing criteria rows then re-insert
      db.prepare('DELETE FROM document_criteria_rows WHERE document_id = ?').run(documentId);
      criteria.forEach(row => insertCriteria.run(documentId, row.id, row.label, row.target_unit, row.formula, row.sort_order));
      insertGolonganRows(db, documentId, golongan_rows);
      upsertCriteriaRows(db, documentId, criteria_rows || []);
    } else {
      const rows = spvCriteriaRows(
        db,
        { id: documentId, position_id: Number(position_id), period: rest.period, period_end: spvPeriodEnd },
        Array.isArray(criteria_rows) ? criteria_rows : null
      );
      storeSpvCriteriaRows(db, documentId, rows);
    }

    return { documentId, wasUpdated: true };
  });
}

/**
 * Duplicate detection helpers (shared between create and update).
 */
function findDuplicateSalesman(db, salesman, period) {
  return findDuplicateDoc(db, salesman, period, null, resolveSalesmanPositionId(db, salesman));
}

function findDuplicateSpv(db, positionId, period, periodEnd) {
  return findDuplicateSpvDoc(db, positionId, period, periodEnd);
}

module.exports = {
  createDocument,
  updateDocument,
  findDuplicateSalesman,
  findDuplicateSpv,
  isValidPeriod,
};