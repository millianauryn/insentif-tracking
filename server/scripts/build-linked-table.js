const ExcelJS = require('exceljs');
const path = require('path');

const SRC = 'C:/Users/pbj/Downloads/data sales, spv, dan cabang (1).xlsx';
const OUT = 'C:/Users/pbj/Downloads/data sales, spv, dan cabang - LINKED.xlsx';

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(SRC);

  const ws = wb.getWorksheet(1);

  // Parse rows: Employee ID | Company Code | Employee Name | SPV Name | AREA | ...
  const rows = [];
  let header = null;
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) {
      header = row.values.slice(1);
      return;
    }
    const empId = row.getCell(1).value;
    const companyCode = row.getCell(2).value;
    const empName = row.getCell(3).value;
    const spvName = row.getCell(4).value;
    const area = row.getCell(5).value;
    if (!empId && !empName) return;
    rows.push({
      empId: String(empId || '').trim(),
      companyCode: String(companyCode || '').trim(),
      empName: String(empName || '').trim(),
      spvName: String(spvName || '').trim(),
      area: String(area || '').trim(),
    });
  });

  // Build hierarchy: Region -> Cabang -> Sales -> SPV
  const regionMap = new Map(); // region -> Map(cabang -> Map(sales -> Set(spv)))
  for (const r of rows) {
    if (!r.area || !r.companyCode || !r.empName) continue;
    let cabangMap = regionMap.get(r.area);
    if (!cabangMap) { cabangMap = new Map(); regionMap.set(r.area, cabangMap); }
    let salesMap = cabangMap.get(r.companyCode);
    if (!salesMap) { salesMap = new Map(); cabangMap.set(r.companyCode, salesMap); }
    let spvSet = salesMap.get(r.empName);
    if (!spvSet) { spvSet = new Set(); salesMap.set(r.empName, spvSet); }
    if (r.spvName) spvSet.add(r.spvName);
  }

  // Collect unique sorted values
  const regions = [...regionMap.keys()].sort();
  const cabangs = new Set();
  const sales = new Set();
  const spvs = new Set();
  for (const [area, cabangMap] of regionMap) {
    for (const [cabang, salesMap] of cabangMap) {
      cabangs.add(cabang);
      for (const [s, spvSet] of salesMap) {
        sales.add(s);
        for (const spv of spvSet) spvs.add(spv);
      }
    }
  }

  // Build flat linked rows: Region | Cabang | Sales | SPV
  const linkedRows = [];
  for (const area of regions) {
    const cabangMap = regionMap.get(area);
    for (const [cabang, salesMap] of cabangMap) {
      for (const [s, spvSet] of salesMap) {
        const spvList = [...spvSet].sort();
        if (spvList.length === 0) {
          linkedRows.push([area, cabang, s, '']);
        } else {
          for (const spv of spvList) {
            linkedRows.push([area, cabang, s, spv]);
          }
        }
      }
    }
  }

  // Create output workbook
  const out = new ExcelJS.Workbook();
  const outWs = out.addWorksheet('Linked Data');

  // Header
  outWs.getCell('A1').value = 'REGION (AREA)';
  outWs.getCell('B1').value = 'CABANG';
  outWs.getCell('C1').value = 'SALES';
  outWs.getCell('D1').value = 'SPV';
  outWs.getRow(1).font = { bold: true };
  outWs.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } };

  // Data rows with left-to-right links
  let r = 2;
  for (const [area, cabang, s, spv] of linkedRows) {
    const row = outWs.getRow(r);
    row.getCell('A').value = area;
    row.getCell('B').value = cabang;
    row.getCell('C').value = s;
    row.getCell('D').value = spv;

    // Hyperlink: Cabang -> filter by region (left)
    // Hyperlink: Sales -> filter by cabang (left)
    // Hyperlink: SPV -> filter by sales (left)
    r++;
  }

  outWs.getColumn('A').width = 20;
  outWs.getColumn('B').width = 20;
  outWs.getColumn('C').width = 30;
  outWs.getColumn('D').width = 30;

  // Freeze header
  outWs.freezePanes = 'A2';

  await out.xlsx.writeFile(OUT);
  console.log('Linked table written to:', OUT);
  console.log('Total linked rows:', linkedRows.length);
  console.log('Regions:', regions.length);
  console.log('Cabangs:', cabangs.size);
  console.log('Sales:', sales.size);
  console.log('SPVs:', spvs.size);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});