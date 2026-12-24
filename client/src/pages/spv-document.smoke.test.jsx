import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import SpvDocument, { toGolonganRows } from './SpvDocument';
import { KriteriaTable } from './Documents';
import { computeGrandTotal } from '../lib/golongan';

const noop = () => {};
const props = {
  user: { id: 1, role: 'officer', criteria_ids: null, branch_ids: [1] },
  positions: [{ id: 1, name: 'BUDO', position_type: 'SPV', branch_ids: [1], active: 1 }],
  masterData: {
    divisions: [],
    principals: [{ id: 1, name: 'PT A' }],
    brands: [{ id: 1, name: 'Brand X', principal_id: 1 }],
    regions: [],
    branches: [{ id: 1, name: 'Cabang A', city: 'Banjarmasin' }],
  },
  setDocuments: noop,
  documentFormatId: 1,
  loadTargetId: null,
  onLoadDone: noop,
};

describe('SPV document render', () => {
  it('memakai header dan section Informasi Dokumen seperti halaman sales', () => {
    const html = renderToString(<SpvDocument {...props} />);
    expect(html).toContain('Perhitungan Insentif');
    expect(html).toContain('PERHITUNGAN INSENTIF');
    expect(html).toContain('Informasi Dokumen');
    expect(html).toContain('Simpan');
    expect(html).not.toContain('Simpan Draft');
    // Informasi dokumen SPV: area, cabang, SPV, bulan — tanpa Wilayah (Kota).
    expect(html).toContain('Area');
    expect(html).toContain('Cabang / Distributor');
    expect(html).not.toContain('Wilayah (Kota)');
    expect(html).toContain('Jabatan');
    expect(html).toContain('Nama Pejabat');
    expect(html).toContain('Bulan');
  });

  it('menampilkan input SPV dan pemilih rentang bulan model MonthPicker', () => {
    const html = renderToString(<SpvDocument {...props} />);
    expect(html).toContain('Periode Awal');
    expect(html).toContain('Periode Akhir');
    expect((html.match(/month-picker-trigger/g) || []).length).toBe(2);
    expect(html).toContain('Pilih SPV');
  });

  it('tidak merender bagian kwitansi', () => {
    const html = renderToString(<SpvDocument {...props} />);
    expect(html).not.toContain('KWITANSI');
    expect(html).toContain('SPV');
  });
});

describe('toGolonganRows', () => {
  const masterData = { principals: [{ id: 1, name: 'PT A' }] };

  it('baris tanpa principal ikut dihitung dalam TOTAL', () => {
    const rows = toGolonganRows([
      { label: 'FREE', target: 5, achievement: 5 },
      { label: 'Brand A', principal_id: 1, principal_name: 'PT A', brand_id: 7, target: 200, achievement: 200 },
    ], masterData);
    expect(computeGrandTotal(rows)).toEqual({ target: 205, achievement: 205 });
  });

  it('mengelompokkan brand ke principal dan membuat baris principal berisi jumlahnya', () => {
    const rows = toGolonganRows([
      { label: 'Brand A', principal_id: 1, principal_name: 'PT A', brand_id: 7, target: 200, achievement: 200 },
      { label: 'Brand B', principal_id: 1, principal_name: 'PT A', brand_id: 8, target: 100, achievement: 50 },
    ], masterData);
    expect(rows.map((r) => r.type)).toEqual(['brand', 'brand', 'principal', 'total']);
    const principal = rows.find((r) => r.type === 'principal');
    expect(principal.label).toBe('PT A');
    expect(principal.target).toBe(300);
  });

  it('mengambil nama principal dari master data saat baris beku tidak menyimpannya', () => {
    const rows = toGolonganRows([
      { label: 'Brand A', principal_id: 1, brand_id: 7, target: 10, achievement: 10 },
    ], masterData);
    expect(rows.find((r) => r.type === 'principal').label).toBe('PT A');
  });

  it('tanpa baris tidak membuat baris TOTAL', () => {
    expect(toGolonganRows([], masterData)).toEqual([]);
  });
});

describe('KriteriaTable insentif manual', () => {
  const rows = [{ criteria_id: 1, label: 'Target', target_value: 10, achievement_value: 12, incentive_amount: '' }];
  const render = (incentiveEditable) => renderToString(
    <KriteriaTable
      rows={rows}
      onUpdate={noop}
      canEdit={false}
      incentiveEditable={incentiveEditable}
      totalOverride={null}
      onTotalChange={noop}
    />,
  );

  it('kolom insentif terkunci kalau tidak diizinkan', () => {
    expect(render(false)).toMatch(/disabled=""[^>]*aria-label="Insentive Target"/);
  });

  it('kolom insentif tetap bisa diisi walau target/tercapai read-only', () => {
    expect(render(true)).not.toMatch(/disabled=""[^>]*aria-label="Insentive Target"/);
  });
});
