const Database = require('better-sqlite3');
const db = new Database('data/incentive.sqlite');
db.pragma('foreign_keys = ON');

console.log('=== Sales linked to branches ===');
const linked = db.prepare(`
  SELECT COUNT(DISTINCT pb.position_id) AS linked_sales
  FROM position_branches pb
  JOIN positions p ON pb.position_id = p.id
  WHERE p.position_type = 'SALES'
`).get();

console.log('Total sales linked to branches:', linked.linked_sales);

console.log('');
console.log('=== Sales NOT linked to any branch ===');
const unlinked = db.prepare(`
  SELECT COUNT(*) AS unlinked
  FROM positions p
  WHERE p.position_type = 'SALES'
  AND p.id NOT IN (SELECT position_id FROM position_branches)
`).get();

console.log('Total sales not linked to branches:', unlinked.unlinked);

console.log('');
console.log('=== All positions by type linked to branches ===');
const byType = db.prepare(`
  SELECT p.position_type, COUNT(DISTINCT pb.position_id) AS count
  FROM position_branches pb
  JOIN positions p ON pb.position_id = p.id
  GROUP BY p.position_type
`).all();

byType.forEach(r => {
  console.log(`${r.position_type}: ${r.count}`);
});

db.close();