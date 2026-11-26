const Database = require('better-sqlite3');
const db = new Database('data/incentive.sqlite');
db.pragma('foreign_keys = ON');

console.log('=== PBB branch before update ===');
const pbb = db.prepare('SELECT * FROM branches WHERE code = ?').get('PBB');
console.log(JSON.stringify(pbb, null, 2));

// Update PBB region from KALTARA (id 16) to KALTIM (id 14)
db.prepare('UPDATE branches SET region_id = 14 WHERE code = ?').run('PBB');

console.log('');
console.log('=== PBB branch after update ===');
const pbb2 = db.prepare('SELECT * FROM branches WHERE code = ?').get('PBB');
console.log(JSON.stringify(pbb2, null, 2));

// Verify count
console.log('');
console.log('=== Branches by region ===');
const regions = db.prepare('SELECT id, name FROM regions').all();
regions.forEach(r => {
  const count = db.prepare('SELECT COUNT(*) c FROM branches WHERE region_id = ?').get(r.id).c;
  console.log(r.name + ' (id ' + r.id + '): ' + count + ' branches');
});

db.close();