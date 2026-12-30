import { Elysia } from 'elysia';
import { desc, eq, inArray } from 'drizzle-orm';
import { authDerive, requireRole, requireUser, clearCriteriaCache } from '../middleware.ts';
import { badRequest, conflict, notFound, unprocessable } from '../http.ts';
import { db } from '../db.ts';
import { branchDivisions, branchRegions, branches, brands, divisions, principals, regions, unknownSalesmen } from '../schema.ts';

const MAX_NAME_LEN = 120;
const MAX_CODE_LEN = 20;
const MAX_ADDRESS_LEN = 200;
const MAX_CITY_LEN = 80;

async function validateDivisionIds(ids: number[]): Promise<{ valid: boolean; message?: string }> {
  if (!ids.length) return { valid: true };
  const found = await db.select({ id: divisions.id }).from(divisions).where(inArray(divisions.id, ids));
  return found.length === ids.length ? { valid: true } : { valid: false, message: 'One or more divisions not found' };
}

async function validateRegionIds(ids: number[]): Promise<{ valid: boolean; message?: string }> {
  if (!ids.length) return { valid: true };
  const found = await db.select({ id: regions.id }).from(regions).where(inArray(regions.id, ids));
  return found.length === ids.length ? { valid: true } : { valid: false, message: 'One or more regions not found' };
}

function sanitizeString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

// Palet warna tag divisi, dipakai otomatis bila tidak dipilih, agar tag beda.
const DIVISION_COLORS = ['#1F6B50', '#C2410C', '#3B6FB5', '#8E5BB0', '#C4535F', '#7C8B33'];
async function autoDivisionColor(): Promise<string> {
  const used = new Set((await db.select({ color: divisions.color }).from(divisions)).map((r) => r.color).filter(Boolean));
  return DIVISION_COLORS.find((c) => !used.has(c)) || DIVISION_COLORS[used.size % DIVISION_COLORS.length];
}

// Warna tag divisi: undefined = tidak berubah, null/kosong = hapus,
// selain #RRGGBB ditolak 400.
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function sanitizeColor(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim())) throw badRequest('Warna harus format #RRGGBB');
  return value.trim().toUpperCase();
}

function sanitizeAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '').slice(0, MAX_ADDRESS_LEN);
}

function validateRequiredString(value: unknown, field: string, maxLen = MAX_NAME_LEN): { error?: string; value?: string } {
  const sanitized = sanitizeString(value, maxLen);
  if (!sanitized) return { error: `${field} required` };
  return { value: sanitized };
}

const toIdArray = (value: unknown): number[] =>
  Array.isArray(value) ? value.map(Number) : (value ? [Number(value)] : []);

// Master data jarang berubah tapi dibaca hampir di semua halaman:7 query per
// request (±4,9ms dari total5,1ms endpointnya). Di-cache singkat dan di-
// invalidasi oleh hook di bawah pada setiap rute tulis, jadi perubahan tetap
// langsung terlihat tanpa menunggu TTL habis.
const MASTER_TTL_MS = 5_000;
let masterCache: { data: Record<string, unknown>; at: number } | null = null;
export function clearMasterDataCache(): void { masterCache = null; }

export function masterDataRoutes() {
  return new Elysia({ prefix: '/api/master-data' })
    .derive(authDerive())
    // Satu tempat untuk semua rute tulis (divisi/principal/brand/region/cabang),
    // supaya tidak ada rute yang lupa meng-invalidasi.
    .onAfterResponse(({ request }) => {
      if (request.method !== 'GET') masterCache = null;
    })
    .get('/', async ({ authUser }) => {
      requireUser(authUser);
      if (masterCache && Date.now() - masterCache.at < MASTER_TTL_MS) return masterCache.data;
      const [divisionRows, principalRows, brandRows, regionRows, branchRows, branchDivisionRows, branchRegionRows] = await Promise.all([
        db.select({ id: divisions.id, name: divisions.name, code: divisions.code, color: divisions.color, isActive: divisions.isActive }).from(divisions),
        db.select({ id: principals.id, name: principals.name, code: principals.code, address: principals.address, divisionId: principals.divisionId, isActive: principals.isActive }).from(principals),
        db.select({ id: brands.id, principalId: brands.principalId, name: brands.name, isActive: brands.isActive }).from(brands),
        db.select({ id: regions.id, name: regions.name, isActive: regions.isActive }).from(regions),
        db.select({ id: branches.id, name: branches.name, code: branches.code, address: branches.address, city: branches.city, regionId: branches.regionId, isActive: branches.isActive }).from(branches),
        db.select({ branchId: branchDivisions.branchId, id: divisions.id, name: divisions.name, code: divisions.code, isPrimary: branchDivisions.isPrimary })
          .from(branchDivisions).innerJoin(divisions, eq(divisions.id, branchDivisions.divisionId)),
        db.select({ branchId: branchRegions.branchId, id: regions.id, name: regions.name, isActive: regions.isActive })
          .from(branchRegions).innerJoin(regions, eq(regions.id, branchRegions.regionId)),
      ]);
      const byBranch = <T extends { branchId: number }>(rows: T[]) => {
        const map: Record<number, T[]> = {};
        for (const r of rows) (map[r.branchId] ||= []).push(r);
        return map;
      };
      const divisionsByBranch = byBranch(branchDivisionRows);
      const regionsByBranch = byBranch(branchRegionRows);
      const sortByName = <T extends { name: string }>(rows: T[]) => rows.sort((a, b) => a.name.localeCompare(b.name));
      const data = {
        divisions: sortByName(divisionRows).map((r) => ({ ...r, is_active: r.isActive })),
        principals: sortByName(principalRows).map((r) => ({ ...r, division_id: r.divisionId, is_active: r.isActive })),
        brands: sortByName(brandRows).map((r) => ({ ...r, principal_id: r.principalId, is_active: r.isActive })),
        regions: sortByName(regionRows).map((r) => ({ ...r, is_active: r.isActive })),
        branches: sortByName(branchRows).map((b) => ({
          ...b,
          region_id: b.regionId,
          is_active: b.isActive,
          divisions: (divisionsByBranch[b.id] || []).map((d) => ({ id: d.id, name: d.name, code: d.code, is_primary: d.isPrimary })),
          regions: regionsByBranch[b.id] || [],
        })),
      };
      masterCache = { data, at: Date.now() };
      return data;
    })
    .post('/divisions', async ({ authUser, body, set }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const validation = validateRequiredString((body as any)?.name, 'Division name', MAX_NAME_LEN);
      if (validation.error) throw badRequest(validation.error);
      const name = validation.value!;
      const color = sanitizeColor((body as any)?.color) ?? await autoDivisionColor();
      if (await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.name, name)).limit(1).then((r) => r[0])) {
        throw conflict('CONFLICT', 'Division name already exists');
      }
      const info = await db.insert(divisions).values({ name, color });
      set.status = 201;
      return { message: 'Division created', division: { id: Number(info[0].insertId), name, color } };
    })
    .patch('/divisions/:id', async ({ authUser, body, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const division = await db.select().from(divisions).where(eq(divisions.id, id)).limit(1).then((r) => r[0]);
      if (!division) throw notFound('Division not found');
      const nextName = input.name === undefined ? division.name : input.name;
      const nextActive = input.is_active === undefined ? division.isActive : (input.is_active ? 1 : 0);
      const nextColor = input.color === undefined
        ? division.color
        : (sanitizeColor(input.color) ?? await autoDivisionColor());
      const nameValidation = validateRequiredString(nextName, 'Division name', MAX_NAME_LEN);
      if (nameValidation.error) throw unprocessable(nameValidation.error);
      const validatedName = nameValidation.value!;
      if (await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.name, validatedName)).limit(2).then((r) => r.find((x) => x.id !== id))) {
        throw conflict('CONFLICT', 'Division name already exists');
      }
      await db.update(divisions).set({ name: validatedName, isActive: nextActive, color: nextColor }).where(eq(divisions.id, id));
      return { message: 'Division updated' };
    })
    .delete('/divisions/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.id, id)).limit(1).then((r) => r[0])) throw notFound('Division not found');
      await db.delete(divisions).where(eq(divisions.id, id));
      return { message: 'Division deleted' };
    })
    .post('/principals', async ({ authUser, body, set }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      const nameValidation = validateRequiredString(input.name, 'Principal name', MAX_NAME_LEN);
      if (nameValidation.error) throw badRequest(nameValidation.error);
      const name = nameValidation.value!;
      const code = sanitizeString(input.code, MAX_CODE_LEN);
      const address = sanitizeAddress(input.address);
      const divisionId = input.division_id ? Number(input.division_id) : null;
      if (divisionId && !await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.id, divisionId)).limit(1).then((r) => r[0])) {
        throw unprocessable('Division not found');
      }
      if (await db.select({ id: principals.id }).from(principals).where(eq(principals.name, name)).limit(1).then((r) => r[0])) {
        throw conflict('CONFLICT', 'Principal name already exists');
      }
      const info = await db.insert(principals).values({ name, code, address, divisionId });
      set.status = 201;
      return { message: 'Principal created', principal: { id: Number(info[0].insertId), name } };
    })
    .patch('/principals/:id', async ({ authUser, body, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const principal = await db.select().from(principals).where(eq(principals.id, id)).limit(1).then((r) => r[0]);
      if (!principal) throw notFound('Principal not found');
      const nextName = input.name === undefined ? principal.name : input.name;
      const nextCode = input.code === undefined ? principal.code : sanitizeString(input.code, MAX_CODE_LEN);
      const nextAddress = input.address === undefined ? principal.address : sanitizeAddress(input.address);
      const nextDivisionId = input.division_id === undefined ? principal.divisionId : (input.division_id ? Number(input.division_id) : null);
      const nextActive = input.is_active === undefined ? principal.isActive : (input.is_active ? 1 : 0);
      const nameValidation = validateRequiredString(nextName, 'Principal name', MAX_NAME_LEN);
      if (nameValidation.error) throw unprocessable(nameValidation.error);
      const validatedName = nameValidation.value!;
      if (nextDivisionId && !await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.id, nextDivisionId)).limit(1).then((r) => r[0])) {
        throw unprocessable('Division not found');
      }
      await db.update(principals).set({ name: validatedName, code: nextCode, address: nextAddress, divisionId: nextDivisionId, isActive: nextActive }).where(eq(principals.id, id));
      return { message: 'Principal updated' };
    })
    .delete('/principals/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: principals.id }).from(principals).where(eq(principals.id, id)).limit(1).then((r) => r[0])) throw notFound('Principal not found');
      await db.delete(principals).where(eq(principals.id, id));
      return { message: 'Principal deleted' };
    })
    .post('/brands', async ({ authUser, body, set }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      const pidRaw = input.principal_id;
      const brandName = input.name;
      if (!pidRaw || !brandName) throw badRequest('Principal ID and brand name required');
      const nameValidation = validateRequiredString(brandName, 'Brand name', MAX_NAME_LEN);
      if (nameValidation.error) throw badRequest(nameValidation.error);
      const validatedName = nameValidation.value!;
      const pid = Number(pidRaw);
      if (!await db.select({ id: principals.id }).from(principals).where(eq(principals.id, pid)).limit(1).then((r) => r[0])) throw notFound('Principal not found');
      const same = await db.select({ id: brands.id, name: brands.name }).from(brands).where(eq(brands.principalId, pid)).then((r) => r.find((b) => b.name === validatedName));
      if (same) throw conflict('CONFLICT', 'Brand name already exists for this principal');
      const info = await db.insert(brands).values({ principalId: pid, name: validatedName });
      set.status = 201;
      return { message: 'Brand created', brand: { id: Number(info[0].insertId), principal_id: pid, name: validatedName } };
    })
    .patch('/brands/:id', async ({ authUser, body, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const { principal_id, name } = input;
      if (principal_id !== undefined && !await db.select({ id: principals.id }).from(principals).where(eq(principals.id, Number(principal_id))).limit(1).then((r) => r[0])) {
        throw notFound('Principal not found');
      }
      const brand = await db.select().from(brands).where(eq(brands.id, id)).limit(1).then((r) => r[0]);
      if (!brand) throw notFound('Brand not found');
      const nextPrincipalId = principal_id === undefined ? brand.principalId : Number(principal_id);
      const nextName = name === undefined ? brand.name : name;
      const nameValidation = validateRequiredString(nextName, 'Brand name', MAX_NAME_LEN);
      if (nameValidation.error) throw unprocessable(nameValidation.error);
      const validatedName = nameValidation.value!;
      const same = await db.select({ id: brands.id, name: brands.name }).from(brands).where(eq(brands.principalId, nextPrincipalId)).then((r) => r.find((b) => b.name === validatedName && b.id !== id));
      if (same) throw conflict('CONFLICT', 'Brand name already exists for this principal');
      await db.update(brands).set({ principalId: nextPrincipalId, name: validatedName }).where(eq(brands.id, id));
      return { message: 'Brand updated' };
    })
    .delete('/brands/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: brands.id }).from(brands).where(eq(brands.id, id)).limit(1).then((r) => r[0])) throw notFound('Brand not found');
      await db.delete(brands).where(eq(brands.id, id));
      return { message: 'Brand deleted' };
    })
    .post('/regions', async ({ authUser, body, set }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const nameValidation = validateRequiredString((body as any)?.name, 'Region name', MAX_NAME_LEN);
      if (nameValidation.error) throw badRequest(nameValidation.error);
      const name = nameValidation.value!;
      if (await db.select({ id: regions.id }).from(regions).where(eq(regions.name, name)).limit(1).then((r) => r[0])) {
        throw conflict('CONFLICT', 'Region name already exists');
      }
      const info = await db.insert(regions).values({ name });
      set.status = 201;
      return { message: 'Region created', region: { id: Number(info[0].insertId), name } };
    })
    .patch('/regions/:id', async ({ authUser, body, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const region = await db.select().from(regions).where(eq(regions.id, id)).limit(1).then((r) => r[0]);
      if (!region) throw notFound('Region not found');
      const nextName = input.name === undefined ? region.name : input.name;
      const nextActive = input.active === undefined ? region.isActive : (input.active ? 1 : 0);
      const nameValidation = validateRequiredString(nextName, 'Region name', MAX_NAME_LEN);
      if (nameValidation.error) throw unprocessable(nameValidation.error);
      const validatedName = nameValidation.value!;
      if (await db.select({ id: regions.id }).from(regions).where(eq(regions.name, validatedName)).then((r) => r.find((x) => x.id !== id))) {
        throw conflict('CONFLICT', 'Region name already exists');
      }
      await db.update(regions).set({ name: validatedName, isActive: nextActive }).where(eq(regions.id, id));
      return { message: 'Region updated' };
    })
    .delete('/regions/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: regions.id }).from(regions).where(eq(regions.id, id)).limit(1).then((r) => r[0])) throw notFound('Region not found');
      await db.delete(regions).where(eq(regions.id, id));
      return { message: 'Region deleted' };
    })
    .post('/branches', async ({ authUser, body, set }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const input = (body || {}) as any;
      const name = sanitizeString(input.name, MAX_NAME_LEN);
      const code = sanitizeString(input.code, MAX_CODE_LEN);
      const address = sanitizeAddress(input.address);
      const city = sanitizeString(input.city, MAX_CITY_LEN);
      const regionId = input.region_id ? Number(input.region_id) : null;
      const divisionIds = toIdArray(input.division_ids);
      const regionIds = toIdArray(input.region_ids);

      if (!name) throw badRequest('Branch name required');
      if (!regionId) throw badRequest('Wilayah/region wajib diisi untuk cabang');
      if (!await db.select({ id: regions.id }).from(regions).where(eq(regions.id, regionId)).limit(1).then((r) => r[0])) throw notFound('Region not found');
      const divCheck = await validateDivisionIds(divisionIds);
      if (!divCheck.valid) throw unprocessable(divCheck.message!);
      const regCheck = await validateRegionIds(regionIds);
      if (!regCheck.valid) throw unprocessable(regCheck.message!);

      const branchId = await db.transaction(async (tx) => {
        const info = await tx.insert(branches).values({ name, code, address, city, regionId });
        const id = Number(info[0].insertId);
        if (divisionIds.length) {
          await tx.insert(branchDivisions).values(divisionIds.map((divId, idx) => ({ branchId: id, divisionId: divId, isPrimary: idx === 0 ? 1 : 0 })));
        }
        if (regionIds.length) {
          await tx.insert(branchRegions).values(regionIds.map((regId) => ({ branchId: id, regionId: regId })));
        }
        return id;
      });

      const divRows = divisionIds.length ? await db.select({ id: divisions.id, name: divisions.name, code: divisions.code }).from(divisions).where(inArray(divisions.id, divisionIds)) : [];
      const regRows = regionIds.length ? await db.select({ id: regions.id, name: regions.name }).from(regions).where(inArray(regions.id, regionIds)) : [];
      clearCriteriaCache(Number(user.id));
      set.status = 201;
      return { message: 'Branch created', branch: { id: branchId, name, code, address, city, region_id: regionId, divisions: divRows, regions: regRows } };
    })
    .patch('/branches/:id', async ({ authUser, body, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      const input = (body || {}) as any;
      const { name, code, address, city, region_id, region_ids, division_ids, active } = input;
      const branch = await db.select().from(branches).where(eq(branches.id, id)).limit(1).then((r) => r[0]);
      if (!branch) throw notFound('Branch not found');
      const nextName = name === undefined ? branch.name : name;
      const nextCode = code === undefined ? branch.code : (code?.trim() || null);
      const nextAddress = address === undefined ? branch.address : (address?.trim() || null);
      const nextCity = city === undefined ? branch.city : (city?.trim() || null);
      const nextRegionId = region_id === undefined ? branch.regionId : Number(region_id);
      const nextActive = active === undefined ? branch.isActive : (active ? 1 : 0);

      if (typeof nextName !== 'string' || !nextName.trim()) throw unprocessable('Branch name required');
      if (!nextRegionId) throw badRequest('Wilayah/region wajib diisi untuk cabang');
      if (!await db.select({ id: regions.id }).from(regions).where(eq(regions.id, nextRegionId)).limit(1).then((r) => r[0])) throw notFound('Region not found');

      await db.update(branches).set({ name: nextName.trim(), code: nextCode, address: nextAddress, city: nextCity, regionId: nextRegionId, isActive: nextActive }).where(eq(branches.id, id));

      let divisionRows: any[] = [];
      if (division_ids !== undefined) {
        const divisionIds = toIdArray(division_ids);
        if (divisionIds.length) {
          const divCheck = await validateDivisionIds(divisionIds);
          if (!divCheck.valid) throw unprocessable(divCheck.message!);
        }
        await db.transaction(async (tx) => {
          await tx.delete(branchDivisions).where(eq(branchDivisions.branchId, id));
          if (divisionIds.length) {
            await tx.insert(branchDivisions).values(divisionIds.map((divId, idx) => ({ branchId: id, divisionId: divId, isPrimary: idx === 0 ? 1 : 0 })));
          }
        });
        divisionRows = divisionIds.length ? await db.select({ id: divisions.id, name: divisions.name, code: divisions.code }).from(divisions).where(inArray(divisions.id, divisionIds)) : [];
      } else {
        divisionRows = await db.select({ id: divisions.id, name: divisions.name, code: divisions.code })
          .from(branchDivisions).innerJoin(divisions, eq(divisions.id, branchDivisions.divisionId)).where(eq(branchDivisions.branchId, id));
      }

      let regionRows: any[] = [];
      if (region_ids !== undefined) {
        const regionIdList = toIdArray(region_ids);
        if (regionIdList.length) {
          const regCheck = await validateRegionIds(regionIdList);
          if (!regCheck.valid) throw unprocessable(regCheck.message!);
        }
        await db.transaction(async (tx) => {
          await tx.delete(branchRegions).where(eq(branchRegions.branchId, id));
          if (regionIdList.length) {
            await tx.insert(branchRegions).values(regionIdList.map((regId) => ({ branchId: id, regionId: regId })));
          }
        });
        regionRows = regionIdList.length ? await db.select({ id: regions.id, name: regions.name }).from(regions).where(inArray(regions.id, regionIdList)) : [];
      } else {
        regionRows = await db.select({ id: regions.id, name: regions.name })
          .from(branchRegions).innerJoin(regions, eq(regions.id, branchRegions.regionId)).where(eq(branchRegions.branchId, id));
      }

      clearCriteriaCache(Number(user.id));
      return { message: 'Branch updated', branch: { id, name: nextName, code: nextCode, address: nextAddress, city: nextCity, region_id: nextRegionId, divisions: divisionRows, regions: regionRows } };
    })
    .delete('/branches/:id', async ({ authUser, params }) => {
      const user = requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: branches.id }).from(branches).where(eq(branches.id, id)).limit(1).then((r) => r[0])) throw notFound('Branch not found');
      await db.delete(branches).where(eq(branches.id, id));
      clearCriteriaCache(Number(user.id));
      return { message: 'Branch deleted' };
    })
    // Salesman dari file upload yang belum ada sebagai jabatan SALES (superadmin saja).
    .get('/unknown-salesmen', async ({ authUser }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const rowsFound = await db.select().from(unknownSalesmen).orderBy(desc(unknownSalesmen.lastSeenAt));
      const unknown_salesmen = rowsFound.map((r) => ({
        id: r.id, name: r.name, code: r.code, person_name: r.personName, wilayah: r.wilayah,
        area_name: r.areaName, branch_name: r.branchName, occurrences: r.occurrences,
        uploaded_by: r.uploadedBy, first_seen_at: r.firstSeenAt, last_seen_at: r.lastSeenAt,
      }));
      return { unknown_salesmen };
    })
    .delete('/unknown-salesmen/:id', async ({ authUser, params }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const id = Number(params.id);
      if (!await db.select({ id: unknownSalesmen.id }).from(unknownSalesmen).where(eq(unknownSalesmen.id, id)).limit(1).then((r) => r[0])) throw notFound('Data salesman tak dikenal tidak ditemukan.');
      await db.delete(unknownSalesmen).where(eq(unknownSalesmen.id, id));
      return { message: 'Deleted' };
    });
}
