import { describe, expect, it } from 'vitest';
import {
  parentOptionsFor,
  isPositionActive, nextPositionActive, activeSalesOptions, activePositionsByType,
} from './positionFilters';

const positions = [
  { id: 1, name: 'BUDI', position_type: 'BM', active: 1, branch_ids: [1] },
  { id: 2, name: 'TEST1', position_type: 'BM', active: 1, branch_ids: [6] },
  { id: 3, name: 'BUDO', position_type: 'SPV', active: 1, branch_ids: [1] },
  { id: 4, name: 'TEST A', position_type: 'SPV', active: 1, branch_ids: [6] },
  { id: 5, name: 'NONAKTIF', position_type: 'BM', active: 0, branch_ids: [1] },
];

describe('parentOptionsFor', () => {
  it('tanpa filter cabang → semua atasan aktif yang cocok tipe', () => {
    expect(parentOptionsFor(positions, 'SPV').map((p) => p.name)).toEqual(['BUDI', 'TEST1']);
    expect(parentOptionsFor(positions, 'SALES').map((p) => p.name)).toEqual(['BUDO', 'TEST A']);
    expect(parentOptionsFor(positions, 'BM')).toEqual([]);
  });

  it('belum pilih cabang (branchIds diberikan) → tidak ada kandidat', () => {
    expect(parentOptionsFor(positions, 'SPV', [])).toEqual([]);
    expect(parentOptionsFor(positions, 'SPV', null)).toEqual([]);
  });

  it('pilih cabang → hanya atasan yang link ke cabang itu', () => {
    expect(parentOptionsFor(positions, 'SPV', [1]).map((p) => p.name)).toEqual(['BUDI']);
    expect(parentOptionsFor(positions, 'SPV', [6]).map((p) => p.name)).toEqual(['TEST1']);
  });

  it('beberapa cabang → atasan dari semua cabang terpilih', () => {
    expect(parentOptionsFor(positions, 'SPV', [1, 6]).map((p) => p.name)).toEqual(['BUDI', 'TEST1']);
  });

  it('SALES mencari SPV, SPV mencari BM, BM tidak butuh atasan', () => {
    expect(parentOptionsFor(positions, 'SALES', [1]).map((p) => p.name)).toEqual(['BUDO']);
    expect(parentOptionsFor(positions, 'BM', [1])).toEqual([]);
  });

  it('posisi nonaktif tidak ditawarkan', () => {
    expect(parentOptionsFor(positions, 'SPV', [1]).map((p) => p.name)).not.toContain('NONAKTIF');
  });
});

// Status aktif/nonaktif jabatan: record tetap ada di DB, tapi jabatan nonaktif
// tidak boleh dipilih untuk dokumen baru dan tidak terlihat oleh officer/observer.
describe('status jabatan', () => {
  it('isPositionActive: active=1 aktif, active=0 nonaktif, undefined dianggap aktif', () => {
    expect(isPositionActive({ id: 1, active: 1 })).toBe(true);
    expect(isPositionActive({ id: 1, active: 0 })).toBe(false);
    expect(isPositionActive({ id: 1 })).toBe(true);
  });

  it('nextPositionActive membalik status', () => {
    expect(nextPositionActive({ id: 1, active: 1 })).toBe(0);
    expect(nextPositionActive({ id: 1, active: 0 })).toBe(1);
  });

  it('activeSalesOptions membuang jabatan nonaktif', () => {
    const options = activeSalesOptions([
      { id: 1, name: 'BIDU', position_type: 'SALES', active: 1 },
      { id: 2, name: 'DEWI', position_type: 'SALES', active: 0 },
      { id: 3, name: 'BUDO', position_type: 'SPV', active: 1 },
    ]);
    expect(options.map((p) => p.name)).toEqual(['BIDU']);
  });

  it('activeSalesOptions fallback ke jabatan aktif lain saat tidak ada SALES aktif', () => {
    const options = activeSalesOptions([
      { id: 2, name: 'DEWI', position_type: 'SALES', active: 0 },
      { id: 3, name: 'BUDO', position_type: 'SPV', active: 1 },
    ]);
    expect(options.map((p) => p.name)).toEqual(['BUDO']);
  });

  it('activePositionsByType hanya memuat jabatan aktif dengan tipe yang diminta', () => {
    const list = [
      { id: 1, name: 'BIDU', position_type: 'SALES', active: 1 },
      { id: 2, name: 'DEWI', position_type: 'SALES', active: 0 },
      { id: 3, name: 'BUDO', position_type: 'SPV', active: 1 },
      { id: 4, name: 'BUDI', position_type: 'SPV', active: 0 },
    ];
    expect(activePositionsByType(list, 'SPV').map((p) => p.name)).toEqual(['BUDO']);
    expect(activePositionsByType(list, 'SALES').map((p) => p.name)).toEqual(['BIDU']);
  });
});
