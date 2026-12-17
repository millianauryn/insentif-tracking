import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Button } from './ui/button';
import Modal from './Modal';
import {
  LayoutDashboard,
  Database,
  FileText,
  ClipboardList,
  Crown,
  ChevronDown,
  LogOut,
  Lock,
  Menu,
  X,
  Clock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canOpenPage, firstOpenPage, PAGE_ORDER } from '../access';
import Avatar from './Avatar';
import UserMenu from './UserMenu';
import pbgLogo from '../assets/logo-pbg.png';
import { changePassword, errMsg } from '../api';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true, page: 'dashboard' },
  { to: '/insetif', label: 'Analisa Dokumen', icon: FileText, end: true, page: 'insetif' },
];

const DOC_CHILDREN = [
  { to: '/documents/sales', label: 'Sales', icon: FileText, page: 'documents_sales' },
  { to: '/documents/spv', label: 'SPV', icon: ClipboardList, page: 'documents_spv' },
  { to: '/documents/bm', label: 'BM', icon: Crown, page: 'documents_bm' },
];

// Sidebar + top bar share the canvas ground so the white panels carry the structure.
const GROUND = '#F5F6F3';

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

function SideNav({ onNavigate, collapsed = false, onChangePassword }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isSuper = user?.role === 'superadmin';
  const itemClass = (active) => `nav-item ${active ? 'nav-item-active' : ''}${collapsed ? ' justify-center !px-2' : ''}`;

  const docActive = location.pathname.startsWith('/documents');
  const docChildren = DOC_CHILDREN.filter((c) => canOpenPage(user, c.page));
  const [docOpen, setDocOpen] = useState(false);
  const docExpanded = docActive || docOpen;

  return (
    <>
      <div className="flex items-center gap-2.5 px-2">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">
          <img src={pbgLogo} alt="Pulau Baru Group" className="h-full w-full object-contain" />
        </div>
        {!collapsed && (
        <div className="leading-tight min-w-0">
          <p className="text-[13.5px] font-extrabold tracking-[-0.015em] text-ink-900">Insetive Tracking</p>
        </div>
        )}
      </div>

      <nav className="mt-7 flex flex-col gap-1">
        {!collapsed && (
          <div className="flex items-center justify-between gap-2 px-3 pb-2">
            <p className="text-[11px] font-bold text-ink-400">Menu utama</p>
          </div>
        )}
        {NAV.filter((item) => canOpenPage(user, item.page)).map((item) => {
          const Icon = item.icon;
          const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
          return (
            <NavLink key={item.label} to={item.to} className={itemClass(active)} onClick={onNavigate} title={collapsed ? item.label : undefined}>
              <Icon size={17} color={active ? '#0c5848' : '#6c7a73'} />
              {!collapsed && <span className="flex-1">{item.label}</span>}
            </NavLink>
          );
        })}

        {/* Dokumen: tree-level parent with Sales / SPV / BM children */}
        {docChildren.length > 0 && (
        <div>
          <button
            type="button"
            className={`nav-item w-full ${docActive ? 'nav-item-active' : ''}${collapsed ? ' justify-center !px-2' : ''}`}
            onClick={() => (collapsed ? navigate(docChildren[0].to) : setDocOpen((o) => !o))}
            aria-expanded={collapsed ? undefined : docExpanded}
            title={collapsed ? 'Inputan Dokumen' : undefined}
          >
            <FileText size={17} color={docExpanded ? '#0c5848' : '#6c7a73'} />
            {!collapsed && <span className="flex-1 text-left">Inputan Dokumen</span>}
            {!collapsed && (
            <ChevronDown
              size={15}
              color="#7e8c85"
              style={{ transform: docExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
            />
            )}
          </button>
          {!collapsed && docExpanded && (
            <div className="ml-4 mt-1 flex flex-col gap-0.5 border-l border-l-[#dbe6e1] pl-3">
              {docChildren.map((child) => {
                const ChildIcon = child.icon;
                return (
                  <NavLink
                    key={child.to}
                    to={child.to}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `flex items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px] font-semibold transition ${
                        isActive ? 'bg-brand-50 text-brand-800' : 'text-ink-600 hover:bg-white hover:text-ink-900'
                      }`
                    }
                  >
                    <ChildIcon size={15} style={{ flexShrink: 0, opacity: 0.72 }} />
                    <span className="flex-1 text-left">{child.label}</span>
                  </NavLink>
                );
              })}
            </div>
          )}
        </div>
        )}

        {isSuper && canOpenPage(user, 'master') && (
          <NavLink to="/master" className={itemClass(location.pathname.startsWith('/master'))} onClick={onNavigate} title={collapsed ? 'Data Master' : undefined}>
            <Database size={17} color={location.pathname.startsWith('/master') ? '#0c5848' : '#6c7a73'} />
            {!collapsed && <span className="flex-1">Data Master</span>}
          </NavLink>
        )}
      </nav>

      <div className="mt-auto pt-4">
        <div className={`rounded-lg border border-border bg-white ${collapsed ? 'p-2' : 'p-3'}`}>
          <div className={`flex items-center gap-3 ${collapsed ? 'flex-col' : ''}`}>
            <Avatar name={user?.name || user?.username} color={user?.avatar_color} emoji={user?.avatar_key} size="md" />
            {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-ink-900">{user?.name || user?.username}</p>
              <p className="truncate text-[11.5px] text-ink-500">{user?.role}</p>
            </div>
            )}
            {/* Superadmin mengubah password user lain lewat Data Master
                (/api/auth/change-password/:id), jadi tombol self-service
                disembunyikan untuk role superadmin. */}
            {!isSuper && (
              <Button
                aria-label="Ganti password saya"
                title="Ganti password saya"
                size="icon"
                variant="ghost"
                onClick={onChangePassword}
                className="text-ink-500 hover:bg-black/5"
              >
                <Lock size={16} />
              </Button>
            )}
            <Button
              aria-label="Keluar"
              title="Keluar"
              size="icon"
              variant="ghost"
              onClick={async () => { await logout(); navigate('/login'); }}
              className="text-ink-500 hover:bg-black/5 hover:text-[#e11d48]"
            >
              <LogOut size={16} />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

export default function Layout({ title, breadcrumb = [], actions, children }) {
  const { user, logout, refreshUser } = useAuth();
  const isSuper = user?.role === 'superadmin';
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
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

  useEffect(() => setOpen(false), [location.pathname, location.search]);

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

  useEffect(() => {
    const collapse = () => setCollapsed(true);
    const expand = () => setCollapsed(false);
    window.addEventListener('insetif-narrow', collapse);
    window.addEventListener('insetif-expand', expand);
    return () => {
      window.removeEventListener('insetif-narrow', collapse);
      window.removeEventListener('insetif-expand', expand);
    };
  }, []);

  // Reset form lalu buka modal ganti password (dipakai dari UserMenu di header).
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
    <div className="relative flex h-screen overflow-hidden">
      <a className="skip-link" href="#main-content">Lewati ke konten</a>
      <aside
        className="relative hidden lg:flex flex-col shrink-0 h-full overflow-y-auto border-r border-border px-3 py-4"
        style={{ width: collapsed ? '72px' : '240px', backgroundColor: GROUND, transition: 'width 0.2s' }}
      >
        <SideNav
          collapsed={collapsed}
          onChangePassword={() => {
            setChangePwdCurrent('');
            setChangePwdNew('');
            setChangePwdConfirm('');
            setShowCurrent(false);
            setShowNew(false);
            setShowConfirm(false);
            setChangePwdError('');
            setChangePwdSuccess('');
            setChangePwdOpen(true);
          }}
        />
      </aside>

      {/* Tombol lipat di tepi sidebar: di luar aside supaya tidak terpotong overflow-nya. */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-label={collapsed ? 'Perbesar menu' : 'Ciutkan menu'}
        title={collapsed ? 'Perbesar menu' : 'Ciutkan menu'}
        className="sidebar-edge-btn hidden lg:grid"
        style={{ left: collapsed ? 72 : 240 }}
      >
        <ChevronDown size={16} style={{ transform: `rotate(${collapsed ? '-90deg' : '90deg'})`, transition: 'transform 0.2s' }} />
      </button>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-[rgba(17,24,39,0.4)]" aria-label="Tutup menu" onClick={() => setOpen(false)} />
          <aside data-ui className="absolute inset-y-0 left-0 flex flex-col px-3 py-4 shadow-[0_12px_40px_-12px_rgba(16,24,40,.25)]" style={{ width: 'min(86vw,300px)', backgroundColor: GROUND }}>
            <Button
              aria-label="Tutup"
              className="absolute right-3 top-3 text-ink-500 hover:bg-white/80"
              size="icon"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </Button>
            <SideNav
              onNavigate={() => setOpen(false)}
              onChangePassword={() => {
                setChangePwdCurrent('');
                setChangePwdNew('');
                setChangePwdConfirm('');
                setShowCurrent(false);
                setShowNew(false);
                setShowConfirm(false);
                setChangePwdError('');
                setChangePwdSuccess('');
                setChangePwdOpen(true);
              }}
            />
          </aside>
        </div>
      )}

      <div className="flex flex-1 min-h-0 min-w-0 max-w-full flex-col">
        <header
          className="shrink-0 z-20 border-b border-border"
          style={{ backgroundColor: GROUND }}
        >
          <div className="flex h-14 items-center justify-between gap-3 px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                aria-label="Buka menu"
                className="lg:hidden text-ink-900 hover:bg-black/5"
                variant="ghost"
                size="icon"
                onClick={() => setOpen(true)}
              >
                <Menu size={20} />
              </Button>
              <div className="min-w-0">
                <p className="truncate text-[13px] text-ink-500">
                  <span className="font-semibold">Insetive Tracking</span>
                  {breadcrumb.map((c) => (
                    <span key={c}>
                      <span className="mx-1 text-ink-400">›</span>
                      <span className="font-bold text-ink-900">{c}</span>
                    </span>
                  ))}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <LiveClock />
              <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
              {/* Superadmin mengubah password user lain lewat Data Master
                  (endpoint /api/auth/change-password/:id), jadi aksi
                  self-service disembunyikan dari menu akun ini. */}
              <UserMenu
                canChangePassword={!isSuper}
                onChangePassword={openChangePassword}
                onLogout={async () => { await logout(); navigate('/login'); }}
              />
            </div>
          </div>
        </header>

        <main id="main-content" className="app-main-scroll min-w-0 w-full max-w-full flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 lg:px-6 py-3 lg:py-5 pb-24 lg:pb-5">
          <div className="mx-auto w-full max-w-[1440px]">
            {/* Title row lives on the canvas (taste sheet), not in the top bar */}
            {(title || actions) && (
              <div
                className="flex flex-col lg:flex-row lg:items-end flex-wrap justify-between gap-3 mt-1 mb-5"
              >
                <h1 className="text-[22px] lg:text-[24px] font-bold tracking-[-0.028em] text-ink-900">
                  {title}
                </h1>
                <div className="flex flex-wrap items-center gap-2">{actions}</div>
              </div>
            )}
            {children}
          </div>
        </main>

        <footer className="hidden lg:block px-8 pb-5 text-center text-[11.5px] text-ink-400">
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
    </div>
  );
}
