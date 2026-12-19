// Nyalakan seluruh stack Insetive Tracking sekali jalan:
// build image, start docker compose, lalu tunggu API sehat.
// Jalankan dari server-bun: bun run autostart
import path from 'node:path';

const root = path.join(import.meta.dir, '..', '..');
const url = 'http://127.0.0.1:3012';

console.log('> docker compose up -d --build');
const proc = Bun.spawnSync(['docker', 'compose', 'up', '-d', '--build'], {
  cwd: root,
  stdout: 'inherit',
  stderr: 'inherit',
});
// Compose kadang keluar dengan kode 1 hanya karena peringatan (mis. volume
// external). Keberhasilan sebenarnya diputuskan oleh health check di bawah.
if (proc.exitCode !== 0) console.warn(`(compose keluar dengan kode ${proc.exitCode}, menunggu health check...)`);

process.stdout.write('> menunggu API sehat');
for (let i = 0; i < 60; i += 1) {
  try {
    const res = await fetch(`${url}/api/health`);
    if (res.ok) {
      const body: any = await res.json().catch(() => ({}));
      console.log(`\nWeb siap: ${url} (database: ${body.database || 'ok'})`);
      process.exit(0);
    }
  } catch {
    // API belum menerima koneksi, coba lagi.
  }
  process.stdout.write('.');
  await Bun.sleep(1000);
}

console.error('\nAPI tidak merespons setelah 60 detik. Cek: docker compose logs api');
process.exit(1);
