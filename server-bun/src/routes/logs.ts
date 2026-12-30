// Riwayat aktivitas: audit (semua aksi), input (perubahan dokumen), dan login.
import { Elysia } from 'elysia';
import { sql, type SQL } from 'drizzle-orm';
import { authDerive, requireRole, requireUser } from '../middleware.ts';
import { all, one } from '../db.ts';

export function logsRoutes() {
  return new Elysia({ prefix: '/api/logs' })
    .derive(authDerive())
    .get('/', async ({ authUser, query }) => {
      requireRole(requireUser(authUser), 'superadmin');
      const type = String(query.type || 'audit');
      const limit = Math.min(Math.max(Math.trunc(Number(query.limit)) || 50, 1), 200);
      const offset = Math.max(Math.trunc(Number(query.offset)) || 0, 0);
      const q = String(query.q || '').trim();

      if (type === 'login') {
        const where = q ? sql`WHERE l.username LIKE ${`%${q}%`}` : sql``;
        const total = (await one<{ c: number }>(sql`SELECT COUNT(*) c FROM login_logs l ${where}`))?.c;
        const rows = await all(sql`
          SELECT l.id, l.user_id, l.username, l.ip, l.success, l.created_at
          FROM login_logs l ${where} ORDER BY l.id DESC LIMIT ${limit} OFFSET ${offset}
        `);
        return { rows, total: Number(total || 0) };
      }

      // audit = semua, input = hanya perubahan dokumen insentif.
      const inputOnly = type === 'input';
      const conditions = [
        inputOnly ? sql`a.entity_type = 'incentive_document'` : null,
        q ? sql`(u.username LIKE ${`%${q}%`} OR a.action LIKE ${`%${q}%`})` : null,
      ].filter((c): c is SQL => c !== null);
      const where = conditions.length ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
      // Dua query ini berjalan paralel: diurutkan, masing-masing menunggu
      // roundtrip penuh sehingga biaya endpoint jadi dua kali lipat.
      const [total, rows] = await Promise.all([
        one<{ c: number }>(sql`SELECT COUNT(*) c FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ${where}`),
        all(sql`
          SELECT a.id, a.action, a.entity_type, a.entity_id, a.created_at, a.new_value,
                 COALESCE(u.username, CONCAT('#', a.actor_id)) actor
          FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ${where}
          ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      // Detail singkat untuk log input: sales dan periode dari snapshot JSON.
      const mapped = (rows as any[]).map((r) => {
        let snap: any = null;
        try { snap = r.new_value ? JSON.parse(r.new_value) : null; } catch { snap = null; }
        return {
          id: r.id, action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
          created_at: r.created_at, actor: r.actor,
          salesman: snap?.salesman ?? null, period: snap?.period ?? null,
        };
      });
      return { rows: mapped, total: Number(total?.c || 0) };
    });
}
