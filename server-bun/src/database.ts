// Koneksi MariaDB lewat Drizzle ORM.
// SQLite sengaja TIDAK dipakai di server: itu untuk data lokal mobile (offline cache).
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from './schema.ts';

const DATABASE_URL = process.env.DATABASE_URL || 'mysql://insetive:insetive_2026@127.0.0.1:3312/insetive';

function poolConfig(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')),
    waitForConnections: true,
    connectionLimit: 10,
    // DATETIME dikembalikan sebagai string 'YYYY-MM-DD HH:MM:SS' (bukan Date),
    // supaya bentuk JSON API sama dengan sebelumnya.
    dateStrings: true as const,
  };
}

export const pool = mysql.createPool(poolConfig(DATABASE_URL));
export const db = drizzle(pool, { schema, mode: 'default' });
export type Database = typeof db;
