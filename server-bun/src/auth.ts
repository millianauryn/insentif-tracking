import crypto from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { db } from './database.ts';
import { sessions } from './schema.ts';

export function validateUsername(username: unknown): boolean {
  return typeof username === 'string' && username.length > 0 && username.length <= 80 && username === username.toLowerCase();
}

export function validatePassword(password: unknown): boolean {
  return typeof password === 'string' && password.length >= 6;
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt as any, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt.toString('hex')}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, encodedHash: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    const [saltHex, keyHex] = String(encodedHash || '').split(':');
    if (!saltHex || !keyHex) return resolve(false);
    const salt = Buffer.from(saltHex, 'hex');
    const key = Buffer.from(keyHex, 'hex');
    if (salt.length === 0 || key.length !== 64) return resolve(false);
    crypto.scrypt(password, salt as any, 64, (err, derivedKey) => {
      if (err) return resolve(false);
      resolve(key.length === derivedKey.length && crypto.timingSafeEqual(key as any, derivedKey as any));
    });
  });
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// DATETIME MariaDB dalam UTC, format 'YYYY-MM-DD HH:MM:SS'.
const sqlDate = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');

export async function createSession(userId: number | bigint) {
  // Bersihkan sesi kedaluwarsa agar tabel tidak tumbuh tanpa batas (best-effort).
  try { await db.delete(sessions).where(lt(sessions.expiresAt, sqlDate(new Date()))); } catch { /* abaikan */ }
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    tokenHash,
    userId: Number(userId),
    expiresAt: sqlDate(expires),
  });
  return { token, expiresAt: expires.toISOString() };
}

export async function deleteSession(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

// Apakah cookie sesi harus ditandai `Secure`.
export function isCookieSecure(): boolean {
  const raw = process.env.COOKIE_SECURE;
  if (raw !== undefined && raw !== '') return raw === 'true';
  return process.env.NODE_ENV === 'production';
}

// Token CSRF double-submit. Cookie `csrf_token` (bisa dibaca JS) + header
// `X-CSRF-Token` harus sama.
export function createCsrfToken(): string {
  return crypto.randomBytes(16).toString('hex');
}
