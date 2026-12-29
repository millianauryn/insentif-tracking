import { useState, useEffect, useMemo, useRef } from 'react';
import { Button } from '../components/ui/button';
import Icon from '../components/Icon';
import PickerChips from '../components/PickerChips';
import { MultipleSelect } from '../components/ui/multiple-select';
import ComboSelect from '../components/ComboSelect';
import MonthPicker from '../components/MonthPicker';
import './CompactTable.css';
import { isGugurCriteria } from '../lib/criteria';
import { computeTotalFor, computeGrandTotal, principalValueFor } from '../lib/golongan';
import { deleteDocument, errMsg, getDocumentHistory, parseIncentiveExcel, parseSheetExcel, previewIncentiveSheet } from '../api';
import SheetPickerModal from './SheetPickerModal';
import { branchRegionIds } from '../lib/orgTree';
import { activeSalesOptions } from '../lib/positionFilters';
import { formatMoney, parseMoney, parseMoneyInput } from '../lib/money';
import { fmtNum, fmtMoney0, fmtPct } from '../lib/format';
import { terbilang } from '../lib/terbilang';

const JENIS_OPTIONS = [
  { value: 'brand', label: 'Brand' },
  { value: 'principal', label: 'Principal' },
  { value: 'total-divisi', label: 'Total Divisi' },
  { value: 'total', label: 'Total' },
  { value: 'divisi', label: 'Divisi' },
];

const EMPTY_MASTER = { divisions: [], principals: [], brands: [], regions: [], branches: [] };

const parseBrands = (s) => (s ? s.split(',').map((t) => t.replace(/^\s*&\s*/, '').trim()).filter(Boolean) : []);
const joinBrands = (arr) => (arr.length <= 1 ? (arr[0] || '') : `${arr.slice(0, -1).join(', ')}, & ${arr[arr.length - 1]}`);

// Brand yang sudah dipilih di baris lain disembunyikan dari dropdown (duplikat hanya lewat ketik manual).
// Filter seksi Divisi: Brand hanya yang link ke divisi aktif (via principal.division_id); general (tanpa divisi) -> semua.
// Filter produk: hanya brand milik principal yang dipilih — tanpa produk dipilih, kosong.
// Urutan: dikelompokkan per principal (urut pilihan produk), brand A→Z di dalam kelompoknya.
export function buildBrandOptions(brands, principals, allRows, currentId, activeDivisi, divisions, selectedPrincipalNames = []) {
  const selected = (selectedPrincipalNames || []).map((n) => (n || '').trim().toLowerCase()).filter(Boolean);
  if (!selected.length) return []; // belum pilih produk → brand & principal tidak terisi

  const used = new Set((allRows || []).filter((r) => r.type === 'brand' && r.id !== currentId).map((r) => (r.label || '').trim().toLowerCase()).filter(Boolean));
  const divisionId = activeDivisi ? (divisions || []).find((d) => d.name === activeDivisi)?.id : null;
  const inDivision = (b) => {
    if (!activeDivisi || divisionId == null) return true;
    const principal = (principals || []).find((p) => p.id === b.principal_id);
    return principal?.division_id === divisionId;
  };
  const principalOf = (b) => (b.principal_id ? (principals || []).find((p) => p.id === b.principal_id) : null);
  const keyOf = (b) => (principalOf(b)?.name || '').trim().toLowerCase();

  const picked = (brands || [])
    .filter((b) => b.is_active !== 0 && b.active !== 0)
    .filter((b) => !used.has((b.name || '').trim().toLowerCase()))
    .filter(inDivision)
    // Ikut tampil selama ada produk terpilih: principal terpilih ATAU brand tanpa principal.
    .filter((b) => !keyOf(b) || selected.includes(keyOf(b)));

  // '' = kumpulan brand tanpa principal, selalu terakhir.
  const groups = new Map([...selected, ''].map((key) => [key, []]));
  for (const b of picked) groups.get(keyOf(b)).push(b);

  const out = [];
  for (const key of groups.keys()) {
    groups.get(key)
      .sort((a, b2) => (a.name || '').localeCompare(b2.name || ''))
      .forEach((b) => out.push({ value: b.name, hint: principalOf(b)?.name || '' }));
  }
  return out;
}

// Input uang: tampil berribuan saat tidak diedit, menerima ketikan mentah
// ("1.234.567", "1234.56", "1.234,56") saat diedit. Nilai dikirim saat blur.
function MoneyInput({ value, onCommit, disabled, ariaLabel }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const shown = editing ? text : formatMoney(value);
  return (
    <input
      type="text"
      inputMode="decimal"
      value={shown}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={() => { setEditing(true); setText(value === null || value === undefined ? '' : String(value)); }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setEditing(false);
        const parsed = parseMoneyInput(text);
        onCommit(parsed === null ? '' : String(parsed));
      }}
    />
  );
}

// Status input officer: teks jelas, bukan hanya ikon/warna.
function StatusMark({ ok }) {
  return (
    <span className={`mark ${ok ? 'ok' : 'gugur'} inline-flex items-center gap-1 text-[11.5px] font-semibold whitespace-nowrap`}>
      <span aria-hidden="true">{ok ? '✓' : '✗'}</span>
      {ok ? 'Tercapai' : 'Gugur'}
    </span>
  );
}

function GolonganRow({ row, index, allRows, onUpdate, onRemove, onJenisChange, canEdit, dnd, divisions, brands, principals, activeDivisi, selectedPrincipalNames }) {
  const target = Number(row.target) || 0;
  const achievement = Number(row.achievement) || 0;
  const pct = target > 0 ? (achievement / target) * 100 : 0;
  const status = target > 0 && pct >= 100 ? 'Tercapai' : 'Gugur';
  const statusLabel = target > 0 ? status : '';

  // Drag-to-reorder (HTML5): row draggable hanya saat mode edit
  const dragging = !!dnd && dnd.dragIndex === index;
  const rowStateClass = `${dragging ? ' row-dragging' : ''}${!!dnd && dnd.overIndex === index && !dragging ? ' row-over' : ''}`;
  const trProps = canEdit && dnd
    ? {
        draggable: true,
        onDragStart: (e) => dnd.start(index, e),
        onDragEnter: () => dnd.enter(index),
        onDragOver: (e) => dnd.over(index, e),
        onDrop: (e) => dnd.drop(index, e),
        onDragEnd: dnd.end,
      }
    : {};

  const jenisSelect = (
    <select
      aria-label={`Jenis baris ${index + 1}`}
      value={row.type || 'brand'}
      onChange={(e) => onJenisChange(row, e.target.value)}
      disabled={!canEdit}
      className="input text-[12px] py-1.5 w-full"
    >
      {JENIS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  const deleteBtn = canEdit ? (
    <button className="delete-button" onClick={() => onRemove(row.id)} aria-label={`Hapus baris ${index + 1}`}>
      <Icon size={15}><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></Icon>
    </button>
  ) : null;

  const actionCell = canEdit ? (
    <span className="cell-actions">
      <span className="drag-grip" aria-hidden="true">
        <Icon size={13}><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"/></Icon>
      </span>
      {deleteBtn}
    </span>
  ) : null;

  // Divisi rows: section header with Divisi select (deletable + draggable like other rows)
  if (row.type === 'divisi') {
    return (
      <tr {...trProps} className={`golongan-divisi-row${rowStateClass}`}>
        <td colSpan={6}>
          <label className="text-[11px] font-semibold text-ink-700 mr-2">Divisi</label>
          <select
            aria-label={`Divisi baris ${index + 1}`}
            value={row.divisi || ''}
            onChange={(e) => onUpdate(row.id, 'divisi', e.target.value)}
            disabled={!canEdit}
            className="input text-[11px] w-full"
          >
            <option value="">-- Pilih Divisi --</option>
            {(divisions || []).filter((d) => d.is_active !== 0 && d.active !== 0).map((d) => (
              <option key={d.id} value={d.name}>{d.name}</option>
            ))}
          </select>
        </td>
        <td className="text-center">{actionCell}</td>
      </tr>
    );
  }

  const brandOptions = buildBrandOptions(brands, principals, allRows, row.id, activeDivisi, divisions, selectedPrincipalNames);
  const activeDivisionId = activeDivisi ? (divisions || []).find((d) => d.name === activeDivisi)?.id : null;
  // Principal juga mengikuti produk yang dipilih — urut sesuai urutan pilihan.
  const selectedKeys = (selectedPrincipalNames || []).map((n) => (n || '').trim().toLowerCase()).filter(Boolean);
  const principalOrder = new Map(selectedKeys.map((k, i) => [k, i]));
  const principalOptions = (principals || [])
    .filter((p) => p.is_active !== 0 && p.active !== 0)
    .filter((p) => !activeDivisi || activeDivisionId == null || p.division_id === activeDivisionId)
    .filter((p) => principalOrder.has((p.name || '').trim().toLowerCase()))
    .sort((a, b2) => principalOrder.get((a.name || '').trim().toLowerCase()) - principalOrder.get((b2.name || '').trim().toLowerCase()))
    .map((p) => ({ value: p.name }));
  const activeDivisions = (divisions || []).filter((d) => d.is_active !== 0 && d.active !== 0);
  const nameFieldFor = (type) => {
    if (type === 'brand') return (
      <ComboSelect value={row.label || ''} onChange={(v) => onUpdate(row.id, 'label', v)} options={brandOptions} placeholder="Nama brand" emptyHint="Tidak ada brand cocok." disabled={!canEdit} ariaLabel={`Nama brand baris ${index + 1}`} />
    );
    if (type === 'principal') return (
      <ComboSelect value={row.label || ''} onChange={(v) => onUpdate(row.id, 'label', v)} options={principalOptions} placeholder="Nama principal" emptyHint="Tidak ada principal cocok." disabled={!canEdit} ariaLabel={`Nama principal baris ${index + 1}`} />
    );
    return <input value={row.label || ''} onChange={(e) => onUpdate(row.id, 'label', e.target.value)} disabled={!canEdit} placeholder="Nama golongan" aria-label={`Nama baris ${index + 1}`} />;
  };
  const divisiSelect = (value, onChangeValue) => (
    <select aria-label={`Divisi total baris ${index + 1}`} value={value} onChange={(e) => onChangeValue(e.target.value)} disabled={!canEdit} className="input text-[12px] py-1.5 w-full">
      <option value="">-- Pilih Divisi --</option>
      {activeDivisions.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
    </select>
  );

  // Total rows: auto dari principal + brand; bisa ditimpa manual lewat kolom pencapaian.
  if (row.type === 'total-divisi' || row.type === 'total') {
    const total = computeTotalFor(allRows, index);
    const tPct = total.target > 0 ? (total.achievement / total.target) * 100 : 0;
    const tStatus = total.target > 0 && tPct >= 100 ? 'Tercapai' : 'Gugur';
    return (
      <tr {...trProps} className={`font-semibold${rowStateClass}`}>
        <td>{row.type === 'total-divisi' ? divisiSelect(row.divisi || '', (v) => onUpdate(row.id, 'divisi', v)) : <input value={row.label || ''} onChange={(e) => onUpdate(row.id, 'label', e.target.value)} disabled={!canEdit} aria-label={`Nama total baris ${index + 1}`} />}</td>
        <td>{jenisSelect}</td>
        <td className="text-right whitespace-nowrap">{total.target > 0 ? fmtMoney0(total.target) : ''}</td>
        <td><MoneyInput value={row.achievement} onCommit={(v) => onUpdate(row.id, 'achievement', v)} disabled={!canEdit} ariaLabel={`Tercapai nominal total ${index + 1}`} /></td>
        <td className="text-right whitespace-nowrap">{total.target > 0 ? `${tPct.toFixed(2)}%` : ''}</td>
        <td>{total.target > 0 ? <StatusMark ok={tStatus === 'Tercapai'} /> : ''}</td>
        <td className="text-center">{actionCell}</td>
      </tr>
    );
  }

  // Principal: nilai diisi manual (atau dari import), tidak dari brand di atasnya.
  if (row.type === 'principal') {
    const eff = principalValueFor(allRows, index);
    const pPct = eff.target > 0 ? (eff.achievement / eff.target) * 100 : 0;
    const pStatus = eff.target > 0 && pPct >= 100 ? 'Tercapai' : 'Gugur';
    return (
      <tr {...trProps} className={`font-semibold${rowStateClass}`}>
        <td>{nameFieldFor('principal')}</td>
        <td>{jenisSelect}</td>
        <td><MoneyInput value={row.target} onCommit={(v) => onUpdate(row.id, 'target', v)} disabled={!canEdit} ariaLabel={`Target nominal principal ${index + 1}`} /></td>
        <td><MoneyInput value={row.achievement} onCommit={(v) => onUpdate(row.id, 'achievement', v)} disabled={!canEdit} ariaLabel={`Tercapai nominal principal ${index + 1}`} /></td>
        <td className="text-right whitespace-nowrap">{eff.target > 0 ? `${pPct.toFixed(2)}%` : ''}</td>
        <td>{eff.target > 0 ? <StatusMark ok={pStatus === 'Tercapai'} /> : ''}</td>
        <td className="text-center">{actionCell}</td>
      </tr>
    );
  }

  return (
    <tr {...trProps} className={rowStateClass}>
      <td>{nameFieldFor(row.type || 'brand')}</td>
      <td>{jenisSelect}</td>
      <td><MoneyInput value={row.target} onCommit={(v) => onUpdate(row.id, 'target', v)} disabled={!canEdit} ariaLabel={`Target nominal baris ${index + 1}`} /></td>
      <td><MoneyInput value={row.achievement} onCommit={(v) => onUpdate(row.id, 'achievement', v)} disabled={!canEdit} ariaLabel={`Tercapai nominal baris ${index + 1}`} /></td>
      <td className="text-right whitespace-nowrap">{target > 0 ? `${pct.toFixed(2)}%` : ''}</td>
      <td>{statusLabel ? <StatusMark ok={status === 'Tercapai'} /> : ''}</td>
      <td className="text-center">{actionCell}</td>
    </tr>
  );
}

export function GolonganTable({ rows, onUpdate, onRemove, onJenisChange, onAdd, onReorder, canEdit, salesDivisi, setSalesDivisi, divisions, brands, principals, selectedPrincipalNames = [] }) {
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);

  const dnd = {
    dragIndex,
    overIndex,
    start: (index, e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(index));
      setDragIndex(index);
      setOverIndex(null);
    },
    enter: (index) => {
      if (dragIndex !== null && dragIndex !== index) setOverIndex(index);
    },
    over: (index, e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    },
    drop: (index, e) => {
      e.preventDefault();
      const from = Number(e.dataTransfer.getData('text/plain'));
      if (Number.isInteger(from)) onReorder(from, index);
      setDragIndex(null);
      setOverIndex(null);
    },
    end: () => {
      setDragIndex(null);
      setOverIndex(null);
    },
  };

  // Divisi seksi per baris: mulai dari Divisi atas (salesDivisi), ganti saat Divisi row,
  // tutup (general) setelah Total Divisi/Total. Baris di dalam seksi hanya lihat Brand/Principal link divisi itu.
  const sectionDivisi = (() => {
    const out = [];
    let current = salesDivisi && String(salesDivisi).trim() ? String(salesDivisi) : null;
    rows.forEach((r) => {
      out.push(current);
      if (r.type === 'divisi') current = r.divisi ? String(r.divisi) : null;
      else if (r.type === 'total-divisi' || r.type === 'total') current = null;
    });
    return out;
  })();

  return (
    <div className="table-wrap compact-table">
      <table>
        <thead>
          <tr className="golongan-header">
            <th>GOLONGAN</th>
            <th className="w-[130px]">JENIS</th>
            <th>TARGET (Rp)</th>
            <th>TERCAPAI (Rp)</th>
            <th>%</th>
            <th>KET</th>
            <th className="w-[50px]" aria-label="Aksi" />
          </tr>
        </thead>
        {canEdit && (
          <tbody>
            <tr className="golongan-divisi-row">
              <td colSpan={6}>
                <label className="text-[11px] font-semibold text-ink-700 mr-2">Divisi</label>
                <select
                  aria-label="Divisi golongan"
                  value={salesDivisi || ''}
                  onChange={(e) => setSalesDivisi(e.target.value)}
                  className="input text-[11px] w-full"
                >
                  <option value="">-- Pilih Divisi --</option>
                  {(divisions || []).filter((d) => d.is_active !== 0 && d.active !== 0).map((d) => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </td>
              <td className="text-center" />
            </tr>
          </tbody>
        )}
        <tbody>
          {rows.map((row, index) => (
            <GolonganRow
              key={row.id}
              row={row}
              index={index}
              allRows={rows}
              onUpdate={onUpdate}
              onRemove={onRemove}
              onJenisChange={onJenisChange}
              canEdit={canEdit}
              dnd={canEdit ? dnd : null}
              divisions={divisions}
              brands={brands}
              principals={principals}
              selectedPrincipalNames={selectedPrincipalNames}
              activeDivisi={sectionDivisi[index] || null}
            />
          ))}
        </tbody>
      </table>
      {canEdit && (
        <div className="flex justify-end mt-3 gap-2">
          <Button className="button secondary text-[12px] py-1.5 px-3" onClick={() => onAdd('brand')}>
            <Icon size={14}><path d="M12 5v14M5 12h14"/></Icon> Tambah Baris
          </Button>
          <Button className="button secondary text-[12px] py-1.5 px-3" onClick={() => onAdd('divisi')}>
            <Icon size={14}><path d="M12 5v14M5 12h14"/></Icon> Tambah Divisi
          </Button>
        </div>
      )}
    </div>
  );
}

function KriteriaRow({ row, onUpdate, canEdit, incentiveEditable }) {
  const label = String(row.label || '').trim().toUpperCase();
  // TOTAL OMZET: nominal Rp dari total golongan, persen dihitung otomatis.
  const isOmzet = label === 'TOTAL OMZET';
  // GOLONGAN PRODUK: target = jumlah brand, tercapai = brand tercapai (otomatis).
  const isGolProduk = label === 'GOLONGAN PRODUK';
  // Baris gugur <50% = penalti: tercapai = jumlah brand gugur, target manual.
  const isGugur50 = label === 'GOL YG GUGUR KURANG DARI 50%';
  // CALL COMPLIANCE: tanpa target/tercapai, hanya persen yang diisi.
  const isCallCompliance = label === 'CALL COMPLIANCE';
  const target = parseMoney(row.target_value) ?? 0;
  const achievement = parseMoney(row.achievement_value) ?? 0;
  const percentage = target > 0 ? (achievement / target) * 100 : 0;
  const effectivePercentage = isCallCompliance ? (parseMoney(row.percentage_value) ?? 0) : percentage;
  const status = isCallCompliance
    ? (effectivePercentage >= 100 ? 'Tercapai' : 'Gugur')
    : (target > 0 && effectivePercentage >= 100 ? 'Tercapai' : 'Gugur');
  const gugur = isGugurCriteria(row);

  return (
    <tr className="kriteria-row">
      <td>{row.label}</td>
      {isOmzet ? <td className="text-right whitespace-nowrap">{target ? fmtMoney0(target) : ''}</td> : isCallCompliance ? <td className="text-center text-[var(--ink-3)]">-</td> : isGolProduk ? (
        <td><input type="number" value={row.target_value ?? ''} disabled aria-label="Target golongan produk (jumlah brand)" /></td>
      ) : (
        <td><input type="number" min="0" value={row.target_value ?? ''} onChange={(e) => onUpdate(row.criteria_id, 'target_value', e.target.value)} disabled={!canEdit} aria-label={`Target ${row.label || 'kriteria'}`} /></td>
      )}
      {isOmzet ? (
        <td className="text-right whitespace-nowrap">{achievement ? fmtMoney0(achievement) : ''}</td>
      ) : isCallCompliance ? (
        <td className="text-center text-[var(--ink-3)]">-</td>
      ) : isGolProduk || isGugur50 ? (
        <td><input type="number" value={row.achievement_value ?? ''} disabled aria-label={isGolProduk ? 'Brand tercapai dari tabel golongan' : 'Brand gugur di bawah 50% dari tabel golongan'} /></td>
      ) : (
        <td><input type="number" min="0" value={row.achievement_value ?? ''} onChange={(e) => onUpdate(row.criteria_id, 'achievement_value', e.target.value)} disabled={!canEdit} aria-label={`Tercapai ${row.label || 'kriteria'}`} /></td>
      )}
      {isGugur50 ? (
        <td></td>
      ) : isCallCompliance ? (
        <td><span className="pct-input"><input type="number" min="0" step="0.01" value={row.percentage_value ?? ''} onChange={(e) => onUpdate(row.criteria_id, 'percentage_value', e.target.value)} disabled={!canEdit} aria-label="Call Compliance (%)" /><span>%</span></span></td>
      ) : (
        <td>{target > 0 ? fmtPct(percentage) : ''}</td>
      )}
      {isGugur50 ? (
        <td></td>
      ) : (
        <td>{(isCallCompliance || target > 0) ? <StatusMark ok={status === 'Tercapai'} /> : ''}</td>
      )}
      <td><MoneyInput value={gugur ? 0 : row.incentive_amount} onCommit={(v) => onUpdate(row.criteria_id, 'incentive_amount', v)} disabled={gugur || (!canEdit && !incentiveEditable)} ariaLabel={`Insentive ${row.label}`} /></td>
    </tr>
  );
}

export function KriteriaTable({ rows, onUpdate, canEdit, totalOverride, onTotalChange, totalEditable = false, incentiveEditable = false }) {
  // Total = auto-sum kolom insentif (angka valid saja; Gugur 50% minus ikut kurangi), overridable by typing
  const autoSum = rows.reduce((s, r) => s + (parseMoney(r.incentive_amount) ?? 0), 0);
  const totalValue = totalOverride ?? autoSum;

  return (
    <div className="table-wrap compact-table">
      <table>
        <thead>
          <tr className="kriteria-header">
            <th>KRITERIA</th>
            <th>TARGET</th>
            <th>TERCAPAI (JUMLAH)</th>
            <th>%</th>
            <th>KET</th>
            <th>INSENTIVE YG DIBERI</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <KriteriaRow key={row.criteria_id} row={row} onUpdate={onUpdate} canEdit={canEdit} incentiveEditable={incentiveEditable} />
          ))}
          <tr className="font-semibold bg-slate-50">
            <td>TOTAL INSENTIVE</td>
            <td />
            <td />
            <td />
            <td />
            <td>
              <MoneyInput
                value={totalValue === '' || totalValue === null || Number.isNaN(totalValue) ? '' : totalValue}
                onCommit={(v) => onTotalChange(v === '' ? null : Number(v))}
                disabled={!canEdit && !totalEditable}
                ariaLabel="Total insentif"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function Documents({
  docType = 'sales',
  user,
  onCreate, onUpdate, onCancel, onDelete,
  documentId, golonganRows, updateGolonganRow, removeGolonganRow, addGolonganRow, reorderGolonganRow,
  criteriaRows, updateCriteriaRow,
  updateSales, sales, period, setPeriod,
  kwitansi, setKwitansi,
  insentifTotal, setInsentifTotal,
  documentStatus, saved,
  salesDivisi, setSalesDivisi,
  onImportExcel,
  onImportSheets,
  masterData = EMPTY_MASTER,
  positions = [],
  width = '100%', // customizable width for the editor preview
}) {
  const canEdit = ['superadmin', 'officer'].includes(user.role);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Upload laporan insentif Excel multi-sheet: server memilah sheet sales,
  // lalu user memilih mau dimuat ke form atau diimport sekaligus.
  const excelRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [parsedSheets, setParsedSheets] = useState([]);
  const [selectedSheets, setSelectedSheets] = useState(() => new Set());
  const [pendingFile, setPendingFile] = useState(null);
  const [importReport, setImportReport] = useState([]);
  const [overwriteSheets, setOverwriteSheets] = useState(() => new Set());
  // Tiga kolom popup: daftar sheet | preview | hasil import (default 50/25/25),
  // dua gagang geser di antara kolom mengikuti pointer.
  const [leftPct, setLeftPct] = useState(50);
  const [midPct, setMidPct] = useState(25);
  const pickerBodyRef = useRef(null);
  const clampPct = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const startResize = (mode) => (e) => {
    const wrap = pickerBodyRef.current;
    if (!wrap) return;
    e.preventDefault();
    const startX = e.clientX;
    const startLeft = leftPct;
    const startMid = midPct;
    const rect = wrap.getBoundingClientRect();
    const move = (ev) => {
      const d = ((ev.clientX - startX) / rect.width) * 100;
      if (mode === 'left') {
        // Gagang 1: geser kanan = kolom daftar sheet membesar.
        setLeftPct(clampPct(startLeft + d, 30, showPreview ? 85 - startMid : 85));
      } else {
        // Gagang 2: geser kanan = preview membesar (kolom hasil mengecil).
        setMidPct(clampPct(startMid + d, 15, 85 - startLeft));
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const resetSplitter = () => { setLeftPct(50); setMidPct(25); };
  // Splitter bisa difokuskan (Tab) dan digeser dengan tombol panah.
  const splitterKey = (mode) => (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const d = e.key === 'ArrowRight' ? 2 : -2;
    if (mode === 'left') setLeftPct(clampPct(leftPct + d, 30, showPreview ? 85 - midPct : 85));
    else setMidPct(clampPct(midPct + d, 15, 85 - leftPct));
  };
  const toggleOverwrite = (name, checked) => {
    setOverwriteSheets((prev) => {
      const next = new Set(prev);
      if (checked) next.add(name); else next.delete(name);
      return next;
    });
  };
  const isSalesSheet = (s) => s.type === 'sales' && !s.hidden && !s.error;
  // Sheet yang bisa diimport batch dari halaman Sales: sales dan SPV.
  const isImportableSheet = (s) => (s.type === 'sales' || s.type === 'spv') && !s.hidden && !s.error;
  // Kelompok sheet terpilih dengan orang+periode sama (mis. dua versi / tiga divisi).
  const duplicateGroups = useMemo(() => {
    const groups = new Map();
    for (const s of parsedSheets) {
      if (!isImportableSheet(s) || !selectedSheets.has(s.sheet)) continue;
      const person = s.type === 'spv' ? `SPV:${s.spv_name || ''}` : (s.salesman || '');
      const key = `${person}|${s.period || ''}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return [...groups.values()].filter((g) => g.length > 1);
  }, [parsedSheets, selectedSheets]);
  // Popup pemilih sheet (file multi-sheet) + pane preview grid asli file.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [previewSheet, setPreviewSheet] = useState('');
  const [previewCache, setPreviewCache] = useState(() => new Map());
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const closePicker = () => {
    setPickerOpen(false);
    setParsedSheets([]);
    setPendingFile(null);
    setSelectedSheets(new Set());
    setImportReport([]);
    setOverwriteSheets(new Set());
    setPreviewSheet('');
    setPreviewCache(new Map());
    setPreviewError('');
  };
  useEffect(() => {
    if (!pickerOpen || !showPreview || !pendingFile || !previewSheet) return;
    if (previewCache.has(previewSheet)) return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError('');
    previewIncentiveSheet(pendingFile, previewSheet)
      .then((res) => {
        if (cancelled) return;
        setPreviewCache((prev) => new Map(prev).set(previewSheet, res.rows || []));
      })
      .catch((err) => { if (!cancelled) setPreviewError(errMsg(err)); })
      .finally(() => { if (!cancelled) setPreviewLoading(false); });
    return () => { cancelled = true; };
  }, [pickerOpen, showPreview, pendingFile, previewSheet, previewCache]);
  useEffect(() => {
    if (!pickerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closePicker(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerOpen]);
  const handleExcelFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportError('');
    try {
      const res = await parseIncentiveExcel(file);
      const sheets = res.sheets || [];
      // Satu sheet sales: langsung isi form, tanpa popup (data penuh diambil
      // karena parse-excel kini hanya mengirim metadata ringan).
      if (sheets.length === 1 && isSalesSheet(sheets[0]) && onImportExcel) {
        // Satu sheet sales: langsung isi form, tanpa popup.
        const { sheet } = await parseSheetExcel(file, sheets[0].sheet);
        onImportExcel(sheet);
        return;
      }
      if (sheets.length === 1 && !isImportableSheet(sheets[0])) {
        setImportError('File tidak berisi sheet sales/SPV yang bisa diinput.');
        return;
      }
      // Multi-sheet (atau satu sheet SPV): popup pemilih; sales+SPV tercentang.
      setPendingFile(file);
      setParsedSheets(sheets);
      setSelectedSheets(new Set(sheets.filter(isImportableSheet).map((s) => s.sheet)));
      const firstImportable = sheets.find(isImportableSheet);
      setPreviewSheet(firstImportable ? firstImportable.sheet : (sheets[0]?.sheet || ''));
      setPickerOpen(true);
    } catch (err) {
      setImportError(errMsg(err));
    } finally {
      setImporting(false);
    }
  };
  const toggleSheet = (name, checked) => {
    setSelectedSheets((prev) => {
      const next = new Set(prev);
      if (checked) next.add(name); else next.delete(name);
      return next;
    });
  };
  // Muat satu sheet ke form: ambil parse penuh sheet itu (server memakai
  // cache workbook dari upload yang sama, jadi cepat).
  // Timpa Semua: langsung terapkan timpa untuk semua sheet yang dilewati.
  const handleOverwriteAll = () => {
    const skipped = importReport.filter((r) => r.action === 'skipped').map((r) => r.sheet);
    if (skipped.length) handleImportSelected(skipped);
  };
  const handleLoadSheet = async (s) => {
    if (!pendingFile || !onImportExcel) return;
    setImportError('');
    try {
      const { sheet } = await parseSheetExcel(pendingFile, s.sheet);
      onImportExcel(sheet);
      closePicker();
    } catch (err) {
      setImportError(errMsg(err));
    }
  };
  const handleImportSelected = async (overwriteOverride) => {
    if (!pendingFile || !onImportSheets || !selectedSheets.size) return;
    setImporting(true);
    setImportError('');
    try {
      const res = await onImportSheets(pendingFile, [...selectedSheets], overwriteOverride ?? [...overwriteSheets]);
      const report = res?.report || [];
      setImportReport(report);
      setOverwriteSheets(new Set());
      // Popup tetap terbuka bila masih ada konflik/gagal yang perlu diputuskan.
      if (!report.some((r) => r.action === 'skipped' || r.action === 'failed')) closePicker();
    } catch (err) {
      setImportError(errMsg(err));
    } finally {
      setImporting(false);
    }
  };

  const openHistory = async () => {
    if (!documentId) return;
    setHistoryOpen(true);
    setHistoryData(null);
    setHistoryLoading(true);
    try {
      const { history } = await getDocumentHistory(documentId);
      setHistoryData(history || []);
    } catch (err) {
      setHistoryData([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const closeHistory = () => {
    setHistoryOpen(false);
    setHistoryData(null);
  };

  // Officer: wilayah auto-fills from own linked cabang (city → region fallback)
  const isSuper = user.role === 'superadmin';
  useEffect(() => {
    if (isSuper || sales.region) return;
    const own = masterData.branches.filter((b) => (user.branch_ids || []).includes(b.id));
    if (!own.length) return;
    const withCity = own.find((b) => b.city);
    const city = withCity?.city || masterData.regions.find((r) => r.id === own[0].region_id)?.name;
    if (city) updateSales('region', city);
  }, [isSuper, user.branch_ids, masterData, sales.region, updateSales]);

  // Superadmin: filter Area (region) dan Cabang menentukan daftar salesman.
  // Dokumen lama hanya menyimpan kota (sales.region), jadi kota itu dipakai sebagai cadangan.
  const [areaName, setAreaName] = useState('');
  const [branchName, setBranchName] = useState('');
  const hasScope = Boolean(areaName || branchName || sales.region);
  const activeBranches = useMemo(
    () => masterData.branches.filter((b) => b.is_active !== 0 && b.active !== 0),
    [masterData.branches],
  );
  const areaRegion = useMemo(
    () => masterData.regions.find((r) => r.name === areaName),
    [masterData.regions, areaName],
  );
  const regionOptions = useMemo(
    () => masterData.regions.filter((r) => r.is_active !== 0).map((r) => ({ value: r.name })),
    [masterData.regions],
  );
  const branchOptions = useMemo(
    () => activeBranches
      .filter((b) => !areaName || (areaRegion && branchRegionIds(b).includes(areaRegion.id)))
      .map((b) => ({ value: b.name })),
    [activeBranches, areaName, areaRegion],
  );
  const scopedBranches = useMemo(() => {
    if (branchName) return activeBranches.filter((b) => b.name === branchName);
    if (areaName) return areaRegion ? activeBranches.filter((b) => branchRegionIds(b).includes(areaRegion.id)) : [];
    return sales.region ? activeBranches.filter((b) => b.city === sales.region) : [];
  }, [activeBranches, branchName, areaName, areaRegion, sales.region]);

  // Sales options: officer → positions at own branches; superadmin → positions at scoped branches
  // (memo: dihitung ulang hanya saat inputs berubah, bukan tiap ketik di form dokumen)
  const salesOptions = useMemo(() => {
    const positionsAtBranches = (branchIds) =>
      positions.filter((p) => p.active && (p.branch_ids || []).some((id) => branchIds.includes(id)));
    return isSuper
      ? positionsAtBranches(scopedBranches.map((b) => b.id))
      : positionsAtBranches(user.branch_ids || []);
  }, [positions, isSuper, scopedBranches, user.branch_ids]);

  const pickArea = (v) => {
    setAreaName(v);
    setBranchName('');
    updateSales('region', '');
  };
  const pickBranch = (v) => {
    setBranchName(v);
    const branch = activeBranches.find((b) => b.name === v);
    updateSales('region', branch?.city || '');
  };
  // Jabatan nonaktif tidak ditawarkan sebagai pilihan sales (sama seperti SPV
  // di SpvDocument). Record tetap ada di DB, tapi tidak bisa dipilih untuk dokumen baru.
  const salesList = useMemo(() => activeSalesOptions(salesOptions), [salesOptions]);

  // Wilayah shown in doc header (kota)
  const wilayah = sales.region || '-';

  // Penerima kwitansi = nama cabang yang di-link ke akun officer; superadmin pilih lewat dropdown
  const ownBranchName = (!isSuper && (user.branch_ids || []).length)
    ? masterData.branches.filter((b) => (user.branch_ids || []).includes(b.id))[0]?.name
    : null;
  useEffect(() => {
    if (isSuper || !ownBranchName || !setKwitansi) return;
    if (kwitansi?.penerima !== ownBranchName) setKwitansi({ ...kwitansi, penerima: ownBranchName });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuper, ownBranchName]);
  const kwPenerima = isSuper ? (kwitansi.penerima || '') : (ownBranchName || kwitansi.penerima || '');

  // Selected salesman's position (kwitansi signature)
  const selectedPosition = positions.find(
    (p) => p.active && p.name.trim().toLowerCase() === (sales.name || '').trim().toLowerCase()
  ) || null;

  // Produk selection derived from sales.product (source of truth)
  const selectedBrands = parseBrands(sales.product);
  // Nama principal terpilih (urut pilihan) — jadi filter dropdown brand & principal di tabel golongan.
  const selectedPrincipalNames = selectedBrands.map((n) => n.trim()).filter(Boolean);

  // Jabatan-specific kriteria: superadmin / unconfigured jabatan → all criteria visible
  const myCriteriaIds = user.criteria_ids;
  const showAllCriteria = user.role === 'superadmin' || !myCriteriaIds || myCriteriaIds.length === 0;
  const visibleCriteriaRows = showAllCriteria
    ? criteriaRows
    : criteriaRows.filter((r) => myCriteriaIds.includes(r.criteria_id));

  // Total insentif efektif: override manual atau jumlah kolom insentif (Gugur 50% minus berkurang dari yang di atas)
  const criteriaAutoSum = visibleCriteriaRows.reduce((s, r) => s + (Number(r.incentive_amount) || 0), 0);
  const effectiveInsentif = insentifTotal ?? criteriaAutoSum;
  const kwAutoPurpose = period ? `Incentive penjualan bulan ${period}` : '';
  const kwEffectiveAmount = kwitansi?.nominal?.trim()
    ? kwitansi.nominal
    : effectiveInsentif
      ? fmtMoney0(effectiveInsentif)
      : '';
  const kwSignatureName = selectedPosition?.name || sales.name || '–';
  const kwSignatureRole = selectedPosition?.position_type === 'SALES'
    ? 'SALES'
    : (selectedPosition?.position_type || 'SALES');

  const save = () => (documentId ? onUpdate() : onCreate());

  const handleDelete = async () => {
    if (!documentId || !onDelete) return;
    if (!window.confirm(`Hapus dokumen ${sales.name || documentId} periode ${period || '-'}\n\nTekan OK untuk mengonfirmasi penghapusan.`)) return;
    try {
      await deleteDocument(documentId);
      onDelete(documentId);
    } catch (err) {
      // errors handled by caller/toast
    }
  };

  const grand = computeGrandTotal(golonganRows);
  const totals = { target: grand.target, achievement: grand.achievement };
  totals.percentage = totals.target > 0 ? (totals.achievement / totals.target) * 100 : 0;
  totals.status = totals.target > 0 && totals.percentage >= 100 ? 'Tercapai' : 'Gugur';

  const changeJenis = (row, type) => {
    const isAutoLabel = row.label === 'TOTAL DIVISI' || row.label === 'TOTAL';
    updateGolonganRow(row.id, 'type', type);
    updateGolonganRow(row.id, 'isGroup', type !== 'brand');
    // Brand dan principal selalu target 100%. Pencapaian principal otomatis dari brand di atas.
    if (type === 'principal') updateGolonganRow(row.id, 'achievement', '');
    updateGolonganRow(row.id, 'target', type === 'brand' || type === 'principal' ? 100 : '');
    if (type === 'total-divisi' && (!row.label || isAutoLabel)) updateGolonganRow(row.id, 'label', 'TOTAL DIVISI');
    if (type === 'total' && (!row.label || isAutoLabel)) updateGolonganRow(row.id, 'label', 'TOTAL');
    if ((type === 'brand' || type === 'principal' || type === 'divisi') && isAutoLabel) updateGolonganRow(row.id, 'label', '');
    if (type === 'brand' || type === 'principal' || type === 'total') updateGolonganRow(row.id, 'divisi', '');
  };

  // SPV page: rekap format (Excel-table style), read-only. BM stays a placeholder.
  if (docType === 'bm') {
    const name = docType.toUpperCase();
    return (
      <>
        <div className="page-head doc-page-head">
          <div className="page-head-copy">
            <h1>Dokumen {name}</h1>
            <p>Rekap insentif tingkat {name} belum tersedia pada versi ini.</p>
          </div>
        </div>
        <section className="content-card info-card">
          <div className="empty-state">
            <strong>Halaman {name} masih kosong</strong>
            <p>Gunakan halaman Sales untuk mencatat perhitungan insentif. Rekap {name} akan ditambahkan di tahap berikutnya.</p>
          </div>
        </section>
      </>
    );
  }

  // docType === 'sales' — current editor (halaman SPV punya komponen sendiri: SpvDocument.jsx)
  return (
    <>
      <div className="page-head doc-page-head">
        <div className="page-head-copy">
          <h1>Perhitungan Insentif</h1>
          <div className="doc-head-meta">
            <span className="meta-text">{period} · {sales.name || 'Sales belum dipilih'}</span>
          </div>
        </div>
        <div className="page-head-actions">
          {canEdit && (
            <Button className="button secondary" type="button" onClick={onCancel}>Dokumen Baru</Button>
          )}
          <Button className="button primary" type="button" onClick={save} disabled={!canEdit}>
            <Icon size={16}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></Icon>
            {documentId ? 'Simpan Perubahan' : 'Simpan'}
          </Button>
          {documentId && canEdit && onDelete && (
            <Button className="button secondary text-button danger" type="button" onClick={handleDelete}>Hapus Dokumen</Button>
          )}
          {documentId && (
            <Button className="button secondary" type="button" onClick={openHistory} disabled={historyLoading}>
              {historyLoading ? 'Memuat...' : 'Riwayat'}
            </Button>
          )}
        </div>
      </div>

      <div className="print-header">
        <div className="print-title">
          <h2 className="text-[2em] font-bold">PERHITUNGAN INSENTIF</h2>
        </div>
      </div>

      {/* Informasi Dokumen — placed at top */}
      <section className="content-card info-card">
        <div className="section-heading">
          <div className="section-icon blue"><Icon><path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h5"/></Icon></div>
          <div><h2>Informasi Dokumen</h2><p>Data dasar dokumen insentif sales.</p></div>
          {canEdit && onImportExcel && (
            <div className="ml-auto flex items-center gap-2">
              <input ref={excelRef} type="file" accept=".xlsx" className="hidden" onChange={handleExcelFile} aria-label="Pilih file Excel insentif" />
              <Button variant="outline" size="sm" type="button" onClick={() => excelRef.current?.click()} disabled={importing}>
                {importing ? 'Membaca...' : 'Upload Excel'}
              </Button>
            </div>
          )}
          {documentStatus === 'Final' && <span className="draft-badge final-badge">Final</span>}
        </div>
        {importError && <p className="form-error mb-2" role="alert">{importError}</p>}
        <SheetPickerModal
          open={pickerOpen && parsedSheets.length > 0}
          parsedSheets={parsedSheets}
          isSalesSheet={isSalesSheet}
          isImportableSheet={isImportableSheet}
          selectedSheets={selectedSheets}
          toggleSheet={toggleSheet}
          onImportExcel={onImportExcel}
          handleLoadSheet={handleLoadSheet}
          previewSheet={previewSheet}
          setPreviewSheet={setPreviewSheet}
          previewCache={previewCache}
          previewLoading={previewLoading}
          previewError={previewError}
          showPreview={showPreview}
          setShowPreview={setShowPreview}
          closePicker={closePicker}
          duplicateGroups={duplicateGroups}
          leftPct={leftPct}
          midPct={midPct}
          startResize={startResize}
          splitterKey={splitterKey}
          resetSplitter={resetSplitter}
          pickerBodyRef={pickerBodyRef}
          importReport={importReport}
          overwriteSheets={overwriteSheets}
          toggleOverwrite={toggleOverwrite}
          importing={importing}
          handleImportSelected={handleImportSelected}
          handleOverwriteAll={handleOverwriteAll}
          onImportSheets={onImportSheets}
        />

        <div className="form-grid">
          {isSuper ? (
            <>
              <label className="block">
                Area
                <ComboSelect
                  value={areaName}
                  onChange={pickArea}
                  options={regionOptions}
                  placeholder={regionOptions.length ? 'Pilih atau ketik area...' : 'Belum ada area'}
                  disabled={!canEdit}
                  emptyHint={regionOptions.length ? 'Tidak ada area cocok.' : 'Belum ada area.'}
                />
              </label>
              <label className="block">
                Cabang / Distributor
                <ComboSelect
                  value={branchName}
                  onChange={pickBranch}
                  options={branchOptions}
                  placeholder={branchOptions.length ? 'Pilih atau ketik cabang...' : 'Belum ada cabang'}
                  disabled={!canEdit}
                  emptyHint={branchOptions.length ? 'Tidak ada cabang cocok.' : 'Belum ada cabang di area ini.'}
                />
              </label>
            </>
          ) : (
            <label className="block">
              Wilayah (Kota)
              <input value={wilayah} readOnly disabled />
            </label>
          )}
          <label className="block">
            Sales
            <ComboSelect
              value={sales.name}
              onChange={(v) => updateSales('name', v)}
              options={salesList.map((p) => ({ value: p.name, hint: p.position_type }))}
              placeholder={isSuper && !hasScope ? 'Pilih area atau cabang dulu' : 'Pilih atau ketik nama sales...'}
              disabled={!canEdit}
              emptyHint={salesList.length ? 'Tidak ada sales cocok.' : isSuper && !hasScope ? 'Pilih area atau cabang dulu.' : 'Belum ada sales di cabang Anda.'}
            />
          </label>
          <div className="doc-period-product">
            <div className="col-span-1">
              <label className="block">
                Bulan
                <MonthPicker value={period} onChange={setPeriod} disabled={!canEdit} placeholder="Pilih bulan" />
              </label>
            </div>
            <div className="col-span-1">
              <MultipleSelect
                label="Produk"
                tags={masterData.principals
                  .filter((pr) => pr.is_active !== 0 && pr.active !== 0)
                  .map((pr) => ({ key: pr.name, name: pr.name }))}
                defaultValue={selectedBrands.map((name) => ({ key: name, name }))}
                onChange={(items) => updateSales('product', joinBrands(items.map((i) => i.name)))}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="content-card info-card print-section" style={{ width }}>
        <div className="doc-header">
          <div className="doc-meta">
            <div><strong>Wilayah:</strong><span>{wilayah}</span></div>
            <div><strong>Sales:</strong><span>{sales.name || '-'}</span></div>
            <div><strong>Produk:</strong><span>{sales.product || '-'}</span></div>
            <div><strong>Bulan:</strong><span>{period || '-'}</span></div>
          </div>
        </div>

        <GolonganTable
          rows={golonganRows}
          onUpdate={updateGolonganRow}
          onRemove={removeGolonganRow}
          onJenisChange={changeJenis}
          onAdd={addGolonganRow}
          onReorder={reorderGolonganRow}
          canEdit={canEdit}
          salesDivisi={salesDivisi}
          setSalesDivisi={setSalesDivisi}
          divisions={masterData.divisions}
          brands={masterData.brands}
          principals={masterData.principals}
          selectedPrincipalNames={selectedPrincipalNames}
        />

        <KriteriaTable
          rows={visibleCriteriaRows}
          onUpdate={updateCriteriaRow}
          canEdit={canEdit}
          totalOverride={insentifTotal}
          onTotalChange={setInsentifTotal}
        />
      </section>

      <footer className="action-bar">
        <div className="autosave"><span className="save-dot" />{saved ? 'Tersimpan' : 'Belum disimpan'}</div>
        <div className="actions">
          <Button className="button secondary" onClick={onCancel}>Batal</Button>
          <Button className="button primary" onClick={save} disabled={!canEdit}>
            <Icon size={17}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></Icon>
            {documentId ? 'Simpan Perubahan' : 'Simpan'}
          </Button>
          {documentId && canEdit && onDelete && (
            <Button className="button secondary text-button danger" type="button" onClick={handleDelete}>Hapus Dokumen</Button>
          )}
        </div>
      </footer>

      {/* History Modal */}
      {historyOpen && historyData !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          onClick={closeHistory}
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-title"
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-[var(--line)]">
              <h2 id="history-title" className="text-[16px] font-semibold text-[var(--ink)]">
                Riwayat Dokumen
              </h2>
              <button
                className="p-2 rounded-lg hover:bg-[var(--line-soft)] text-[var(--ink-2)] transition-colors"
                onClick={closeHistory}
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-4">
              {historyLoading ? (
                <div className="flex justify-center py-8 text-[var(--ink-2)]">
                  <span className="animate-spin">⏳</span> Memuat riwayat...
                </div>
              ) : historyData.length === 0 ? (
                <div className="text-center py-8 text-[var(--ink-2)]">
                  <p>Belum ada riwayat untuk dokumen ini.</p>
                  <p className="text-[13px] mt-1">Dokumen lama sebelum sistem audit aktif tidak memiliki riwayat.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {historyData.map((item, idx) => (
                    <div
                      key={`${item.id}-${idx}`}
                      className="p-4 bg-[var(--bg)] rounded-xl border border-[var(--line)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink)]">
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--primary-soft)] text-[var(--primary)]">
                              {item.action}
                            </span>
                            <span className="text-[var(--ink-2)]">oleh</span>
                            <span className="font-semibold">{item.actor_name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ink-soft)] text-[var(--ink-2)]">
                              {item.actor_role}
                            </span>
                          </div>
                          <div className="mt-2 text-[12px] text-[var(--ink-2)]">
                            {new Date(item.created_at).toLocaleString('id-ID', {
                              weekday: 'long',
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </>
  );
}
