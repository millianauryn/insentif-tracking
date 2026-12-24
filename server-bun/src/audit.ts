// Penulisan audit log bersama untuk semua rute (dulu terduplikasi di documents & criteria).
import { sql, type SQL } from 'drizzle-orm';
import { db } from './db.ts';

export type AuditExecutor = { execute: (query: SQL) => Promise<any> };

export async function writeAudit(
  actorId: unknown,
  action: string,
  entityType: string,
  entityId: unknown,
  oldValue: unknown,
  newValue: unknown,
  executor?: AuditExecutor,
): Promise<void> {
  const x = executor ?? db;
  await x.execute(sql`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
    VALUES (${Number(actorId)}, ${action}, ${entityType}, ${Number(entityId)}, ${oldValue == null ? null : JSON.stringify(oldValue)}, ${JSON.stringify(newValue)})
  `);
}
