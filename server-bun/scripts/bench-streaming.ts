// Prototipe streaming ExcelJS vs load DOM: ukur waktu baca file asli penuh.
// Keputusan integrasi hanya bila streaming jelas lebih cepat DAN parser bisa
// membaca baris yang sama (fill/formula) tanpa selisih nilai.
import ExcelJS from 'exceljs';
import { parseIncentiveWorkbookAll } from '../src/excel-import.ts';

const file = process.argv[2] || 'C:/Users/pbj/AppData/Local/Temp/opencode/09-insentif-september.xlsx';
const data = await (await import('node:fs/promises')).readFile(file);

// DOM load (jalur sekarang).
{
  const t0 = performance.now();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(data) as any);
  const t1 = performance.now();
  const sheets = parseIncentiveWorkbookAll(wb);
  const t2 = performance.now();
  console.log(`DOM:    load ${(t1 - t0).toFixed(0)}ms parse ${(t2 - t1).toFixed(0)}ms total ${(t2 - t0).toFixed(0)}ms sheets=${sheets.length}`);
}

// Streaming reader: hitung baris/sel semua sheet (styles di-cache agar fill terbaca).
{
  const t0 = performance.now();
  const reader = new (ExcelJS.stream.xlsx.WorkbookReader)(file, {
    worksheets: 'emit',
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'cache',
    entries: 'emit',
  });
  let sheetCount = 0;
  let rowCount = 0;
  let cellCount = 0;
  let firstCells: string[] = [];
  for await (const ws of reader) {
    sheetCount += 1;
    for await (const row of ws) {
      rowCount += 1;
      const values = (row.values as any[]) || [];
      cellCount += values.length;
      if (sheetCount === 1 && rowCount <= 3 && !firstCells.length) {
        firstCells = values.slice(1, 4).map((v) => String(v ?? '').slice(0, 30));
      }
    }
  }
  const t1 = performance.now();
  console.log(`STREAM: total ${(t1 - t0).toFixed(0)}ms sheets=${sheetCount} rows=${rowCount} cells=${cellCount}`);
  console.log(`STREAM sampel baris pertama sheet 1: ${JSON.stringify(firstCells)}`);
  void data;
}
