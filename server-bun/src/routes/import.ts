import { Elysia } from 'elysia';
import { eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { authDerive, requireRole, requireUser } from '../middleware.ts';
import { ApiError, badRequest } from '../http.ts';
import { db } from '../db.ts';
import { hashPassword, validatePassword, validateUsername } from '../auth.ts';
import {
  branchDivisions, branchRegions, branches, brands, criteriaDefinitions,
  divisions, positionBranches, positionCriteria, positions, principals,
  regions, userBranches, users,
} from '../schema.ts';

// Import workbook: satu sheet per fungsi, diproses mengikuti urutan relasi.
// Relasi antar-sheet dicocokkan dari nama. Duplikat dilewati dan dilaporkan, tidak ditimpa.
const SHEET_DEFS = [
  { key: 'Divisi', headers: ['Nama', 'Kode'] },
  { key: 'Region', headers: ['Nama'], aliases: ['Area'] },
  { key: 'Principal', headers: ['Nama', 'Kode', 'Alamat', 'Divisi'] },
  { key: 'Brand', headers: ['Nama', 'Principal'] },
  { key: 'Cabang', headers: ['Nama', 'Kode', 'Alamat', 'Kota', 'Region', 'Divisi'] },
  { key: 'Kriteria', headers: ['Label', 'Satuan Target', 'Formula', 'Urutan'] },
  { key: 'Jabatan', headers: ['Nama', 'Kode Sales', 'Tipe', 'Tanggal Masuk', 'Atasan', 'Cabang', 'Kriteria'] },
  { key: 'Akun', headers: ['Username', 'Password', 'Role', 'Cabang', 'Jabatan'] },
] as const;

const RESERVED_LABELS = new Set(['GOL YG GUGUR KURANG DARI 50%', 'CALL COMPLIANCE']);
const MAX_NAME = 120;

type RowError = { row: number; message: string };
type SheetReport = { created: number; skipped: number; errors: RowError[] };

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const v = value as any;
    if (Array.isArray(v.richText)) return v.richText.map((t: any) => String(t.text || '')).join('').trim();
    if (v.result !== undefined) return cellText(v.result);
    if (v.text !== undefined) return String(v.text).trim();
    return '';
  }
  return String(value).trim();
}

function findSheet(workbook: ExcelJS.Workbook, key: string, aliases: string[] = []): ExcelJS.Worksheet | undefined {
  const wanted = new Set([key, ...aliases].map((s) => s.trim().toLowerCase()));
  return workbook.worksheets.find((ws) => wanted.has(ws.name.trim().toLowerCase()));
}

type ParsedRow = { rowNumber: number; data: Record<string, string> };

function readSheetRows(ws: ExcelJS.Worksheet, headers: readonly string[]): ParsedRow[] {
  const colByHeader = new Map<string, number>();
  ws.getRow(1).eachCell((cell, colNumber) => {
    const name = cellText(cell.value).toLowerCase();
    if (name) colByHeader.set(name, colNumber);
  });
  const rows: ParsedRow[] = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const data: Record<string, string> = {};
    let any = false;
    for (const h of headers) {
      const col = colByHeader.get(h.toLowerCase());
      const v = col ? cellText(row.getCell(col).value) : '';
      data[h] = v;
      if (v) any = true;
    }
    if (any) rows.push({ rowNumber: r, data });
  }
  return rows;
}

const splitList = (v: string): string[] => v.split(';').map((s) => s.trim()).filter(Boolean);
const trunc = (v: string, max: number) => v.slice(0, max);
const isDupError = (err: any) => String(err?.code || '').includes('DUP') || /duplicate/i.test(String(err?.message || err?.sqlMessage || ''));

export function buildTemplateWorkbook(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Insetive Tracking';
  const guide = workbook.addWorksheet('Petunjuk');
  guide.addRow(['IMPORT DATA MASTER — PETUNJUK']);
  guide.addRow(['Satu file untuk semua fungsi: isi hanya sheet yang datanya mau dimasukkan. Sheet yang kosong/tidak ada dilewati, tidak mengubah data lama.']);
  guide.addRow(['Sheet yang tersedia: Divisi, Region, Principal, Brand, Cabang, Kriteria, Jabatan, Akun. Baris 1 adalah nama kolom — jangan diubah.']);
  guide.addRow(['Relasi dicocokkan dari NAMA: Principal.Divisi, Brand.Principal, Cabang.Region & Cabang.Divisi, Jabatan.Atasion/Cabang/Kriteria, Akun.Cabang/Jabatan.']);
  guide.addRow(['Satu sel bisa berisi beberapa nama, pisahkan dengan titik koma (;). Contoh Cabang pada Jabatan/Akun, Kriteria pada Jabatan, Region & Divisi pada Cabang.']);
  guide.addRow(['Urutan proses mengikuti relasi: Divisi & Region dulu, lalu Principal, Brand, Cabang, Kriteria, Jabatan, Akun. Buat induknya dulu (di sheet ini atau sudah ada di sistem).']);
  guide.addRow(['Baris yang namanya sudah ada dilewati (tidak ditimpa) dan dilaporkan. Baris dengan rujukan tidak ditemukan dilewati dengan pesan error per baris.']);
  guide.addRow(['Jabatan: Tipe harus BM, SPV, atau SALES. Tanggal Masuk format YYYY-MM-DD. Atasan diisi nama jabatan atasannya.']);
  guide.addRow(['Akun: Username huruf kecil, Password minimal 6 karakter, Role superadmin/officer/observer. Jabatan harus jabatan SALES yang berada di salah satu cabang yang dipilih.']);
  guide.columns = [{ width: 120 }];
  for (const def of SHEET_DEFS) {
    const ws = workbook.addWorksheet(def.key);
    const header = ws.addRow([...def.headers]);
    header.font = { bold: true };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F4EE' } };
    ws.columns = def.headers.map(() => ({ width: 22 }));
  }
  return workbook;
}

export function importRoutes() {
  return new Elysia({ prefix: '/api/master-data' })
    .derive(authDerive())
    .get('/import-template', async ({ authUser }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const buffer: any = await buildTemplateWorkbook().xlsx.writeBuffer();
      return new Response(buffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="master-template.xlsx"',
        },
      });
    })
    .post('/import', async ({ authUser, body }) => {
      const actor = requireRole(requireUser(authUser), 'superadmin');
      const file = (body as any)?.file as File | undefined;
      if (!file || typeof (file as any).arrayBuffer !== 'function') {
        throw badRequest('File Excel wajib diunggah (field: file).');
      }
      const buffer = await file.arrayBuffer();
      if (!buffer.byteLength) throw badRequest('File Excel kosong.');
      if (buffer.byteLength > 10 * 1024 * 1024) throw new ApiError(413, 'UPLOAD_TOO_LARGE', 'File Excel melebihi batas 10MB.');
      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.load(Buffer.from(buffer) as any);
      } catch {
        throw new ApiError(400, 'IMPORT_INVALID_FILE', 'File tidak valid atau bukan .xlsx yang benar.');
      }

      const report: Record<string, SheetReport> = {};
      for (const def of SHEET_DEFS) report[def.key] = { created: 0, skipped: 0, errors: [] };
      const fail = (sheet: string, row: number, message: string) => { report[sheet].errors.push({ row, message }); };
      const rowsOf = (key: string): ParsedRow[] => {
        const def = SHEET_DEFS.find((d) => d.key === key)!;
        const ws = findSheet(workbook, def.key, [...(def as any).aliases || []]);
        return ws ? readSheetRows(ws, def.headers) : [];
      };

      // Peta nama -> id dari data yang sudah ada; diperbarui setiap baris dibuat.
      const nameMap = async (table: any, extra?: (r: any) => string) => {
        const rows = await db.select().from(table);
        const map = new Map<string, any>();
        for (const r of rows) map.set((extra ? extra(r) : String(r.name)).toLowerCase(), r);
        return map;
      };
      const divisionByName = await nameMap(divisions);
      const regionByName = await nameMap(regions);
      const principalByName = await nameMap(principals);
      const branchByName = await nameMap(branches);
      const criteriaByLabel = await nameMap(criteriaDefinitions, (r) => String(r.label));
      const positionByName = await nameMap(positions);
      const userByName = await nameMap(users, (r) => String(r.username));
      // Kriteria/jabatan nonaktif tidak dihitung duplikat: baris aktif baru boleh dibuat dengan nama yang sama.
      for (const [k, v] of criteriaByLabel) if ((v as any).active === 0) criteriaByLabel.delete(k);
      for (const [k, v] of positionByName) if ((v as any).active === 0) positionByName.delete(k);
      const brandKeys = new Set<string>((await db.select({ principalId: brands.principalId, name: brands.name }).from(brands)).map((b) => `${b.principalId}|${String(b.name).toLowerCase()}`));

      const insertOne = async (sheet: string, row: number, run: () => Promise<void>): Promise<boolean> => {
        try {
          await run();
          report[sheet].created += 1;
          return true;
        } catch (err: any) {
          if (isDupError(err)) report[sheet].skipped += 1;
          else {
            // Pesan DB mentah (SQL/constraint) tidak diteruskan ke klien.
            console.error(`[import-master] ${sheet} baris ${row} gagal:`, err);
            fail(sheet, row, 'Gagal menyimpan baris.');
          }
          return false;
        }
      };

      // Satu transaksi untuk semua sheet: gagal di tengah = semua dibatalkan,
      // tidak ada data separuh masuk. Error per baris tetap dilaporkan per baris.
      await db.transaction(async (tx) => {
      // Divisi
      for (const { rowNumber, data } of rowsOf('Divisi')) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Divisi', rowNumber, 'Nama wajib diisi.'); continue; }
        if (divisionByName.has(name.toLowerCase())) { report.Divisi.skipped += 1; continue; }
        const ok = await insertOne('Divisi', rowNumber, async () => {
          const info = await tx.insert(divisions).values({ name, code: trunc(data['Kode'], 20) || null });
          divisionByName.set(name.toLowerCase(), { id: Number(info[0].insertId), name });
        });
        void ok;
      }

      // Region
      for (const { rowNumber, data } of rowsOf('Region')) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Region', rowNumber, 'Nama wajib diisi.'); continue; }
        if (regionByName.has(name.toLowerCase())) { report.Region.skipped += 1; continue; }
        await insertOne('Region', rowNumber, async () => {
          const info = await tx.insert(regions).values({ name });
          regionByName.set(name.toLowerCase(), { id: Number(info[0].insertId), name });
        });
      }

      // Principal
      for (const { rowNumber, data } of rowsOf('Principal')) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Principal', rowNumber, 'Nama wajib diisi.'); continue; }
        if (principalByName.has(name.toLowerCase())) { report.Principal.skipped += 1; continue; }
        let divisionId: number | null = null;
        if (data['Divisi']) {
          const div = divisionByName.get(data['Divisi'].toLowerCase());
          if (!div) { fail('Principal', rowNumber, `Divisi "${data['Divisi']}" tidak ditemukan.`); continue; }
          divisionId = div.id;
        }
        await insertOne('Principal', rowNumber, async () => {
          const info = await tx.insert(principals).values({ name, code: trunc(data['Kode'], 20) || null, address: trunc(data['Alamat'], 200) || null, divisionId });
          principalByName.set(name.toLowerCase(), { id: Number(info[0].insertId), name });
        });
      }

      // Brand
      for (const { rowNumber, data } of rowsOf('Brand')) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Brand', rowNumber, 'Nama wajib diisi.'); continue; }
        const principal = data['Principal'] ? principalByName.get(data['Principal'].toLowerCase()) : undefined;
        if (!principal) { fail('Brand', rowNumber, `Principal "${data['Principal'] || '(kosong)'}" tidak ditemukan.`); continue; }
        const key = `${principal.id}|${name.toLowerCase()}`;
        if (brandKeys.has(key)) { report.Brand.skipped += 1; continue; }
        const ok = await insertOne('Brand', rowNumber, async () => {
          await tx.insert(brands).values({ principalId: principal.id, name });
          brandKeys.add(key);
        });
        void ok;
      }

      // Cabang
      for (const { rowNumber, data } of rowsOf('Cabang')) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Cabang', rowNumber, 'Nama wajib diisi.'); continue; }
        if (branchByName.has(name.toLowerCase())) { report.Cabang.skipped += 1; continue; }
        const regionNames = splitList(data['Region']);
        if (!regionNames.length) { fail('Cabang', rowNumber, 'Region wajib diisi.'); continue; }
        const regionIds: number[] = [];
        let regionError: string | null = null;
        for (const rName of regionNames) {
          const r = regionByName.get(rName.toLowerCase());
          if (!r) { regionError = `Region "${rName}" tidak ditemukan.`; break; }
          if (!regionIds.includes(r.id)) regionIds.push(r.id);
        }
        if (regionError) { fail('Cabang', rowNumber, regionError); continue; }
        const divIds: number[] = [];
        let divError: string | null = null;
        for (const divName of splitList(data['Divisi'])) {
          const div = divisionByName.get(divName.toLowerCase());
          if (!div) { divError = `Divisi "${divName}" tidak ditemukan.`; break; }
          divIds.push(div.id);
        }
        if (divError) { fail('Cabang', rowNumber, divError); continue; }
        await insertOne('Cabang', rowNumber, async () => {
          {
            const info = await tx.insert(branches).values({ name, code: trunc(data['Kode'], 20) || null, address: trunc(data['Alamat'], 200) || null, city: trunc(data['Kota'], 80) || null, regionId: regionIds[0] });
            const branchId = Number(info[0].insertId);
            if (divIds.length) await tx.insert(branchDivisions).values([...new Set(divIds)].map((divisionId, idx) => ({ branchId, divisionId, isPrimary: idx === 0 ? 1 : 0 })));
            await tx.insert(branchRegions).values(regionIds.map((regionId) => ({ branchId, regionId })));
            branchByName.set(name.toLowerCase(), { id: branchId, name });
          }
        });
      }

      // Kriteria
      for (const { rowNumber, data } of rowsOf('Kriteria')) {
        const label = trunc(data['Label'], MAX_NAME);
        if (!label) { fail('Kriteria', rowNumber, 'Label wajib diisi.'); continue; }
        if (RESERVED_LABELS.has(label.trim())) { fail('Kriteria', rowNumber, 'Label khusus input insentif, tidak bisa dibuat ulang.'); continue; }
        if (criteriaByLabel.has(label.toLowerCase())) { report.Kriteria.skipped += 1; continue; }
        const urutan = Number.parseInt(data['Urutan'], 10);
        await insertOne('Kriteria', rowNumber, async () => {
          const info = await tx.insert(criteriaDefinitions).values({ label, targetUnit: trunc(data['Satuan Target'], 20) || null, formula: data['Formula'] || null, sortOrder: Number.isFinite(urutan) ? urutan : 0 });
          criteriaByLabel.set(label.toLowerCase(), { id: Number(info[0].insertId), label });
        });
      }

      // Jabatan: dua pass agar atasan yang didefinisikan di sheet yang sama bisa dirujuk.
      const VALID_TYPES = ['BM', 'SPV', 'SALES'];
      const jabatanRows = rowsOf('Jabatan').map((r) => ({ ...r, type: (r.data['Tipe'] || '').trim().toUpperCase() }));
      const orderedJabatan = [
        ...jabatanRows.filter((r) => r.type !== 'SALES' || !r.data['Atasan']),
        ...jabatanRows.filter((r) => r.type === 'SALES' && r.data['Atasan']),
      ];
      for (const { rowNumber, data, type } of orderedJabatan) {
        const name = trunc(data['Nama'], MAX_NAME);
        if (!name) { fail('Jabatan', rowNumber, 'Nama wajib diisi.'); continue; }
        if (positionByName.has(name.toLowerCase())) { report.Jabatan.skipped += 1; continue; }
        if (!VALID_TYPES.includes(type)) { fail('Jabatan', rowNumber, `Tipe "${data['Tipe']}" tidak valid (BM/SPV/SALES).`); continue; }
        const joinDateRaw = data['Tanggal Masuk'];
        if (joinDateRaw && !/^\d{4}-\d{2}-\d{2}$/.test(joinDateRaw)) { fail('Jabatan', rowNumber, 'Tanggal Masuk harus format YYYY-MM-DD.'); continue; }
        let parentPositionId: number | null = null;
        if (data['Atasan']) {
          if (data['Atasan'].toLowerCase() === name.toLowerCase()) { fail('Jabatan', rowNumber, 'Jabatan tidak bisa menjadi atasannya sendiri.'); continue; }
          const parent = positionByName.get(data['Atasan'].toLowerCase());
          if (!parent) { fail('Jabatan', rowNumber, `Atasan "${data['Atasan']}" tidak ditemukan.`); continue; }
          parentPositionId = parent.id;
        }
        const branchIds: number[] = [];
        let refError: string | null = null;
        for (const bName of splitList(data['Cabang'])) {
          const b = branchByName.get(bName.toLowerCase());
          if (!b) { refError = `Cabang "${bName}" tidak ditemukan.`; break; }
          branchIds.push(b.id);
        }
        const criteriaIds: number[] = [];
        if (!refError) {
          for (const label of splitList(data['Kriteria'])) {
            const c = criteriaByLabel.get(label.toLowerCase());
            if (!c) { refError = `Kriteria "${label}" tidak ditemukan.`; break; }
            criteriaIds.push(c.id);
          }
        }
        if (refError) { fail('Jabatan', rowNumber, refError); continue; }
        await insertOne('Jabatan', rowNumber, async () => {
          {
            const info = await tx.insert(positions).values({ name, salesCode: trunc(data['Kode Sales'], 20) || null, positionType: type, joinDate: joinDateRaw || null, parentPositionId, branchId: branchIds[0] || null });
            const posId = Number(info[0].insertId);
            if (branchIds.length) await tx.insert(positionBranches).values([...new Set(branchIds)].map((branchId) => ({ positionId: posId, branchId })));
            if (criteriaIds.length) await tx.insert(positionCriteria).values([...new Set(criteriaIds)].map((criteriaId) => ({ positionId: posId, criteriaId })));
            positionByName.set(name.toLowerCase(), { id: posId, name, positionType: type, active: 1 });
          }
        });
      }

      // Akun
      const VALID_ROLES = ['superadmin', 'officer', 'observer'];
      for (const { rowNumber, data } of rowsOf('Akun')) {
        const username = data['Username'];
        if (!username) { fail('Akun', rowNumber, 'Username wajib diisi.'); continue; }
        if (userByName.has(username.toLowerCase())) { report.Akun.skipped += 1; continue; }
        if (!validateUsername(username)) { fail('Akun', rowNumber, 'Username harus huruf kecil.'); continue; }
        if (!validatePassword(data['Password'])) { fail('Akun', rowNumber, 'Password minimal 6 karakter.'); continue; }
        const role = data['Role'].trim();
        if (!VALID_ROLES.includes(role)) { fail('Akun', rowNumber, `Role "${role}" tidak valid.`); continue; }
        const branchIds: number[] = [];
        let refError: string | null = null;
        for (const bName of splitList(data['Cabang'])) {
          const b = branchByName.get(bName.toLowerCase());
          if (!b) { refError = `Cabang "${bName}" tidak ditemukan.`; break; }
          branchIds.push(b.id);
        }
        if (refError) { fail('Akun', rowNumber, refError); continue; }
        let positionId: number | null = null;
        if (data['Jabatan']) {
          const pos = positionByName.get(data['Jabatan'].toLowerCase());
          if (!pos) { fail('Akun', rowNumber, `Jabatan "${data['Jabatan']}" tidak ditemukan.`); continue; }
          if (pos.positionType !== 'SALES') { fail('Akun', rowNumber, 'Jabatan harus bertipe SALES.'); continue; }
          const posBranches = (await tx.select({ branchId: positionBranches.branchId }).from(positionBranches).where(eq(positionBranches.positionId, pos.id))).map((r) => r.branchId);
          if (!branchIds.some((bid) => posBranches.includes(bid))) { fail('Akun', rowNumber, 'Jabatan harus berada di salah satu cabang yang dipilih.'); continue; }
          positionId = pos.id;
        }
        if (role === 'officer' && !branchIds.length) { fail('Akun', rowNumber, 'Officer minimal 1 cabang.'); continue; }
        const passwordHash = await hashPassword(data['Password']);
        await insertOne('Akun', rowNumber, async () => {
          {
            const info = await tx.insert(users).values({ username, passwordHash, role, createdBy: Number(actor.id), positionId, active: 1 });
            const userId = Number(info[0].insertId);
            if (branchIds.length) await tx.insert(userBranches).values([...new Set(branchIds)].map((branchId) => ({ userId, branchId })));
            userByName.set(username.toLowerCase(), { id: userId, username });
          }
        });
      }

      }); // akhir transaksi import

      const totals = { created: 0, skipped: 0, errors: 0 };
      for (const s of Object.values(report)) {
        totals.created += s.created;
        totals.skipped += s.skipped;
        totals.errors += s.errors.length;
      }
      return { sheets: report, totals };
    });
}
