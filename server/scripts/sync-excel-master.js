const ExcelJS = require('exceljs');
const path = require('path');
const Database = require('better-sqlite3');

const SRC = 'C:/Users/pbj/Downloads/data sales, spv, dan cabang (2).xlsx';
const db = new Database(path.join(__dirname, '..', 'data', 'incentive.sqlite'));

db.pragma('foreign_keys = ON');

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(SRC);
  const ws = wb.getWorksheet(1);

  // ---- Phase 1: Collect unique data from Excel ----
  const rows = [];
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return; // header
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

  console.log(`Total rows from Excel: ${rows.length}`);

  // ---- Phase 2: Sync Regions ----
  const regionsInExcel = [...new Set(rows.map(r => r.area).filter(Boolean))];
  console.log('Regions in Excel:', regionsInExcel);
  const dbRegions = db.prepare('SELECT id, name FROM regions').all();
  const regionMap = new Map(dbRegions.map(r => [r.name, r.id]));
  for (const name of regionsInExcel) {
    if (!regionMap.has(name)) {
      const info = db.prepare('INSERT INTO regions (name, is_active) VALUES (?, 1)').run(name);
      regionMap.set(name, info.lastInsertRowid);
      console.log(`Created region: ${name} (id ${info.lastInsertRowid})`);
    }
  }

  // ---- Phase 3: Sync Branches ----
  // Company codes from column 2 (e.g. PBM2, CNS, BSJ, KNU, etc.)
  const companyCodes = [...new Set(rows.map(r => r.companyCode).filter(Boolean))];
  console.log('Unique company codes:', companyCodes.length);

  const dbBranches = db.prepare('SELECT id, name, code FROM branches').all();
  const branchByCode = new Map(dbBranches.map(b => [b.code, b]));
  const branchByName = new Map(dbBranches.map(b => [b.name, b]));

  // Determine region for each company code from Excel (first occurrence)
  const codeToRegion = new Map();
  for (const r of rows) {
    if (r.companyCode && r.area && !codeToRegion.has(r.companyCode)) {
      codeToRegion.set(r.companyCode, r.area);
    }
  }

  for (const code of companyCodes) {
    const regionName = codeToRegion.get(code);
    const regionId = regionName ? regionMap.get(regionName) : null;

    if (branchByCode.has(code)) {
      // Update existing branch's region if needed
      const b = branchByCode.get(code);
      if (regionId && b.region_id !== regionId) {
        db.prepare('UPDATE branches SET region_id = ? WHERE id = ?').run(regionId, b.id);
        console.log(`Updated branch ${code} region -> ${regionName}`);
      }
    } else {
      // Create new branch - use company code as name
      const info = db.prepare('INSERT INTO branches (name, code, region_id, is_active) VALUES (?, ?, ?, 1)').run(code, code, regionId);
      console.log(`Created branch: ${code} (id ${info.lastInsertRowid}, region ${regionName})`);
    }
  }

  // ---- Phase 4: Sync Positions (Sales & SPV/BM) ----
  // Collect all unique names: sales employees + SPV names
  const allNames = [...new Set([...rows.map(r => r.empName), ...rows.map(r => r.spvName)].filter(Boolean))];
  console.log('Unique positions (sales + SPV):', allNames.length);

  // First pass: create/update all positions without parent links
  const positionMap = new Map(); // name -> {id, sales_code, position_type, parent_name}
  const dbPositions = db.prepare('SELECT id, name, sales_code, position_type, parent_position_id FROM positions').all();
  const dbPosByName = new Map(dbPositions.map(p => [p.name, p]));

  // Determine position type from name pattern
  function guessPositionType(name) {
    const upper = name.toUpperCase();
    if (upper.includes('(BM)')) return 'BM';
    if (upper.includes('SPV') || upper.includes(' SUPERVISOR')) return 'SPV';
    return 'SALES';
  }

  for (const name of allNames) {
    const row = rows.find(r => r.empName === name);
    const salesCode = row ? row.empId : null;
    const type = guessPositionType(name);

    if (dbPosByName.has(name)) {
      const p = dbPosByName.get(name);
      positionMap.set(name, { id: p.id, sales_code: p.sales_code, position_type: p.position_type, parent_name: null });
      // Update sales_code if missing
      if (!p.sales_code && salesCode) {
        db.prepare('UPDATE positions SET sales_code = ? WHERE id = ?').run(salesCode, p.id);
      }
    } else {
      const info = db.prepare('INSERT INTO positions (name, sales_code, position_type, active) VALUES (?, ?, ?, 1)').run(name, salesCode, type);
      positionMap.set(name, { id: info.lastInsertRowid, sales_code: salesCode, position_type: type, parent_name: null });
      console.log(`Created position: ${name} (${type}, code ${salesCode})`);
    }
  }

  // Second pass: set parent links (SPV/BM hierarchy)
  // SPV Name in column 4 is the parent of the sales employee
  for (const r of rows) {
    if (!r.spvName) continue;
    const child = positionMap.get(r.empName);
    const parent = positionMap.get(r.spvName);
    if (!child || !parent) continue;
    if (child.id === parent.id) continue; // self-reference (e.g. HELMI HENDRAWAN is both)
    const dbPos = db.prepare('SELECT parent_position_id FROM positions WHERE id = ?').get(child.id);
    if (dbPos.parent_position_id !== parent.id) {
      db.prepare('UPDATE positions SET parent_position_id = ? WHERE id = ?').run(parent.id, child.id);
      console.log(`Linked ${child.position_type} "${child.sales_code || child.id}" -> parent "${parent.position_type}" "${r.spvName}"`);
    }
  }

  // ---- Phase 5: Link positions to branches via company code ----
  const positionBranchesStmt = db.prepare('INSERT OR IGNORE INTO position_branches (position_id, branch_id) VALUES (?, ?)');
  for (const r of rows) {
    const pos = positionMap.get(r.empName);
    const branch = branchByCode.get(r.companyCode);
    if (!pos || !branch) continue;
    positionBranchesStmt.run(pos.id, branch.id);
  }

  console.log('\n=== Sync complete ===');
  console.log('Regions:', db.prepare('SELECT COUNT(*) c FROM regions').get().c);
  console.log('Branches:', db.prepare('SELECT COUNT(*) c FROM branches').get().c);
  console.log('Positions:', db.prepare('SELECT COUNT(*) c FROM positions').get().c);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});