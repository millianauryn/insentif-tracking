import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { renderToString } from 'react-dom/server';
import { PositionRow } from './Master';
import { isPositionActive, nextPositionActive, getSPVName } from '../lib/positionFilters';

// Indikator aktif/nonaktif jabatan di Data Master > Jabatan User.
//
// Aturan:
//  - indikator HIJAU = jabatan aktif, MERAH = jabatan nonaktif
//  - tombol toggle ada di samping edit + hapus, labelnya "Nonaktifkan"/"Aktifkan"
//  - jabatan nonaktif tetap tersimpan di DB, hanya disembunyikan dari
//    officer & observer (filter visibility ada di server/routes/positions.js)

const noop = () => {};
const here = dirname(fileURLToPath(import.meta.url));

const activeSales = {
  id: 7,
  name: 'BIDU',
  sales_code: 'SLS001',
  position_type: 'SALES',
  join_date: '2024-05-10',
  parent_position_id: 3,
  active: 1,
};
const inactiveSales = { ...activeSales, id: 8, name: 'DEWI', sales_code: 'SLS002', active: 0 };

function renderRow(p) {
  return renderToString(
    <PositionRow p={p} parent={{ id: 3, name: 'BUDO' }} onEdit={noop} onToggle={noop} onDelete={noop} />,
  );
}

describe('Master — Jabatan User: indikator & toggle aktif', () => {
  it('jabatan aktif memakai indikator hijau dan tombol "Nonaktifkan"', () => {
    const html = renderRow(activeSales);
    expect(html).toContain('pos-dot on');
    expect(html).toContain('Status BIDU: Aktif');
    expect(html).toContain('aria-label="Nonaktifkan BIDU"');
    expect(html).not.toContain('pos-dot off');
  });

  it('jabatan nonaktif memakai indikator merah dan tombol "Aktifkan"', () => {
    const html = renderRow(inactiveSales);
    expect(html).toContain('pos-dot off');
    expect(html).toContain('Status DEWI: Nonaktif');
    expect(html).toContain('aria-label="Aktifkan DEWI"');
    expect(html).not.toContain('pos-dot on');
  });

  it('jabatan nonaktif tetap ditampilkan ke superadmin (nama tidak dihapus)', () => {
    const html = renderRow(inactiveSales);
    expect(html).toContain('SLS002 DEWI');
    expect(html).toContain('pos-inactive-name');
  });

  it('tombol toggle berada berdampingan dengan edit dan hapus', () => {
    const html = renderRow(activeSales);
    expect(html).toContain('aria-label="Nonaktifkan BIDU"');
    expect(html).toContain('aria-label="Edit BIDU"');
    expect(html).toContain('aria-label="Hapus BIDU"');
  });

  it('isPositionActive / nextPositionActive konsisten membalik status', () => {
    expect(isPositionActive(activeSales)).toBe(true);
    expect(isPositionActive(inactiveSales)).toBe(false);
    // active undefined (data lama) dianggap aktif.
    expect(isPositionActive({ id: 9, name: 'X' })).toBe(true);

    expect(nextPositionActive(activeSales)).toBe(0);
    expect(nextPositionActive(inactiveSales)).toBe(1);
  });

  it('CSS: dot hijau saat aktif, merah saat nonaktif', () => {
    const css = readFileSync(resolve(here, '../App.css'), 'utf8');
    const dotRule = css.match(/\.pos-dot \{[^}]*\}/)?.[0] ?? '';
    const onRule = css.match(/\.pos-dot\.on \{[^}]*\}/)?.[0] ?? '';
    // default (nonaktif) = merah
    expect(dotRule).toMatch(/var\(--danger\)/);
    // aktif = hijau
    expect(onRule).toMatch(/#1f9c70/);
  });

  // Catatan: uji untuk activeSalesOptions / activePositionsByType ada di
  // lib/positionFilters.test.js (helper murni).
});

// Form Jabatan User tidak boleh memaksa isian:
//  - Tanggal Masuk boleh kosong
//  - Atasan boleh kosong; cabang juga opsional, tapi begitu cabang dipilih
//    atasan dibatasi ke cabang itu.
describe('Master — form Jabatan User: field opsional', () => {
  const src = readFileSync(resolve(here, './Master.jsx'), 'utf8');
  const lines = src.split('\n');

  it('Tanggal Masuk tidak required', () => {
    const dateLine = lines.find((l) => l.includes('type="date"')) ?? '';
    expect(dateLine).not.toContain('required');
    expect(src).toContain('Tanggal Masuk (opsional)');
  });

  it('dropdown atasan tidak required dan offering "Tanpa atasan"', () => {
    const parentLine = lines.find((l) => l.includes('value={posForm.parent_position_id}')) ?? '';
    expect(parentLine).not.toContain('required');
    expect(src).toContain('Tanpa atasan');
    expect(src).not.toContain('Pilih cabang dulu');
  });

  it('atasan difilter cabang yang dipilih, dan pilihan lama dibuang saat cabang berubah', () => {
    // Form meneruskan cabang terpilih; tanpa cabang (opsional) semua atasan ditawarkan.
    expect(src).toContain('posForm?.branch_ids?.length ? posForm.branch_ids : undefined');
    // Cabang berubah → atasan di luar cabang baru tidak boleh tersimpan diam-diam,
    // karena tampilannya jatuh ke "Tanpa atasan" sementara id-nya masih dikirim.
    expect(src).toContain('changePosBranches');
    expect(src).toContain('onChange={changePosBranches}');
  });

  it('kolom SPV menampilkan atasan apa pun yang dipilih', () => {
    expect(getSPVName({ id: 1, parent_position_id: 3 }, [{ id: 3, name: 'BUDO' }])).toBe('BUDO');
    expect(getSPVName({ id: 1, parent_position_id: 3 }, [{ id: 3, name: 'BUDI', position_type: 'BM' }])).toBe('BUDI');
    expect(getSPVName({ id: 1, parent_position_id: null }, [])).toBe('');
  });
});
