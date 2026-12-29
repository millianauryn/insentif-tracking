// Preset kriteria per tipe jabatan (BM/SPV/SALES): kriteria berbeda per level
// karena BM menilai cabang, SPV menilai timnya, Sales dinilai lengkap.
// Kunci preset memakai label kriteria master; pencocokan toleransi kapital/spasi.
export const CRITERIA_BY_POSITION_TYPE = {
  BM: ['TOTAL OMZET', 'GOLONGAN PRODUK', 'CALL COMPLIANCE'],
  SPV: ['EFFECTIVE CALLS', 'ITEM / FAKTOR', 'ITEM / FAKTUR', 'LANGGANAN TRANSAKSI', 'TOTAL OMZET', 'GOLONGAN PRODUK', 'GOL YG GUGUR KURANG DARI 50%'],
  SALES: ['EFFECTIVE CALLS', 'ITEM / FAKTOR', 'ITEM / FAKTUR', 'LANGGANAN TRANSAKSI', 'TOTAL OMZET', 'GOLONGAN PRODUK', 'GOL YG GUGUR KURANG DARI 50%', 'CALL COMPLIANCE'],
};

// ID kriteria dari preset tipe jabatan (hanya yang ada di daftar kriteria aktif).
export function presetCriteriaIds(type, criteria) {
  const labels = CRITERIA_BY_POSITION_TYPE[type] || CRITERIA_BY_POSITION_TYPE.SALES;
  const wanted = new Set(labels.map((l) => l.trim().toUpperCase()));
  return (criteria || []).filter((c) => wanted.has(String(c.label || '').trim().toUpperCase())).map((c) => c.id);
}
