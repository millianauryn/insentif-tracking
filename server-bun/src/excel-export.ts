import ExcelJS from 'exceljs';
import { inArray } from 'drizzle-orm';
import { db } from './db.ts';
import { brands, positions, principals } from './schema.ts';

const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const periodLabel = (value?: string | null): string => {
  const match = /^(\d{4})-(\d{2})$/.exec(value || '');
  if (!match) return value || '-';
  return `${MONTHS[Number(match[2]) - 1] || match[2]} ${match[1]}`;
};

const rangeLabel = (start?: string | null, end?: string | null): string => {
  const a = periodLabel(start);
  const b = periodLabel(end || start);
  return a === b ? a : `${a} s/d ${b}`;
};

export const employeeCode = (position: any, fallback?: string): string => {
  const raw = String(position?.salesCode ?? position?.sales_code ?? fallback ?? '');
  const match = /^([A-Za-z]+)[ -]?(\d+)$/.exec(raw.trim());
  if (!match) return raw || '-';
  return `${match[1].toUpperCase()}-${match[2].padStart(3, '0')}`;
};

const jabatan = (doc: any): string => (doc.doc_kind === 'spv' ? 'Sales Supervisor (SPV)' : 'Sales Executive');

const normalizeLabel = (value: unknown): string =>
  String(value || '').toUpperCase().replace(/[^A-Z0-9 /%]/g, ' ').replace(/\s+/g, ' ').trim();

const findCriteria = (rows: any[], names: string[]): any | null => {
  for (const name of names) {
    const found = rows.find((r) => normalizeLabel(r.label).includes(normalizeLabel(name)));
    if (found) return found;
  }
  return null;
};

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const percentValue = (row: any): number => {
  const raw = row?.percentage_value ?? row?.percentage;
  const n = Number(raw);
  return Number.isFinite(n) ? n / 100 : 0;
};

// Excel treats cell values starting with =, +, -, @ as formulas when opened.
const safeText = <T>(value: T): T | string => {
  if (typeof value === 'string' && /^[=+@-]/.test(value)) return `\t${value}`;
  return value;
};

const THIN = { style: 'thin' as const, color: { argb: 'FFB7C3CE' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const FILL_HEADER = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFE8EEF3' } };
const FILL_TOTAL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF0F4F8' } };

function writeMerged(ws: ExcelJS.Worksheet, row: number, fromCol: number, toCol: number, value: any, styles: Record<string, any> = {}): ExcelJS.Cell {
  ws.mergeCells(row, fromCol, row, toCol);
  const cell = ws.getCell(row, fromCol);
  cell.value = value;
  Object.assign(cell, styles);
  return cell;
}

function styleRow(ws: ExcelJS.Worksheet, row: number, fromCol: number, toCol: number, styles: Record<string, any> = {}): void {
  for (let col = fromCol; col <= toCol; col += 1) {
    Object.assign(ws.getCell(row, col), { border: BORDER, ...styles });
  }
}

function buildDetailSheet(workbook: ExcelJS.Workbook, doc: any, sheetName: string, code: string, positionMaps: { principals: Map<string, string>; brands: Map<string, string> }) {
  const ws = workbook.addWorksheet(sheetName, {
    properties: { defaultRowHeight: 18 },
    pageSetup: { fitToPage: true, fitToWidth: 1 },
  });
  ws.columns = [
    { width: 3 }, { width: 6 }, { width: 24 }, { width: 22 },
    { width: 16 }, { width: 16 }, { width: 15 }, { width: 16 },
  ];
  ws.views = [{ showGridLines: true }];

  const isSpv = doc.doc_kind === 'spv';
  const title = writeMerged(ws, 2, 2, 8, `FORMAT LAPORAN INSENTIF PENJUALAN - ${isSpv ? 'SUPERVISOR (SPV)' : 'SALES'}`);
  title.font = { bold: true, size: 14 };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 30;

  const meta: Array<[number, string, string]> = [
    [4, 'Kode & Nama', `:  ${safeText(code)} - ${safeText(doc.salesman || '-')}`],
    [5, 'Jabatan', `:  ${jabatan(doc)}`],
    [6, 'Produk Pegangan', `:  ${safeText(doc.divisi || doc.product || 'Multi-Principal & All Brand Team')}`],
    [7, 'Periode Bulan', `:  ${safeText(rangeLabel(doc.period, doc.period_end))}`],
  ];
  meta.forEach(([row, label, value]) => {
    const left = ws.getCell(row, 2);
    left.value = label;
    left.font = { bold: true };
    writeMerged(ws, row, 4, 8, value);
  });

  writeMerged(ws, 9, 2, 8, 'I. GOLONGAN (PENCAPAIAN BRAND & PRINCIPAL)').font = { bold: true };
  const header = ['No', 'Principal', 'Brand', 'Target (%)', 'Pencapaian (%)', 'Keterangan'];
  header.forEach((text, i) => { ws.getCell(10, i + 2).value = text; });
  writeMerged(ws, 10, 7, 8, 'Keterangan');
  styleRow(ws, 10, 2, 8, { font: { bold: true }, fill: FILL_HEADER, alignment: { horizontal: 'center' } });

  const brandRows = (doc.golongan_rows || []).filter((r: any) => {
    const label = String(r.label || '').toUpperCase();
    return !r.is_group && !label.startsWith('TOTAL') && !label.startsWith('DIVISI') && !label.startsWith('GROUP');
  });
  let principalName = '-';
  brandRows.forEach((row: any, index: number) => {
    const excelRow = 11 + index;
    const pid = row.principal_id ? String(row.principal_id) : '';
    if (pid && positionMaps.principals.has(pid)) principalName = positionMaps.principals.get(pid) as string;
    const brandId = row.brand_id ? String(row.brand_id) : '';
    const brandName = (brandId && positionMaps.brands.get(brandId)) || row.label || '-';
    ws.getCell(excelRow, 2).value = index + 1;
    ws.getCell(excelRow, 3).value = safeText(principalName);
    ws.getCell(excelRow, 4).value = safeText(brandName);
    // Nominal Rp apa adanya; persen dihitung dari F/E.
    ws.getCell(excelRow, 5).value = num(row.target);
    ws.getCell(excelRow, 6).value = num(row.achievement);
    ws.getCell(excelRow, 5).numFmt = '#,##0';
    ws.getCell(excelRow, 6).numFmt = '#,##0';
    ws.getCell(excelRow, 7).value = {
      formula: `IF(E${excelRow}=0,0,F${excelRow}/E${excelRow})`,
    };
    ws.getCell(excelRow, 7).numFmt = '0%';
    ws.getCell(excelRow, 8).value = {
      formula: `IF(G${excelRow}>=1,"TERCAPAI",IF(G${excelRow}<0.5,"GUGUR (<50%)","GUGUR"))`,
    };
    styleRow(ws, excelRow, 2, 8);
  });

  const brandCount = brandRows.length;
  const firstBrandRow = 11;
  const lastBrandRow = 10 + brandCount;
  const totalRow = 11 + brandCount;
  writeMerged(ws, totalRow, 2, 4, 'TOTAL GOLONGAN (RATA-RATA PENCAPAIAN)');
  ws.getCell(totalRow, 5).value = brandCount ? { formula: `AVERAGE(E${firstBrandRow}:E${lastBrandRow})` } : 0;
  ws.getCell(totalRow, 6).value = brandCount ? { formula: `AVERAGE(F${firstBrandRow}:F${lastBrandRow})` } : 0;
  ws.getCell(totalRow, 5).numFmt = '#,##0';
  ws.getCell(totalRow, 6).numFmt = '#,##0';
  ws.getCell(totalRow, 7).value = { formula: `IF(E${totalRow}=0,0,F${totalRow}/E${totalRow})` };
  ws.getCell(totalRow, 7).numFmt = '0%';
  writeMerged(ws, totalRow, 8, 8, { formula: `IF(G${totalRow}>=1,"TERCAPAI","GUGUR")` });
  styleRow(ws, totalRow, 2, 8, { font: { bold: true }, fill: FILL_TOTAL });

  const criteriaTitle = totalRow + 2;
  const criteriaHeader = criteriaTitle + 1;
  writeMerged(ws, criteriaTitle, 2, 8, 'II. KRITERIA PENILAIAN INSENTIF').font = { bold: true };
  ['No', 'Kriteria', '', 'Target', 'Pencapaian', '% Tercapai', 'Keterangan'].forEach((text, i) => {
    ws.getCell(criteriaHeader, i + 2).value = text;
  });
  writeMerged(ws, criteriaHeader, 3, 4, 'Kriteria');
  styleRow(ws, criteriaHeader, 2, 8, { font: { bold: true }, fill: FILL_HEADER, alignment: { horizontal: 'center' } });

  const criteria = doc.criteria_rows || [];
  const ec = findCriteria(criteria, ['EFFECTIVE CALLS']);
  const item = findCriteria(criteria, ['ITEM / FAKTOR', 'ITEM / FAKTUR']);
  const langganan = findCriteria(criteria, ['LANGGANAN TRANSAKSI']);
  const golProduk = findCriteria(criteria, ['GOLONGAN PRODUK']);
  const gugur = findCriteria(criteria, ['GUGUR KURANG DARI 50%', 'GOL YG GUGUR']);
  const call = findCriteria(criteria, ['CALL COMPLIANCE']);

  const criteriaSpecs: Array<Record<string, any>> = [
    { label: 'EFFECTIVE CALLS', target: num(ec?.target_value), achievement: num(ec?.achievement_value), kind: 'ratio' },
    { label: 'ITEM / FAKTUR', target: num(item?.target_value), achievement: num(item?.achievement_value), kind: 'ratio' },
    { label: 'LANGGANAN TRANSAKSI', target: num(langganan?.target_value), achievement: num(langganan?.achievement_value), kind: 'ratio' },
    { label: 'TOTAL OMZET', target: { formula: `E${totalRow}` }, achievement: { formula: `F${totalRow}` }, kind: 'omzet' },
    { label: 'GOLONGAN PRODUK', target: '-', achievement: '-', kind: 'golProduk' },
    { label: 'GOL YG GUGUR KURANG DARI 50%', target: 0, achievement: '-', kind: 'gugur' },
    { label: 'CALL COMPLIANCE', target: '-', achievement: '-', kind: 'call', value: percentValue(call) },
  ];

  criteriaSpecs.forEach((spec, index) => {
    const row = criteriaHeader + 1 + index;
    ws.getCell(row, 2).value = index + 1;
    writeMerged(ws, row, 3, 4, spec.label);
    ws.getCell(row, 5).value = spec.target;
    ws.getCell(row, 6).value = spec.achievement;

    if (spec.kind === 'ratio') {
      ws.getCell(row, 7).value = { formula: `IF(E${row}=0,0,F${row}/E${row})` };
    } else if (spec.kind === 'omzet') {
      ws.getCell(row, 7).value = { formula: `IF(E${row}=0,0,F${row}/E${row})` };
    } else if (spec.kind === 'golProduk') {
      ws.getCell(row, 5).value = brandCount ? { formula: `COUNTA(D${firstBrandRow}:D${lastBrandRow})` } : 0;
      ws.getCell(row, 6).value = brandCount ? { formula: `COUNTIF(G${firstBrandRow}:G${lastBrandRow},">=1")` } : 0;
      ws.getCell(row, 7).value = { formula: `IF(E${row}=0,0,F${row}/E${row})` };
    } else if (spec.kind === 'gugur') {
      ws.getCell(row, 6).value = brandCount ? { formula: `COUNTIF(G${firstBrandRow}:G${lastBrandRow},"<0.5")` } : 0;
      ws.getCell(row, 7).value = { formula: `IF(E${row}=0,IF(F${row}=0,1,0),F${row}/E${row})` };
    } else {
      ws.getCell(row, 7).value = spec.value;
    }

    ws.getCell(row, 7).numFmt = '0.0%';
    ws.getCell(row, 8).value = { formula: `IF(G${row}>=1,"TERCAPAI","GUGUR")` };
    styleRow(ws, row, 2, 8);
  });

  const noteRow = criteriaHeader + 9;
  writeMerged(ws, noteRow, 2, 8, 'Catatan: Pada Golongan, Target selalu 100% dan Pencapaian langsung dibandingkan ke Keterangan. Pada Kriteria, Total Omzet bertarget 100% dan persentasenya diisi langsung pada kolom % Tercapai.').font = { italic: true, size: 9 };

  return {
    sheetName,
    totalRow,
    criteriaStart: criteriaHeader + 1,
    criteriaEnd: criteriaHeader + 7,
  };
}

export type ExportContext = {
  principals: Map<string, string>;
  brands: Map<string, string>;
  positionById: Map<string, any>;
  positionByName: Map<string, any>;
};

// Ambil peta referensi dari DB (dipanggil di thread utama; hasil konteks
// diteruskan ke worker pembangun workbook).
export async function resolveExportContext(documents: any[]): Promise<ExportContext> {

  const refPrincipalIds = new Set<number>();
  const refBrandIds = new Set<number>();
  const refPositionIds = new Set<number>();
  for (const doc of documents) {
    if (doc.position_id) refPositionIds.add(Number(doc.position_id));
    if (doc.salesman_position_id) refPositionIds.add(Number(doc.salesman_position_id));
    for (const row of doc.golongan_rows || []) {
      if (row.principal_id) refPrincipalIds.add(Number(row.principal_id));
      if (row.brand_id) refBrandIds.add(Number(row.brand_id));
    }
  }

  const principalRows = refPrincipalIds.size
    ? await db.select({ id: principals.id, name: principals.name }).from(principals).where(inArray(principals.id, [...refPrincipalIds]))
    : [];
  const brandRows = refBrandIds.size
    ? await db.select({ id: brands.id, name: brands.name }).from(brands).where(inArray(brands.id, [...refBrandIds]))
    : [];
  const principalsMap = new Map(principalRows.map((r) => [String(r.id), r.name]));
  const brandsMap = new Map(brandRows.map((r) => [String(r.id), r.name]));
  const positionMaps = { principals: principalsMap, brands: brandsMap };

  const positionRows = refPositionIds.size
    ? await db.select({ id: positions.id, name: positions.name, salesCode: positions.salesCode, positionType: positions.positionType })
      .from(positions).where(inArray(positions.id, [...refPositionIds]))
    : [];
  const positionById = new Map<string, any>(positionRows.map((p) => [String(p.id), p]));
  const positionByName = new Map<string, any>([...positionById.values()].map((p: any) => [String(p.name).toUpperCase(), p]));
  return { principals: principalsMap, brands: brandsMap, positionById, positionByName };
}

export async function buildExportWorkbook(documents: any[]): Promise<ExcelJS.Workbook> {
  const ctx = await resolveExportContext(documents);
  return buildExportWorkbookFromData(documents, ctx);
}

// Pembangunan workbook murni dari data + konteks (aman di worker thread).
export function buildExportWorkbookFromData(documents: any[], ctx: ExportContext): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Insetive Tracking';
  workbook.calcProperties.fullCalcOnLoad = true;
  const { positionById, positionByName } = ctx;
  const positionMaps = { principals: ctx.principals, brands: ctx.brands };

  const meta: Array<{ doc: any; sheetName: string; code: string; position?: any }> = [];
  documents.forEach((doc, index) => {
    const position = positionById.get(String(doc.position_id || doc.salesman_position_id))
      || positionByName.get(String(doc.salesman || '').toUpperCase());
    const prefix = doc.doc_kind === 'spv' ? 'SPV' : 'Sales';
    const sheetName = `${prefix}_${index + 1}`.slice(0, 31);
    const code = employeeCode(position, `${prefix === 'SPV' ? 'SPV' : 'SLS'}${String(index + 1).padStart(3, '0')}`);
    meta.push({ doc, sheetName, code, position });
  });

  const ws = workbook.addWorksheet('Rekap_Insentif', { properties: { defaultRowHeight: 18 } });
  ws.columns = [
    { width: 3 }, { width: 6 }, { width: 12 }, { width: 24 }, { width: 24 },
    { width: 15 }, { width: 14 }, { width: 14 }, { width: 17 },
    { width: 16 }, { width: 15 }, { width: 17 }, { width: 18 },
  ];
  const title = writeMerged(ws, 2, 2, 13, 'REKAPITULASI PENCAPAIAN INSENTIF SALES & SUPERVISOR (SPV)');
  title.font = { bold: true, size: 15 };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 30;

  const start = documents.reduce((min, d) => (!min || d.period < min ? d.period : min), '');
  const end = documents.reduce((max, d) => {
    const value = d.period_end || d.period;
    return !max || value > max ? value : max;
  }, '');
  writeMerged(ws, 3, 2, 13, `Periode: ${rangeLabel(start, end)}  |  Otomatis terhubung dengan masing-masing sheet Sales & SPV`).font = { italic: true };

  const rekapHeader = ['No', 'Kode', 'Nama Sales / SPV', 'Jabatan', 'Total Golongan (%)', 'EC (%)', 'Item/Faktur (%)', 'Langganan Trx (%)', 'Total Omzet (%)', 'Gol. Produk (%)', 'Gol. Gugur <50% (%)', 'Call Compliance'];
  rekapHeader.forEach((text, i) => { ws.getCell(5, i + 2).value = text; });
  styleRow(ws, 5, 2, 13, { font: { bold: true }, fill: FILL_HEADER, alignment: { horizontal: 'center', wrapText: true } });
  ws.getRow(5).height = 32;

  const details = meta.map(({ doc, sheetName, code }) => buildDetailSheet(workbook, doc, sheetName, code, positionMaps));

  details.forEach((detail, index) => {
    const row = 6 + index;
    const { doc, code } = meta[index];
    ws.getCell(row, 2).value = index + 1;
    ws.getCell(row, 3).value = safeText(code);
    ws.getCell(row, 4).value = safeText(doc.salesman || '-');
    ws.getCell(row, 5).value = jabatan(doc);
    ws.getCell(row, 6).value = { formula: `'${detail.sheetName}'!F${detail.totalRow}` };
    for (let offset = 0; offset < 7; offset += 1) {
      ws.getCell(row, 7 + offset).value = { formula: `'${detail.sheetName}'!G${detail.criteriaStart + offset}` };
    }
    for (let col = 6; col <= 13; col += 1) ws.getCell(row, col).numFmt = '0.0%';
    styleRow(ws, row, 2, 13);
  });

  return workbook;
}
