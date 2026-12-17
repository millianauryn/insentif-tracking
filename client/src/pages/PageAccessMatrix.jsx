import { Lock } from 'lucide-react';
import { Button } from '../components/ui/button';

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

  return (
    <div className="space-y-2">
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Role</th>
              {pages.map((p) => (
                <th key={p.key} className="text-center">{p.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role}>
                <td className="cell-main">{role}</td>
                {pages.map((p) => {
                  const allowed = !!access?.[role]?.[p.key];
                  const locked = role === 'superadmin' || p.key === 'master';
                  const saving = savingKey === `${role}:${p.key}`;
                  return (
                    <td key={p.key} className="text-center">
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ink-500">
                        <input
                          type="checkbox"
                          aria-label={`${role} akses ${p.label}`}
                          checked={allowed}
                          disabled={locked || saving}
                          onChange={(e) => onToggle?.(role, p.key, e.target.checked)}
                          className="h-3.5 w-3.5 shrink-0 accent-[var(--primary)]"
                        />
                        {locked ? (
                          <span className="inline-flex items-center gap-1 text-ink-400">
                            <Lock size={11} aria-hidden="true" />Kunci
                          </span>
                        ) : saving ? 'Menyimpan...' : allowed ? 'Boleh' : 'Tidak'}
                      </label>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11.5px] text-ink-400">
        Data Master selalu hanya untuk superadmin. Perubahan lain langsung berlaku saat halaman berikutnya dibuka.
      </p>
    </div>
  );
}
