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
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import pbgLogo from '../assets/logo-pbg.png';
import { changePassword, errMsg } from '../api';

// Hanya tampilkan halaman Sinkron AGLiS di localhost (development), bukan di Tailscale/production
function isLocalhost() {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/insetif', label: 'Analisa Dokumen', icon: FileText, end: true },
];

const DOC_CHILDREN = [
  { to: '/documents/sales', label: 'Sales', icon: FileText },
  { to: '/documents/spv', label: 'SPV', icon: ClipboardList },
  { to: '/documents/bm', label: 'BM', icon: Crown },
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
      className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e8efec] px-3 py-1 text-[12.5px] font-semibold tabular-nums text-ink-500"
      aria-label={`Waktu sekarang ${tanggal} ${jam}`}
    >
      <Clock size={13} style={{ flexShrink: 0, color: '#7e8c85' }} />
      <span className="hidden md:inline">{tanggal} · </span>
      <span className="font-bold text-ink-900">{jam}</span>
    </span>
  );
}

function SideNav({ onNavigate, collapsed = false, onToggle }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isSuper = user?.role === 'superadmin';
  const itemClass = (active) => `nav-item ${active ? 'nav-item-active' : ''}${collapsed ? ' justify-center !px-2' : ''}`;

  const docActive = location.pathname.startsWith('/documents');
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
      {onToggle && collapsed && (
        <div className="mt-2 flex justify-center px-2">
          <Button
            aria-label="Perbesar menu"
            title="Perbesar menu"
            size="icon"
            variant="ghost"
            onClick={onToggle}
            className="h-7 w-7 text-ink-500 hover:bg-black/5 shrink-0"
          >
            <ChevronDown size={16} style={{ transform: 'rotate(-90deg)', transition: 'transform 0.2s' }} />
          </Button>
        </div>
      )}

      <nav className="mt-7 flex flex-col gap-1">
        {!collapsed && (
          <div className="flex items-center justify-between gap-2 px-3 pb-2">
            <p className="text-[11px] font-bold text-ink-400">Menu utama</p>
            {onToggle && (
              <Button
                aria-label="Ciutkan menu"
                title="Ciutkan menu"
                size="icon"
                variant="ghost"
                onClick={onToggle}
                className="h-7 w-7 text-ink-500 hover:bg-black/5 shrink-0"
              >
                <ChevronDown size={16} style={{ transform: 'rotate(90deg)', transition: 'transform 0.2s' }} />
              </Button>
            )}
          </div>
        )}
        {NAV.filter((item) => !item.roles || item.roles.includes(user?.role)).map((item) => {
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
        <div>
          <button
            type="button"
            className={`nav-item w-full ${docActive ? 'nav-item-active' : ''}${collapsed ? ' justify-center !px-2' : ''}`}
            onClick={() => (collapsed ? navigate('/documents/sales') : setDocOpen((o) => !o))}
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
              {DOC_CHILDREN.map((child) => {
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

        {isSuper && isLocalhost() && (() => {
          const Icon = RefreshCw;
          const active = location.pathname === '/master/aglis';
          return (
            <NavLink to="/master/aglis" className={itemClass(active)} onClick={onNavigate} title={collapsed ? 'Sinkron AGLiS' : undefined}>
              <Icon size={17} color={active ? '#0c5848' : '#6c7a73'} />
              {!collapsed && <span className="flex-1">Sinkron AGLiS</span>}
            </NavLink>
          );
        })()}

        {isSuper && (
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
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [changePwdLoading, setChangePwdLoading] = useState(false);
  const [changePwdCurrent, setChangePwdCurrent] = useState('');
  const [changePwdNew, setChangePwdNew] = useState('');
  const [changePwdError, setChangePwdError] = useState('');
  const [changePwdSuccess, setChangePwdSuccess] = useState('');
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname, location.search]);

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

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangePwdLoading(true);
    setChangePwdError('');
    setChangePwdSuccess('');
    try {
      await changePassword(changePwdCurrent, changePwdNew);
      setChangePwdSuccess('Password berhasil diubah. Silakan login ulang.');
      setChangePwdCurrent('');
      setChangePwdNew('');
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
    <div className="flex min-h-screen overflow-x-hidden">
      <a className="skip-link" href="#main-content">Lewati ke konten</a>
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden lg:flex flex-col border-r border-border px-3 py-4"
        style={{ width: collapsed ? '72px' : '240px', backgroundColor: GROUND, transition: 'width 0.2s' }}
      >
        <SideNav collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      </aside>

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
            <SideNav onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className={`flex min-h-screen flex-1 min-w-0 max-w-full flex-col ml-0 ${collapsed ? 'lg:ml-[72px]' : 'lg:ml-[240px]'}`} style={{ transition: 'margin 0.2s' }}>
        <header
          className="sticky top-0 z-20 border-b border-border"
          style={{ backgroundColor: GROUND }}
        >
          <div className="flex h-16 items-center justify-between gap-3 px-4 lg:px-8">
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
              <Button
                aria-label="Keluar"
                title="Keluar"
                size="icon"
                variant="ghost"
                onClick={async () => { await logout(); navigate('/login'); }}
                className="text-ink-500 hover:bg-black/5 hover:text-[#e11d48] hidden sm:flex"
              >
                <LogOut size={16} />
              </Button>
              <LiveClock />
              <div className="hidden sm:block text-right leading-tight">
                <p className="max-w-[160px] truncate text-[12.5px] font-bold text-ink-900">
                  {user?.name || user?.username}
                </p>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-ink-400">
                  {user?.role}
                </p>
              </div>
              <Avatar name={user?.name || user?.username} color={user?.avatar_color} emoji={user?.avatar_key} size="sm" ring />
              <Button
                aria-label="Ganti password"
                title="Ganti password"
                size="icon"
                variant="ghost"
                onClick={() => {
                  setChangePwdCurrent('');
                  setChangePwdNew('');
                  setChangePwdError('');
                  setChangePwdSuccess('');
                  setChangePwdOpen(true);
                }}
                className="text-ink-500 hover:bg-black/5"
              >
                <Lock size={16} />
              </Button>
            </div>
          </div>
        </header>

        <main id="main-content" className="min-w-0 w-full max-w-full flex-1 overflow-x-hidden px-4 lg:px-8 py-4 lg:py-7 pb-24 lg:pb-7">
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
        <Modal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} title="Ganti Password Saya" width="max-w-md">
          <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-ink-700 mb-1">Password Lama</label>
              <input
                type="password"
                value={changePwdCurrent}
                onChange={(e) => setChangePwdCurrent(e.target.value)}
                placeholder="Masukkan password lama"
                className="input w-full"
                disabled={changePwdLoading}
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-ink-700 mb-1">Password Baru</label>
              <input
                type="password"
                value={changePwdNew}
                onChange={(e) => setChangePwdNew(e.target.value)}
                placeholder="Masukkan password baru (minimal 6 karakter)"
                className="input w-full"
                disabled={changePwdLoading}
                required
              />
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
              <Button type="submit" primary disabled={changePwdLoading || !changePwdCurrent || !changePwdNew}>
                {changePwdLoading ? 'Mengubah…' : 'Simpan'}
              </Button>
            </div>
          </form>
        </Modal>

      </div>
    </div>
  );
}
