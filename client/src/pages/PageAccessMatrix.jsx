import { Lock } from 'lucide-react';
import { Button } from '../components/ui/button';

// Label pendek untuk header kolom; label penuh tetap di title dan aria-label.
const SHORT_LABEL = {
  dashboard: 'Dashboard',
  insetif: 'Analisa',
  documents_sales: 'Sales',
  documents_spv: 'SPV',
  documents_bm: 'BM',
  master: 'Master',
};

// Matriks akses halaman x role. Sel superadmin dan sel "Data Master" dikunci:
// superadmin selalu boleh, dan Data Master memang hanya untuk superadmin.
export function PageAccessMatrix({ data, onToggle, savingKey, error, onRetry }) {
  if (error && !data) {
    return (
      <div className="empty-state" role="alert">
        <strong>Gagal memuat akses halaman</strong>
        <p>{error}</p>
        {onRetry && (
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>Muat ulang</Button>
        )}
      </div>
    );
  }
  if (!data) {
    return <p role="status" className="py-8 text-center text-[13px] text-ink-400">Memuat akses halaman...</p>;
  }

  const { pages = [], roles = [], access = {} } = data;
  const countFor = (role) => pages.filter((p) => access?.[role]?.[p.key]).length;

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-[var(--line)] bg-white">
        <table className="w-full min-w-[560px] border-collapse text-[12px]">
          <thead>
            <tr className="bg-[#F7FAF8] text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#4f5f57]">
              <th className="border-b border-[var(--line)] px-2.5 py-2 text-left">Role</th>
              {pages.map((p) => (
                <th key={p.key} title={p.label} className="border-b border-[var(--line)] px-2 py-2 text-center font-bold">
                  {SHORT_LABEL[p.key] || p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role} className="border-t border-[var(--rule)] first:border-t-0">
                <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-[var(--ink)]">
                  {role}
                  <span className="ml-1.5 text-[10.5px] font-medium tabular-nums text-[var(--ink-3)]">{countFor(role)}/{pages.length}</span>
                </td>
                {pages.map((p) => {
                  const allowed = !!access?.[role]?.[p.key];
                  const locked = role === 'superadmin' || p.key === 'master';
                  const saving = savingKey === `${role}:${p.key}`;
                  return (
                    <td key={p.key} className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${role} akses ${p.label}`}
                        checked={allowed}
                        disabled={locked || saving}
                        onChange={(e) => onToggle?.(role, p.key, e.target.checked)}
                        className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[var(--primary)] disabled:cursor-not-allowed"
                        style={{ width: 14, height: 14, minHeight: 0, padding: 0 }}
                      />
                      {locked && (
                        <span className="ml-0.5 inline-flex items-center gap-0.5 whitespace-nowrap align-middle text-[var(--ink-3)]">
                          <Lock size={11} aria-hidden="true" />
                          <span className="sr-only">Kunci</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11.5px] text-ink-400">
        Centang berarti halaman boleh dibuka. Ikon kunci berarti akses tetap dan tidak bisa diubah, termasuk seluruh baris superadmin.
      </p>
    </div>
  );
}
