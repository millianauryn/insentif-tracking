// Shared constants between client and server.
export const CRITERIA_LABELS = [
  'EFFECTIVE CALLS',
  'ITEM / FAKTOR',
  'LANGGANAN TRANSAKSI',
  'TOTAL OMZET',
  'GOLONGAN PRODUK',
  'GOL YG GUGUR KURANG DARI 50%',
  'CALL COMPLIANCE',
];

// Preset kriteria per tipe jabatan (arah awal form jabatan; officer tetap bisa mengubah):
// BM = ringkasan kinerja cabang, SPV = kinerja + beban tim, Sales = lengkap sesuai file.
export const CRITERIA_BY_POSITION_TYPE: Record<string, string[]> = {
  BM: ['TOTAL OMZET', 'GOLONGAN PRODUK', 'CALL COMPLIANCE'],
  SPV: ['EFFECTIVE CALLS', 'ITEM / FAKTOR', 'LANGGANAN TRANSAKSI', 'TOTAL OMZET', 'GOLONGAN PRODUK', 'GOL YG GUGUR KURANG DARI 50%'],
  SALES: [...CRITERIA_LABELS],
};

export const DEFAULT_CRITERIA_ROWS = CRITERIA_LABELS.map((label, idx) => ({
  criteria_id: `c-default-${idx + 1}`,
  label,
  target_value: '',
  achievement_value: '',
  percentage_value: '',
  incentive_amount: '',
}));
