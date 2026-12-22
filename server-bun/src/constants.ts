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

export const DEFAULT_CRITERIA_ROWS = CRITERIA_LABELS.map((label, idx) => ({
  criteria_id: `c-default-${idx + 1}`,
  label,
  target_value: '',
  achievement_value: '',
  percentage_value: '',
  incentive_amount: '',
}));
