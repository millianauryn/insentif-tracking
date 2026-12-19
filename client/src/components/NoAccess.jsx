import { Button } from './ui/button';

// Layar terakhir bila role tidak punya akses halaman sama sekali.
export default function NoAccess({ onLogout }) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4">
      <div className="w-full max-w-sm text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-400">Insetive Tracking</p>
        <h1 className="mt-2 text-[20px] font-bold tracking-[-0.02em] text-ink-900">Tidak ada halaman yang bisa diakses</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-500">
          Role akun Anda belum diberi akses halaman. Hubungi superadmin untuk pengaturan akses.
        </p>
        <Button className="mt-5" onClick={onLogout}>Keluar</Button>
      </div>
    </div>
  );
}
