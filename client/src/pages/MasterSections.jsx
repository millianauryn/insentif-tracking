import { useState } from 'react';
import { PageAccessMatrix } from './PageAccessMatrix';
import Icon from '../components/Icon';
import { CRITERIA_BY_POSITION_TYPE, presetCriteriaIds } from '../lib/criteriaPresets';
import { OWN_RULE_LABELS } from '../lib/criteria';

// Section tab kecil Data Master: akses halaman per role dan kriteria dokumen.
  // ---------- Kriteria section ----------
  export function AccessSection({ pageAccessError, pageAccessData, togglePageAccess, pageAccessSaving, loadPageAccess }) {
  return (
    <div className="space-y-3">
      {pageAccessError && pageAccessData && <p className="form-error" role="alert">{pageAccessError}</p>}
      <PageAccessMatrix
        data={pageAccessData}
        onToggle={togglePageAccess}
        savingKey={pageAccessSaving}
        error={pageAccessData ? '' : pageAccessError}
        onRetry={loadPageAccess}
      />
    </div>
  );
}

const POSITION_TYPE_OPTIONS = [
  ['BM', 'BM (Bisnis Manager)'],
  ['SPV', 'SPV (Supervisor)'],
  ['SALES', 'SALES'],
];

const POSITION_TYPE_NOTES = {
  BM: 'Menilai kinerja cabang secara menyeluruh.',
  SPV: 'Kinerja tim di bawahnya (semua kecuali CALL COMPLIANCE).',
  SALES: 'Dinilai lengkap sesuai file insentif.',
};

const normLabel = (value) => String(value || '').trim().toUpperCase();

function sameIds(a, b) {
  if (a.length !== b.length) return false;
  const seen = new Set(b);
  return a.every((id) => seen.has(id));
}

// Kriteria yang benar-benar terpasang pada semua jabatan sejenis. Bila jabatan
// satu tipe berbeda satu sama lain, `mixed` bernilai true dan `ids` null: UI
// tidak boleh mengaku sudah sesuai pada kondisi seperti ini.
function appliedInfo(positions, type) {
  const list = (positions || []).filter((p) => p.position_type === type);
  if (!list.length) return { count: 0, ids: null, mixed: false };
  const sets = list.map((p) => [...new Set((p.criteria_ids || []).map(Number))].sort((x, y) => x - y));
  const first = sets[0].join(',');
  const mixed = sets.some((s) => s.join(',') !== first);
  return { count: list.length, ids: mixed ? null : sets[0], mixed };
}

export function CriteriaSection({ criteria, saveCriteria, trash = [], onRestore, onDelete, onAdd, positions = [], onApplyPreset, applyingType }) {
  const [type, setType] = useState('BM');
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newUnit, setNewUnit] = useState('');
  // Perubahan lokal per tipe; dikosongkan lagi setelah berhasil diterapkan supaya
  // tampilan mengikuti data jabatan yang sebenarnya.
  const [overrides, setOverrides] = useState({});

  const presetIds = presetCriteriaIds(type, criteria);
  const info = appliedInfo(positions, type);
  const selected = overrides[type] ?? info.ids ?? presetIds;
  const dirty = info.count > 0 && (info.mixed || !sameIds(selected, info.ids));
  const validIds = new Set((criteria || []).map((c) => c.id));
  const busy = applyingType === type;

  const toggle = (id) => setOverrides((prev) => ({
    ...prev,
    [type]: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
  }));

  const resetToPreset = () => setOverrides((prev) => ({ ...prev, [type]: presetIds }));

  const runApply = async () => {
    const applied = await onApplyPreset?.(type, selected.filter((id) => validIds.has(id)));
    if (!applied) return;
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[type];
      return next;
    });
  };

  // Label reservasi ditolak server (klien tidak bisa membuatnya ulang), jadi
  // tombol Simpan dimatikan sebelum request dikirim.
  const labelReserved = OWN_RULE_LABELS.includes(normLabel(newLabel));
  const canSave = newLabel.trim().length > 0 && !labelReserved;

  const submitNew = async (event) => {
    event.preventDefault();
    if (!canSave) return;
    const saved = await onAdd?.({ label: newLabel.trim(), target_unit: newUnit.trim() });
    if (!saved) return;
    setNewLabel('');
    setNewUnit('');
    setAdding(false);
  };

  return (
    <section className="content-card info-card">
      <div className="section-heading">
        <div>
          <h2>Kriteria Dokumen</h2>
          <p>Pilih jenis jabatan, centang kriteria yang berlaku, lalu tekan Terapkan. Semua jabatan sejenis ikut berganti. Label tersimpan sebagai snapshot saat Draft dibuat.</p>
        </div>
      </div>

      <div className="max-w-md">
        <label className="text-[13px] font-semibold" htmlFor="criteria-position-type">Jenis Jabatan</label>
        <select
          id="criteria-position-type"
          className="input w-full mt-1"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          {POSITION_TYPE_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <p className="text-[11px] text-ink-500 mt-1">{POSITION_TYPE_NOTES[type]}</p>
      </div>

      <fieldset className="border border-slate-200 rounded-xl p-3 mt-3">
        <legend className="px-1 text-[12.5px] font-bold text-ink-800">Kriteria {type}</legend>
        <div className="flex flex-wrap gap-1.5">
          {(criteria || []).map((criterion) => {
            const checked = selected.includes(criterion.id);
            return (
              <label
                key={criterion.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[12px] whitespace-nowrap cursor-pointer transition ${checked ? 'bg-brand-50 border-brand-600 text-brand-800 font-semibold' : 'bg-white border-slate-200 text-ink-700'}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(criterion.id)}
                  aria-label={`${criterion.label} untuk ${type}`}
                  className="accent-brand-600"
                />
                {criterion.label}
                {criterion.target_unit ? <span className="text-[11px] text-ink-500">({criterion.target_unit})</span> : null}
              </label>
            );
          })}
          {!criteria?.length && <p className="text-[12px] text-ink-500">Belum ada kriteria.</p>}
        </div>

        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <button type="button" className="button secondary text-[11px] px-2 py-1" disabled={sameIds(presetIds, selected) || busy} onClick={resetToPreset}>
            Kembalikan ke preset
          </button>
          <button type="button" className="button primary text-[11px] px-2 py-1" disabled={!info.count || busy} onClick={runApply}>
            {busy ? 'Menerapkan…' : `Terapkan ke ${info.count} jabatan`}
          </button>
          <span className="text-[11px] text-ink-500">
            {info.count === 0
              ? `Belum ada jabatan ${type}`
              : info.mixed
                ? 'Kriteria berbeda antar jabatan, tekan Terapkan untuk menyamakan'
                : `${selected.length} kriteria terpilih${dirty ? ' · belum diterapkan' : ' · sudah sesuai data jabatan'}`}
          </span>
        </div>
      </fieldset>

      <div className="flex items-center justify-between mt-4 mb-2 gap-2 flex-wrap">
        <h3 className="text-[13px] font-semibold">Daftar Kriteria</h3>
        <button
          type="button"
          className="button secondary text-[11px] px-2 py-1"
          aria-expanded={adding}
          onClick={() => setAdding((open) => !open)}
        >
          {adding ? 'Tutup' : 'Tambah Kriteria'}
        </button>
      </div>

      {adding && (
        <form onSubmit={submitNew} className="border border-slate-200 rounded-xl p-3 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="new-criteria-label" className="text-[12.5px] font-semibold">Label *</label>
            <input
              id="new-criteria-label"
              className="input w-full mt-1"
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              placeholder="Nama kriteria"
              maxLength={120}
              required
              autoFocus
            />
          </div>
          <div className="w-40">
            <label htmlFor="new-criteria-unit" className="text-[12.5px] font-semibold">Satuan</label>
            <input
              id="new-criteria-unit"
              className="input w-full mt-1"
              value={newUnit}
              onChange={(event) => setNewUnit(event.target.value)}
              placeholder="Rp, %, calls"
              maxLength={20}
            />
          </div>
          <div className="flex items-center gap-2">
            <button type="submit" className="button primary" disabled={!canSave}>Simpan</button>
            <button type="button" className="button secondary" onClick={() => setAdding(false)}>Batal</button>
          </div>
          {labelReserved && (
            <p className="w-full text-[11px] text-rose-600" role="alert">
              Label ini khusus input insentif dan sudah ada, jadi tidak bisa dibuat ulang.
            </p>
          )}
        </form>
      )}

      <div className="admin-list mt-2">
        {(criteria || []).map((criterion) => {
          const reserved = OWN_RULE_LABELS.includes(normLabel(criterion.label));
          return (
            <div className="admin-row" key={criterion.id}>
              <input defaultValue={criterion.label} onBlur={(event) => event.target.value !== criterion.label && saveCriteria(criterion, event.target.value)} />
              <span>{criterion.target_unit || 'Unit'}</span>
              <span>{criterion.active ? 'Aktif' : 'Nonaktif'}</span>
              <button
                type="button"
                className="icon-button shrink-0"
                aria-label={`Hapus ${criterion.label}`}
                title={reserved ? 'Label khusus input insentif tidak bisa dihapus' : 'Pindahkan ke sampah'}
                disabled={reserved}
                onClick={() => onDelete(criterion)}
              >
                <Icon size={16}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6" /></Icon>
              </button>
            </div>
          );
        })}
      </div>

      <details className="mt-4 border border-slate-200 rounded-xl overflow-hidden">
        <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold select-none">
          Sampah ({trash.length})
        </summary>
        <div className="admin-list border-t border-slate-100 p-2">
          {!trash.length && <p className="px-1 py-1 text-[12px] text-ink-500">Tidak ada kriteria di sampah.</p>}
          {trash.map((criterion) => (
            <div className="admin-row" key={criterion.id}>
              <span className="flex-1 min-w-0">{criterion.label}</span>
              <span>{criterion.target_unit || 'Unit'}</span>
              <button type="button" className="button secondary text-[11px] px-2 py-1 shrink-0" onClick={() => onRestore(criterion)}>
                Kembalikan
              </button>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
