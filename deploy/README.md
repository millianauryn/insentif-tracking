# Deploy

Production: satu image Docker berisi API Bun/Elysia sekaligus UI React hasil build, dilayani di port 3012. Database MariaDB 11 jalan sebagai container pendamping lewat `docker-compose.yml` di root repo.

> Catatan: panduan lama untuk stack Express + SQLite di port 3002 sudah pensiun (2026-12-16). Jangan dipakai.

## Prasyarat

- Docker Engine + plugin compose di server.
- Domain menunjuk ke IP server bila memakai HTTPS. Port 80/443 terbuka di firewall untuk reverse proxy.
- Akses repo di server, misalnya `/srv/insetive`.

## Langkah

### 1. Siapkan repo dan environment

```bash
git clone <repo-url> /srv/insetive
cd /srv/insetive
cp .env.example .env
```

Isi `.env` (semua wajib, tidak ada nilai bawaan di compose):

```
MARIADB_ROOT_PASSWORD=<password kuat>
MARIADB_PASSWORD=<password kuat>
SUPERADMIN_PASSWORD=<password kuat, hanya dipakai saat akun pertama dibuat>
SUPERADMIN_USERNAME=admin
COOKIE_SECURE=true
CLIENT_ORIGIN=https://<domain>
TRUST_PROXY=true   # hanya bila di belakang reverse proxy internal
```

`COOKIE_SECURE=true` wajib di HTTPS. Dengan `NODE_ENV=production` cookie sesi dibuat `Secure`; login lewat HTTP polos akan gagal diam-diam.

### 2. Jalankan

```bash
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:3012/api/health
```

Compose memasang aplikasi hanya di `127.0.0.1:3012`. MariaDB juga hanya loopback (`127.0.0.1:3312`). Jangan membuka port 3012 atau 3312 ke internet.

### 3. HTTPS di depan aplikasi

Pakai Caddy atau nginx sebagai reverse proxy yang meneruskan domain ke `127.0.0.1:3012`, lalu aktifkan sertifikat (misalnya Let's Encrypt lewat Caddy otomatis, atau certbot untuk nginx). Verifikasi:

```bash
curl https://<domain>/api/health
```

Harus menjawab `{"status":"ok",...}`.

### 4. Login pertama

Buka `https://<domain>`, login dengan `SUPERADMIN_USERNAME` dan `SUPERADMIN_PASSWORD` dari `.env`. Ganti password lewat menu akun setelahnya. Login dibatasi 10 percobaan per menit per IP dan username.

## Operasi harian

```bash
docker compose logs -f api        # log API
docker compose restart api        # restart API
git pull && docker compose up -d --build   # update
```

Backup database (jadwalkan harian):

```bash
docker exec insetive-mariadb mariadb-dump -u root -p"$MARIADB_ROOT_PASSWORD" \
  --single-transaction --routines --triggers insetive > insetive-backup.sql
```

Restore ke server baru:

```bash
docker compose up -d mariadb
docker exec -i insetive-mariadb mariadb -u root -p"$MARIADB_ROOT_PASSWORD" insetive < insetive-backup.sql
```

## Catatan

- `NODE_ENV=production` dipaksa di `docker-compose.yml`: dev-login mati.
- `SUPERADMIN_PASSWORD` hanya dipakai saat database pertama dibuat. Mengubahnya di `.env` setelah itu tidak mengubah password akun yang ada.
- Data MariaDB tersimpan di volume Docker `insetive-mariadb-data`. Volume tidak ikut pindah bersama kode; pindahkan lewat dump di atas.
- Rollback: `git checkout <tag>` lalu `docker compose up -d --build`.
