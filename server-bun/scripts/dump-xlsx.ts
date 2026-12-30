// Dump cepat isi workbook untuk melihat struktur sebelum import.
import ExcelJS from 'exceljs';

const file = process.argv[2];
if (!file) throw new Error('pakai: bun scripts/dump-xlsx.ts "<path.xlsx>"');

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);

console.log('sheets:', wb.worksheets.map((w) => `${w.name}(${w.rowCount}x${w.columnCount})`).join(', '));
for (const ws of wb.worksheets) {
  console.log(`\n=== ${ws.name} (${ws.rowCount} baris, ${ws.columnCount} kolom) ===`);
  const shown = Math.min(ws.rowCount, 25);
  for (let r = 1; r <= shown; r += 1) {
    const vals: string[] = [];
    for (let c = 1; c <= Math.min(ws.columnCount, 14); c += 1) {
      const cell = ws.getRow(r).getCell(c);
      const v = cell.value;
      let text = '';
      if (v === null || v === undefined) text = '';
      else if (typeof v === 'object' && 'richText' in (v as any)) text = (v as any).richText.map((x: any) => x.text).join('');
      else if (typeof v === 'object' && 'text' in (v as any)) text = String((v as any).text);
      else if (v instanceof Date) text = v.toISOString().slice(0, 10);
      else text = String(v);
      vals.push(text.trim());
    }
    console.log(`${String(r).padStart(3)} | ${vals.join(' | ')}`);
  }
  if (ws.rowCount > shown) console.log(`... (${ws.rowCount - shown} baris lagi)`);
}
