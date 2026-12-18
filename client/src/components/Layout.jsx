import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Button } from './ui/button';
import Modal from './Modal';
import { ChevronDown, Clock, Eye, EyeOff, Lock, LogOut, Menu } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canOpenPage, firstOpenPage, PAGE_ORDER } from '../access';
import pbgLogo from '../assets/logo-pbg.png';
import { changePassword, errMsg } from '../api';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', end: true, page: 'dashboard' },
  { to: '/insetif', label: 'Analisa Dokumen', end: true, page: 'insetif' },
];

const DOC_CHILDREN = [
  { to: '/documents/sales', label: 'Sales', page: 'documents_sales' },
  { to: '/documents/spv', label: 'SPV', page: 'documents_spv' },
  { to: '/documents/bm', label: 'BM', page: 'documents_bm' },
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
      className="hidden items-center gap-1.5 whitespace-nowrap text-[11.5px] text-ink-400 sm:inline-flex"
      aria-label={`Waktu sekarang ${tanggal} ${jam}`}
    >
      <Clock size={12} className="shrink-0" aria-hidden="true" />
      <span className="hidden md:inline">{tanggal}</span>
      <span className="hidden text-ink-300 md:inline" aria-hidden="true">·</span>
      <span className="font-mono text-[12px] font-semibold tabular-nums text-ink-600">{jam}</span>
    </span>
  );
}

// Navigasi utama sebagai pill melayang di tengah atas. Menggantikan sidebar
// kiri; semua tujuan dan aksi akun yang lama tetap sama.
function PillNav({ onChangePassword }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [docOpen, setDocOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const rootRef = useRef(null);

  const isSuper = user?.role === 'superadmin';
  const docChildren = DOC_CHILDREN.filter((c) => canOpenPage(user, c.page));
  const docActive = location.pathname.startsWith('/documents');
  const initial = String(user?.name || user?.username || '?').trim().charAt(0).toUpperCase();

  const closePopovers = () => { setDocOpen(false); setAccountOpen(false); setMobileOpen(false); };

  // Popover tertutup saat klik di luar pill atau menekan Escape.
  useEffect(() => {
    const onPointer = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) closePopovers(); };
    const onKey = (e) => { if (e.key === 'Escape') closePopovers(); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Popover tidak terbawa ke halaman lain.
  useEffect(() => { closePopovers(); }, [location.pathname, location.search]);

  // Efek scroll halus: pill lebih tegas saat konten tabel lewat di belakangnya.
  useEffect(() => {
    const scroller = document.querySelector('.app-main-scroll');
    if (!scroller) return undefined;
    const onScroll = () => setScrolled(scroller.scrollTop > 8);
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

  const pillClass = (active) => `inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[12.5px] font-semibold transition-colors ${
    active ? 'bg-emerald-50 text-emerald-800' : 'text-ink-600 hover:bg-slate-100 hover:text-ink-900'
  }`;
  const menuItemClass = 'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-ink-700 transition-colors hover:bg-slate-100';

  return (
    <div className="fixed left-1/2 top-3 z-40 w-fit max-w-[calc(100vw-2rem)] -translate-x-1/2">
      <nav
        ref={rootRef}
        aria-label="Navigasi utama"
        className={`flex h-[52px] items-center gap-1 rounded-full border bg-white/90 px-2 backdrop-blur-md transition-shadow duration-200 ${
          scrolled ? 'border-slate-300/80 shadow-xl shadow-slate-900/10' : 'border-slate-200/80 shadow-lg shadow-slate-900/5'
        }`}
      >
        {/* Kiri: brand */}
        <Link to="/dashboard" className="flex shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-1.5" aria-label="Insetive Tracking, ke Dashboard">
          <img src={pbgLogo} alt="" className="h-8 w-8 rounded-full object-contain" />
          <span className="hidden whitespace-nowrap text-[12.5px] font-extrabold tracking-[-0.015em] text-ink-900 xl:inline">Insetive Tracking</span>
        </Link>

        <span className="mx-0.5 hidden h-5 w-px bg-slate-200 lg:block" aria-hidden="true" />

        {/* Tengah: menu utama (desktop) */}
        <div className="hidden items-center gap-0.5 lg:flex">
          {NAV.filter((item) => canOpenPage(user, item.page)).map((item) => {
            const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.label}
                to={item.to}
                className={pillClass(active)}
                aria-current={active ? 'page' : undefined}
              >
                {item.label}
              </NavLink>
            );
          })}

          {docChildren.length > 0 && (
            <div className="relative">
              <button
                type="button"
                className={pillClass(docActive)}
                aria-haspopup="menu"
                aria-expanded={docOpen}
                aria-current={docActive ? 'page' : undefined}
                onClick={() => { setDocOpen((v) => !v); setAccountOpen(false); setMobileOpen(false); }}
              >
                Inputan Dokumen
                <ChevronDown size={13} aria-hidden="true" style={{ transform: docOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>
              {docOpen && (
                <div role="menu" aria-label="Inputan Dokumen" className="absolute left-0 top-full z-50 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  {docChildren.map((child) => (
                    <NavLink
                      key={child.to}
                      to={child.to}
                      role="menuitem"
                      aria-current={location.pathname === child.to ? 'page' : undefined}
                      className={({ isActive }) => `flex items-center justify-between rounded-lg px-2.5 py-2 text-[12.5px] font-semibold transition-colors ${
                        isActive ? 'bg-emerald-50 text-emerald-800' : 'text-ink-700 hover:bg-slate-100'
                      }`}
                    >
                      {child.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )}

          {isSuper && canOpenPage(user, 'master') && (
            <NavLink
              to="/master"
              className={pillClass(location.pathname.startsWith('/master'))}
              aria-current={location.pathname.startsWith('/master') ? 'page' : undefined}
            >
              Data Master
            </NavLink>
          )}
        </div>

        {/* Tengah: hamburger di layar kecil */}
        <div className="relative lg:hidden">
          <button
            type="button"
            aria-label="Buka menu"
            aria-haspopup="menu"
            aria-expanded={mobileOpen}
            onClick={() => { setMobileOpen((v) => !v); setDocOpen(false); setAccountOpen(false); }}
            className="grid h-8 w-8 place-items-center rounded-full text-ink-600 transition-colors hover:bg-slate-100 hover:text-ink-900"
          >
            <Menu size={17} aria-hidden="true" />
          </button>
          {mobileOpen && (
            <div role="menu" aria-label="Menu utama" className="absolute left-0 top-full z-50 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {NAV.filter((item) => canOpenPage(user, item.page)).map((item) => (
                <NavLink key={item.label} to={item.to} role="menuitem" className={menuItemClass}>{item.label}</NavLink>
              ))}
              {docChildren.length > 0 && (
                <>
                  <p className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.05em] text-ink-400">Inputan Dokumen</p>
                  {docChildren.map((child) => (
                    <NavLink key={child.to} to={child.to} role="menuitem" className={menuItemClass}>{child.label}</NavLink>
                  ))}
                </>
              )}
              {isSuper && canOpenPage(user, 'master') && (
                <NavLink to="/master" role="menuitem" className={menuItemClass}>Data Master</NavLink>
              )}
            </div>
          )}
        </div>

        {/* Kanan: akun */}
        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden="true" />
        <div className="relative">
          <button
            type="button"
            aria-label="Menu akun"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            onClick={() => { setAccountOpen((v) => !v); setDocOpen(false); setMobileOpen(false); }}
            className="flex items-center gap-1.5 rounded-full py-1 pl-1 pr-1.5 transition-colors hover:bg-slate-100"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-800" aria-hidden="true">
              {initial}
            </span>
            <span className="hidden max-w-[90px] truncate text-[12px] font-semibold text-ink-700 sm:inline">
              {user?.name || user?.username}
            </span>
            <ChevronDown size={12} className="text-ink-400" aria-hidden="true" />
          </button>
          {accountOpen && (
            <div role="menu" aria-label="Menu akun" className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="border-b border-slate-100 px-3.5 py-2.5">
                <p className="truncate text-[12.5px] font-bold text-ink-900">{user?.name || user?.username || 'Pengguna'}</p>
                <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.04em] text-ink-400">{user?.role || '-'}</p>
              </div>
              <div className="p-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setAccountOpen(false); onChangePassword?.(); }}
                  className={menuItemClass}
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
      </nav>
    </div>
  );
}

export default function Layout({ title, breadcrumb = [], actions, children }) {
  const { user, logout, refreshUser } = useAuth();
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

  // Reset form lalu buka modal ganti password (dipakai dari menu akun).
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

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <a className="skip-link" href="#main-content">Lewati ke konten</a>
      <PillNav onChangePassword={openChangePassword} />

      <main id="main-content" className="app-main-scroll min-w-0 w-full max-w-full flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 pb-24 md:px-6 lg:py-5 lg:pb-5">
        <div className="mx-auto w-full max-w-[1440px] pt-16">
          {/* Sub-header tipis: breadcrumb kiri, jam live kanan */}
          <div className="mb-3 flex items-center justify-between gap-3 border-b border-[var(--line)] pb-2 text-[11.5px] text-ink-500">
            <p className="min-w-0 truncate">
              <span className="font-semibold">Insetive Tracking</span>
              {breadcrumb.map((c) => (
                <span key={c}>
                  <span className="mx-1 text-ink-400">›</span>
                  <span className="font-bold text-ink-900">{c}</span>
                </span>
              ))}
            </p>
            <LiveClock />
          </div>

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
    </div>
  );
}
