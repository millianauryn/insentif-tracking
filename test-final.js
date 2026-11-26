const http = require('http');

const cookieJar = {};

function parseSetCookie(headers) {
  const result = {};
  const raw = headers.getSetCookie ? headers.getSetCookie() : (headers['set-cookie'] || '');
  const cookies = Array.isArray(raw) ? raw : [raw];
  for (const cookie of cookies) {
    const parts = cookie.split(';');
    const kv = parts[0].split('=');
    if (kv[0].trim()) result[kv[0].trim()] = kv[1] || '';
  }
  return result;
}

function request(path, opts = {}) {
  return new Promise((resolve, reject) => {
    const headers = {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:3002'
    };
    if (cookieJar.session_token) headers['Cookie'] = `session_token=${cookieJar.session_token}; csrf_token=${cookieJar.csrf_token || ''}`;
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(opts.method || 'GET') && cookieJar.csrf_token) {
      headers['X-CSRF-Token'] = cookieJar.csrf_token;
    }

    const options = {
      hostname: 'localhost',
      port: 3002,
      path: path,
      method: opts.method || 'GET',
      headers
    };

    const req = http.request(options, (res) => {
      Object.assign(cookieJar, parseSetCookie(res.headers));
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });

    req.on('error', reject);
    if (opts.body) req.write(JSON.stringify(opts.body));
    req.end();
  });
}

async function main() {
  console.log('=== Test 1: Health ===');
  const r1 = await request('/api/health');
  console.log('Status:', r1.status, 'Body:', JSON.stringify(r1.body));

  console.log('\n=== Test 2: Login ===');
  const r2 = await request('/api/auth/login', { method: 'POST', body: { username: 'superadmin', password: '123456' } });
  console.log('Status:', r2.status, 'Body:', JSON.stringify(r2.body));
  console.log('Cookies:', JSON.stringify(cookieJar));

  if (r2.status !== 200) return;

  console.log('\n=== Test 3: /auth/me ===');
  const r3 = await request('/api/auth/me');
  console.log('Status:', r3.status, 'Body:', JSON.stringify(r3.body));

  console.log('\n=== Test 4: Change password (self) ===');
  const r4 = await request('/api/auth/change-password', { method: 'POST', body: { current_password: '123456', new_password: 'verify123' } });
  console.log('Status:', r4.status, 'Body:', JSON.stringify(r4.body));

  console.log('\n=== Test 5: Old password rejected ===');
  const r5 = await request('/api/auth/login', { method: 'POST', body: { username: 'superadmin', password: '123456' } });
  console.log('Status:', r5.status);

  console.log('\n=== Test 6: New password works ===');
  const r6 = await request('/api/auth/login', { method: 'POST', body: { username: 'superadmin', password: 'verify123' } });
  console.log('Status:', r6.status);

  // Reset back
  const r7 = await request('/api/auth/change-password', { method: 'POST', body: { current_password: 'verify123', new_password: '123456' } });
  console.log('\nReset to 123456:', r7.status);
}

main().catch(console.error);