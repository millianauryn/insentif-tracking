// Satu-satunya lapisan HTTP klien: CSRF double-submit, timeout 20dtk, redirect 401, format error seragam.
// apiRequest dipakai endpoint (path diawali '/api'), `api` dipakai AuthContext (path relatif: '/auth/me').
// Keduanya lewat buildUrl sehingga aturan BASE_URL cuma satu tempat.
const BASE = `${import.meta.env.BASE_URL}api`;
const LOGIN_PATH = `${import.meta.env.BASE_URL}login`.replace(/\/+$/, '');

function buildUrl(path) {
  const rel = path.startsWith('/api') ? path.slice(4) : path;
  return `${BASE}${rel}`;
}

function getCookie(name) {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(';').shift();
  return null;
}

async function raw(method, path, { params, data, timeout = 20000 } = {}) {
  const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
  const headers = new Headers();
  if (data !== undefined) headers.set('Content-Type', 'application/json');
  // CSRF double-submit: send csrf_token cookie as X-CSRF-Token header on state-changing requests.
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    const csrf = getCookie('csrf_token');
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(`${buildUrl(path)}${qs}`, {
      method,
      headers,
      credentials: 'include',
      body: data === undefined ? undefined : (typeof data === 'string' ? data : JSON.stringify(data)),
      signal: ctrl.signal,
    });
  } catch (err) {
    const error = new Error(err.name === 'AbortError' ? 'Timeout' : err.message);
    error.code = 'NETWORK_ERROR';
    throw error;
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Request failed');
    error.code = body?.error?.code || 'REQUEST_FAILED';
    error.status = res.status;
    error.response = { status: res.status, data: body || {} };
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith(LOGIN_PATH)) {
      window.location.href = LOGIN_PATH;
    }
    throw error;
  }
  return body;
}

// Dipakai AuthContext: api.post('/auth/login', {...}) -> BASE + path.
export const api = {
  get: (path, opts) => raw('get', path, opts),
  post: (path, data) => raw('post', path, { data }),
};

export async function apiRequest(path, options = {}) {
  const { params, body, ...rest } = options;
  const method = rest.method || 'GET';
  return raw(method, path, { params, data: body, ...rest });
}

export async function downloadExcel(ids) {
  const csrfHeaders = { 'Content-Type': 'application/json', ...(getCookie('csrf_token') ? { 'X-CSRF-Token': getCookie('csrf_token') } : {}) };
  let res = await fetch(buildUrl('/api/documents/export-excel'), {
    method: 'POST',
    headers: csrfHeaders,
    credentials: 'include',
    body: JSON.stringify({ ids, async: ids.length > 20 }),
  });
  // Export besar berjalan di antrean server: tunggu selesai lalu unduh hasilnya.
  if (res.status === 202) {
    const { jobId } = await res.json().catch(() => ({}));
    if (!jobId) throw new Error('Export gagal dimulai');
    let done = false;
    for (let i = 0; i < 90 && !done; i += 1) {
      await new Promise((r) => setTimeout(r, 800));
      const st = await fetch(buildUrl(`/api/documents/export-excel/jobs/${jobId}`), { credentials: 'include' });
      if (!st.ok) throw new Error('Job export tidak ditemukan atau sudah kedaluwarsa. Mulai ekspor lagi.');
      const body = await st.json().catch(() => null);
      if (body?.status === 'done') done = true;
      else if (body?.status === 'failed') throw new Error(typeof body.error === 'string' && body.error ? body.error : 'Export gagal');
    }
    if (!done) throw new Error('Export timeout, coba lagi beberapa saat lagi');
    res = await fetch(buildUrl(`/api/documents/export-excel/jobs/${jobId}/download`), { credentials: 'include' });
  }
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    const error = new Error(body?.error?.message || 'Gagal membuat file Excel');
    error.response = { status: res.status, data: body || {} };
    if (res.status === 401) window.location.href = LOGIN_PATH;
    throw error;
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1] || 'insentif.xlsx';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadMasterTemplate() {
  const res = await fetch(buildUrl('/api/master-data/import-template'), { credentials: 'include' });
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    const error = new Error(body?.error?.message || 'Gagal mengunduh template Excel');
    error.response = { status: res.status, data: body || {} };
    if (res.status === 401) window.location.href = LOGIN_PATH;
    throw error;
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1] || 'master-template.xlsx';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importMasterWorkbook(file) {
  const form = new FormData();
  form.append('file', file);
  const headers = new Headers();
  const csrf = getCookie('csrf_token');
  if (csrf) headers.set('X-CSRF-Token', csrf);
  const res = await fetch(buildUrl('/api/master-data/import'), {
    method: 'POST',
    headers,
    credentials: 'include',
    body: form,
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Import gagal');
    error.code = body?.error?.code || 'REQUEST_FAILED';
    error.status = res.status;
    error.response = { status: res.status, data: body || {} };
    if (res.status === 401) window.location.href = LOGIN_PATH;
    throw error;
  }
  return body;
}

export function errMsg(error) {
  if (!error?.response) {
    return 'Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.';
  }
  if (error.response.status === 429) {
    return 'Terlalu banyak percobaan masuk, coba lagi 1 menit lagi.';
  }
  return (
    error?.response?.data?.error?.message ||
    error?.response?.data?.message ||
    error?.message ||
    'Terjadi kesalahan.'
  );
}

export function changePassword(currentPassword, newPassword) {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
}

export function adminChangePassword(userId, newPassword) {
  return apiRequest(`/api/auth/change-password/${userId}`, {
    method: 'POST',
    body: JSON.stringify({ new_password: newPassword }),
  });
}

export function createDocument(input) {
  return apiRequest('/api/documents', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updateDocument(id, input) {
  return apiRequest(`/api/documents/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function finalizeDocument(id) {
  return apiRequest(`/api/documents/${id}/finalize`, { method: 'POST' })
}

export function deleteDocument(id) {
  return apiRequest(`/api/documents/${id}`, { method: 'DELETE' })
}

export function getDocument(id) {
  return apiRequest(`/api/documents/${id}`)
}

export function getDocumentHistory(id) {
  return apiRequest(`/api/documents/${id}/history`)
}

// Default batas 500: daftar tumbuh per bulan, muat 500 teratas cukup untuk bertahun-tahun kantor.
export function listDocuments(params = { limit: 500 }) {
  return apiRequest('/api/documents', { params })
}

// Ringkasan kriteria banyak dokumen dalam satu request (Dashboard & Grafik Omzet).
export async function getCriteriaSummary(ids) {
  const unique = [...new Set((ids || []).map(Number).filter(Number.isInteger))];
  const summaries = [];
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const res = await apiRequest('/api/documents/criteria-summary', { params: { ids: chunk.join(',') } });
    summaries.push(...(res.summaries || []));
  }
  return summaries;
}

export function listDocumentFormats() {
  return apiRequest('/api/document-formats')
}

// Pratinjau baris SPV (golongan + kriteria) untuk SPV + rentang tertentu, tanpa menyimpan dokumen.
export function previewSpvRows(params) {
  return apiRequest('/api/documents/spv/preview', { params })
}

export function listUsers() {
  return apiRequest('/api/users')
}

export function getPageAccess() {
  return apiRequest('/api/page-access')
}

// Import batch: satu file Excel berisi banyak sheet sales.
// Nama sheet dikirim base64(JSON) agar sampai utuh lewat multipart.
const toB64Json = (list) => {
  const bytes = new TextEncoder().encode(JSON.stringify(list || []))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export async function importIncentiveExcel(file, sheets, formatId, overwrite = []) {
  const form = new FormData()
  form.append('file', file)
  form.append('format_id', String(formatId))
  form.append('sheets_b64', toB64Json(sheets))
  form.append('overwrite_b64', toB64Json(overwrite))
  const csrf = getCookie('csrf_token')
  const res = await fetch(buildUrl('/api/documents/import-excel'), {
    method: 'POST',
    headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    credentials: 'include',
    body: form,
  })
  let body = null
  try { body = await res.json() } catch { body = null }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Gagal mengimport Excel')
    error.response = { status: res.status, data: body || {} }
    throw error
  }
  return body
}

// Parse penuh satu sheet (data golongan+kriteria) untuk tombol Muat.
export async function parseSheetExcel(file, sheetName) {
  const form = new FormData()
  form.append('file', file)
  form.append('sheet', sheetName)
  const csrf = getCookie('csrf_token')
  const res = await fetch(buildUrl('/api/documents/parse-sheet'), {
    method: 'POST',
    headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    credentials: 'include',
    body: form,
  })
  let body = null
  try { body = await res.json() } catch { body = null }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Gagal membaca sheet Excel')
    error.response = { status: res.status, data: body || {} }
    throw error
  }
  return body
}

// Grid sel asli satu sheet untuk pane preview popup pemilih sheet.
export async function previewIncentiveSheet(file, sheetName) {
  const form = new FormData()
  form.append('file', file)
  form.append('sheet', sheetName)
  const csrf = getCookie('csrf_token')
  const res = await fetch(buildUrl('/api/documents/preview-excel'), {
    method: 'POST',
    headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    credentials: 'include',
    body: form,
  })
  let body = null
  try { body = await res.json() } catch { body = null }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Gagal membaca preview Excel')
    error.response = { status: res.status, data: body || {} }
    throw error
  }
  return body
}

// Upload file laporan insentif (.xlsx) dan kembalikan semua sheet siap isi form.
export async function parseIncentiveExcel(file) {
  const form = new FormData()
  form.append('file', file)
  const csrf = getCookie('csrf_token')
  const res = await fetch(buildUrl('/api/documents/parse-excel'), {
    method: 'POST',
    headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    credentials: 'include',
    body: form,
  })
  let body = null
  try { body = await res.json() } catch { body = null }
  if (!res.ok) {
    const error = new Error(body?.error?.message || 'Gagal membaca file Excel')
    error.response = { status: res.status, data: body || {} }
    throw error
  }
  return body
}

export function getLogs(params = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null),
  ).toString()
  return apiRequest(`/api/logs${qs ? `?${qs}` : ''}`)
}

export function setPageAccess(role, pageKey, allowed) {
  return apiRequest('/api/page-access', { method: 'PUT', body: JSON.stringify({ role, page_key: pageKey, allowed }) })
}

export function createUser(input) {
  return apiRequest('/api/users', { method: 'POST', body: JSON.stringify(input) })
}

export function updateUser(id, input) {
  return apiRequest(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteUser(id) {
  return apiRequest(`/api/users/${id}`, { method: 'DELETE' })
}

export function listPositions() {
  return apiRequest('/api/positions')
}

export function createPosition(input) {
  return apiRequest('/api/positions', { method: 'POST', body: JSON.stringify(input) })
}

export function updatePosition(id, input) {
  return apiRequest(`/api/positions/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deletePosition(id) {
  return apiRequest(`/api/positions/${id}`, { method: 'DELETE' })
}

export function applyCriteriaPreset(input) {
  return apiRequest('/api/positions/apply-criteria-preset', { method: 'POST', body: JSON.stringify(input) })
}

export function listCriteria() {
  return apiRequest('/api/criteria-definitions')
}

export function listTrashCriteria() {
  return apiRequest('/api/criteria-definitions?trash=1')
}

export function deleteCriteria(id) {
  return apiRequest(`/api/criteria-definitions/${id}`, { method: 'DELETE' })
}

export function createCriteria(input) {
  return apiRequest('/api/criteria-definitions', { method: 'POST', body: JSON.stringify(input) })
}

export function updateCriteria(id, input) {
  return apiRequest(`/api/criteria-definitions/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function listMasterData() {
  return apiRequest('/api/master-data')
}

export function createDivision(input) {
  return apiRequest('/api/master-data/divisions', { method: 'POST', body: JSON.stringify(input) })
}

export function updateDivision(id, input) {
  return apiRequest(`/api/master-data/divisions/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteDivision(id) {
  return apiRequest(`/api/master-data/divisions/${id}`, { method: 'DELETE' })
}

export function createPrincipal(input) {
  return apiRequest('/api/master-data/principals', { method: 'POST', body: JSON.stringify(input) })
}

export function updatePrincipal(id, input) {
  return apiRequest(`/api/master-data/principals/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deletePrincipal(id) {
  return apiRequest(`/api/master-data/principals/${id}`, { method: 'DELETE' })
}

export function createBrand(input) {
  return apiRequest('/api/master-data/brands', { method: 'POST', body: JSON.stringify(input) })
}

export function updateBrand(id, input) {
  return apiRequest(`/api/master-data/brands/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteBrand(id) {
  return apiRequest(`/api/master-data/brands/${id}`, { method: 'DELETE' })
}

export function createRegion(input) {
  return apiRequest('/api/master-data/regions', { method: 'POST', body: JSON.stringify(input) })
}

export function updateRegion(id, input) {
  return apiRequest(`/api/master-data/regions/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteRegion(id) {
  return apiRequest(`/api/master-data/regions/${id}`, { method: 'DELETE' })
}

export function createBranch(input) {
  return apiRequest('/api/master-data/branches', { method: 'POST', body: JSON.stringify(input) })
}

export function updateBranch(id, input) {
  return apiRequest(`/api/master-data/branches/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteBranch(id) {
  return apiRequest(`/api/master-data/branches/${id}`, { method: 'DELETE' })
}

export function getUnknownSalesmen() {
  return apiRequest('/api/master-data/unknown-salesmen')
}

export function deleteUnknownSalesman(id) {
  return apiRequest(`/api/master-data/unknown-salesmen/${id}`, { method: 'DELETE' })
}
