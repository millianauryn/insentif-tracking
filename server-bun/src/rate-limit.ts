// Batas percobaan login: 10x per menit per IP.
// Jendela sengaja pendek (1 menit) supaya user yang salah password tidak terkunci lama.
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 10;

const hits = new Map<string, number[]>();

export function loginRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) || []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  // Bersihkan entri lama supaya map tidak tumbuh tanpa batas.
  if (hits.size > 5000) {
    for (const [key, list] of hits) {
      if (!list.some((at) => now - at < WINDOW_MS)) hits.delete(key);
    }
  }
  return false;
}

export function resetLoginRateLimit(): void {
  hits.clear();
}
