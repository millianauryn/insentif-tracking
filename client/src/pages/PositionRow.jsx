import { Button } from '../components/ui/button';
import { isPositionActive, isBMFromName, getSPVName } from '../lib/positionFilters';

export function InlinePrincipalForm({ division, draft, busy, existing, onChange, onSubmit }) {
  const pick = existing.find((p) => p.name === draft.name);
  return (
    <form
      className="mt-3 px-1 space-y-2"
      onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
    >
      <div>
        <label className="label">Principal (pilih yg sudah ada atau ketik baru) *</label>
        <input className="input" value={draft.name} onChange={(e) => onChange({ name: e.target.value })} placeholder={`Principal untuk ${division.name}`} required list={`principals-${division.id}`} />
        <datalist id={`principals-${division.id}`}>
          {existing.map((p) => <option key={p.id} value={p.name}>{p.code ? `${p.code} · ${p.address || ''}` : (p.address || '')}</option>)}
        </datalist>
        {pick && <p className="text-[11px] text-ink-400 mt-1">Tautan: {pick.name}{pick.code ? ` · ${pick.code}` : ''} → divisi {division.name}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-32">
          <label className="label">Kode</label>
          <input className="input" value={draft.code} onChange={(e) => onChange({ code: e.target.value })} placeholder="Kode" />
        </div>
        <Button type="submit" size="sm" disabled={busy || !draft.name.trim()}>
          {busy ? 'Menyimpan…' : `+ Principal`}
        </Button>
      </div>
    </form>
  );
}

// Baris jabatan di Data Master > Jabatan User.
// Indikator status: hijau = aktif, merah = nonaktif. Jabatan nonaktif tetap ada
// di database, hanya tidak terlihat oleh officer & observer (filter di server).
// Kolom SPV menampilkan nama atasan (parent position) jika ada.
export function PositionRow({ p, positions, onEdit, onToggle, onDelete }) {
  const isActive = isPositionActive(p);
  const isBM = isBMFromName(p);
  const spvName = getSPVName(p, positions);
  // Nama tampil: hapus awalan "PT " jika ada, jangan tambahkan "(BM)" lagi karena
  // position_type badge sudah menunjukkan BM/SPV/SALES.
  const displayName = p.name.replace(/^PT\s+/i, '');
  return (
    <div className="admin-row">
      <span className={`pos-dot ${isActive ? 'on' : 'off'}`} role="img" aria-label={`Status ${p.name}: ${isActive ? 'Aktif' : 'Nonaktif'}`} title={isActive ? 'Aktif' : 'Nonaktif'} />
      <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${p.position_type === 'BM' ? 'bg-blue-100 text-blue-700' : p.position_type === 'SPV' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{p.position_type}</span>
      {spvName && (
        <span className="text-[10px] text-ink-400 px-1">SPV: {spvName.replace(/^PT\s+/i, '')}</span>
      )}
      <div className="min-w-0 flex-1">
        <strong className={isActive ? '' : 'pos-inactive-name'}>{p.sales_code ? `${p.sales_code} ${displayName}` : displayName}</strong>
        <p className="text-[11px] text-ink-400">{p.join_date ? `Masuk: ${new Date(p.join_date).toLocaleDateString('id-ID')}` : '–'}</p>
      </div>
      <button className="icon-button" type="button" aria-label={`${isActive ? 'Nonaktifkan' : 'Aktifkan'} ${p.name}`} title={`${isActive ? 'Nonaktifkan' : 'Aktifkan'} ${p.name}`} onClick={onToggle}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/></svg></button>
      <button className="icon-button" type="button" aria-label={`Edit ${p.name}`} onClick={onEdit}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
      <button className="icon-button" type="button" aria-label={`Hapus ${p.name}`} onClick={onDelete}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg></button>
    </div>
  );
}
