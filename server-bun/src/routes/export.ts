import { Elysia } from 'elysia';
import { inArray } from 'drizzle-orm';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { authDerive, requirePage, requireUser } from '../middleware.ts';
import { forbidden, notFound, unprocessable, ApiError } from '../http.ts';
import { buildExportWorkbookFromData, resolveExportContext } from '../excel-export.ts';
import { db } from '../db.ts';
import { documentCriteriaRows, golonganRows, incentiveDocuments } from '../schema.ts';
import type { AuthUser } from '../types.ts';

function validateIds(body: any): number[] {
  const rawIds = body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw unprocessable('Pilih minimal satu dokumen.');
  }
  const ids = [...new Set(rawIds.map((id: unknown) => Number(id)).filter(Number.isInteger))] as number[];
  if (!ids.length || ids.length > 100) {
    throw unprocessable('Jumlah dokumen tidak valid.');
  }
  return ids;
}

async function buildExportBuffer(ids: number[], user: AuthUser): Promise<Buffer> {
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

  try {
    return await buildExportBufferInWorker(documents);
  } catch (error) {
    console.error('Export Excel gagal:', error);
    throw new ApiError(500, 'EXPORT_FAILED', 'Gagal membuat file Excel.');
  }
}

// Pembuatan workbook di worker thread (antrean satu proses): event loop utama
// tetap bebas melayani request lain. EXPORT_WORKER=off untuk jalur lama.
type ExportTask = { documents: any[]; contextForWorker?: any; resolve: (b: Buffer) => void; reject: (e: any) => void };
const exportTaskQueue: ExportTask[] = [];
let exportWorker: Worker | null = null;
let exportWorkerBusy = false;
let exportTaskTimer: ReturnType<typeof setTimeout> | null = null;
const EXPORT_WORKER_TIMEOUT_MS = 120_000;

function getExportWorker(): Worker {
  if (!exportWorker) {
    exportWorker = new Worker(new URL('../excel-export-worker.ts', import.meta.url));
    exportWorker.onmessage = (event: MessageEvent) => {
      const task = pendingExportTask;
      pendingExportTask = null;
      exportWorkerBusy = false;
      if (exportTaskTimer) { clearTimeout(exportTaskTimer); exportTaskTimer = null; }
      const data: any = event.data;
      if (task) {
        if (data?.ok && data.buffer) task.resolve(Buffer.from(data.buffer));
        else task.reject(new Error(data?.error || 'Gagal membuat file Excel.'));
      }
      pumpExportWorker();
    };
    exportWorker.onerror = (err: any) => {
      console.error('Export worker error:', err?.message || err);
      try { exportWorker?.terminate(); } catch { /* abaikan */ }
      exportWorker = null;
      const task = pendingExportTask;
      pendingExportTask = null;
      exportWorkerBusy = false;
      if (exportTaskTimer) { clearTimeout(exportTaskTimer); exportTaskTimer = null; }
      if (task) task.reject(new Error('Export worker gagal'));
      pumpExportWorker();
    };
  }
  return exportWorker;
}

let pendingExportTask: ExportTask | null = null;

function pumpExportWorker(): void {
  if (exportWorkerBusy) return;
  const task = exportTaskQueue.shift();
  if (!task) return;
  exportWorkerBusy = true;
  pendingExportTask = task;
  exportTaskTimer = setTimeout(() => {
    try { exportWorker?.terminate(); } catch { /* abaikan */ }
    exportWorker = null;
    exportWorkerBusy = false;
    pendingExportTask = null;
    task.reject(new Error('Export timeout'));
    pumpExportWorker();
  }, EXPORT_WORKER_TIMEOUT_MS);
  try {
    getExportWorker().postMessage({ documents: task.documents, context: task.contextForWorker });
  } catch (err) {
    exportWorkerBusy = false;
    pendingExportTask = null;
    if (exportTaskTimer) { clearTimeout(exportTaskTimer); exportTaskTimer = null; }
    task.reject(err);
    pumpExportWorker();
  }
}

async function buildExportBufferInWorker(documents: any[]): Promise<Buffer> {
  const ctx = await resolveExportContext(documents);
  const contextForWorker = {
    principals: [...ctx.principals.entries()],
    brands: [...ctx.brands.entries()],
    positionById: [...ctx.positionById.entries()],
    positionByName: [...ctx.positionByName.entries()],
  };
  if (process.env.EXPORT_WORKER === 'off') {
    const workbook = buildExportWorkbookFromData(documents, ctx);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
  return new Promise<Buffer>((resolve, reject) => {
    exportTaskQueue.push({ documents, contextForWorker, resolve, reject });
    pumpExportWorker();
  });
}

// Antrean export besar: satu proses pada satu waktu (CPU-bound), hasil di file
// sementara lalu diunduh sekali. Job tanpa unduhan dibersihkan saat TTL lewat.
const EXPORT_DIR = join(tmpdir(), 'insetive-exports');
type ExportJob = {
  id: string;
  ownerId: number;
  status: 'queued' | 'running' | 'done' | 'failed';
  filePath?: string;
  error?: string;
  createdAt: number;
};
const jobs = new Map<string, ExportJob>();
const jobQueue: Array<{ id: string; ids: number[]; user: AuthUser }> = [];
let jobRunning = false;
const JOB_TTL_MS = 30 * 60 * 1000;

async function cleanupJob(job: ExportJob): Promise<void> {
  if (job.filePath) await unlink(job.filePath).catch(() => {});
  jobs.delete(job.id);
}

async function pumpJobs(): Promise<void> {
  if (jobRunning) return;
  const next = jobQueue.shift();
  if (!next) return;
  jobRunning = true;
  const job = jobs.get(next.id);
  try {
    if (job) {
      job.status = 'running';
      await mkdir(EXPORT_DIR, { recursive: true });
      const buffer = await buildExportBuffer(next.ids, next.user);
      job.filePath = join(EXPORT_DIR, `${next.id}.xlsx`);
      await writeFile(job.filePath, buffer as any);
      job.status = 'done';
    }
  } catch (err: any) {
    if (job) {
      job.status = 'failed';
      job.error = err?.message || 'Gagal membuat file Excel.';
    }
  } finally {
    jobRunning = false;
    void pumpJobs();
  }
}

function sweepJobs(): void {
  const now = Date.now();
  for (const job of jobs.values()) {
    if (now - job.createdAt > JOB_TTL_MS && job.status !== 'running') void cleanupJob(job);
  }
}

export function exportRoutes() {
  return new Elysia({ prefix: '/api/documents' })
    .derive(authDerive())
    .post('/export-excel', async ({ authUser, body, set }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const ids = validateIds(body);

      // Export besar lewat antrean: klien polling status lalu unduh hasilnya.
      if ((body as any)?.async === true && ids.length > 20) {
        sweepJobs();
        const id = randomUUID();
        jobs.set(id, { id, ownerId: Number(user.id), status: 'queued', createdAt: Date.now() });
        jobQueue.push({ id, ids, user });
        void pumpJobs();
        set.status = 202;
        return { jobId: id, status: 'queued' };
      }

      const buffer = await buildExportBuffer(ids, user);
      const filename = `insentif-${new Date().toISOString().slice(0, 10)}.xlsx`;
      return new Response(buffer as any, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(buffer.byteLength),
        },
      });
    })
    .get('/export-excel/jobs/:id', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      sweepJobs();
      const job = jobs.get(params.id);
      if (!job) throw notFound('Job export tidak ditemukan.');
      if (user.role === 'officer' && job.ownerId !== Number(user.id)) throw forbidden('AUTH_FORBIDDEN', 'Bukan job export Anda.');
      return { jobId: job.id, status: job.status, error: job.error || null };
    })
    .get('/export-excel/jobs/:id/download', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const job = jobs.get(params.id);
      if (!job) throw notFound('Job export tidak ditemukan.');
      if (user.role === 'officer' && job.ownerId !== Number(user.id)) throw forbidden('AUTH_FORBIDDEN', 'Bukan job export Anda.');
      if (job.status === 'failed') throw new ApiError(500, 'EXPORT_FAILED', job.error || 'Gagal membuat file Excel.');
      if (job.status !== 'done' || !job.filePath) {
        throw new ApiError(409, 'EXPORT_NOT_READY', 'Export belum selesai.');
      }
      const buffer = await readFile(job.filePath);
      await cleanupJob(job);
      const filename = `insentif-${new Date().toISOString().slice(0, 10)}.xlsx`;
      return new Response(buffer as any, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(buffer.byteLength),
        },
      });
    });
}
