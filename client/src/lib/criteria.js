import { parseMoney } from './money';

// Baris dengan aturan sendiri (tidak dihitung sebagai Gugur biasa).
// Juga label reservasi di server: tidak bisa dihapus/dibuat ulang.
export const OWN_RULE_LABELS = ['GOL YG GUGUR KURANG DARI 50%', 'CALL COMPLIANCE'];
const normLabel = (value) => String(value || '').trim().toUpperCase();

// Gugur: target > 0 dan pencapaian < 100% (semua kriteria, termasuk omzet Rp).
export function isGugurCriteria(row) {
  const label = normLabel(row.label);
  if (OWN_RULE_LABELS.includes(label)) return false;
  const target = parseMoney(row.target_value) ?? 0;
  const achievement = parseMoney(row.achievement_value) ?? 0;
  return target > 0 && (achievement / target) * 100 < 100;
}
