// Color math for the tests that check what can be seen on what: reading a CSS color, WCAG
// contrast, blending over a backdrop, and how far apart two colors look (CIEDE2000)

// A NaN compares false with every limit (NaN < 3), so a color that is not finite would pass a
// check that only looks for too little contrast: it is refused here instead (issue #764)
function finite(v, what) {
  if (![v].flat().every(Number.isFinite)) throw new Error('not a finite color: ' + (what ?? v));
  return v;
}
// '#rgb', '#rrggbb', 'rgb()', 'rgba()' or 'hsl()' as [r, g, b] in 0 to 255
const parse = c => { const v = read(c); if (v.length !== 3) throw new Error('not three channels: ' + c); return finite(v, c); };
function read(c) {
  let m;
  if ((m = /^#([0-9a-f]{6})$/i.exec(c))) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map(h => parseInt(h + h, 16));
  if ((m = /^rgba?\(([^)]*)\)$/.exec(c))) return m[1].split(',').slice(0, 3).map(Number);
  if ((m = /^hsl\(([\d.]+),([\d.]+)%,([\d.]+)%\)$/.exec(c))) {
    const h = +m[1], s = m[2] / 100, l = m[3] / 100, k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  throw new Error('cannot read the color ' + c);
}
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = rgb => { const [r, g, b] = finite(rgb).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// col drawn at alpha over bg, as the canvas blends it
const over = (col, alpha, bg) => finite(parse(col).map((v, i) => alpha * v + (1 - alpha) * bg[i]));
// CIELAB (D65) and the CIEDE2000 color difference
function lab(rgb) {
  const [R, G, B] = finite(rgb).map(lin);
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function de2000([L1, a1, b1], [L2, a2, b2]) {
  finite([L1, a1, b1, L2, a2, b2]);
  const d = Math.PI / 180, C7 = c => c ** 7 / (c ** 7 + 25 ** 7);
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(C7(Cb)));
  const p1 = a1 * (1 + G), p2 = a2 * (1 + G), C1 = Math.hypot(p1, b1), C2 = Math.hypot(p2, b2);
  const hue = (b, a) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / d + 360) % 360);
  const h1 = hue(b1, p1), h2 = hue(b2, p2);
  let dh = C1 * C2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(dh * d / 2), Lb = (L1 + L2) / 2, Cpb = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) > 180 ? (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2 : (h1 + h2) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * d) + 0.24 * Math.cos(2 * hb * d) + 0.32 * Math.cos((3 * hb + 6) * d) - 0.2 * Math.cos((4 * hb - 63) * d);
  const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cpb, SH = 1 + 0.015 * Cpb * T;
  const RT = -Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * d) * 2 * Math.sqrt(C7(Cpb));
  const x = (L2 - L1) / SL, y = (C2 - C1) / SC, z = dH / SH;
  return Math.sqrt(x * x + y * y + z * z + RT * y * z);
}
// How a color looks to someone without green (deutan) or red (protan) cones: the matrices of Machado,
// Oliveira and Fernandes (2009) at full severity, applied to linear RGB
const VISION = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
const unlin = v => { v = Math.min(1, Math.max(0, v)); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); };
const seen = (rgb, vision) => { const c = finite(rgb).map(lin); return VISION[vision].map(row => unlin(row.reduce((s, m, i) => s + m * c[i], 0))); };
// The smallest difference between two of the colors to someone with that vision, and the pair
function closest(cols, vision = 'normal') {
  let best = { d: Infinity };
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const d = de2000(lab(seen(parse(cols[i]), vision)), lab(seen(parse(cols[j]), vision)));
    if (d < best.d) best = { d, i, j };
  }
  return best;
}
export { parse, lum, contrast, over, lab, de2000, seen, closest };
