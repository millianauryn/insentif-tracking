const Database = require('better-sqlite3');
const db = new Database('data/incentive.sqlite');
db.pragma('foreign_keys = ON');

console.log('=== Sales per branch ===');
const rows = db.prepare(`
  SELECT b.code, b.name, b.region_id, 
         COUNT(pb.position_id) AS sales_count
  FROM branches b
  LEFT JOIN position_branches pb ON b.id = pb.branch_id
  LEFT JOIN positions p ON pb.position_id = p.id AND p.position_type = 'SALES'
  GROUP BY b.id
  ORDER BY b.code
`).all();

rows.forEach(r => {
  const regionName = r.region_id === 13 ? 'KALSEL' : r.region_id === 14 ? 'KALTIM' : r.region_id === 15 ? 'KALTENG' : 'KALTARA';
  console.log(`${r.code} (${regionName}): ${r.sales_count} sales`);
});

console.log('');
console.log('=== Total sales per region ===');
const regionRows = db.prepare(`
  SELECT r.name AS region, COUNT(DISTINCT pb.position_id) AS sales_count
  FROM regions r
  JOIN branches b ON r.id = b.region_id
  JOIN position_branches pb ON b.id = pb.branch_id
  JOIN positions p ON pb.position_id = p.id AND p.position_type = 'SALES'
  GROUP BY r.id
`).all();

regionRows.forEach(r => {
  console.log(`${r.region}: ${r.sales_count} sales`);
});

db.close();