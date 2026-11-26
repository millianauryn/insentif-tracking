const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { authLimiter } = require('./rate-limit.js');
const { openDatabase, migrateDatabase, seedDatabase } = require('./db.js');
const { hashPassword, verifyPassword, createSession, deleteSession, validateUsername, validatePassword } = require('./auth.js');
const { createAuthMiddleware } = require('./middleware.js');
const createUsersRouter = require('./routes/users.js');
const createMasterDataRouter = require('./routes/master-data.js');
const createCriteriaRouter = require('./routes/criteria.js');
const createDocumentsRouter = require('./routes/documents.js');
const createExportRouter = require('./routes/export.js');
const createAglisRouter = require('./routes/aglis.js');
const createDevAuthRouter = require('./routes/dev-auth.js');
const createPositionsRouter = require('./routes/positions.js');

// Crash protection: jangan biarkan error database AGLiS (VPN mati, timeout, dll)
// mematikan seluruh proses API. PM2 akan restart otomatis jika perlu, tapi
// handler ini mencegah crash tiba-tiba saat koneksi database bermasalah.
process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err.message);
  console.error(err.stack);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason && reason.message ? reason.message : String(reason));
});

// Default lokal: tanpa NODE_ENV dianggap development (dev-login aktif).
// Production WAJIB set NODE_ENV=production eksplisit — juga untuk cookie secure.
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'development';
  console.warn('WARNING: NODE_ENV tidak diset -> development. /api/auth/dev-login AKTIF (bisa login sebagai superadmin). Untuk production: set NODE_ENV=production.');
}

const app = express();
app.set('trust proxy', 1);
const port = Number(process.env.PORT) || 3002;

// Initialize database
const db = openDatabase();
migrateDatabase(db);
const { requireAuth, requireRole } = createAuthMiddleware(db);
const { setSingletonDb } = require('./middleware.js');
setSingletonDb(db);

// Security middleware — no upgrade-insecure-requests so localhost HTTP works
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", "https:", "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "https:", "'unsafe-inline'"],
    },
  },
}));
const allowedOrigins = [
  process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  // Tailscale production origin
  'https://insetive-pbg.tail5a8e04.ts.net',
];
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    // Allow any *.ts.net subdomain for Tailscale
    if (origin.endsWith('.ts.net')) return callback(null, true);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// CSRF double-submit: cookie + header on state-changing requests.
// Cookie is readable by JS (not httpOnly) so the SPA can send it as X-CSRF-Token.
function csrfToken() {
  return crypto.randomBytes(16).toString('hex');
}
app.use((req, res, next) => {
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && req.path.startsWith('/api/') && !req.path.startsWith('/api/auth/login') && !req.path.startsWith('/api/auth/dev-login') && !req.path.startsWith('/api/aglis')) {
    const cookieToken = req.cookies?.csrf_token;
    const headerToken = req.headers['x-csrf-token'];
    if (!cookieToken || !headerToken || cookieToken !== headerToken) {
      return res.status(403).json({ error: { code: 'CSRF_INVALID', message: 'CSRF token missing or mismatched' } });
    }
  }
  next();
});

// Auth routes
// Jabatan → kriteria bridge: officer's criteria = union of criteria from positions at their branches.
// superadmin (or unconfigured) → null → client shows all criteria.
// Cache 30 detik per user: perubahan jabatan/kriteria superadmin terlihat maks 30 dtk kemudian.
const CRITERIA_TTL_MS = 30_000;
const _criteriaCache = new Map(); // userId -> { ids, at }
function clearCriteriaCache(userId) {
  _criteriaCache.delete(userId);
}
function criteriaIdsForUser(userId, role) {
  if (role === 'superadmin') return null;
  const hit = _criteriaCache.get(userId);
  if (hit && Date.now() - hit.at < CRITERIA_TTL_MS) return hit.ids;
  const branchIds = db.prepare('SELECT branch_id FROM user_branches WHERE user_id = ?').all(userId).map((r) => r.branch_id);
  if (!branchIds.length) {
    _criteriaCache.set(userId, { ids: [], at: Date.now() });
    return [];
  }
  const ph = branchIds.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT DISTINCT pc.criteria_id FROM position_criteria pc
    JOIN position_branches pb ON pb.position_id = pc.position_id
    JOIN positions p ON p.id = pc.position_id AND p.active = 1
    WHERE pb.branch_id IN (${ph})
    UNION
    SELECT DISTINCT pc.criteria_id FROM position_criteria pc
    JOIN positions p ON p.id = pc.position_id AND p.active = 1
    WHERE p.branch_id IN (${ph})
  `).all(...branchIds, ...branchIds);
  const ids = rows.map((r) => r.criteria_id);
  _criteriaCache.set(userId, { ids, at: Date.now() });
  return ids;
}

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!validateUsername(username) || !validatePassword(password)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Username must be lowercase and password must contain at least 6 characters' } });
    }

    const user = db.prepare('SELECT id, username, password_hash, role, active, avatar_key, avatar_color FROM users WHERE username = ?').get(username);
    if (!user || !user.active) {
      return res.status(401).json({ error: { code: 'AUTH_INVALID', message: 'Invalid credentials' } });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: { code: 'AUTH_INVALID', message: 'Invalid credentials' } });
    }

    const session = createSession(db, user.id);
    const userBranchIds = db.prepare('SELECT branch_id FROM user_branches WHERE user_id = ?').all(user.id).map((r) => r.branch_id);
    const userCriteriaIds = criteriaIdsForUser(user.id, user.role);
    const csrf = csrfToken();
    const isSecure = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
    res.cookie('csrf_token', csrf, {
      httpOnly: false,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000
    });
    res.cookie('session_token', session.token, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000
    });

    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        avatar_key: user.avatar_key ?? null,
        avatar_color: user.avatar_color ?? null,
        branch_ids: userBranchIds,
        criteria_ids: userCriteriaIds
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Internal server error' } });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const token = req.cookies?.session_token;
  if (token) {
    deleteSession(db, token);
  }
  res.clearCookie('session_token', { httpOnly: true, sameSite: 'lax' });
  res.json({ success: true });
});

// Ganti password sendiri (self): harus ketik password lama yang valid.
// Superadmin tidak bisa melihat password yang diubah user sendiri.
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Password lama dan password baru wajib diisi' } });
    }
    if (!validatePassword(new_password)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Password baru minimal 6 karakter' } });
    }

    const user = db.prepare('SELECT id, username, password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!user) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User tidak ditemukan' } });
    }

    const valid = await verifyPassword(current_password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: { code: 'AUTH_INVALID', message: 'Password lama salah' } });
    }

    // Password baru tidak boleh sama dengan password lama
    const same = await verifyPassword(new_password, user.password_hash);
    if (same) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Password baru tidak boleh sama dengan password lama' } });
    }

    const passwordHash = await hashPassword(new_password);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?').run(passwordHash, req.user.id);

    // Invalidasi semua session lain kecuali yang sedang dipakai (kecuali session ini)
    const currentTokenHash = crypto.createHash('sha256').update(req.cookies?.session_token || '').digest('hex');
    db.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`).run(req.user.id, currentTokenHash);

    res.json({ message: 'Password berhasil diubah' });
  } catch (err) {
    console.error('POST /api/auth/change-password error:', err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
  }
});

// Super admin ganti password user lain: tidak perlu password lama, tidak bisa melihat password baru.
app.post('/api/auth/change-password/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { new_password } = req.body || {};
    if (!new_password) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Password baru wajib diisi' } });
    }
    if (!validatePassword(new_password)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Password baru minimal 6 karakter' } });
    }

    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ? AND active = 1').get(id);
    if (!target) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User tidak ditemukan atau tidak aktif' } });
    }

    // Superadmin tidak bisa mengubah password superadmin lain (kecuali dirinya sendiri via endpoint di atas)
    if (target.role === 'superadmin' && target.id !== req.user.id) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Tidak boleh mengubah password superadmin lain' } });
    }

    const passwordHash = await hashPassword(new_password);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?').run(passwordHash, id);

    // Invalidasi semua session target user
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);

    res.json({ message: `Password ${target.username} berhasil diubah` });
  } catch (err) {
    console.error('POST /api/auth/change-password/:id error:', err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const userBranchIds = db.prepare('SELECT branch_id FROM user_branches WHERE user_id = ?').all(req.user.id).map((r) => r.branch_id);
  const userCriteriaIds = criteriaIdsForUser(req.user.id, req.user.role);
  res.json({ user: { id: req.user.id, username: req.user.username, role: req.user.role, avatar_key: req.user.avatar_key ?? null, avatar_color: req.user.avatar_color ?? null, branch_ids: userBranchIds, criteria_ids: userCriteriaIds } });
});

// Dev-only quick login — TIDAK tersedia di production (Tailscale).
// Hanya mounted saat development/test.
if (process.env.NODE_ENV !== 'production') {
  app.use('/api/auth', createDevAuthRouter(db));
}

// Protected example route
app.get('/api/protected', requireAuth, (req, res) => {
  res.json({ message: 'Protected data', user: req.user });
});

// Super admin only route example
app.get('/api/admin', requireAuth, requireRole('superadmin'), (req, res) => {
  res.json({ message: 'Super admin area', user: req.user });
});

// User management routes
app.use('/api/users', createUsersRouter(db));
app.use('/api/positions', createPositionsRouter(db, clearCriteriaCache));

// Master data routes
app.use('/api/master-data', createMasterDataRouter(db, clearCriteriaCache));

// Criteria and document format routes
app.use('/api', createCriteriaRouter(db));
app.use('/api/documents', createExportRouter(db));
app.use('/api/documents', createDocumentsRouter(db));

// AGLiS sync — masih tahap development, HIDDEN di production (Tailscale).
// Hanya tersedia saat NODE_ENV bukan production.
if (process.env.NODE_ENV !== 'production') {
  app.use('/api/aglis', createAglisRouter(db));
} else {
  // Production: semua permintaan AGLiS dikembalikan 404 (tidak ada rute ini)
  app.use('/api/aglis', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'incentive-tracking-api' });
});

// Built client — one port (:3002) serves UI + API so the app can go online without Vite.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const IMMUTABLE = 'public, max-age=0, must-revalidate';

// Aset ber-hash: kirim berkas .gz kalau browser menerima gzip (dikompresi saat build),
// fallback ke file biasa; cache harus revalidasi.
app.use('/assets', express.static(path.join(clientDist, 'assets'), {
  maxAge: '0',
  immutable: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.gz')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
  }
}));
app.use(express.static(clientDist, {
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
  },
}));
// robots.txt asli: aplikasi private (Tailscale), jangan diindeks crawler.
// Tanpa ini path /robots.txt jatuh ke SPA fallback dan crawler menerima HTML.
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send('User-agent: *\nDisallow: /\n');
});
// Tidak ada sitemap untuk app private — balas 404, bukan HTML SPA.
app.get('/sitemap.xml', (_req, res) => {
  res.status(404).type('text/plain').send('Not found');
});
// SPA fallback for React Router (Express 5 has no '*' wildcard — use plain middleware)
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
  res.sendFile(path.join(clientDist, 'index.html'));
});

// Jaga referensi server: tanpa ini objek http.Server bisa di-GC, event loop jadi kosong,
// dan proses keluar sendiri (PM2: crash-loop).
let server;

async function start() {
  // Buang sesi kedaluwarsa saat start + sekali sehari (proses tunggal, SQLite sinkron).
  const sweep = () => db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  sweep();
  setInterval(sweep, 24 * 60 * 60 * 1000).unref();
  await seedDatabase(db);
  // Dev (NODE_ENV != production): hanya loopback — dev-login superadmin tidak boleh
  // terbuka ke LAN/tailnet. Produksi bind 0.0.0.0 (Docker port mapping, funnel).
  const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  server = app.listen(port, host, () => {
    console.log(`Incentive API listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} sudah dipakai proses lain. Hentikan proses itu (mis. "npm run dev" di server/) lalu jalankan ulang.`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Server startup failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, db, start };

// Graceful shutdown: close HTTP server and SQLite DB on SIGTERM/SIGINT.
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  if (server) server.close(() => console.log('HTTP server closed'));
  db.close();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  if (server) server.close(() => console.log('HTTP server closed'));
  db.close();
  process.exit(0);
});