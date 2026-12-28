// Drawn lettering for the win banner and the REPLAY tag (#731): each letter is a few strokes
// drawn in code with the figures' round caps and thinning line, so the largest text on screen
// is in the fight's own hand, the same on every system, with no font file. It covers A to Z,
// 0 to 9, the space and # ! : ×; a text with any other character (a name in Chinese, say) is
// drawn whole in the system's font instead, as before.
import { cfg } from './config.js';
import { ctx, S, worldW, worldH } from './world.js';
import { fitFont, bracketBox } from './rounds.js';

// Points along an ellipse at (cx, cy) with radii rx, ry, from angle a0 to a1 in degrees
// (0 to the right, 90 down), a point every 15 degrees or less, as a flat [x, y, x, y, ...]
function arc(cx, cy, rx, ry, a0, a1) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 15)), out = [];
  for (let i = 0; i <= n; i++) {
    const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180;
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  return out;
}
// Each glyph: its width w and its strokes, each a flat list of points, in units of the cap
// height, x from the glyph's left edge and y down from the cap line (1 is the baseline)
const GLYPH_DEF = {
  A: [0.7, [0, 1, 0.35, 0, 0.7, 1], [0.13, 0.62, 0.57, 0.62]],
  B: [0.62, [0, 1, 0, 0], [0, 0, 0.34, 0, ...arc(0.34, 0.24, 0.24, 0.24, -90, 90), 0, 0.48],
    [0, 0.48, 0.36, 0.48, ...arc(0.36, 0.74, 0.26, 0.26, -90, 90), 0, 1]],
  C: [0.62, arc(0.33, 0.5, 0.33, 0.5, -40, -320)],
  D: [0.62, [0, 0, 0, 1], [0, 0, 0.26, 0, ...arc(0.26, 0.5, 0.36, 0.5, -90, 90), 0, 1]],
  E: [0.52, [0.52, 0, 0, 0, 0, 1, 0.52, 1], [0, 0.5, 0.42, 0.5]],
  F: [0.52, [0.52, 0, 0, 0, 0, 1], [0, 0.5, 0.42, 0.5]],
  G: [0.66, [...arc(0.33, 0.5, 0.33, 0.5, -40, -360), 0.4, 0.5]],
  H: [0.62, [0, 0, 0, 1], [0.62, 0, 0.62, 1], [0, 0.5, 0.62, 0.5]],
  I: [0.3, [0.15, 0, 0.15, 1], [0, 0, 0.3, 0], [0, 1, 0.3, 1]],
  J: [0.52, [0.52, 0, 0.52, 0.72, ...arc(0.26, 0.72, 0.26, 0.28, 0, 180)]],
  K: [0.62, [0, 0, 0, 1], [0.62, 0, 0, 0.58], [0.2, 0.42, 0.62, 1]],
  L: [0.52, [0, 0, 0, 1, 0.52, 1]],
  M: [0.78, [0, 1, 0, 0, 0.39, 0.62, 0.78, 0, 0.78, 1]],
  N: [0.62, [0, 1, 0, 0, 0.62, 1, 0.62, 0]],
  O: [0.72, arc(0.36, 0.5, 0.36, 0.5, -90, 270)],
  P: [0.58, [0, 1, 0, 0, 0.3, 0, ...arc(0.3, 0.26, 0.28, 0.26, -90, 90), 0, 0.52]],
  Q: [0.72, arc(0.36, 0.5, 0.36, 0.5, -90, 270), [0.44, 0.68, 0.72, 1]],
  R: [0.6, [0, 1, 0, 0, 0.3, 0, ...arc(0.3, 0.26, 0.28, 0.26, -90, 90), 0, 0.52], [0.26, 0.52, 0.6, 1]],
  S: [0.58, [...arc(0.29, 0.26, 0.27, 0.26, -20, -270), ...arc(0.29, 0.76, 0.29, 0.24, -90, 160)]],
  T: [0.62, [0, 0, 0.62, 0], [0.31, 0, 0.31, 1]],
  U: [0.62, [0, 0, 0, 0.68, ...arc(0.31, 0.68, 0.31, 0.32, 180, 0), 0.62, 0]],
  V: [0.68, [0, 0, 0.34, 1, 0.68, 0]],
  W: [0.9, [0, 0, 0.2, 1, 0.45, 0.32, 0.7, 1, 0.9, 0]],
  X: [0.62, [0, 0, 0.62, 1], [0.62, 0, 0, 1]],
  Y: [0.62, [0, 0, 0.31, 0.5, 0.62, 0], [0.31, 0.5, 0.31, 1]],
  Z: [0.56, [0, 0, 0.56, 0, 0, 1, 0.56, 1]],
  0: [0.58, arc(0.29, 0.5, 0.29, 0.5, -90, 270)],
  1: [0.38, [0.04, 0.2, 0.24, 0, 0.24, 1], [0.04, 1, 0.38, 1]],
  2: [0.56, [...arc(0.27, 0.28, 0.27, 0.28, -160, 20), 0, 1, 0.56, 1]],
  3: [0.56, arc(0.27, 0.26, 0.26, 0.26, -150, 90), arc(0.27, 0.75, 0.29, 0.25, -90, 150)],
  4: [0.6, [0.46, 1, 0.46, 0, 0, 0.7, 0.6, 0.7]],
  5: [0.56, [0.54, 0, 0.08, 0, 0.04, 0.45, ...arc(0.27, 0.68, 0.29, 0.32, -135, 145)]],
  6: [0.56, [...arc(0.3, 0.5, 0.3, 0.5, -70, -180), ...arc(0.28, 0.72, 0.28, 0.28, -180, 180)]],
  7: [0.56, [0, 0, 0.56, 0, 0.18, 1]],
  8: [0.56, arc(0.28, 0.25, 0.24, 0.25, -90, 270), arc(0.28, 0.74, 0.28, 0.26, -90, 270)],
  9: [0.56, [...arc(0.28, 0.28, 0.28, 0.28, 0, 360), ...arc(0.26, 0.5, 0.3, 0.5, 0, 110)]],
  '#': [0.7, [0.27, 0, 0.17, 1], [0.55, 0, 0.45, 1], [0.02, 0.33, 0.7, 0.33], [0, 0.67, 0.68, 0.67]],
  '!': [0.2, [0.1, 0, 0.1, 0.64], [0.1, 0.93, 0.1, 0.97]],
  ':': [0.2, [0.1, 0.28, 0.1, 0.32], [0.1, 0.78, 0.1, 0.82]],
  '×': [0.5, [0.05, 0.3, 0.45, 0.8], [0.45, 0.3, 0.05, 0.8]],
  ' ': [0.34],
};
// Each stroke split in two at half its length: the first half is drawn at the full width, the
// second at LETTER_THIN of it, as a figure's limbs thin toward the hands and feet
function halves(pts) {
  const n = pts.length / 2;
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  let run = 0;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    if (run + d >= total / 2) {
      const u = d ? (total / 2 - run) / d : 0;
      const mx = pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * u, my = pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * u;
      return [[...pts.slice(0, 2 * i), mx, my], [mx, my, ...pts.slice(2 * i)]];
    }
    run += d;
  }
  return [pts, pts.slice(-2).concat(pts.slice(-2))];
}
const GLYPHS = new Map(Object.entries(GLYPH_DEF).map(([c, [w, ...strokes]]) => [c, { w, strokes: strokes.map(halves) }]));
// Letter spacing; the core's width, the thin half's share of it and the black outline's width
// on each side, all in cap heights; the cap height in px of the font size it stands in for;
// each letter's tilt in radians and lift in cap heights, turned one way and the other in turn
// so the line looks lettered by hand
const LETTER_GAP = 0.2, LETTER_W = 0.2, LETTER_THIN = 0.75, LETTER_EDGE = 0.15, LETTER_CAP = 0.75;
const LETTER_TILT = 0.05, LETTER_LIFT = 0.03;

const lettered = text => Array.from(String(text)).every(c => GLYPHS.has(c));
// The width of text drawn with letters of cap height cap, its outline included
function lettersWidth(text, cap) {
  const cs = Array.from(String(text));
  const inner = cs.reduce((w, c) => w + GLYPHS.get(c).w, 0) + LETTER_GAP * Math.max(0, cs.length - 1);
  return cap * (inner + LETTER_W + 2 * LETTER_EDGE);
}
// The width drawTitle draws text in at font size px, shrunk to max, its outline included;
// for a text the letters do not cover, the font's width (and ctx.font is set to it)
function titleWidth(text, px, max) {
  if (!lettered(text)) {
    fitFont('900', px, text, max);
    const m = ctx.measureText(text).width;
    return typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
  }
  return Math.min(lettersWidth(text, px * LETTER_CAP), max);
}
// The win banner's font size, the space kept free at each side of the screen, the gap kept to the
// bracket, and how far a title reaches above and below its baseline (its outline and tilt, or a
// font's accents and descenders, included), as shares of its font size
const BANNER_PX = 26, BANNER_MARGIN = 14, BANNER_GAP = 8, TITLE_UP = 1.05, TITLE_DOWN = 0.4;
// Where the win banner goes, as drawTitle's x, y, px and max: centered at a fifth of the screen's
// height. Where the tournament bracket is in its way (a portrait screen, a large figure size), it
// moves left until it is clear, or, too wide for that, stays centered and goes below the bracket
// (#747); bracketBox() keeps the bracket short enough to leave room there.
function bannerSpot(text) {
  const max = worldW - 2 * BANNER_MARGIN, spot = { x: worldW / 2, y: worldH * 0.2, px: BANNER_PX, max };
  const g = cfg.showScore ? bracketBox() : null;
  if (!g) return spot;
  const w = titleWidth(text, BANNER_PX, max), left = g.x / S - BANNER_GAP, bottom = (g.y + g.h) / S;
  if (spot.x + w / 2 <= left || spot.y + TITLE_DOWN * BANNER_PX <= g.y / S || spot.y - TITLE_UP * BANNER_PX >= bottom) return spot;
  if (left - w >= BANNER_MARGIN) spot.x = left - w / 2;
  else spot.y = bottom + TITLE_UP * BANNER_PX;
  return spot;
}
// Lays down what paint(g, a) draws on the context g at the opacity a, at alpha in all, within the box x0 to x1 and y0 to y1. At full opacity it
// is drawn straight on the screen. Fainter, its overlapping strokes would show through each other
// in dark patches (#749), so it is drawn at full opacity on a canvas of its own, under the
// screen's own transform moved by whole pixels, and that is laid down once at alpha.
let layer = null;
function asOne(alpha, x0, y0, x1, y1, paint) {
  ctx.globalAlpha = alpha;
  if (alpha >= 1 || typeof document.createElement !== 'function') { paint(ctx, alpha); return; }
  const m = ctx.getTransform();   // A scale and a move, never a turn
  const left = Math.floor(x0 * m.a + m.e), top = Math.floor(y0 * m.d + m.f);
  const w = Math.ceil(x1 * m.a + m.e) - left, h = Math.ceil(y1 * m.d + m.f) - top;
  if (!(w > 0 && h > 0)) return;
  if (!layer) layer = document.createElement('canvas');
  if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
  const g = layer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
  g.setTransform(m.a, 0, 0, m.d, m.e - left, m.f - top);
  paint(g, 1);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, 0, 0, w, h, left, top, w, h);
  ctx.restore();
}
// Draws a title: text at font size px (smaller where it would be wider than max), its baseline
// at y and aligned to x as textAlign would ('left', 'center' or 'right'), in color over a black
// outline, faded as one picture to alpha. Drawn letters where every character has one; else the
// text in the system's font with an outline edge px wide, as before #731. Returns the drawn box's
// left and right x and the size it was drawn at.
function drawTitle(text, x, y, px, max, align, color, edge, alpha = 1) {
  ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  if (!lettered(text)) {
    fitFont('900', px, text, max);
    const m = ctx.measureText(text).width, w = typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
    const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, font = ctx.font;
    asOne(alpha, x0 - edge, y - TITLE_UP * px - edge, x0 + w + edge, y + TITLE_DOWN * px + edge, g => {
      if (g !== ctx) { g.font = font; g.textAlign = align; g.textBaseline = 'alphabetic'; }
      g.lineWidth = edge; g.lineJoin = 'round'; g.strokeStyle = '#000000'; g.strokeText(text, x, y);
      g.fillStyle = color; g.fillText(text, x, y);
    });
    return { x0, x1: x0 + w, px };
  }
  let cap = px * LETTER_CAP;
  const full = lettersWidth(text, cap);
  if (full > max) { cap *= max / full; px *= max / full; }
  const w = lettersWidth(text, cap);
  const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  // Both halves of every stroke as two paths, each point placed on the screen
  const thick = [], thin = [];
  let gx = x0 + cap * (LETTER_W / 2 + LETTER_EDGE);
  Array.from(String(text)).forEach((c, i) => {
    const g = GLYPHS.get(c), side = i % 2 ? 1 : -1;
    const a = LETTER_TILT * side, cos = Math.cos(a), sin = Math.sin(a);
    const cx = gx + g.w * cap / 2, cy = y - cap / 2 - LETTER_LIFT * cap * side;
    for (const [h1, h2] of g.strokes) {
      for (const [pts, into] of [[h1, thick], [h2, thin]]) {
        const out = [];
        for (let k = 0; k < pts.length; k += 2) {
          const px0 = (pts[k] - g.w / 2) * cap, py0 = (pts[k + 1] - 0.5) * cap;
          out.push(cx + px0 * cos - py0 * sin, cy + px0 * sin + py0 * cos);
        }
        into.push(out);
      }
    }
    gx += (g.w + LETTER_GAP) * cap;
  });
  asOne(alpha, x0 - edge, y - TITLE_UP * px - edge, x0 + w + edge, y + TITLE_DOWN * px + edge, g => {
    const stroke = (list, width) => {
      g.lineWidth = width; g.beginPath();
      for (const p of list) { g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); }
      g.stroke();
    };
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = '#000000';
    stroke(thick, cap * (LETTER_W + 2 * LETTER_EDGE)); stroke(thin, cap * (LETTER_W * LETTER_THIN + 2 * LETTER_EDGE));
    g.strokeStyle = color;
    stroke(thick, cap * LETTER_W); stroke(thin, cap * LETTER_W * LETTER_THIN);
    g.restore();
  });
  return { x0, x1: x0 + w, px };
}

export { GLYPHS, lettered, lettersWidth, titleWidth, bannerSpot, asOne, drawTitle };
