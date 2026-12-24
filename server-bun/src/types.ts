import type { Database } from 'bun:sqlite';

export type Db = Database;
export type Row = Record<string, any>;

export type AuthUser = {
  id: number | bigint;
  username: string;
  role: 'superadmin' | 'officer' | 'observer' | string;
  avatar_key?: string | null;
  avatar_color?: string | null;
};

export type SessionRow = {
  userId: number;
  username: string;
  role: string;
  avatar_key: string | null;
  avatar_color: string | null;
};

export type CookieValue = {
  value?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'lax' | 'strict' | 'none';
  maxAge?: number;
  path?: string;
  remove?: () => void;
};

export type CookieJar = Record<string, CookieValue>;

export function jsonError(code: string, message: string) {
  return { error: { code, message } };
}
