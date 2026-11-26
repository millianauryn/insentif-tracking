const http = require('http');

function request(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 3002,
      path: path,
      method: 'GET'
    };
    const req = http.request(options, (res) => {
      console.log(`${path} → Status: ${res.statusCode}`);
      console.log(`  Cache-Control: ${res.headers['cache-control'] || 'none'}`);
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        console.log(`  Body length: ${body.length}`);
        if (body.length > 0 && body.includes('canManageAdmin')) {
          console.log('  ★★★ Contains canManageAdmin! ★★★');
        }
        resolve({ status: res.statusCode });
      });
    });
    req.on('error', (e) => resolve({ status: 'ERROR', error: e.message }));
    req.end();
  });
}

async function main() {
  await request('/login');
  await request('/assets/index-D26bwZeT.js');
  await request('/assets/index-Dj2_HCWi.js');
}

main().catch(console.error);