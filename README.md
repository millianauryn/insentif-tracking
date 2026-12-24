# Insentif Tracking

Web pencatatan insentif sales: officer menyimpan dokumen sales dan langsung Final (lihat ADR-001 di `docs/architecture.md`). Dokumen SPV tetap melalui approval observer.

Canonical spec: [docs/architecture.md](docs/architecture.md) — fungsi saat ini tidak boleh berubah tanpa ADR.

## Stack

- Frontend: React 19 + Vite 8 + Tailwind 4 (`client/`, tetap JavaScript)
- Backend: Bun + Elysia + TypeScript (`server-bun/`, port `:3012`)
- DB: MariaDB + Drizzle ORM (container `insetive-mariadb` lewat docker compose, host `:3312`, database `insetive`). SQLite hanya untuk data lokal mobile.
- Deployment: `docker-compose.yml` di root (API Bun + MariaDB) dijalankan di Docker context **kiri** (`docker compose up -d --build`), sama seperti catat-bbm. Image dibangun dari `server-bun/Dockerfile` (build client Vite + server Bun dalam satu container di port `:3012`).
- Backend lama (pensiun 2026-12-16): Express 5 + better-sqlite3 di `server/` — service Windows `insetive-api` sudah Stopped + Disabled, port `:3002` bebas. Folder dibiarkan sebagai arsip sampai diputuskan dihapus.

## Jalankan server Bun

```powershell
cd server-bun; bun install; bun run start     # API + client build di http://127.0.0.1:3012
cd server-bun; bun run dev                   # watch mode
cd server-bun; bun test                     # smoke test
```

## Jalankan klien (dev/preview, proxy /api -> :3012)

```powershell
cd client; npm install; npm run dev            # http://localhost:5173
cd client; npm run build; npm run preview
cd client; npx vitest run
```

Health: `GET http://localhost:3012/api/health` → `{"status":"ok","database":"mariadb"}`

## Login

UI: `/login` (username huruf kecil, password ≥6). Rate limit 10/15 mnt. Masuk cepat hanya di development (server `dev-login`, mati di production).
