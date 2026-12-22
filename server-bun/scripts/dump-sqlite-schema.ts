import { Database } from 'bun:sqlite';

const db = new Database('../server/data/incentive.sqlite', { readonly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as any[];
const out: string[] = [];
for (const t of tables) {
  const cols = (db.prepare(`PRAGMA table_info(${t.name})`).all() as any[])
    .map((c) => `${c.name}:${c.type}${c.pk ? ':PK' : ''}${c.notnull ? ':NN' : ''}${c.dflt_value ? `:DEF(${c.dflt_value})` : ''}`);
  out.push(`TABLE ${t.name} => ${cols.join(', ')}`);
  const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL").all(t.name) as any[]).map((i) => i.name);
  if (idx.length) out.push(`  INDEX ${idx.join(', ')}`);
  const fks = (db.prepare(`PRAGMA foreign_key_list(${t.name})`).all() as any[]).map((f) => `${f.from}->${f.table}.${f.to}`);
  if (fks.length) out.push(`  FK ${fks.join(', ')}`);
}
console.log(out.join('\n'));
