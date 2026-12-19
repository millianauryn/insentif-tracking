import { Elysia } from 'elysia';
import { inArray } from 'drizzle-orm';
import { authDerive, requirePage, requireUser } from '../middleware.ts';
import { notFound, unprocessable, ApiError } from '../http.ts';
import { buildExportWorkbook } from '../excel-export.ts';
import { db } from '../db.ts';
import { documentCriteriaRows, golonganRows, incentiveDocuments } from '../schema.ts';

export function exportRoutes() {
  return new Elysia({ prefix: '/api/documents' })
    .derive(authDerive())
    .post('/export-excel', async ({ authUser, body }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const rawIds = (body as any)?.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        throw unprocessable('Pilih minimal satu dokumen.');
      }
      const ids = [...new Set(rawIds.map((id: unknown) => Number(id)).filter(Number.isInteger))] as number[];
      if (!ids.length || ids.length > 100) {
        throw unprocessable('Jumlah dokumen tidak valid.');
      }

      const rows = await db.select().from(incentiveDocuments).where(inArray(incentiveDocuments.id, ids));
      const allowed = rows.filter((doc) => (
        ['sales', 'spv'].includes(doc.docKind)
        && (user.role !== 'officer' || Number(doc.ownerId) === Number(user.id))
      ));
      if (!allowed.length) throw notFound('Tidak ada dokumen yang dapat diekspor.');

      // Ambil semua baris anak sekaligus (hindari N+1), lalu kelompokkan per dokumen.
      const allowedIds = allowed.map((d) => d.id);
      const allGolongan = await db.select().from(golonganRows).where(inArray(golonganRows.documentId, allowedIds));
      const allCriteria = await db.select().from(documentCriteriaRows).where(inArray(documentCriteriaRows.documentId, allowedIds));
      const documents = allowed.map((doc) => ({
        ...doc,
        golongan_rows: allGolongan.filter((r) => r.documentId === doc.id),
        criteria_rows: allCriteria.filter((r) => r.documentId === doc.id),
      }));

      let buffer: any;
      try {
        const workbook = await buildExportWorkbook(documents);
        buffer = await workbook.xlsx.writeBuffer();
      } catch (error) {
        console.error('Export Excel gagal:', error);
        throw new ApiError(500, 'EXPORT_FAILED', 'Gagal membuat file Excel.');
      }

      const filename = `insentif-${new Date().toISOString().slice(0, 10)}.xlsx`;
      return new Response(buffer as any, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(buffer?.byteLength ?? buffer?.length ?? 0),
        },
      });
    });
}
