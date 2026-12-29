import { Button } from '../components/ui/button';
import Icon from '../components/Icon';
import Avatar from '../components/Avatar';
import PickerChips from '../components/PickerChips';
import ComboSelect from '../components/ComboSelect';

// Pilihan icon akun (superadmin pilih saat buat/edit akun): emoji; kosong → inisial nama
const AVATAR_EMOJIS = ['😀', '😎', '🤠', '🥳', '😇', '🐱', '🐰', '🦊', '🐻', '🐼', '🐸', '🦁', '🐯', '🐮', '🐵', '🐶', '🦉', '🦄', '🐙', '🦋', '🌸', '⭐', '🔥', '💚'];
export const AVATAR_COLORS = ['#5C786C', '#0C5848', '#7EA796', '#E11D48', '#F59E0B', '#3B82F6', '#8B5CF6', '#111827'];

  export function UsersSection({ editingUser, createUserOpen, onOpenCreate, masterSearch, onSearch, onCancelEdit, onSubmitUser, usernameRef, form, setForm, branchItems, userError, masterBusy, users, onEdit, onRemove }) {
  return (
    <>
      <section className="content-card info-card">
        <div className="section-heading heading-with-action">
          <div>
            <h2>Akun</h2>
            <p>Daftar akun aktif dan nonaktif.</p>
          </div>
          {!editingUser && !createUserOpen && (
            <div className="flex flex-wrap items-center gap-2">
              <input type="text" className="input flex-1 min-w-[200px]" placeholder="Cari username, role…" value={masterSearch} onChange={(e) => { onSearch(e.target.value); }} />
              <Button onClick={() => onOpenCreate()}>Tambah Akun</Button>
            </div>
          )}
        </div>
        {(createUserOpen || editingUser) && (
          <div className="modal-overlay" onClick={onCancelEdit}>
            <div className="modal-content modal-wide" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>{editingUser ? 'Edit Akun' : 'Tambah Akun'}</h3>
                <button className="icon-button" onClick={onCancelEdit} aria-label="Tutup"><Icon size={18}><path d="M18 6L6 18M6 6l12 12"/></Icon></button>
              </div>
              <form className="form-grid" onSubmit={onSubmitUser}>
                <label>Username<input ref={usernameRef} value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} pattern="[a-z ]*" title="Username harus huruf kecil" required /></label>
                <label>Password<input type="password" minLength={editingUser ? undefined : 6} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder={editingUser ? 'Biarkan kosong jika tidak diubah' : undefined} required={!editingUser} /></label>
                <label>Role *
                  <ComboSelect
                    displayValue={{ officer: 'Officer', observer: 'Observer', superadmin: 'Super Admin' }[form.role] || ''}
                    value={{ officer: 'Officer', observer: 'Observer', superadmin: 'Super Admin' }[form.role] || ''}
                    options={[
                      { value: 'Officer', data: { role: 'officer' } },
                      { value: 'Observer', data: { role: 'observer' } },
                      { value: 'Super Admin', data: { role: 'superadmin' } },
                    ]}
                    onChange={(_n, _p, opt) => setForm({ ...form, role: opt?.data?.role || 'officer' })}
                    placeholder="Pilih role"
                  />
                </label>

                {/* Branch multi-select (searchable) */}
                <div className="col-span-2">
                  <PickerChips
                    label="Cabang yang diurus"
                    hint={form.role === 'officer' ? '(minimal 1)' : ''}
                    required={form.role === 'officer'}
                    variant="inline"
                    searchPlaceholder="Cari cabang... (mis. Banjarmasin, Kapuas)"
                    items={branchItems}
                    selected={form.branch_ids}
                    onChange={(ids) => setForm({ ...form, branch_ids: ids })}
                  />
                  {form.role === 'officer' && form.branch_ids.length === 0 && (
                    <p className="text-[12px] text-rose-600 mt-1 font-semibold">Wajib pilih minimal satu cabang untuk Officer.</p>
                  )}
                </div>

                {/* Icon akun: superadmin pilih emoji + warna; kosong → inisial nama */}
                <div className="col-span-2">
                  <span className="text-[11.5px] font-semibold">Icon Akun</span>
                  <div className="flex flex-wrap items-center gap-1 mt-1" role="group" aria-label="Pilih emoji">
                    {AVATAR_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        aria-label={`Icon ${emoji}`}
                        aria-pressed={form.avatar_key === emoji}
                        onClick={() => setForm({ ...form, avatar_key: form.avatar_key === emoji ? '' : emoji })}
                        className={`h-7 w-7 rounded-full text-[13px] leading-none border transition ${form.avatar_key === emoji ? 'border-ink-900 ring-2 ring-ink-900/30' : 'border-black/10 hover:border-ink-400'}`}
                        style={{ background: form.avatar_color || AVATAR_COLORS[0] }}
                      >{emoji}</button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 mt-1.5">
                    {AVATAR_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Warna ${color}`}
                        aria-pressed={(form.avatar_color || AVATAR_COLORS[0]) === color}
                        onClick={() => setForm({ ...form, avatar_color: color })}
                        className={`h-5 w-5 rounded-full border-2 ${(form.avatar_color || AVATAR_COLORS[0]) === color ? 'border-ink-900' : 'border-white'}`}
                        style={{ background: color, boxShadow: '0 0 0 1px var(--line, #e5e7eb)' }}
                      />
                    ))}
                  </div>
                  <p className="text-[11.5px] text-ink-400 mt-1">Tanpa emoji → tampil inisial nama otomatis (mis. "admin fb" → AF).</p>
                </div>

                {userError && <p className="form-error" role="alert">{userError}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <button className="text-button" type="button" onClick={onCancelEdit}>Batal</button>
                  <Button className="button primary" type="submit" disabled={masterBusy}>{masterBusy ? 'Menyimpan...' : editingUser ? 'Simpan Perubahan' : 'Tambah Akun'}</Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </section>
      {userError && <p className="form-error" role="alert">{userError}</p>}
      <section className="content-card info-card">
        <div className="section-heading">
          <div>
            <h2>Akun</h2>
            <p>Daftar akun aktif dan nonaktif.</p>
          </div>
        </div>
        <div className="admin-list">
          {users.map((row) => (
            <div className="admin-row" key={row.id}>
              <Avatar name={row.username} color={row.avatar_color} emoji={row.avatar_key} size="sm" />
              <strong>{row.username}</strong>
              <span>{row.role}</span>
              <span className="text-[11px] text-ink-400">{(row.branch_ids || []).length} cabang</span>
              <span>{row.active ? 'Aktif' : 'Nonaktif'}</span>
              <button className="icon-button" type="button" aria-label={`Edit ${row.username}`} onClick={() => onEdit(row)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
              <button className="icon-button" type="button" aria-label={`Hapus ${row.username}`} onClick={() => onRemove(row.id)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg></button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

