const ExcelJS = require('exceljs');
const path = require('path');
const Database = require('better-sqlite3');

const SRC = 'C:/Users/pbj/Downloads/data sales, spv, dan cabang (2).xlsx';
const db = new Database(path.join(__dirname, '..', 'data', 'incentive.sqlite'));
db.pragma('foreign_keys = ON');

async function main() {
  console.log('=== DELETING ALL PAST DATA ===');

  db.prepare('DELETE FROM sessions').run();
  db.prepare('DELETE FROM audit_logs').run();
  db.prepare('DELETE FROM document_criteria_rows').run();
  db.prepare('DELETE FROM golongan_rows').run();
  db.prepare('DELETE FROM incentive_documents').run();
  db.prepare('DELETE FROM position_criteria').run();
  db.prepare('DELETE FROM position_branches').run();
  db.prepare('DELETE FROM positions').run();
  db.prepare('DELETE FROM user_branches').run();
  db.prepare('DELETE FROM users').run();
  db.prepare('DELETE FROM branches').run();
  db.prepare('DELETE FROM document_formats').run();
  db.prepare('DELETE FROM regions').run();

  console.log('All data deleted.');

  // ---- Phase 1: Read Excel ----
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(SRC);
  const ws = wb.getWorksheet(1);

  const rows = [];
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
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
  console.log(`Excel rows: ${rows.length}`);

  // ---- Phase 2: Create Regions ----
  const regionNames = ['KALIMANTAN SELATAN', 'KALIMANTAN TIMUR', 'KALIMANTAN TENGAH', 'KALIMANTAN UTARA'];
  const regionMap = new Map();
  for (const name of regionNames) {
    const info = db.prepare('INSERT INTO regions (name, is_active) VALUES (?, 1)').run(name);
    regionMap.set(name, info.lastInsertRowid);
    console.log(`Region: ${name} (id ${info.lastInsertRowid})`);
  }

  const areaToRegionId = {
    'KALSEL': regionMap.get('KALIMANTAN SELATAN'),
    'KALTIM': regionMap.get('KALIMANTAN TIMUR'),
    'KALTENG': regionMap.get('KALIMANTAN TENGAH'),
    'KALTARA': regionMap.get('KALIMANTAN UTARA'),
  };

  // ---- Phase 3: Collect all SPV names from column 4 ----
  const spvNames = [...new Set(rows.map(r => r.spvName).filter(Boolean))];
  console.log(`Unique SPV names from column 4: ${spvNames.length}`);

  // ---- Phase 3b: Determine branch code per row based on AREA ----
  // Column mapping by area:
  // KALSEL -> column 6, KALTENG -> column 8, KALTARA -> column 10, KALTIM -> column 12
  const areaToBranchCol = {
    'KALSEL': 6,
    'KALTENG': 8,
    'KALTARA': 10,
    'KALTIM': 12,
  };

  // Get branch code from correct column based on area
  function getBranchCode(row) {
    const col = areaToBranchCol[row.area];
    if (!col) return row.companyCode;
    const val = String(row.getCellExcel ? row.getCellExcel(col) : '').trim();
    return val || row.companyCode;
  }

  // Since we already read rows, we need to re-read with column access.
  // Let's re-read rows with cell objects.
  const rowsWithCells = [];
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    const empId = row.getCell(1).value;
    const empName = row.getCell(3).value;
    const spvName = row.getCell(4).value;
    const area = row.getCell(5).value;
    if (!empId && !empName) return;
    rowsWithCells.push({
      rowNum,
      empId: String(empId || '').trim(),
      companyCode: String(row.getCell(2).value || '').trim(),
      empName: String(empName || '').trim(),
      spvName: String(spvName || '').trim(),
      area: String(area || '').trim(),
      row,
    });
  });

  // Map area to branch code
  const rowToBranchCode = new Map();
  for (const r of rowsWithCells) {
    const col = areaToBranchCol[r.area];
    if (col) {
      const cellVal = String(r.row.getCell(col).value || '').trim();
      if (cellVal && !cellVal.toUpperCase().includes('COMPANY') && !cellVal.toUpperCase().includes('CITY')) {
        rowToBranchCode.set(r.rowNum, cellVal);
      } else {
        rowToBranchCode.set(r.rowNum, r.companyCode);
      }
    } else {
      rowToBranchCode.set(r.rowNum, r.companyCode);
    }
  }

  // ---- Phase 4: Create Branches (31, exclude UNI HOREKA and UNILEVER) ----
  const excludedCodes = new Set(['UNI HOREKA', 'UNILEVER']);
  const allBranchCodes = [...new Set([...rowsWithCells.map(r => r.companyCode), ...rowsWithCells.map(r => rowToBranchCode.get(r.rowNum))].filter(Boolean))]
    .filter(code => !excludedCodes.has(code));

  console.log('Unique branch codes from all columns:', allBranchCodes.length);
  console.log([...allBranchCodes].sort().join(', '));

  const branchMap = new Map(); // code -> id
  for (const code of allBranchCodes.sort()) {
    // Determine region from first occurrence in Excel
    let regionId = regionMap.get('KALIMANTAN SELATAN'); // default
    for (const r of rowsWithCells) {
      if (r.companyCode === code || rowToBranchCode.get(r.rowNum) === code) {
        regionId = areaToRegionId[r.area] || regionMap.get('KALIMANTAN SELATAN');
        break;
      }
    }
    const info = db.prepare('INSERT INTO branches (name, code, region_id, is_active) VALUES (?, ?, ?, 1)').run(code, code, regionId);
    branchMap.set(code, info.lastInsertRowid);
  }
  console.log(`Branches created: ${branchMap.size}`);

  // ---- Phase 5: Create Positions ----
  // SPV names from column 4 are SPV positions
  // Names with (BM) are BM positions
  // Others are SALES
  const allNames = [...new Set([...rowsWithCells.map(r => r.empName), ...rowsWithCells.map(r => r.spvName)].filter(Boolean))];

  function guessPositionType(name) {
    const upper = name.toUpperCase();
    if (upper.includes('(BM)')) return 'BM';
    if (spvNames.includes(name)) return 'SPV';
    return 'SALES';
  }

  const positionMap = new Map(); // name -> {id, code, type}
  const insertPosition = db.prepare('INSERT INTO positions (name, sales_code, position_type, active) VALUES (?, ?, ?, 1)');

  for (const name of allNames) {
    const row = rowsWithCells.find(r => r.empName === name);
    const salesCode = row ? row.empId : null;
    const type = guessPositionType(name);
    const info = insertPosition.run(name, salesCode, type);
    positionMap.set(name, { id: info.lastInsertRowid, code: salesCode, type });
  }
  console.log(`Positions created: ${allNames.length}`);

  // Count by type
  const spvCount = allNames.filter(n => guessPositionType(n) === 'SPV').length;
  const bmCount = allNames.filter(n => guessPositionType(n) === 'BM').length;
  const salesCount = allNames.filter(n => guessPositionType(n) === 'SALES').length;
  console.log(`  SPV: ${spvCount}, BM: ${bmCount}, SALES: ${salesCount}`);

  // ---- Phase 6: Set parent links ----
  const updateParent = db.prepare('UPDATE positions SET parent_position_id = ? WHERE id = ?');
  for (const r of rowsWithCells) {
    if (!r.spvName) continue;
    const child = positionMap.get(r.empName);
    const parent = positionMap.get(r.spvName);
    if (!child || !parent || child.id === parent.id) continue;
    updateParent.run(parent.id, child.id);
  }

  // ---- Phase 7: Link positions to branches ----
  const linkBranch = db.prepare('INSERT OR IGNORE INTO position_branches (position_id, branch_id) VALUES (?, ?)');
  for (const r of rowsWithCells) {
    const pos = positionMap.get(r.empName);
    const branchCode = rowToBranchCode.get(r.rowNum) || r.companyCode;
    const branchId = branchMap.get(branchCode);
    if (!pos || !branchId) continue;
    linkBranch.run(pos.id, branchId);
  }

  // ---- Phase 8: Create default document formats ----
  db.prepare("INSERT OR IGNORE INTO document_formats (name, version, active) VALUES ('Default', '1', 1)").run();
  db.prepare("INSERT OR IGNORE INTO document_formats (name, version, active) VALUES ('Sales', '1', 1)").run();
  db.prepare("INSERT OR IGNORE INTO document_formats (name, version, active) VALUES ('SPV', '1', 1)").run();

  // ---- Phase 9: Create default criteria ----
  const insertCrit = db.prepare('INSERT OR IGNORE INTO criteria_definitions (label, target_unit, sort_order) VALUES (?, ?, ?)');
  insertCrit.run('EFFECTIVE CALLS', 'calls', 1);
  insertCrit.run('ITEM / FAKTOR', 'items', 2);
  insertCrit.run('LANGGANAN TRANSAKSI', 'transactions', 3);
  insertCrit.run('TOTAL OMZET', 'Rp', 4);
  insertCrit.run('GOLONGAN PRODUK', 'products', 5);
  insertCrit.run('GOL YG GUGUR KURANG DARI 50%', 'count', 6);
  insertCrit.run('CALL COMPLIANCE', '%', 7);

  // ---- Phase 10: Create superadmin ----
  const crypto = require('crypto');
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync('superadmin123', salt, 64).toString('hex');
  const passwordHash = salt + ':' + derivedKey;
  db.prepare("INSERT OR IGNORE INTO users (username, password_hash, role, created_by, active) VALUES (?, ?, 'superadmin', NULL, 1)").run('superadmin', passwordHash);

  const regionCount = regionNames.length;
  const branchCount = branchMap.size;
  const positionCount = allNames.length;

  db.close();
  console.log('\n=== SYNC COMPLETE ===');
  console.log('Regions:', regionCount);
  console.log('Branches:', branchCount);
  console.log('Positions:', positionCount);
  console.log('Superadmin: superadmin / superadmin123');
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});