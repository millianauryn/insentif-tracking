// Format angka id-ID yang dipakai tabel dan ringkasan.
export const fmtNum = (n) => (n === null || n === undefined || n === '' ? '-' : Number(n).toLocaleString('id-ID'));

// Rupiah penuh gaya file Excel (#,##0): ribuan bulat tanpa desimal.
export const fmtMoney0 = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '-' : Math.round(Number(n)).toLocaleString('id-ID'));

// Persen maksimal 2 desimal, dibulatkan, tanpa nol berlebih.
export const fmtPct = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '-';
  return `${Math.round(v * 100) / 100}%`;
};
