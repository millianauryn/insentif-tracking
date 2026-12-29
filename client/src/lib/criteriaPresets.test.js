import { describe, expect, it } from 'vitest';
import { presetCriteriaIds } from './criteriaPresets';

const criteria = [
  { id: 1, label: 'EFFECTIVE CALLS' },
  { id: 2, label: 'ITEM / FAKTOR' },
  { id: 3, label: 'LANGGANAN TRANSAKSI' },
  { id: 4, label: 'TOTAL OMZET' },
  { id: 5, label: 'GOLONGAN PRODUK' },
  { id: 6, label: 'GOL YG GUGUR KURANG DARI 50%' },
  { id: 7, label: 'CALL COMPLIANCE' },
  { id: 8, label: 'KRITERIA BARU LAIN' },
];

describe('presetCriteriaIds', () => {
  it('BM hanya kriteria ringkasan cabang', () => {
    expect(presetCriteriaIds('BM', criteria)).toEqual([4, 5, 7]);
  });

  it('SPV tanpa CALL COMPLIANCE, Sales lengkap termasuk kriteria baru apa pun yang cocok label preset', () => {
    expect(presetCriteriaIds('SPV', criteria)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(presetCriteriaIds('SALES', criteria)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('tipe tak dikenal jatuh ke preset SALES; label master kapital tidak sensitif', () => {
    expect(presetCriteriaIds('LAIN', criteria)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const lower = criteria.map((c) => ({ ...c, label: c.label.toLowerCase() }));
    expect(presetCriteriaIds('BM', lower)).toEqual([4, 5, 7]);
  });
});
