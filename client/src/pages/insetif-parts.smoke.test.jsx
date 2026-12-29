import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { FullDocPreview, HistoryBlock } from './DocPreview';
import { DocumentCard, RolePill, SidebarHeader, TopFilterBar } from './InsetifParts';

// Render smoke: mengeksekusi body komponen hasil ekstraksi dari Insetif.jsx.
// ReferenceError (import hilang) di sini menggagalkan test dengan stack-nya,
// penjaga regresi halaman kosong setelah pemecahan berkas.
const noop = () => {};

const sampleDoc = {
  id: 1,
  doc_kind: 'sales',
  salesman: 'PBJ-NAFISAH',
  wilayah: 'PALANGKARAYA',
  period: '2026-09',
  insentif_total: 1000,
  principal_names: 'ENESIS',
  golongan_rows: [
    { id: 1, label: 'DIVISI:PULAU BARU', is_group: 1, target: null, achievement: null },
    { id: 2, label: 'PERMEN TANGO', is_group: 0, target: 100, achievement: 120 },
    { id: 3, label: 'TOTALDIVISI:PULAU BARU', is_group: 1, target: 100, achievement: 120 },
    { id: 4, label: 'TOTAL KOSONG', is_group: 1, target: null, achievement: null },
  ],
  criteria_rows: [
    { criteria_id: 1, label: 'TOTAL OMZET', target_unit: 'Rp', target_value: 100, achievement_value: 120, percentage_value: 120, incentive_amount: 1000, sort_order: 1 },
  ],
};

describe('DocPreview render smoke', () => {
  it('FullDocPreview menampilkan baris bernilai dan menyembunyikan baris kosong', () => {
    const html = renderToString(<FullDocPreview doc={sampleDoc} />);
    expect(html).toContain('PERMEN TANGO');
    expect(html).toContain('TOTAL DIVISI PULAU BARU');
    expect(html).not.toContain('TOTAL KOSONG');
    expect(html).toContain('1.000');
  });

  it('HistoryBlock merender daftar riwayat', () => {
    const html = renderToString(<HistoryBlock data={[{ id: 1, action: 'CREATE', actor_name: 'admin', actor_role: 'superadmin', created_at: '2026-12-24T00:00:00' }]} loading={false} />);
    expect(html).toContain('CREATE');
    expect(html).toContain('admin');
  });
});

describe('InsetifParts render smoke', () => {
  it('RolePill dan SidebarHeader merender tanpa crash', () => {
    expect(renderToString(<RolePill label="SPV" />)).toContain('SPV');
    const html = renderToString(<SidebarHeader title="DAFTAR DOKUMEN" count={3} exportMode={false} allPageChecked={false} pageCount={1} onToggleAll={noop} />);
    expect(html).toContain('DAFTAR DOKUMEN');
  });

  it('DocumentCard merender kartu dokumen', () => {
    const html = renderToString(
      <DocumentCard
        doc={sampleDoc}
        isSelected={false}
        exportMode={false}
        compact={false}
        checked={false}
        onCheck={noop}
        positionByName={new Map()}
        positions={[]}
        branchNameById={new Map()}
        divisionNameById={new Map()}
        onClick={noop}
        onKeyDown={noop}
      />,
    );
    // Nama mengikuti Master Data: kode terpisah, nama tanpa prefix menempel.
    expect(html).toContain('NAFISAH');
    expect(html).not.toContain('PBJ-NAFISAH');
    expect(html).toContain('ENESIS');
  });

  it('TopFilterBar merender dengan filter kosong', () => {
    const html = renderToString(
      <TopFilterBar
        search="" onSearch={noop}
        areaId="" onArea={noop}
        branchId="" onBranch={noop}
        divisionId="" onDivision={noop} divisionOptions={[]}
        principal="" onPrincipal={noop} principalOptions={[]}
        areaOptions={[]} branchOptions={[]}
        spvId="" onSpv={noop} spvOptions={[]}
        salesId="" onSales={noop} salesOptions={[]}
        periodStart="" onPeriodStart={noop}
        periodEnd="" onPeriodEnd={noop}
        onReset={noop}
        hasPeriod={false}
      />,
    );
    expect(html).toContain('Cari dokumen');
  });
});
