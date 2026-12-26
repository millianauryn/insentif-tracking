import { describe, expect, it } from 'bun:test';
import ExcelJS from 'exceljs';
import { parseIncentiveWorkbook, parseIncentiveWorkbookAll, parseWorkbookSheet, previewSheetGrid, divisionFromSalesman } from './excel-import.ts';

// Workbook tiruan berformat sama dengan laporan insentif asli.
function sampleWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.getCell('A1').value = 'PERHITUNGAN  INSENTIVE';
  ws.getCell('A2').value = 'WILAYAH : PALANGKARAYA';
  ws.getCell('A3').value = 'SALESMAN : PBJ-ADITYA';
  ws.getCell('A4').value = 'PRODUK : SSI-SANMAS';
  ws.getCell('A5').value = 'BULAN : SEPTEMBER 2026';
  ws.getCell('A7').value = 'GOLONGAN';
  ws.getCell('B7').value = 'TARGET';
  ws.getCell('A8').value = 'PULAU BARU';
  ws.getCell('A8').fill = { type: 'pattern', pattern: 'solid', fgColor: { theme: 5, tint: 0.4 } as any };
  ws.getCell('A9').value = 'PULAU BARU';
  for (const c of ['B', 'C', 'D', 'E']) ws.getCell(`${c}9`).value = 'PULAU BARU';
  ws.getCell('A10').value = 'PERMEN TANGO';
  ws.getCell('B10').value = 100;
  ws.getCell('C10').value = 120;
  ws.getCell('D10').value = 1.2;
  ws.getCell('E10').value = 'Tercapai';
  ws.getCell('A11').value = 'PERMEN STATION RASA';
  ws.getCell('B11').value = 100;
  ws.getCell('C11').value = 40;
  ws.getCell('D11').value = 2.4412; // pecahan > 2 tetap 244.12%, bukan 2.44
  ws.getCell('E11').value = 'Tercapai';
  ws.getCell('A12').value = 'TOTAL PULAU BARU';
  ws.getCell('A12').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } };
  ws.getCell('B12').value = 200;
  ws.getCell('C12').value = 160;
  ws.getCell('D12').value = 0.8;
  ws.getCell('E12').value = 'Gugur';
  ws.getCell('A13').value = 'T O T A L';
  ws.getCell('A13').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
  ws.getCell('B13').value = 200;
  ws.getCell('C13').value = 160;
  ws.getCell('D13').value = 0.8;
  ws.getCell('E13').value = 'Gugur';
  ws.getCell('A14').value = 'TOTAL DIVISI PULAU BARU';
  ws.getCell('A14').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00B0F0' } };
  ws.getCell('B14').value = 200;
  ws.getCell('C14').value = 160;
  ws.getCell('A15').value = 'KRITERIA';
  ws.getCell('B15').value = 'TARGET';
  ws.getCell('C15').value = 'TERCAPAI';
  ws.getCell('D15').value = 'TERCAPAI';
  ws.getCell('E15').value = 'KET';
  ws.getCell('F15').value = 'INSENTIVE';
  ws.getCell('A16').value = 'KRITERIA';
  ws.getCell('B16').value = 'TARGET';
  ws.getCell('C16').value = 'JUMLAH';
  ws.getCell('D16').value = '%';
  ws.getCell('E16').value = 'KET';
  ws.getCell('F16').value = 'YG DPT';
  ws.getCell('A17').value = ' - EFFECTIVE CALLS';
  ws.getCell('B17').value = 21;
  ws.getCell('C17').value = 21.08;
  ws.getCell('D17').value = 1.003663;
  ws.getCell('E17').value = 'Tercapai';
  ws.getCell('F17').value = 158076.92;
  ws.getCell('A18').value = ' - CALL COMPLIANCE';
  ws.getCell('D18').value = 0.6328125;
  ws.getCell('F19').value = 486819.23;
  return wb;
}

describe('parseIncentiveWorkbook', () => {
  it('membaca header, golongan, kriteria, dan total insentif', () => {
    const p = parseIncentiveWorkbook(sampleWorkbook());
    expect(p.salesman).toBe('PBJ-ADITYA');
    expect(p.wilayah).toBe('PALANGKARAYA');
    expect(p.product).toBe('SSI-SANMAS');
    expect(p.period).toBe('September 2026');

    // Warna fill menentukan jenis: krem=divisi, putih=brand, hijau=principal,
    // kuning=grand total, biru=total divisi.
    const types = p.golongan_rows.map((r) => r.type);
    expect(types).toEqual(['divisi', 'principal', 'brand', 'brand', 'principal', 'total', 'total-divisi']);
    const brand = p.golongan_rows.find((r) => r.label === 'PERMEN TANGO');
    expect(brand).toMatchObject({ type: 'brand', target: 100, achievement: 120, percentage: 120, ket: 'Tercapai' });
    expect(p.golongan_rows.find((r) => r.label === 'PERMEN STATION RASA')?.percentage).toBe(244.12);

    const ec = p.criteria_rows.find((r) => r.label === 'EFFECTIVE CALLS');
    expect(ec).toMatchObject({ target_value: 21, achievement_value: 21.08, percentage_value: 100.37, incentive_amount: 158076.92 });
    const call = p.criteria_rows.find((r) => r.label === 'CALL COMPLIANCE');
    // 0.6328125 -> 63.28125 -> dibulatkan KE ATAS 2 desimal = 63.29
    expect(call).toMatchObject({ target_value: null, achievement_value: null, percentage_value: 63.29 });
    expect(p.insentif_total).toBe(486819.23);
  });
});

describe('divisionFromSalesman', () => {
  it('memetakan prefix PBJ/LIJ/PIJ ke nama divisi perusahaan', () => {
    expect(divisionFromSalesman('PBJ-NAFISAH')).toEqual({ code: 'PBJ', name: 'PULAU BARU JAYA' });
    expect(divisionFromSalesman('LIJ-BUDI PRASETYO')).toEqual({ code: 'LIJ', name: 'LAUT INDAH JAYA' });
    expect(divisionFromSalesman('PIJ-DEWI')).toEqual({ code: 'PIJ', name: 'PULAU INDAH JAYA' });
    expect(divisionFromSalesman('lij-dani')).toEqual({ code: 'LIJ', name: 'LAUT INDAH JAYA' });
    expect(divisionFromSalesman('DANIKA')).toBeNull();
    expect(divisionFromSalesman('LIPB51-AYIK')).toBeNull();
    expect(divisionFromSalesman('')).toBeNull();
    expect(divisionFromSalesman(null)).toBeNull();
  });
});

describe('classifyWorksheet (header SPV file asli)', () => {
  it('JABATAN: SUPERVISOR + NAMA PEJABAT terdeteksi sebagai spv dengan spv_name', () => {
    const wb = sampleWorkbook();
    const ws = wb.getWorksheet('Sheet1')!;
    // Ubah header sales menjadi header SPV seperti file asli.
    ws.getCell('A3').value = 'JABATAN : SUPERVISOR';
    ws.getCell('A4').value = 'NAMA PEJABAT : PUPUT HANDAYANI';
    const all = parseIncentiveWorkbookAll(wb);
    expect(all[0].type).toBe('spv');
    expect(all[0].spv_name).toBe('PUPUT HANDAYANI');
    // Sheet sales biasa tetap sales tanpa spv_name.
    expect(parseIncentiveWorkbookAll(sampleWorkbook())[0]).toMatchObject({ type: 'sales', spv_name: '' });
  });
});

describe('parseWorkbookSheet', () => {
  it('memberikan parse penuh satu sheet dan null untuk nama tak dikenal', () => {
    const wb = sampleWorkbook();
    const s = parseWorkbookSheet(wb, 'Sheet1')!;
    expect(s.type).toBe('sales');
    expect(s.salesman).toBe('PBJ-ADITYA');
    expect(s.golongan_rows.length).toBeGreaterThan(0);
    expect(parseWorkbookSheet(wb, 'TIDAKADA')).toBeNull();
  });
});

describe('previewSheetGrid', () => {
  it('memberikan sel asli dengan warna dan membuang baris/kolom kosong di ujung', () => {
    const wb = sampleWorkbook();
    // Fill argb langsung (fill tema workbook tidak punya argb -> null).
    wb.getWorksheet('Sheet1')!.getCell('A8').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
    // Baris label saja tanpa angka harus disembunyikan dari preview.
    wb.getWorksheet('Sheet1')!.getCell('A30').value = 'BRAND KOSONG TANPA NILAI';
    const rows = previewSheetGrid(wb.getWorksheet('Sheet1')!);
    expect(rows[0].r).toBe(1);
    expect(rows[0].cells[0]).toMatchObject({ v: 'PERHITUNGAN  INSENTIVE' });
    // Baris seksi/total tanpa angka (divisi kosong) ikut disembunyikan.
    expect(rows.some((r) => r.cells.some((c) => c.v === 'PULAU BARU'))).toBe(false);
    // Hanya baris/kolom berisi yang tampil; sel membawa indeks kolom + nilai numerik.
    expect(rows.filter((r) => !r.spacer).every((r) => r.cells.some((c) => c.v || c.c))).toBe(true);
    // Dua baris kosong pemisah tepat sebelum header KRITERIA pertama.
    const spacers = rows.map((r, i) => ({ r, i })).filter((x) => x.r.spacer);
    const kriteriaIdx = rows.findIndex((r) => r.cells.some((c) => c.col === 1 && c.v.trim().toUpperCase() === 'KRITERIA'));
    expect(spacers.length).toBe(2);
    expect(kriteriaIdx).toBeGreaterThan(0);
    expect(spacers.every((s) => s.i === kriteriaIdx - 2 || s.i === kriteriaIdx - 1)).toBe(true);
    const kr = rows[kriteriaIdx].r;
    expect(spacers.map((s) => s.r.r)).toEqual([kr - 2, kr - 1]);
    expect(rows.flatMap((r) => r.cells).some((c) => c.v === 'BRAND KOSONG TANPA NILAI')).toBe(false);
    expect(rows.every((r) => r.cells.every((c) => c.col >= 1 && c.col <= 6))).toBe(true);
    expect(rows.flatMap((r) => r.cells).some((c) => c.n === 100)).toBe(true);
    const maxCols = Math.max(...rows.map((r) => r.cells.length));
    expect(maxCols).toBeLessThanOrEqual(6);
  });
});
