import { Elysia } from 'elysia';
import { eq, inArray, lt, sql } from 'drizzle-orm';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { authDerive, requirePage, requireUser } from '../middleware.ts';
import { forbidden, notFound, unprocessable, ApiError } from '../http.ts';
import { buildExportWorkbookFromData, resolveExportContext } from '../excel-export.ts';
import { db } from '../db.ts';
import { documentCriteriaRows, exportJobs, golonganRows, incentiveDocuments } from '../schema.ts';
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
  } catch (error: any) {
    if (error instanceof ApiError) throw error;
    console.error('Export Excel gagal:', error);
    throw new ApiError(500, 'EXPORT_FAILED', 'Gagal membuat file Excel.');
  }
}

// Pembuatan workbook di worker thread (pool, default 2): event loop utama
// tetap bebas melayani request lain. EXPORT_WORKER=off untuk jalur langsung.
type ExportTask = { documents: any[]; contextForWorker?: any; resolve: (b: Buffer) => void; reject: (e: any) => void };
const exportTaskQueue: ExportTask[] = [];
const EXPORT_WORKER_POOL_SIZE = Math.min(4, Math.max(1, Number(process.env.EXPORT_WORKERS) || 2));
const EXPORT_WORKER_TIMEOUT_MS = 120_000;

type WorkerSlot = { worker: Worker; busy: boolean; task: ExportTask | null; timer: ReturnType<typeof setTimeout> | null };
const workerPool: WorkerSlot[] = [];

function finishSlotTask(slot: WorkerSlot): ExportTask | null {
  const task = slot.task;
  slot.task = null;
  slot.busy = false;
  if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
  return task;
}

function dropSlot(slot: WorkerSlot): void {
  const i = workerPool.indexOf(slot);
  if (i >= 0) workerPool.splice(i, 1);
  try { slot.worker.terminate(); } catch { /* abaikan */ }
}

function createWorkerSlot(): WorkerSlot {
  const slot: WorkerSlot = { worker: new Worker(new URL('../excel-export-worker.ts', import.meta.url)), busy: false, task: null, timer: null };
  slot.worker.onmessage = (event: MessageEvent) => {
    const task = finishSlotTask(slot);
    const data: any = event.data;
    if (task) {
      if (data?.ok && data.buffer) task.resolve(Buffer.from(data.buffer));
      else task.reject(new Error(data?.error || 'Gagal membuat file Excel.'));
    }
    pumpExportWorker();
  };
  slot.worker.onerror = (err: any) => {
    console.error('Export worker error:', err?.message || err);
    const task = finishSlotTask(slot);
    dropSlot(slot);
    if (task) task.reject(new Error('Export worker gagal'));
    pumpExportWorker();
  };
  workerPool.push(slot);
  return slot;
}

function pumpExportWorker(): void {
  while (exportTaskQueue.length) {
    const slot = workerPool.find((s) => !s.busy) || (workerPool.length < EXPORT_WORKER_POOL_SIZE ? createWorkerSlot() : null);
    if (!slot) return;
    const task = exportTaskQueue.shift()!;
    slot.busy = true;
    slot.task = task;
    slot.timer = setTimeout(() => {
      const t = finishSlotTask(slot);
      dropSlot(slot);
      if (t) t.reject(new Error('Export timeout'));
      pumpExportWorker();
    }, EXPORT_WORKER_TIMEOUT_MS);
    try {
      slot.worker.postMessage({ documents: task.documents, context: task.contextForWorker });
    } catch (err) {
      finishSlotTask(slot);
      task.reject(err);
    }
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
    if (exportTaskQueue.length >= 50) {
      reject(new ApiError(429, 'EXPORT_QUEUE_FULL', 'Antrean export penuh, coba lagi sebentar lagi.'));
      return;
    }
    exportTaskQueue.push({ documents, contextForWorker, resolve, reject });
    pumpExportWorker();
  });
}

// Antrean export besar: satu proses pada satu waktu (CPU-bound), hasil di file
// sementara lalu diunduh sekali. Metadata job persisten di tabel export_jobs
// (tahan restart); antrean eksekusi tetap di memori proses ini.
const EXPORT_DIR = join(tmpdir(), 'insetive-exports');
const jobQueue: Array<{ id: string; ids: number[]; user: AuthUser }> = [];
let jobRunning = false;
const JOB_TTL_MS = 30 * 60 * 1000;

let exportJobsTableReady: Promise<void> | null = null;
function ensureExportJobsTable(): Promise<void> {
  if (!exportJobsTableReady) {
    exportJobsTableReady = (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS export_jobs (
        id VARCHAR(36) NOT NULL PRIMARY KEY,
        owner_id INT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'queued',
        file_path VARCHAR(255) NULL,
        error TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_export_jobs_created (created_at),
        INDEX idx_export_jobs_owner (owner_id)
      )`);
    })().catch((err) => { exportJobsTableReady = null; throw err; });
  }
  return exportJobsTableReady;
}

async function getJobRow(id: string) {
  await ensureExportJobsTable();
  const rows = await db.select().from(exportJobs).where(eq(exportJobs.id, id)).limit(1);
  return rows[0] || null;
}

async function setJobStatus(id: string, status: string, patch: { filePath?: string | null; error?: string | null } = {}): Promise<void> {
  const values: Record<string, any> = { status };
  if ('filePath' in patch) values.filePath = patch.filePath;
  if ('error' in patch) values.error = patch.error;
  await db.update(exportJobs).set(values).where(eq(exportJobs.id, id));
}

async function deleteJobRow(id: string): Promise<void> {
  await db.delete(exportJobs).where(eq(exportJobs.id, id));
}

async function pumpJobs(): Promise<void> {
  if (jobRunning) return;
  const next = jobQueue.shift();
  if (!next) return;
  jobRunning = true;
  try {
    await setJobStatus(next.id, 'running');
    await mkdir(EXPORT_DIR, { recursive: true });
    const buffer = await buildExportBuffer(next.ids, next.user);
    const filePath = join(EXPORT_DIR, `${next.id}.xlsx`);
    await writeFile(filePath, buffer as any);
    await setJobStatus(next.id, 'done', { filePath, error: null });
  } catch (err: any) {
    await setJobStatus(next.id, 'failed', { error: String(err?.message || 'Gagal membuat file Excel.').slice(0, 500) }).catch(() => {});
  } finally {
    jobRunning = false;
    void pumpJobs();
  }
}

let sweepTimerStarted = false;
function startSweepTimer(): void {
  if (sweepTimerStarted) return;
  sweepTimerStarted = true;
  const timer = setInterval(() => { void sweepJobs().catch(() => {}); }, 5 * 60 * 1000);
  (timer as any).unref?.();
}

async function sweepJobs(): Promise<void> {
  await ensureExportJobsTable();
  const cutoff = new Date(Date.now() - JOB_TTL_MS).toISOString().slice(0, 19).replace('T', ' ');
  const stale = await db.select().from(exportJobs).where(lt(exportJobs.createdAt, cutoff));
  for (const job of stale) {
    if (job.status === 'running') continue;
    if (job.filePath) await unlink(job.filePath).catch(() => {});
    await deleteJobRow(job.id);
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
        if (jobQueue.length >= 20) throw new ApiError(429, 'EXPORT_QUEUE_FULL', 'Antrean export penuh, coba lagi sebentar lagi.');
        startSweepTimer();
        await sweepJobs();
        const id = randomUUID();
        await db.insert(exportJobs).values({ id, ownerId: Number(user.id), status: 'queued' });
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
      await sweepJobs();
      const job = await getJobRow(params.id);
      if (!job) throw notFound('Job export tidak ditemukan.');
      if (user.role === 'officer' && Number(job.ownerId) !== Number(user.id)) throw forbidden('AUTH_FORBIDDEN', 'Bukan job export Anda.');
      return { jobId: job.id, status: job.status, error: job.error || null };
    })
    .get('/export-excel/jobs/:id/download', async ({ authUser, params }) => {
      const user = requireUser(authUser);
      await requirePage(user, 'dashboard', 'insetif', 'documents_sales', 'documents_spv', 'documents_bm');
      const job = await getJobRow(params.id);
      if (!job) throw notFound('Job export tidak ditemukan.');
      if (user.role === 'officer' && Number(job.ownerId) !== Number(user.id)) throw forbidden('AUTH_FORBIDDEN', 'Bukan job export Anda.');
      if (job.status === 'failed') throw new ApiError(500, 'EXPORT_FAILED', job.error || 'Gagal membuat file Excel.');
      if (job.status !== 'done' || !job.filePath) {
        throw new ApiError(409, 'EXPORT_NOT_READY', 'Export belum selesai.');
      }
      const buffer = await readFile(job.filePath);
      await unlink(job.filePath).catch(() => {});
      await deleteJobRow(job.id);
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
