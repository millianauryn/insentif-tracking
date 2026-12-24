// Cache workbook Excel per hash file: memori (maks 2 workbook terparse, TTL 10
// menit) + lapisan disk berisi buffer file mentah, supaya instance lain /
// restart tidak perlu re-upload untuk menemukan file yang sama. Disk bersifat
// best-effort (direktori WORKBOOK_CACHE_DIR atau tmp sistem).
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError, badRequest } from './http.ts';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const WORKBOOK_TTL_MS = 10 * 60 * 1000;
const MAX_MEMORY_WORKBOOKS = 2;
const CACHE_DIR = process.env.WORKBOOK_CACHE_DIR || join(tmpdir(), 'insetive-workbook-cache');

const memoryCache = new Map<string, { workbook: ExcelJS.Workbook; expires: number }>();

async function parseWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(bytes) as any);
  } catch {
    throw new ApiError(400, 'IMPORT_INVALID_FILE', 'File tidak valid atau bukan .xlsx yang benar.');
  }
  return workbook;
}

function remember(key: string, workbook: ExcelJS.Workbook): void {
  memoryCache.delete(key);
  memoryCache.set(key, { workbook, expires: Date.now() + WORKBOOK_TTL_MS });
  while (memoryCache.size > MAX_MEMORY_WORKBOOKS) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
}

export async function loadWorkbook(buffer: ArrayBuffer): Promise<ExcelJS.Workbook> {
  if (!buffer.byteLength) throw badRequest('File Excel kosong.');
  if (buffer.byteLength > MAX_UPLOAD_BYTES) throw new ApiError(413, 'UPLOAD_TOO_LARGE', 'File Excel melebihi batas 10MB.');
  const key = createHash('sha256').update(new Uint8Array(buffer)).digest('hex');
  const now = Date.now();
  for (const [k, v] of memoryCache) if (v.expires <= now) memoryCache.delete(k);
  const hit = memoryCache.get(key);
  if (hit) {
    memoryCache.delete(key);
    memoryCache.set(key, { workbook: hit.workbook, expires: now + WORKBOOK_TTL_MS });
    return hit.workbook;
  }
  const diskPath = join(CACHE_DIR, `${key}.xlsx`);
  let bytes = new Uint8Array(buffer);
  try {
    const disk = await readFile(diskPath);
    if (disk.byteLength) bytes = new Uint8Array(disk);
  } catch { /* cache disk kosong/belum ada */ }
  const workbook = await parseWorkbook(bytes);
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${diskPath}.tmp-${process.pid}`;
    await writeFile(tmp, bytes);
    await rename(tmp, diskPath);
  } catch { /* disk penuh/izin: cache memori tetap jalan */ }
  remember(key, workbook);
  return workbook;
}
