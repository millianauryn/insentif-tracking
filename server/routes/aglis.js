const express = require('express');
const path = require('path');
const { fork } = require('child_process');
const rateLimit = require('express-rate-limit');
const { requireAuth, requireRole } = require('../middleware.js');
const { fetchSnapshot, fetchCriteriaSnapshot, fetchCriteriaFiltered, applySnapshot, applySnapshotSelected, applySnapshotItems } = require('../aglis-sync.cjs');
const { close } = require('../aglis-readonly.cjs');

const aglisSyncLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: { code: 'AGLIS_RATE_LIMITED', message: 'Terlalu banyak sinkron AGLiS, coba lagi 15 menit lagi.' } },
  standardHeaders: true,
  legacyHeaders: false
});

function ensureSyncRuns(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS aglis_sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL UNIQUE,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT,
      message TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      duration_ms INTEGER,
      period_year INTEGER,
      period_month INTEGER,
      row_count INTEGER NOT NULL DEFAULT 0,
      counts_json TEXT,
      result_json TEXT,
      error_message TEXT
    )
  `);
  db.prepare(`
    UPDATE aglis_sync_runs
    SET status = 'error', progress = 100, stage = 'interrupted',
        message = 'Proses terhenti saat server dimulai ulang.',
        finished_at = ?
    WHERE status = 'running'
  `).run(new Date().toISOString());
}

const now = () => new Date().toISOString();

function updateRun(db, runId, patch) {
  const fields = Object.keys(patch);
  if (!fields.length) return;
  const set = fields.map((field) => `${field} = ?`).join(', ');
  db.prepare(`UPDATE aglis_sync_runs SET ${set} WHERE run_id = ?`).run(...fields.map((field) => patch[field]), runId);
}

function masterAlreadySynced(db) {
  return Boolean(db.prepare("SELECT 1 FROM aglis_sync_runs WHERE action IN ('master', 'apply') AND status = 'success' LIMIT 1").get());
}

function masterAlreadyApplied(db) {
  return Boolean(db.prepare("SELECT 1 FROM aglis_sync_runs WHERE action = 'apply' AND status = 'success' LIMIT 1").get());
}

function fetchInWorker(action, onProgress) {
  return new Promise((resolve, reject) => {
    const worker = fork(path.join(__dirname, '..', 'aglis-worker.cjs'), [], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: process.env,
    });
    let settled = false;
    const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        worker.kill('SIGKILL');
        reject(new Error('AGLiS worker timeout (5 menit).'));
      }
    }, TIMEOUT_MS);
    worker.on('message', (message) => {
      if (message.type === 'progress') onProgress?.(message.event);
      if (message.type === 'success') {
        settled = true;
        clearTimeout(timeout);
        resolve(message.snapshot);
      }
      if (message.type === 'error') {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(message.message));
      }
    });
    worker.on('error', (error) => {
      if (!settled) { settled = true; clearTimeout(timeout); reject(error); }
    });
    worker.on('exit', (code, signal) => {
      if (!settled) {
        clearTimeout(timeout);
        const detail = code === 3221225786
          ? 'Driver SQL AGLiS berhenti saat membuka koneksi. Periksa VPN dan akses ke 192.168.100.5:1809.'
          : `AGLiS worker berhenti (${signal || `exit ${code}`}).`;
        reject(new Error(detail));
      }
    });
    worker.send({ action });
  });
}

async function executeRun(db, runId, action) {
  const started = Date.now();
  try {
    // For apply/apply-selected, reuse stored preview data instead of re-fetching from AGLiS
    let snapshot = null;
    if (action === 'apply' || action === 'apply-selected') {
      const masterRun = db.prepare("SELECT result_json FROM aglis_sync_runs WHERE action = 'master' AND status = 'success' ORDER BY id DESC LIMIT 1").get();
      if (!masterRun?.result_json) {
        throw new Error('Belum ada data master yang di-fetch. Klik "Ambil Master dari AGLiS" terlebih dahulu.');
      }
      snapshot = JSON.parse(masterRun.result_json);
    } else {
      const snapshotFromWorker = await fetchInWorker(action, (event) => updateRun(db, runId, {
        progress: event.progress,
        stage: event.stage,
        message: event.message,
        row_count: event.rows || 0,
      }));
      snapshot = snapshotFromWorker;
    }
    updateRun(db, runId, { progress: 100, stage: action === 'apply' || action === 'apply-selected' ? 'apply' : 'complete', message: action === 'apply' ? 'Menyimpan data master lokal...' : action === 'apply-selected' ? 'Menyimpan data terpilih...' : action === 'criteria' ? 'Kriteria bulanan selesai.' : 'Pengambilan master selesai.' });
    let counts = null;
    if (action === 'apply') counts = applySnapshot(db, snapshot);
    else if (action === 'apply-selected') {
      const tables = db.prepare("SELECT counts_json FROM aglis_sync_runs WHERE run_id = ?").get(runId);
      const selectedTables = tables.counts_json ? JSON.parse(tables.counts_json).tables : [];
      counts = applySnapshotSelected(db, snapshot, selectedTables);
    }
    const duration = Date.now() - started;
    updateRun(db, runId, {
      status: 'success', progress: 100, stage: 'complete',
      message: action === 'apply' ? 'Sinkronisasi master lokal selesai.' : action === 'criteria' ? 'Pengambilan kriteria bulanan selesai.' : 'Pengambilan master selesai.',
      finished_at: now(), duration_ms: duration,
      period_year: snapshot.period?.year || null,
      period_month: snapshot.period?.month || null,
      row_count: Object.values(snapshot).filter(Array.isArray).reduce((total, rows) => total + rows.length, 0),
      counts_json: counts ? JSON.stringify(counts) : null,
      result_json: JSON.stringify(snapshot),
    });
  } catch (error) {
    updateRun(db, runId, { status: 'error', progress: 100, stage: 'error', message: 'Sinkronisasi gagal.', finished_at: now(), duration_ms: Date.now() - started, error_message: error.message });
  } finally {
    await close().catch(() => {});
  }
}

function createAglisRouter(db) {
  const router = express.Router();
  ensureSyncRuns(db);
  router.use(requireAuth, requireRole('superadmin'));

  router.get('/runs', (req, res) => {
    const runs = db.prepare(`SELECT run_id, action, status, progress, stage, message, started_at, finished_at, duration_ms, period_year, period_month, row_count, counts_json, error_message FROM aglis_sync_runs ORDER BY id DESC LIMIT 30`).all();
    return res.json({ total: db.prepare('SELECT COUNT(*) AS count FROM aglis_sync_runs').get().count, runs: runs.map((run) => ({ ...run, counts: run.counts_json ? JSON.parse(run.counts_json) : null })) });
  });

  router.get('/runs/:runId', (req, res) => {
    const run = db.prepare('SELECT * FROM aglis_sync_runs WHERE run_id = ?').get(req.params.runId);
    if (!run) return res.status(404).json({ error: { code: 'RUN_NOT_FOUND', message: 'Run AGLiS tidak ditemukan.' } });
    return res.json({ ...run, counts: run.counts_json ? JSON.parse(run.counts_json) : null, result: run.result_json ? JSON.parse(run.result_json) : null });
  });

  router.post('/sync', aglisSyncLimiter, (req, res) => {
    const requestedAction = req.body?.action;
    const action = ['master', 'criteria', 'apply', 'apply-selected'].includes(requestedAction) ? requestedAction : 'master';
    if (action === 'apply' && masterAlreadyApplied(db)) {
      return res.status(409).json({ error: { code: 'MASTER_ALREADY_APPLIED', message: 'Data master AGLiS sudah pernah diterapkan penuh. Gunakan "Terapkan Terpilih" untuk update parsial.' } });
    }
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const countsJson = action === 'apply-selected' ? JSON.stringify({ tables: req.body?.tables || [] }) : null;
    db.prepare(`INSERT INTO aglis_sync_runs (run_id, action, status, progress, stage, message, started_at, counts_json) VALUES (?, ?, 'running', 0, 'starting', 'Menyiapkan koneksi AGLiS...', ?, ?)`).run(runId, action, now(), countsJson);
    setImmediate(() => executeRun(db, runId, action));
    return res.status(202).json({ runId });
  });

  router.get('/preview', async (req, res) => {
    try { return res.json(await fetchSnapshot({ includeCriteria: false })); }
    catch (error) { return res.status(502).json({ error: { code: 'AGLIS_UNAVAILABLE', message: error.message } }); }
    finally { await close().catch(() => {}); }
  });

  router.post('/criteria-filtered', async (req, res) => {
    const { area, cabang, sales, month } = req.body || {};
    if (!month) {
      return res.status(400).json({ error: { code: 'MISSING_MONTH', message: 'Parameter bulan wajib diisi.' } });
    }
    try {
      const result = await fetchCriteriaFiltered({ area, cabang, sales, month, db });
      return res.json(result);
    } catch (error) {
      return res.status(502).json({ error: { code: 'AGLIS_UNAVAILABLE', message: error.message } });
    }
  });

  router.post('/apply', async (req, res) => {
    if (masterAlreadyApplied(db)) {
      return res.status(409).json({ error: { code: 'MASTER_ALREADY_APPLIED', message: 'Data master AGLiS sudah pernah diterapkan penuh. Gunakan "Terapkan Terpilih" untuk update parsial.' } });
    }
    // Gunakan snapshot master yang sudah di-fetch dan di-preview (dari run 'master' sukses)
    const masterRun = db.prepare("SELECT result_json FROM aglis_sync_runs WHERE action = 'master' AND status = 'success' ORDER BY id DESC LIMIT 1").get();
    if (!masterRun?.result_json) {
      return res.status(400).json({ error: { code: 'NO_MASTER_PREVIEW', message: 'Belum ada data master yang di-fetch. Klik "Ambil master" terlebih dahulu.' } });
    }
    try {
      const snapshot = JSON.parse(masterRun.result_json);
      const counts = applySnapshot(db, snapshot);
      return res.json({ message: 'Master lokal diperbarui dari preview AGLiS (semua tabel).', counts, period: snapshot.period });
    } catch (error) {
      return res.status(500).json({ error: { code: 'APPLY_FAILED', message: error.message } });
    }
  });

  router.post('/apply-selected', async (req, res) => {
    const selectedTables = req.body?.tables || [];
    const items = req.body?.items || [];
    if (!Array.isArray(selectedTables) && !Array.isArray(items)) {
      return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'Parameter "tables" atau "items" wajib diisi.' } });
    }
    // Gunakan snapshot master yang sudah di-fetch dan di-preview (dari run 'master' sukses)
    const masterRun = db.prepare("SELECT result_json FROM aglis_sync_runs WHERE action = 'master' AND status = 'success' ORDER BY id DESC LIMIT 1").get();
    if (!masterRun?.result_json) {
      return res.status(400).json({ error: { code: 'NO_MASTER_PREVIEW', message: 'Belum ada data master yang di-fetch. Klik "Ambil master" terlebih dahulu.' } });
    }
    try {
      const snapshot = JSON.parse(masterRun.result_json);
      let counts = {};
      if (selectedTables.length > 0) {
        counts = applySnapshotSelected(db, snapshot, selectedTables);
      }
      if (items.length > 0) {
        // Group items by table key based on which preview table they came from
        // items carry table info implicitly via the snapshot structure; we infer from keys
        const tableKey = items[0].__tableKey || 'positions'; // default fallback
        const itemCounts = applySnapshotItems(db, snapshot, tableKey, items);
        counts = { ...counts, ...itemCounts };
      }
      return res.json({ message: 'Data terpilih berhasil diterapkan.', counts, period: snapshot.period, tables: selectedTables, items: items.length });
    } catch (error) {
      return res.status(500).json({ error: { code: 'APPLY_SELECTED_FAILED', message: error.message } });
    }
  });

  return router;
}
module.exports = createAglisRouter;
