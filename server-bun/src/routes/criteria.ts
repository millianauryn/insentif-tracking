import { Elysia } from 'elysia';
import { eq } from 'drizzle-orm';
import { authDerive, requireRole, requireUser } from '../middleware.ts';
import { conflict, notFound, unprocessable } from '../http.ts';
import { db } from '../db.ts';
import { criteriaDefinitions, documentFormats } from '../schema.ts';
import { writeAudit } from '../audit.ts';

// Label khusus yang dipakai klien untuk input minus/percent — jangan diubah/diduplikasi.
const RESERVED_LABELS = new Set(['GOL YG GUGUR KURANG DARI 50%', 'CALL COMPLIANCE']);

function isValidText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

export function criteriaRoutes() {
  return new Elysia()
    .derive(authDerive())
    .get('/api/document-formats', async ({ authUser }) => {
      requireUser(authUser);
      const formats = await db.select({
        id: documentFormats.id, name: documentFormats.name, version: documentFormats.version, active: documentFormats.active,
      }).from(documentFormats).where(eq(documentFormats.active, 1));
      formats.sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.version || '').localeCompare(String(b.version || '')));
      return { formats };
    })
    .get('/api/criteria-definitions', async ({ authUser, query }) => {
      requireUser(authUser);
      // ?trash=1 → kriteria yang dihapus (active=0), dipakai tab Kriteria Dokumen.
      const criteria = await db.select().from(criteriaDefinitions)
        .where(eq(criteriaDefinitions.active, query?.trash === '1' ? 0 : 1))
        .orderBy(criteriaDefinitions.sortOrder, criteriaDefinitions.id);
      return { criteria };
    })
    .post('/api/criteria-definitions', async ({ authUser, body, set }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      const { label, target_unit = null, formula = null, sort_order = 0 } = input;
      if (!isValidText(label, 120) || !Number.isInteger(sort_order) || sort_order < 0) {
        throw unprocessable('Invalid criteria data');
      }
      if (RESERVED_LABELS.has(String(label).trim())) {
        throw conflict('RESERVED_LABEL', 'Label ini dipakai khusus input insentif, tidak bisa dibuat ulang');
      }
      const info = await db.insert(criteriaDefinitions).values({
        label: label.trim(), targetUnit: target_unit, formula, sortOrder: sort_order,
      });
      const criteria = await db.select().from(criteriaDefinitions).where(eq(criteriaDefinitions.id, Number(info[0].insertId))).limit(1).then((r) => r[0]);
      await writeAudit(user.id, 'CREATE', 'criteria_definition', criteria.id, null, criteria);
      set.status = 201;
      return { criteria };
    })
    .patch('/api/criteria-definitions/:id', async ({ authUser, body, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const current = await db.select().from(criteriaDefinitions).where(eq(criteriaDefinitions.id, id)).limit(1).then((r) => r[0]);
      if (!current) throw notFound('Criteria not found');
      const input = (body || {}) as any;

      const next = {
        label: input.label === undefined ? current.label : input.label,
        target_unit: input.target_unit === undefined ? current.targetUnit : input.target_unit,
        formula: input.formula === undefined ? current.formula : input.formula,
        sort_order: input.sort_order === undefined ? current.sortOrder : input.sort_order,
        active: input.active === undefined ? current.active : (input.active ? 1 : 0),
      };
      if (!isValidText(next.label, 120) || !Number.isInteger(next.sort_order) || next.sort_order < 0) {
        throw unprocessable('Invalid criteria data');
      }
      const wasReserved = RESERVED_LABELS.has(String(current.label).trim());
      const willBeReserved = RESERVED_LABELS.has(String(next.label).trim());
      if ((wasReserved || willBeReserved) && String(current.label).trim() !== String(next.label).trim()) {
        throw conflict('RESERVED_LABEL', 'Label khusus input insentif tidak bisa diubah');
      }

      await db.update(criteriaDefinitions).set({
        label: next.label.trim(),
        targetUnit: next.target_unit,
        formula: next.formula,
        sortOrder: next.sort_order,
        active: next.active,
      }).where(eq(criteriaDefinitions.id, id));
      const criteria = await db.select().from(criteriaDefinitions).where(eq(criteriaDefinitions.id, id)).limit(1).then((r) => r[0]);
      await writeAudit(user.id, 'UPDATE', 'criteria_definition', id, current, criteria);
      return { criteria };
    })
    .delete('/api/criteria-definitions/:id', async ({ authUser, params, set }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const current = await db.select().from(criteriaDefinitions).where(eq(criteriaDefinitions.id, id)).limit(1).then((r) => r[0]);
      if (!current) throw notFound('Criteria not found');
      // Label khusus input minus/percent tidak boleh hilang: kalau dihapus, klien
      // tidak bisa membuatnya ulang (POST juga menolak label reservasi).
      if (RESERVED_LABELS.has(String(current.label).trim())) {
        throw conflict('RESERVED_LABEL', 'Label khusus input insentif tidak bisa dihapus');
      }
      await db.update(criteriaDefinitions).set({ active: 0 }).where(eq(criteriaDefinitions.id, id));
      await writeAudit(user.id, 'DELETE', 'criteria_definition', id, current, { ...current, active: 0 });
      set.status = 204;
      return '';
    });
}
