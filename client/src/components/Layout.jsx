import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Button } from './ui/button';
import Modal from './Modal';
import { ChartLine, ChevronDown, Clock, Crown, Database, Eye, EyeOff, FileText, FolderOpen, Home, LayoutDashboard, ClipboardList, Lock, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canOpenPage, firstOpenPage, PAGE_ORDER } from '../access';
import pbgLogo from '../assets/logo-pbg.png';
import { changePassword, errMsg } from '../api';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', end: true, page: 'dashboard', icon: LayoutDashboard },
];

// Analisa Dokumen berisi dua halaman terpisah.
const ANALISA_CHILDREN = [
  { to: '/analisa/grafik-omzet', label: 'Grafik Omzet', page: 'insetif', icon: ChartLine },
  { to: '/analisa/dokumen-tersimpan', label: 'Dokumen Tersimpan', page: 'insetif', icon: FolderOpen },
];

const DOC_CHILDREN = [
  { to: '/documents/sales', label: 'Sales', page: 'documents_sales', icon: FileText },
  { to: '/documents/spv', label: 'SPV', page: 'documents_spv', icon: ClipboardList },
  { to: '/documents/bm', label: 'BM', page: 'documents_bm', icon: Crown },
];

function LiveClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const tanggal = now.toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const jam = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

  return (
    <span
      className="hidden items-center gap-1.5 whitespace-nowrap text-[11.5px] text-ink-400 md:inline-flex"
      aria-label={`Waktu sekarang ${tanggal} ${jam}`}
    >
      <Clock size={12} className="shrink-0" aria-hidden="true" />
      <span>{tanggal}</span>
      <span className="text-ink-300" aria-hidden="true">·</span>
      <span className="font-mono text-[12px] font-semibold tabular-nums text-ink-600">{jam}</span>
    </span>
  );
}

export default function Layout({ title, breadcrumb = [], actions, children }) {
  const { user, logout, refreshUser } = useAuth();
  const isSuper = user?.role === 'superadmin';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fabLabelOpen, setFabLabelOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [analisaOpen, setAnalisaOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [changePwdLoading, setChangePwdLoading] = useState(false);
  const [changePwdCurrent, setChangePwdCurrent] = useState('');
  const [changePwdNew, setChangePwdNew] = useState('');
  const [changePwdConfirm, setChangePwdConfirm] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [changePwdError, setChangePwdError] = useState('');
  const [changePwdSuccess, setChangePwdSuccess] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const menuBtnRef = useRef(null);
  const closeBtnRef = useRef(null);
  const accountRef = useRef(null);
  const wasOpen = useRef(false);

  const docChildren = DOC_CHILDREN.filter((c) => canOpenPage(user, c.page));
  const analisaChildren = ANALISA_CHILDREN.filter((c) => canOpenPage(user, c.page));
  const docActive = location.pathname.startsWith('/documents');
  const initial = String(user?.name || user?.username || '?').trim().charAt(0).toUpperCase();

  // Drawer dan menu akun tertutup saat pindah halaman.
  useEffect(() => { setDrawerOpen(false); setAccountOpen(false); }, [location.pathname, location.search]);

  // Submenu otomatis terbuka bila route aktif ada di dalamnya.
  const insideDocs = location.pathname.startsWith('/documents');
  useEffect(() => { if (insideDocs) setDocOpen(true); }, [insideDocs]);
  const insideAnalisa = location.pathname.startsWith('/analisa');
  useEffect(() => { if (insideAnalisa) setAnalisaOpen(true); }, [insideAnalisa]);

  // Menu akun: klik di luar atau Escape menutupnya.
  useEffect(() => {
    if (!accountOpen) return undefined;
    const onPointer = (e) => { if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setAccountOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [accountOpen]);

  // Drawer tertutup dengan Escape; halaman tidak ikut scroll selama terbuka.
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  // Fokus pindah ke tombol tutup saat drawer dibuka, kembali ke hamburger saat ditutup.
  useEffect(() => {
    if (drawerOpen) {
      closeBtnRef.current?.focus();
      wasOpen.current = true;
    } else if (wasOpen.current) {
      menuBtnRef.current?.focus();
      wasOpen.current = false;
    }
  }, [drawerOpen]);

  // Segarkan hak akses tiap pindah halaman: perubahan matriks langsung terlihat
  // tanpa logout. Satu request ringan, hasilnya menggantikan user di context.
  useEffect(() => { refreshUser?.(); }, [location.pathname]);

  // Jaga route sesuai matriks halaman: role tanpa akses diarahkan ke halaman
  // pertama yang boleh dibuka, atau layar tanpa akses.
  useEffect(() => {
    if (!user) return;
    const current = PAGE_ORDER.find((p) => location.pathname === p.path || location.pathname.startsWith(`${p.path}/`));
    if (!current || canOpenPage(user, current.key)) return;
    const first = firstOpenPage(user);
    navigate(first ? first.path : '/no-access', { replace: true });
  }, [location.pathname, user]);

  const openChangePassword = () => {
    setChangePwdCurrent('');
    setChangePwdNew('');
    setChangePwdConfirm('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setChangePwdError('');
    setChangePwdSuccess('');
    setChangePwdOpen(true);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangePwdLoading(true);
    setChangePwdError('');
    setChangePwdSuccess('');
    if (changePwdNew !== changePwdConfirm) {
      setChangePwdError('Password baru dan konfirmasi tidak cocok.');
      setChangePwdLoading(false);
      return;
    }
    try {
      await changePassword(changePwdCurrent, changePwdNew);
      setChangePwdSuccess('Password berhasil diubah. Silakan login ulang.');
      setChangePwdCurrent('');
      setChangePwdNew('');
      setChangePwdConfirm('');
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      // Auto-close after 2 detik dan logout
      setTimeout(() => {
        setChangePwdOpen(false);
        logout();
        navigate('/login');
      }, 2000);
    } catch (err) {
      setChangePwdError(errMsg(err));
    } finally {
      setChangePwdLoading(false);
    }
  };

  const rowClass = (active) => `flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-semibold transition-colors ${
    active ? 'bg-emerald-50 text-emerald-800' : 'text-ink-700 hover:bg-slate-100'
  }`;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <a className="skip-link" href="#main-content">Lewati ke konten</a>

      {/* Topbar slim: hamburger + brand/breadcrumb + jam + avatar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-white/95 px-3 backdrop-blur-sm md:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            ref={menuBtnRef}
            type="button"
            aria-label="Buka menu"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            aria-controls="app-drawer"
            onClick={() => setDrawerOpen(true)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border text-ink-600 transition-colors hover:bg-slate-100 hover:text-ink-900"
          >
            <Menu size={16} aria-hidden="true" />
          </button>
          <img src={pbgLogo} alt="Pulau Baru Group" className="h-8 w-8 shrink-0 rounded-full object-contain" />
          <p className="min-w-0 truncate text-[12.5px] text-ink-500">
            <span className="hidden font-semibold sm:inline">Insetive Tracking</span>
            <span className="mx-1 hidden text-ink-400 sm:inline" aria-hidden="true">›</span>
            <span className="font-bold text-ink-900">{breadcrumb.join(' › ') || 'Dashboard'}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <LiveClock />
          <div className="relative" ref={accountRef}>
            <button
              type="button"
              aria-label="Menu akun"
              aria-haspopup="menu"
              aria-expanded={accountOpen}
              aria-controls="account-menu"
              onClick={() => setAccountOpen((v) => !v)}
              className="grid h-8 w-8 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              {initial}
            </button>
            {accountOpen && (
              <div id="account-menu" role="menu" aria-label="Menu akun" className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 px-3.5 py-2.5">
                  <p className="truncate text-[12.5px] font-bold text-ink-900">{user?.name || user?.username || 'Pengguna'}</p>
                  <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.04em] text-ink-400">{user?.role || '-'}</p>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setAccountOpen(false); openChangePassword(); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-ink-700 transition-colors hover:bg-slate-100"
                  >
                    <Lock size={14} className="shrink-0 text-ink-500" aria-hidden="true" />
                    Ganti password
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => { setAccountOpen(false); await logout(); navigate('/login'); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                  >
                    <LogOut size={14} className="shrink-0" aria-hidden="true" />
                    Keluar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="app-main-scroll min-w-0 w-full max-w-full flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 md:px-6 md:py-5">
        <div className="mx-auto w-full max-w-[1440px]">
          {(title || actions) && (
            <div className="mt-1 mb-5 flex flex-col flex-wrap justify-between gap-3 lg:flex-row lg:items-end">
              <h1 className="text-[22px] font-bold tracking-[-0.028em] text-ink-900 lg:text-[24px]">
                {title}
              </h1>
              <div className="flex flex-wrap items-center gap-2">{actions}</div>
            </div>
          )}
          {children}
        </div>
      </main>

      <footer className="hidden px-8 pb-5 text-center text-[11.5px] text-ink-400 lg:block">
        © 2026 Insetive Tracking · Insentif Sales Management
      </footer>

      {/* Drawer: selalu ter-mount untuk animasi geser, inert saat tertutup. */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-[2px]"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        id="app-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu aplikasi"
        aria-hidden={!drawerOpen}
        inert={!drawerOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(288px,85vw)] flex-col border-r border-border bg-white shadow-2xl transition-transform duration-200 ease-out ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
          <div className="flex min-w-0 items-center gap-2">
            <img src={pbgLogo} alt="" className="h-7 w-7 shrink-0 rounded-full object-contain" />
            <span className="truncate text-[13.5px] font-extrabold tracking-[-0.015em] text-ink-900">Insetive Tracking</span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink-500 transition-colors hover:bg-slate-100 hover:text-ink-900"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label="Menu utama">
          <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-400">Menu utama</p>
          <div className="flex flex-col gap-0.5">
            {NAV.filter((item) => canOpenPage(user, item.page)).map((item) => {
              const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
              const ItemIcon = item.icon;
              return (
                <NavLink key={item.label} to={item.to} className={rowClass(active)} aria-current={active ? 'page' : undefined}>
                  <ItemIcon size={15} className="shrink-0" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}

            {/* Analisa Dokumen: accordion berisi halaman grafik dan dokumen tersimpan. */}
            {analisaChildren.length > 0 && (
              <div>
                <button
                  type="button"
                  aria-expanded={analisaOpen}
                  aria-controls="drawer-analisa"
                  onClick={() => setAnalisaOpen((v) => !v)}
                  className={`${rowClass(insideAnalisa)} w-full justify-between`}
                >
                  <span className="inline-flex items-center gap-2">
                    <ChartLine size={15} className="shrink-0" aria-hidden="true" />
                    Analisa Dokumen
                  </span>
                  <ChevronDown size={14} aria-hidden="true" style={{ transform: analisaOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                </button>
                {analisaOpen && (
                  <div id="drawer-analisa" className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-[var(--line)] pl-2">
                    {analisaChildren.map((child) => {
                      const ChildIcon = child.icon;
                      return (
                        <NavLink
                          key={child.to}
                          to={child.to}
                          className={({ isActive }) => `flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                            isActive ? 'bg-emerald-50 text-emerald-800' : 'text-ink-600 hover:bg-slate-100 hover:text-ink-900'
                          }`}
                        >
                          <ChildIcon size={13} className="shrink-0" aria-hidden="true" />
                          {child.label}
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {docChildren.length > 0 && (
              <div>
                <button
                  type="button"
                  aria-expanded={docOpen}
                  onClick={() => setDocOpen((v) => !v)}
                  className={`${rowClass(docActive)} w-full justify-between`}
                >
                  <span className="inline-flex items-center gap-2">
                    <FolderOpen size={15} className="shrink-0" aria-hidden="true" />
                    Inputan Dokumen
                  </span>
                  <ChevronDown size={14} aria-hidden="true" style={{ transform: docOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                </button>
                {docOpen && (
                  <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-[var(--line)] pl-2">
                    {docChildren.map((child) => {
                      const ChildIcon = child.icon;
                      return (
                        <NavLink
                          key={child.to}
                          to={child.to}
                          className={({ isActive }) => `flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                            isActive ? 'bg-emerald-50 text-emerald-800' : 'text-ink-600 hover:bg-slate-100 hover:text-ink-900'
                          }`}
                        >
                          <ChildIcon size={13} className="shrink-0" aria-hidden="true" />
                          {child.label}
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isSuper && (
              <NavLink
                to="/logs"
                className={rowClass(location.pathname.startsWith('/logs'))}
                aria-current={location.pathname.startsWith('/logs') ? 'page' : undefined}
              >
                <ClipboardList size={15} className="shrink-0" aria-hidden="true" />
                Log
              </NavLink>
            )}

            {isSuper && canOpenPage(user, 'master') && (
              <NavLink
                to="/master"
                className={rowClass(location.pathname.startsWith('/master'))}
                aria-current={location.pathname.startsWith('/master') ? 'page' : undefined}
              >
                <Database size={15} className="shrink-0" aria-hidden="true" />
                Data Master
              </NavLink>
            )}
          </div>
        </nav>

        <div className="shrink-0 border-t border-border p-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-800" aria-hidden="true">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-bold text-ink-900">{user?.name || user?.username || 'Pengguna'}</p>
              <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.04em] text-ink-400">{user?.role || '-'}</p>
            </div>
            <Button
              aria-label="Ganti password saya"
              title="Ganti password saya"
              size="icon-sm"
              variant="ghost"
              onClick={openChangePassword}
              className="text-ink-500 hover:bg-black/5"
            >
              <Lock size={15} />
            </Button>
            <Button
              aria-label="Keluar"
              title="Keluar"
              size="icon-sm"
              variant="ghost"
              onClick={async () => { await logout(); navigate('/login'); }}
              className="text-ink-500 hover:bg-black/5 hover:text-[#e11d48]"
            >
              <LogOut size={15} />
            </Button>
          </div>
        </div>
      </aside>

      {/* Change Password Modal (self) */}
      <Modal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} title="Ganti Password" subtitle="Berlaku untuk semua sesi di perangkat lain" width="max-w-md">
        <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
          <div className="relative">
            <label className="block text-[12px] font-semibold text-ink-700 mb-1">Password saat ini</label>
            <input
              type={showCurrent ? 'text' : 'password'}
              value={changePwdCurrent}
              onChange={(e) => setChangePwdCurrent(e.target.value)}
              placeholder="Masukkan password saat ini"
              className="input w-full pr-10"
              disabled={changePwdLoading}
              required
            />
            <button
              type="button"
              onClick={() => setShowCurrent(!showCurrent)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-600"
              aria-label={showCurrent ? 'Sembunyikan password' : 'Tampilkan password'}
            >
              {showCurrent ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
          </div>
          <div className="relative">
            <label className="block text-[12px] font-semibold text-ink-700 mb-1">Password baru</label>
            <input
              type={showNew ? 'text' : 'password'}
              value={changePwdNew}
              onChange={(e) => setChangePwdNew(e.target.value)}
              placeholder="min 6 karakter"
              className="input w-full pr-10"
              disabled={changePwdLoading}
              required
              minLength={6}
            />
            <button
              type="button"
              onClick={() => setShowNew(!showNew)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-600"
              aria-label={showNew ? 'Sembunyikan password' : 'Tampilkan password'}
            >
              {showNew ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
            <p className="text-[11px] text-ink-400 mt-1">min 6 karakter</p>
          </div>
          <div className="relative">
            <label className="block text-[12px] font-semibold text-ink-700 mb-1">Konfirmasi password baru</label>
            <input
              type={showConfirm ? 'text' : 'password'}
              value={changePwdConfirm}
              onChange={(e) => setChangePwdConfirm(e.target.value)}
              placeholder="Konfirmasi password baru"
              className="input w-full pr-10"
              disabled={changePwdLoading}
              required
            />
            <button
              type="button"
              onClick={() => setShowConfirm(!showConfirm)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-600"
              aria-label={showConfirm ? 'Sembunyikan password' : 'Tampilkan password'}
            >
              {showConfirm ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
          </div>
          {changePwdError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm">
              {changePwdError}
            </div>
          )}
          {changePwdSuccess && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-sm">
              {changePwdSuccess}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="ghost" onClick={() => setChangePwdOpen(false)} disabled={changePwdLoading}>
              Batal
            </Button>
            <Button type="submit" variant="default" disabled={changePwdLoading || !changePwdCurrent || !changePwdNew || !changePwdConfirm || changePwdNew !== changePwdConfirm} className="bg-[#0c5848] text-white hover:bg-[#0a4a3c]">
              {changePwdLoading ? 'Mengubah…' : 'Simpan Password Baru'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* FAB kembali ke Dashboard: kiri bawah, sembunyi saat sudah di Dashboard. */}
      {location.pathname !== '/dashboard' && (
        <div
          className="fixed bottom-5 left-5 z-30 flex items-center gap-2"
          onMouseEnter={() => setFabLabelOpen(true)}
          onMouseLeave={() => setFabLabelOpen(false)}
          onFocus={() => setFabLabelOpen(true)}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFabLabelOpen(false); }}
        >
          <button
            type="button"
            aria-label="Kembali ke Dashboard"
            title="Kembali ke Dashboard"
            onClick={() => navigate('/dashboard')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#1F6B50] text-white shadow-lg ring-1 ring-black/10 transition hover:bg-[#18563F] hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F6B50] focus-visible:ring-offset-2"
          >
            <Home size={20} aria-hidden="true" />
          </button>
          {fabLabelOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none whitespace-nowrap rounded-full border border-[var(--line)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] shadow-md"
            >
              Kembali ke Dashboard
            </span>
          )}
        </div>
      )}
    </div>
  );
}
