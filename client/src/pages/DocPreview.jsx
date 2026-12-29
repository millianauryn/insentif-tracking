import { Loader2 } from 'lucide-react';
import { fmtNum, fmtMoney0, fmtPct } from '../lib/format';
import { docPeriodLabel } from '../lib/docFilters';
import { salesDisplay } from '../lib/docHierarchy';
import { parseMoney } from '../lib/money';

// Pratinjau dokumen (header cetak, tabel golongan & kriteria) dan blok riwayat;
// dipakai halaman Analisa Dokumen (desktop & mobile).

const pctOf = (a, t) => (Number(t) > 0 ? (Number(a) / Number(t)) * 100 : 0);
const ketOf = (a, t) => (Number(t) > 0 && pctOf(a, t) >= 100 ? 'Tercapai' : Number(t) > 0 ? 'Gugur' : '');

function isDivisiLabel(label) {
  return String(label || '').toUpperCase().startsWith('DIVISI:');
}
function isTotalDivisiLabel(label) {
  const up = String(label || '').toUpperCase();
  return up.startsWith('TOTAL DIVISI') || up.startsWith('TOTALDIVISI:');
}
// Warna baris pratinjau golongan: putih brand, hijau principal, kuning grand
// total, biru total divisi, krem divisi.
function golonganRowTone(row) {
  const up = String(row?.label || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!row?.is_group) return 'bg-white';
  if (up.startsWith('DIVISI:')) return 'bg-[#F3E2C7]';
  if (up.startsWith('TOTALDIVISI:') || up.includes('TOTAL DIVISI')) return 'bg-[#D6E9F8]';
  if (up === 'TOTAL' || up === 'T O T A L') return 'bg-[#FFF3B0]';
  return 'bg-[#E2F0E4]';
}

function displayLabel(label) {
  if (isDivisiLabel(label)) return label.slice(7);
  if (String(label || '').toUpperCase().startsWith('TOTALDIVISI:')) return `TOTAL DIVISI ${String(label).slice(12)}`;
  if (isTotalDivisiLabel(label)) return label;
  return label || '';
}
function isGugurCriteria(row) {
  return row.label === 'GOL YG GUGUR KURANG DARI 50%';
}
function isCallCompliance(row) {
  return row.label === 'CALL COMPLIANCE';
}


export function FullDocPreview({ doc, positions = [], positionByName = new Map() }) {
  const sd = salesDisplay(doc, positions, positionByName);
  const golongan = doc.golongan_rows || [];
  // Hanya baris yang punya angka yang tampil: baris tanpa target maupun
  // tercapai (termasuk total/principal kosong) disembunyikan. Header divisi
  // tetap tampil bila seksinya punya baris bernilai.
  const hasGolonganValue = (r) => r.target != null || r.achievement != null;
  const visibleGolongan = golongan.filter((r, i) => {
    if (!String(r.label || '').trim()) return false;
    if (isDivisiLabel(r.label)) {
      // Seksi berakhir di baris TOTALDIVISI-nya; sub-header divisi di antaranya
      // tidak memutus pencarian baris bernilai.
      for (let j = i + 1; j < golongan.length; j += 1) {
        const x = golongan[j];
        if (hasGolonganValue(x)) return true;
        if (isTotalDivisiLabel(x.label)) break;
      }
      return false;
    }
    return hasGolonganValue(r);
  });
  const kriteria = doc.criteria_rows || [];
  const autoSum = kriteria.reduce((s, r) => s + (parseMoney(r.incentive_amount) ?? 0), 0);
  const effectiveInsentif = doc.insentif_total ?? autoSum;

  const headerRows = doc.doc_kind === 'spv' ? (
    <>
      <p>SUPERVISOR : SPV</p>
      <p>NAMA PEJABAT : {sd.name}</p>
    </>
  ) : (
    <>
      {sd.code !== '-' && <p>KODE SALES : {sd.code}</p>}
      <p>SALES : {sd.name}</p>
      <p>PRINCIPAL : {principalList(doc).join(', ')}</p>
    </>
  );

  return (
    <div className="space-y-5 text-[13px]">
      <div className="text-center border border-[var(--line)] rounded-lg px-3 py-3 bg-[#fbfdfc]">
        <p className="font-bold tracking-wide text-[14px]">PERHITUNGAN INSENTIF</p>
        <p className="mt-1">WILAYAH : {doc.wilayah || '-'}</p>
        {headerRows}
        <p>BULAN : {docPeriodLabel(doc)}</p>
      </div>

      <div className="overflow-x-auto border border-[var(--line)] rounded-lg">
        <table className="w-full table-fixed text-[10.5px] leading-[1.25]">
          <colgroup>
            <col className="w-[38%]" />
            <col className="w-[17%]" />
            <col className="w-[18%]" />
            <col className="w-[12%]" />
            <col className="w-[15%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#e8eef3] text-left">
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">GOLONGAN</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TARGET (Rp)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (Rp)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (%)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KET</th>
            </tr>
          </thead>
          <tbody>
            {visibleGolongan.map((r) => {
              const label = displayLabel(r.label);
              const divisiRow = isDivisiLabel(r.label);
              const groupRow = !!r.is_group || isTotalDivisiLabel(r.label);
              const tone = golonganRowTone(r);
              if (divisiRow) {
                return (
                  <tr key={r.id} className={`${tone} font-bold`}>
                    <td colSpan={5} className="border border-[var(--line)] px-1.5 py-1 text-center">{label}</td>
                  </tr>
                );
              }
              const pct = pctOf(r.achievement, r.target);
              const ket = ketOf(r.achievement, r.target);
              return (
                <tr key={r.id} className={`${tone}${groupRow ? ' font-bold' : ''}`}>
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">{label}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{fmtMoney0(r.target)}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{fmtMoney0(r.achievement)}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 text-right whitespace-nowrap">{Number(r.target) > 0 ? `${pct.toFixed(0)}%` : ''}</td>
                  <td className="border border-[var(--line)] px-1.5 py-1 whitespace-nowrap">{ket}</td>
                </tr>
              );
            })}
            {!visibleGolongan.length && (
              <tr>
                <td colSpan={5} className="border border-[var(--line)] px-1.5 py-2 text-center text-[var(--ink-3)]">Golongan kosong.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto border border-[var(--line)] rounded-lg">
        <table className="w-full table-fixed text-[10.5px] leading-[1.25]">
          <colgroup>
            <col className="w-[28%]" />
            <col className="w-[12%]" />
            <col className="w-[19%]" />
            <col className="w-[9%]" />
            <col className="w-[13%]" />
            <col className="w-[19%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#e8eef3] text-left">
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KRITERIA</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TARGET</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">TERCAPAI (JUMLAH)</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">%</th>
              <th className="border border-[var(--line)] px-1 py-0.5 break-words">KET</th>
              <th className="border border-[var(--line)] px-1 py-0.5 text-right break-words">INSENTIVE YG DIBERI</th>
            </tr>
          </thead>
          <tbody>
            {kriteria.map((r) => {
              const isGugur50 = isGugurCriteria(r);
              const isCall = isCallCompliance(r);
              const target = parseMoney(r.target_value) ?? 0;
              const achievement = parseMoney(r.achievement_value) ?? 0;
              const percentage = target > 0 ? (achievement / target) * 100 : 0;
              const status = target > 0 && percentage >= 100 ? 'Tercapai' : 'Gugur';
              const gugur = isGugur50;
              const incentive = gugur ? 0 : (parseMoney(r.incentive_amount) ?? 0);

              return (
                <tr key={r.criteria_id || r.id} className="kriteria-row">
                  <td className="border border-[var(--line)] px-1 py-0.5 break-words">- {r.label}</td>
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{/rp/i.test(r.target_unit || '') ? fmtMoney0(r.target_value) : fmtNum(r.target_value)}</td>
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{/rp/i.test(r.target_unit || '') ? fmtMoney0(r.achievement_value) : fmtNum(r.achievement_value)}</td>
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : isCall ? (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">
                      <span className="text-[var(--ink-2)]">{fmtPct(r.percentage_value ?? percentage)}</span>
                    </td>
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{target > 0 ? fmtPct(percentage) : ''}</td>
                  )}
                  {isGugur50 ? (
                    <td className="border border-[var(--line)] px-1 py-0.5" />
                  ) : (
                    <td className="border border-[var(--line)] px-1 py-0.5 whitespace-nowrap">
                      <span className={`result-badge ${status === 'Tercapai' ? 'success' : 'warning'}`}>{target > 0 ? status : ''}</span>
                    </td>
                  )}
                  <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtMoney0(incentive)}</td>
                </tr>
              );
            })}
            {!kriteria.length && (
              <tr>
                <td colSpan={6} className="border border-[var(--line)] px-1.5 py-2 text-center text-[var(--ink-3)]">Kriteria kosong.</td>
              </tr>
            )}
            <tr className="font-semibold bg-slate-50">
              <td className="border border-[var(--line)] px-1 py-0.5">TOTAL INSENTIVE</td>
              <td className="border border-[var(--line)]" colSpan={4} />
              <td className="border border-[var(--line)] px-1 py-0.5 text-right whitespace-nowrap">{fmtMoney0(effectiveInsentif)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function HistoryBlock({ data, loading, showTitle = true }) {
  return (
    <section className={showTitle ? 'border-t border-[var(--line)] pt-5 mt-8' : ''} aria-label="Riwayat dokumen">
      {showTitle && (
        <h3 className="text-[11.5px] font-semibold tracking-[0.05em] uppercase text-[var(--ink-3)] mb-4">
          Riwayat Dokumen
        </h3>
      )}
      {loading ? (
        <p className="text-[13px] text-[var(--ink-2)] flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Memuat riwayat…
        </p>
      ) : !data?.length ? (
        <p className="text-[13px] text-[var(--ink-2)]">Belum ada riwayat untuk dokumen ini.</p>
      ) : (
        <ol className="space-y-2">
          {data.map((item, idx) => (
            <li key={`${item.id}-${idx}`} className="p-3 bg-[var(--bg)] rounded-xl border border-[var(--line)]">
              <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--ink)]">
                <span className="font-semibold text-[var(--ink-2)]">{item.action}</span>
                <span className="text-[var(--ink-2)]">oleh</span>
                <span className="font-semibold">{item.actor_name}</span>
                <span className="font-semibold text-[var(--ink-2)]">{item.actor_role}</span>
              </div>
              <p className="mt-2 text-[12px] text-[var(--ink-2)]">
                {new Date(item.created_at).toLocaleString('id-ID', {
                  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                  hour: '2-digit', minute: '2-digit', second: '2-digit',
                })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function principalList(doc) {
  const principals = String(doc?.principal_names || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (principals.length) return principals;
  const products = String(doc?.product || '').split(',').map((s) => s.trim()).filter(Boolean);
  return products.length ? products : ['-'];
}
