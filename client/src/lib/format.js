// Format angka id-ID yang dipakai tabel dan ringkasan.
export const fmtNum = (n) => (n === null || n === undefined || n === '' ? '-' : Number(n).toLocaleString('id-ID'));
