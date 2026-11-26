const { queryReadOnly } = require('./aglis-readonly.cjs');

const CRITERIA_LABELS = ['EFFECTIVE CALLS', 'ITEM / FAKTOR', 'LANGGANAN TRANSAKSI', 'CALL COMPLIANCE'];
const REGION_ALLOW = new Set(['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']);

const cleanName = (value) => {
  const text = String(value || '').trim();
  const parts = text.split(/\s+-\s+/);
  return (parts.length > 1 ? parts.slice(1).join(' - ') : text).trim();
};

const cleanPrincipalName = (value) => String(value || '')
  .trim()
  .replace(/^(PT|CV|PD)\b\.?\s*/i, '')
  .replace(/\bTBK\b\.?\s*$/i, '')
  .replace(/\b(INDONE|INDO|IND)$/i, 'INDONESIA')
  .replace(/\./g, '')
  .replace(/\s+/g, ' ')
  .trim();

const principalKey = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

function canonicalPrincipals(rows) {
  const map = new Map();
  for (const row of rows) {
    const name = cleanPrincipalName(row.name);
    if (!name) continue;
    const key = principalKey(name);
    const current = map.get(key);
    if (!current || name.length > current.name.length) map.set(key, { name });
  }
  const merged = [];
  for (const item of [...map.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const candidate = principalKey(item.name);
    const index = merged.findIndex((existing) => {
      const current = principalKey(existing.name);
      return current.length >= 3 && candidate.length >= 3 && (current.startsWith(candidate) || candidate.startsWith(current));
    });
    if (index < 0) merged.push(item);
    else if (item.name.length > merged[index].name.length) merged[index] = item;
  }
  return merged.sort((a, b) => a.name.localeCompare(b.name));
}

function lastDay(year, month) {
  return String(new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()).padStart(2, '0');
}

async function fetchCriteriaFiltered({ area, cabang, sales, month, db, onProgress } = {}) {
  const report = (progress, stage, message, extra = {}) => onProgress?.({ progress, stage, message, ...extra });
  report(10, 'criteria', 'Mengambil data posisi dari master lokal...');
  
  // Get positions from local SQLite with branch/region info
  const positions = db.prepare(`
    SELECT p.id, p.name, p.sales_code, p.position_type, p.branch_id,
           b.name as branch_name, b.city, b.region_id,
           r.name as region_name
    FROM positions p
    LEFT JOIN branches b ON p.branch_id = b.id
    LEFT JOIN regions r ON b.region_id = r.id
    WHERE p.active = 1
  `).all();
  
  // Filter positions by area/cabang/sales
  let filteredPositions = positions;
  if (area) {
    filteredPositions = filteredPositions.filter(p => p.region_name === area);
  }
  if (cabang) {
    filteredPositions = filteredPositions.filter(p => p.branch_name === cabang);
  }
  if (sales) {
    filteredPositions = filteredPositions.filter(p => 
      p.name.trim().toLowerCase() === sales.trim().toLowerCase() ||
      String(p.sales_code) === String(sales)
    );
  }
  
  report(30, 'criteria', `Ditemukan ${filteredPositions.length} posisi setelah filter.`);
  
  const allowedCodes = new Set(filteredPositions.map(p => String(p.code || p.sales_code)));
  const nameByCode = new Map(filteredPositions.map(p => [String(p.code || p.sales_code), p.name]));
  const positionTypeByCode = new Map(filteredPositions.map(p => [String(p.code || p.sales_code), p.position_type]));
  
  // Parse month (YYYY-MM)
  const [yearStr, monthStr] = month ? month.split('-') : [null, null];
  const year = yearStr ? Number(yearStr) : null;
  const monthNum = monthStr ? Number(monthStr) : null;
  
  if (!year || !monthNum) {
    report(100, 'criteria', 'Bulan tidak valid.', { rows: 0 });
    return { source: 'AGLiS_pbg (READ-ONLY enforced in app)', period: { year, month: monthNum }, criteria: [], note: 'Format bulan harus YYYY-MM.' };
  }
  
  const from = `${String(year)}${String(monthNum).padStart(2, '0')}01`;
  const to = `${String(year)}${String(monthNum).padStart(2, '0')}${lastDay(year, monthNum)}`;
  
  report(50, 'criteria', `Mengambil kriteria AGLiS ${year}-${String(monthNum).padStart(2, '0')}...`);
  
  const rows = await queryReadOnly(`
    SELECT h.SAEMNO AS code,
           COUNT(DISTINCT h.SAIVDN) AS effective_calls,
           COUNT(DISTINCT d.SBITNO) AS item_faktur,
           COUNT(DISTINCT h.SACUNO) AS langganan_transaksi
    FROM SAR1 h
    LEFT JOIN SAR2 d ON d.SBCONO = h.SACONO AND d.SBBRNO = h.SABRNO
                    AND d.SBIVDN = h.SAIVDN AND d.SBRCST = 1
    WHERE h.SAIVDT >= @from AND h.SAIVDT <= @to AND h.SARCST = 1
    GROUP BY h.SAEMNO ORDER BY h.SAEMNO
  `, { from, to });
  
  // Filter criteria by allowed position codes
  const criteria = rows
    .filter((row) => allowedCodes.has(String(row.code)))
    .map((row) => ({
      ...row,
      name: nameByCode.get(String(row.code)) || row.code,
      position_type: positionTypeByCode.get(String(row.code)) || 'SALES',
      call_compliance: null,
      year,
      month: monthNum,
    }));
  
  report(100, 'criteria', `Kriteria ${year}-${String(monthNum).padStart(2, '0')} selesai (${criteria.length} baris).`, { rows: criteria.length });
  return {
    source: 'AGLiS_pbg (READ-ONLY enforced in app)',
    period: { year, month: monthNum },
    criteria,
    note: 'Kriteria difilter berdasarkan Area, Cabang, Sales, dan Bulan dari dokumen. Call Compliance tidak punya kolom langsung.',
  };
}

module.exports = { fetchSnapshot, fetchCriteriaSnapshot, fetchCriteriaFiltered, applySnapshot, applySnapshotSelected, applySnapshotItems, CRITERIA_LABELS, REGION_ALLOW };

const isPlaceholderPosition = (name) => /X{4,}|VACANT|^PENJUALAN\b/i.test(name);

async function fetchSnapshot({ onProgress, includeCriteria = true } = {}) {
  const report = (progress, stage, message, extra = {}) => onProgress?.({ progress, stage, message, ...extra });
  report(4, 'master', 'Mengambil data master AGLiS...');
  const masterQueries = [
    queryReadOnly(`
      SELECT DISTINCT Division AS name FROM IHIR01
      WHERE Division IS NOT NULL AND LTRIM(RTRIM(Division)) <> ''
      ORDER BY Division
    `),
    queryReadOnly(`
      SELECT DISTINCT v.VMVENA AS name
      FROM IIMA i
      INNER JOIN PVMA v ON v.VMVENO = i.HMVENO AND v.VMRCST = 1
      WHERE LTRIM(RTRIM(i.HMVENO)) <> '' AND i.HMRCST = 1 AND v.VMVENA IS NOT NULL
      ORDER BY v.VMVENA
    `),
    queryReadOnly(`
    SELECT DISTINCT h.Division AS division, h.Brand AS name, v.VMVENA AS principal
    FROM IHIR01 h
    INNER JOIN IIMA i ON i.HMIHNO = h.[Item Hierarchy Code] AND i.HMRCST = 1
    INNER JOIN PVMA v ON v.VMVENO = i.HMVENO AND v.VMRCST = 1
    WHERE h.Division IS NOT NULL AND h.Brand IS NOT NULL
      AND LTRIM(RTRIM(Division)) <> '' AND LTRIM(RTRIM(Brand)) <> ''
      AND LTRIM(RTRIM(i.HMVENO)) <> ''
    ORDER BY h.Division, h.Brand
    `),
    queryReadOnly(`
      SELECT DISTINCT SWARNO AS code, SWARNA AS name
      FROM SSAR WHERE SWLVNO = 1 AND SWARNA IS NOT NULL
    `),
    queryReadOnly(`
      SELECT DISTINCT ZBBRNO AS code, ZBBRNA AS name
      FROM ZBRC WHERE ZBBRNA IS NOT NULL AND LTRIM(RTRIM(ZBBRNA)) <> ''
      ORDER BY ZBBRNA
    `),
    queryReadOnly(`
      SELECT [Branch Code] AS branchCode, Salesman AS rawName,
             [Salesman Code] AS code, [Employee Type] AS employeeType
      FROM GEMP01 WHERE [Employee Type Code] IN ('S','U') ORDER BY [Salesman Code]
    `),
    includeCriteria
      ? queryReadOnly(`SELECT TOP 1 Tahun AS year, Bulan AS month FROM ABCDL_SalesXML ORDER BY Tahun DESC, Bulan DESC`)
      : Promise.resolve([]),
  ];
  // Wait for every in-flight request before propagating an error. Promise.all()
  // rejects immediately, and closing the SQL pool at that point can interrupt
  // the remaining requests and take down the local API process.
  const masterResults = await Promise.allSettled(masterQueries);
  const failedMaster = masterResults.find((result) => result.status === 'rejected');
  if (failedMaster) throw failedMaster.reason;
  const [divisions, principalRows, brandRows, allRegions, branches, positionRows, latest] = masterResults.map((result) => result.value);
  const principals = canonicalPrincipals(principalRows);
  report(55, 'master', `Data master selesai (${divisions.length + principals.length + brandRows.length + allRegions.length + branches.length + positionRows.length} baris).`, { rows: divisions.length });

  const brandMap = new Map();
  for (const row of brandRows) {
    const cleanPrincipal = cleanPrincipalName(row.principal);
    const canonical = principals.find((p) => principalKey(p.name) === principalKey(cleanPrincipal));
    const name = String(row.name || '').trim();
    const key = principalKey(name);
    const candidate = { division: row.division, name, principal: canonical?.name || '' };
    const current = brandMap.get(key);
    if (!current
      || candidate.name.length > current.name.length
      || (candidate.name.length === current.name.length && candidate.principal.length > current.principal.length)) {
      brandMap.set(key, candidate);
    }
  }
  const brands = [...brandMap.values()].sort((a, b) => a.division.localeCompare(b.division) || a.name.localeCompare(b.name));
  const regions = allRegions
    .map((r) => ({ ...r, name: String(r.name).trim().toUpperCase() }))
    .filter((r) => REGION_ALLOW.has(r.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const makeCabangAbbreviation = (name) => {
    const words = String(name || '').trim().split(/\s+/);
    if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
    return words.map(w => w[0]).join('').toUpperCase().slice(0, 5);
  };

  const positions = positionRows.map((row) => {
    const clean = cleanName(row.rawName);
    const isBM = /\(BM\)$/i.test(clean);
    const name = isBM ? clean.replace(/\(BM\)$/i, '').trim() : clean;
    const position_type = isBM ? 'BM' : (row.employeeType === 'Supervisor' ? 'SPV' : 'SALES');
    return {
      ...row,
      name,
      position_type,
      isBM,
    };
  }).filter((row) => !isPlaceholderPosition(row.name));

  // Attach branch abbreviation to positions
  const branchAbbrev = new Map();
  for (const branch of branches) {
    branchAbbrev.set(String(branch.code), makeCabangAbbreviation(branch.name));
  }
  for (const pos of positions) {
    pos.branch_abbrev = branchAbbrev.get(String(pos.branchCode)) || '';
  }
  if (!includeCriteria) {
    report(100, 'master', 'Data master selesai. Kriteria dilewati dan diproses terpisah per bulan.', { rows: divisions.length + principals.length + brands.length + branches.length + regions.length + positions.length });
    return {
      source: 'AGLiS_pbg (READ-ONLY enforced in app)',
      period: null,
      divisions,
      principals,
      brands,
      branches,
      regions,
      positions,
      criteria: [],
      note: 'Sinkron master tidak mengambil kriteria. Kriteria diproses lewat sinkron bulanan terpisah.',
    };
  }
  report(60, 'criteria', 'Mengambil kriteria periode terbaru...');
  const period = latest[0] || null;
  let criteria = [];
  if (period) {
    const from = `${String(period.year)}${String(period.month).padStart(2, '0')}01`;
    const to = `${String(period.year)}${String(period.month).padStart(2, '0')}${lastDay(period.year, period.month)}`;
    const allowedCodes = new Set(positions.map((p) => String(p.code)));
    const nameByCode = new Map(positions.map((p) => [String(p.code), p.name]));
    const rows = await queryReadOnly(`
      SELECT h.SAEMNO AS code,
             COUNT(DISTINCT h.SAIVDN) AS effective_calls,
             COUNT(DISTINCT d.SBITNO) AS item_faktur,
             COUNT(DISTINCT h.SACUNO) AS langganan_transaksi
      FROM SAR1 h
      LEFT JOIN SAR2 d ON d.SBCONO = h.SACONO AND d.SBBRNO = h.SABRNO
                      AND d.SBIVDN = h.SAIVDN AND d.SBRCST = 1
      WHERE h.SAIVDT >= @from AND h.SAIVDT <= @to AND h.SARCST = 1
      GROUP BY h.SAEMNO ORDER BY h.SAEMNO
    `, { from, to });
    criteria = rows.filter((row) => allowedCodes.has(String(row.code))).map((row) => ({
      ...row,
      name: nameByCode.get(String(row.code)) || row.code,
      call_compliance: null,
      year: period.year,
      month: period.month,
    }));
  }
  report(96, 'criteria', `Kriteria selesai (${criteria.length} baris).`, { rows: criteria.length });

  return {
    source: 'AGLiS_pbg (READ-ONLY enforced in app)',
    period,
    divisions,
    principals,
    brands,
    branches,
    regions,
    positions,
    criteria,
    note: 'Divisi = IHIR01.Division; principal/produsen = PVMA.VMVENA; region hanya 4 Kalimantan; jabatan placeholder XXXX/VACANT dibuang. Kriteria hanya pratinjau bulanan dan belum masuk master data; Call Compliance tidak punya kolom langsung.',
  };
}

async function fetchCriteriaSnapshot({ onProgress } = {}) {
  const report = (progress, stage, message, extra = {}) => onProgress?.({ progress, stage, message, ...extra });
  report(8, 'criteria', 'Mengambil periode kriteria terbaru...');
  const [positionRows, latest] = await Promise.allSettled([
    queryReadOnly(`
      SELECT [Salesman Code] AS code, Salesman AS rawName,
             [Employee Type] AS employeeType
      FROM GEMP01 WHERE [Employee Type Code] IN ('S','U') ORDER BY [Salesman Code]
    `),
    queryReadOnly(`SELECT TOP 1 Tahun AS year, Bulan AS month FROM ABCDL_SalesXML ORDER BY Tahun DESC, Bulan DESC`),
  ]);
  const failed = [positionRows, latest].find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  const positions = positionRows.value.map((row) => ({
    ...row,
    name: cleanName(row.rawName),
    position_type: row.employeeType === 'Supervisor' ? 'SPV' : 'SALES',
  })).filter((row) => !isPlaceholderPosition(row.name));
  const period = latest.value[0] || null;
  if (!period) {
    report(100, 'criteria', 'Tidak ada periode kriteria terbaru.', { rows: 0 });
    return { source: 'AGLiS_pbg (READ-ONLY enforced in app)', period: null, criteria: [], note: 'Belum ada periode kriteria terbaru di AGLiS.' };
  }
  report(45, 'criteria', `Mengambil kriteria ${period.year}-${String(period.month).padStart(2, '0')}...`);
  const from = `${String(period.year)}${String(period.month).padStart(2, '0')}01`;
  const to = `${String(period.year)}${String(period.month).padStart(2, '0')}${lastDay(period.year, period.month)}`;
  const allowedCodes = new Set(positions.map((p) => String(p.code)));
  const nameByCode = new Map(positions.map((p) => [String(p.code), p.name]));
  const rows = await queryReadOnly(`
    SELECT h.SAEMNO AS code,
           COUNT(DISTINCT h.SAIVDN) AS effective_calls,
           COUNT(DISTINCT d.SBITNO) AS item_faktur,
           COUNT(DISTINCT h.SACUNO) AS langganan_transaksi
    FROM SAR1 h
    LEFT JOIN SAR2 d ON d.SBCONO = h.SACONO AND d.SBBRNO = h.SABRNO
                    AND d.SBIVDN = h.SAIVDN AND d.SBRCST = 1
    WHERE h.SAIVDT >= @from AND h.SAIVDT <= @to AND h.SARCST = 1
    GROUP BY h.SAEMNO ORDER BY h.SAEMNO
  `, { from, to });
  const criteria = rows.filter((row) => allowedCodes.has(String(row.code))).map((row) => ({
    ...row,
    name: nameByCode.get(String(row.code)) || row.code,
    call_compliance: null,
    year: period.year,
    month: period.month,
  }));
  report(100, 'criteria', `Kriteria ${period.year}-${String(period.month).padStart(2, '0')} selesai.`, { rows: criteria.length });
  return {
    source: 'AGLiS_pbg (READ-ONLY enforced in app)',
    period,
    criteria,
    note: 'Kriteria diambil terpisah satu kali per bulan; tidak masuk ke sinkron master.',
  };
}

function applySnapshot(db, snapshot) {
  return applySnapshotSelected(db, snapshot, ['divisions', 'regions', 'branches', 'principals', 'brands', 'positions']);
}

function applySnapshotSelected(db, snapshot, selectedTables) {
  const allTables = ['divisions', 'regions', 'branches', 'principals', 'brands', 'positions'];
  const counts = { divisions: 0, regions: 0, branches: 0, principals: 0, brands: 0, positions: 0 };
  const selected = new Set(selectedTables.filter(t => allTables.includes(t)));
  const write = db.transaction(() => {
    if (selected.has('divisions')) {
      for (const division of snapshot.divisions) {
        db.prepare('INSERT OR IGNORE INTO divisions (name) VALUES (?)').run(division.name);
        counts.divisions += 1;
      }
    }
    if (selected.has('regions')) {
      for (const region of snapshot.regions) {
        db.prepare('INSERT OR IGNORE INTO regions (name) VALUES (?)').run(region.name);
        counts.regions += 1;
      }
    }
    if (selected.has('branches')) {
      for (const branch of snapshot.branches) {
        db.prepare('INSERT OR IGNORE INTO branches (name, code) VALUES (?, ?)').run(branch.name, branch.code);
        counts.branches += 1;
      }
    }
    if (selected.has('principals')) {
      for (const principal of snapshot.principals) {
        db.prepare('INSERT OR IGNORE INTO principals (name) VALUES (?)').run(principal.name);
        counts.principals += 1;
      }
    }
    if (selected.has('brands')) {
      const principalId = db.prepare('SELECT id FROM principals WHERE name = ?');
      for (const brand of snapshot.brands) {
        const pid = principalId.get(brand.principal)?.id;
        if (!pid) continue;
        db.prepare('INSERT OR IGNORE INTO brands (principal_id, name) VALUES (?, ?)').run(pid, brand.name);
        counts.brands += 1;
      }
    }
    if (selected.has('positions')) {
      const branchId = db.prepare('SELECT id FROM branches WHERE code = ?');
      const existingPosition = db.prepare('SELECT id FROM positions WHERE sales_code = ?');
      const insertPosition = db.prepare('INSERT INTO positions (name, sales_code, position_type, branch_id) VALUES (?, ?, ?, ?)');
      for (const position of snapshot.positions) {
        if (!position.code || existingPosition.get(position.code)) continue;
        const bid = branchId.get(position.branchCode)?.id || null;
        insertPosition.run(position.name, position.code, position.position_type, bid);
        counts.positions += 1;
      }
    }
  });
  write();
  return counts;
}

function applySnapshotItems(db, snapshot, tableKey, items) {
  const counts = { divisions: 0, regions: 0, branches: 0, principals: 0, brands: 0, positions: 0 };
  const write = db.transaction(() => {
    if (tableKey === 'divisions') {
      for (const item of items) {
        db.prepare('INSERT OR IGNORE INTO divisions (name) VALUES (?)').run(item.name);
        counts.divisions += 1;
      }
    } else if (tableKey === 'regions') {
      for (const item of items) {
        db.prepare('INSERT OR IGNORE INTO regions (name) VALUES (?)').run(item.name);
        counts.regions += 1;
      }
    } else if (tableKey === 'branches') {
      for (const item of items) {
        db.prepare('INSERT OR IGNORE INTO branches (name, code) VALUES (?, ?)').run(item.name, item.code || null);
        counts.branches += 1;
      }
    } else if (tableKey === 'principals') {
      for (const item of items) {
        db.prepare('INSERT OR IGNORE INTO principals (name) VALUES (?)').run(item.name);
        counts.principals += 1;
      }
    } else if (tableKey === 'brands') {
      const principalId = db.prepare('SELECT id FROM principals WHERE name = ?');
      for (const item of items) {
        const pid = principalId.get(item.principal)?.id;
        if (!pid) continue;
        db.prepare('INSERT OR IGNORE INTO brands (principal_id, name) VALUES (?, ?)').run(pid, item.name);
        counts.brands += 1;
      }
    } else if (tableKey === 'positions') {
      const branchId = db.prepare('SELECT id FROM branches WHERE code = ?');
      const existingPosition = db.prepare('SELECT id FROM positions WHERE sales_code = ?');
      const insertPosition = db.prepare('INSERT INTO positions (name, sales_code, position_type, branch_id) VALUES (?, ?, ?, ?)');
      for (const item of items) {
        if (!item.code || existingPosition.get(item.code)) continue;
        const bid = branchId.get(item.branchCode)?.id || null;
        insertPosition.run(item.name, item.code, item.position_type, bid);
        counts.positions += 1;
      }
    }
  });
  write();
  return counts;
}

module.exports = { fetchSnapshot, fetchCriteriaSnapshot, applySnapshot, applySnapshotSelected, applySnapshotItems, CRITERIA_LABELS, REGION_ALLOW };
