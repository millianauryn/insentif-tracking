// Satu sumber warna tag divisi: warna dari Data Master bila diisi,
// fallback palet tetap yang dipilih deterministik dari nama.

const DIVISI_COLORS = [
  { bg: '#E7F3EC', fg: '#1D5A45', dot: '#2F8064' },
  { bg: '#EAF1FB', fg: '#1D3F73', dot: '#3B6FB5' },
  { bg: '#FDF1E4', fg: '#8A4A0E', dot: '#C77A25' },
  { bg: '#F5EBFA', fg: '#5B2C77', dot: '#8E5BB0' },
  { bg: '#FBEDEE', fg: '#8A2732', dot: '#C4535F' },
  { bg: '#EEF0E5', fg: '#4E5A1B', dot: '#7C8B33' },
];

const hexToRgb = (hex) => {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};
const rgba = (rgb, a) => `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a})`;
// Campur ke arah gelap supaya teks tetap kontras di atas latar tipis.
const mix = (rgb, target, ratio) => ({
  r: Math.round(rgb.r + (target.r - rgb.r) * ratio),
  g: Math.round(rgb.g + (target.g - rgb.g) * ratio),
  b: Math.round(rgb.b + (target.b - rgb.b) * ratio),
});

export function divisiColor(name, divisions = []) {
  const match = (divisions || []).find(
    (d) => String(d.name).trim().toLowerCase() === String(name || '').trim().toLowerCase(),
  );
  const rgb = match ? hexToRgb(match.color) : null;
  if (rgb) {
    const dark = mix(rgb, { r: 19, g: 26, b: 23 }, 0.35);
    return { bg: rgba(rgb, 0.12), fg: `rgb(${dark.r}, ${dark.g}, ${dark.b})`, dot: match.color };
  }
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return DIVISI_COLORS[h % DIVISI_COLORS.length];
}

export { DIVISI_COLORS };
