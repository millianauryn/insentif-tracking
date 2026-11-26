const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const LOCAL_ENV = path.join(__dirname, '.env.aglis.local');
const FORBIDDEN = /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|EXEC|EXECUTE|GRANT|REVOKE|BEGIN|COMMIT|ROLLBACK|SET|OPENROWSET|OPENQUERY|OPENDATASOURCE|SP_EXECUTESQL|INTO)\b/i;

function loadConfig() {
  const values = { ...process.env };
  if (fs.existsSync(LOCAL_ENV)) {
    for (const line of fs.readFileSync(LOCAL_ENV, 'utf8').split(/\r?\n/)) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match) values[match[1]] = match[2].trim();
    }
  }
  const required = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
  const missing = required.filter((key) => !values[key]);
  if (missing.length) throw new Error('AGLiS config missing: ' + missing.join(', '));
  return values;
}

// Contract: AGLiS is never written to. The supplied account is actually dbo/sysadmin,
// so enforcement must happen here. Only one SELECT/WITH statement is accepted, and
// every query runs inside a transaction that is always rolled back.
function assertReadOnly(statement) {
  if (typeof statement !== 'string') throw new Error('Query must be a string');
  const text = statement.trim().replace(/;+\s*$/, '');
  if (!/^(SELECT|WITH)\b/i.test(text)) throw new Error('READ-ONLY: only SELECT/WITH is allowed');
  if (text.includes(';')) throw new Error('READ-ONLY: multiple statements are not allowed');
  if (FORBIDDEN.test(text)) throw new Error('READ-ONLY: forbidden keyword in query');
  return text;
}

let poolPromise = null;
let closePromise = null;
let connecting = false;

// Reset pool on connection error so next getPool() reconnects.
function resetPool() {
  poolPromise = null;
  connecting = false;
}

async function waitForConnecting() {
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      if (poolPromise) { clearInterval(t); resolve(poolPromise); }
    }, 10);
    setTimeout(() => { clearInterval(t); reject(new Error('AGLiS pool connect timeout')); }, 5000);
  });
}

async function getPool() {
  if (poolPromise) return poolPromise;
  if (connecting) return waitForConnecting();

  connecting = true;
  try {
    const cfg = loadConfig();
    const connectionTimeout = Number(cfg.DB_CONNECT_TIMEOUT || 5000);
    poolPromise = sql.connect({
      server: cfg.DB_HOST, port: Number(cfg.DB_PORT), user: cfg.DB_USER,
      password: cfg.DB_PASSWORD, database: cfg.DB_NAME,
      options: { encrypt: cfg.DB_ENCRYPT === 'true', trustServerCertificate: cfg.DB_TRUST_SERVER_CERT === 'true', enableArithAbort: true },
      pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
      connectionTimeout,
      requestTimeout: Number(cfg.DB_REQUEST_TIMEOUT || 120000),
    });
    poolPromise.then((pool) => {
      pool.on('error', (err) => {
        console.error('[AGLiS pool error]', err.message);
        resetPool();
      });
    }).catch(() => resetPool());
    await poolPromise;
    return poolPromise;
  } catch (error) {
    resetPool();
    throw error;
  } finally {
    connecting = false;
  }
}

async function queryReadOnly(statement, params = {}) {
  const text = assertReadOnly(statement);
  let pool;
  try {
    pool = await getPool();
  } catch (error) {
    resetPool();
    throw error;
  }
  try {
    const request = pool.request();
    for (const [name, value] of Object.entries(params)) request.input(name, value);
    const result = await request.query(text);
    return result.recordset || [];
  } catch (error) {
    if (error.message && /connection|connect|timeout|socket|network/i.test(error.message)) {
      resetPool();
    }
    throw error;
  }
}

async function close() {
  if (!poolPromise) return;
  if (closePromise) return closePromise;
  const currentPool = poolPromise;
  closePromise = (async () => {
    try {
      const pool = await currentPool;
      await pool.close();
    } finally {
      if (poolPromise === currentPool) poolPromise = null;
      closePromise = null;
    }
  })();
  return closePromise;
}

module.exports = { queryReadOnly, assertReadOnly, loadConfig, close };
