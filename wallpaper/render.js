// Rendering: name tags, head gear, the fighters, effects and the scene (issue #620)
import { cfg } from './config.js';
import { clamp, ease, easeOut, sgn, shakeRand, mid } from './util.js';
import { L, JOINTS } from './skeleton.js';
import { ELEMENT, SMOKE, WOOD } from './moves.js';
import {
  ctx, SW, SH, dpr, S, worldW, worldH, floorTop, DEPTH, groundY, setRedraw, TEAM_COLOR, fighters,
  sparks, fx, shots, shake, view, setView, slowmoView
} from './world.js';
import { platformAlt, drawPlatforms } from './platforms.js';
import { DEBRIS_G } from './fx.js';
import { musicGlow } from './music.js';
import {
  roundOver, roundTimer, fitFont, drawScore, winnerText, winnerColor, drawBracket, drawCrown
} from './rounds.js';
import { drawShot } from './shots.js';
import { drawItems, drawHeld } from './items.js';
import { props, PROP_DARK, drawProp } from './props.js';
import { weather, drawWeather } from './weather.js';
import { bg, bgHash, drawRand, drawBackground } from './background.js';
import { replay, renderReplay, drawReplayTag } from './replay.js';
import { paused } from './main.js';

// A shadowBlur of px device pixels as at 1280 x 720, dpr 1 and figure size 100% (a world scale
// of 4/3), scaled with the world: canvas blur is in device pixels and does not follow the
// transform, so a fixed one shrank against the figure on a high-DPI, larger or zoomed screen (issue #545)
const glowBlur = px => px * 0.75 * dpr * S * view.z;
// Clips the canvas, until the next restore(), from its top left corner to the whole device pixel
// past the world point (x, y) grown by pad (what is drawn reaches past the points it is given: a
// line's half width, an arc's radius) and by how far a glow of glowBlur(px) spreads; (x, y) is
// the bottom right corner of what is drawn. Chrome draws a shadow under a compositing mode other
// than source-over (glowOp) through a layer as large as the clip, and blends all of it:
// unclipped, the whole canvas, about 5 ms a stroke at 1080p when drawn in software (issue #621).
// The layer must still start at the top left corner: one that starts anywhere else rasterizes a
// shape's anti-aliased edge a little differently, and the picture would change. From there, the
// same pixels come out as unclipped. A blur of b device pixels reaches under 0.9 b + 2 (Skia's
// Gaussian, three sigmas), and glowBlur(px) is 0.75 px world units, so 1.5 px is more than
// enough. The clip is set in device pixels, then the world transform render() set (view) is put
// back as it was.
function glowClip(x, y, pad, px) {
  const m = pad + px * 1.5 + 2, k = dpr * S * view.z, ex = view.x * dpr, ey = view.y * dpr;
  const right = Math.ceil(k * (x + m) + ex), bottom = Math.ceil(k * (y + m) + ey);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath(); ctx.rect(0, 0, Math.max(0, right), Math.max(0, bottom)); ctx.clip();
  ctx.setTransform(k, 0, 0, k, ex, ey);
}

// ---------- Rendering ----------
// A fighter's color: its team's, its own (Unique colors) or the Line color. On a light Plain
// Background color (glowOp 'multiply') the fighters, their health bars and their name tags would
// all but vanish in a light color, so there it is darkened until it stands 3:1 or more against
// the backdrop when drawn at TAG_ALPHA (issue #724). text: the color for text drawn inside a black
// outline (the score, the win banner, the bracket), which keeps the light color on any backdrop.
function colorOf(f, text = false) {
  const light = !text && glowOp !== 'lighter';
  if (cfg.mode === 'teams') return light ? ink(TEAM_COLOR[f.team], TAG_ALPHA) : TEAM_COLOR[f.team];
  if (cfg.colorful) return tint(f.hue, f.id % 3, light);
  return light ? ink(cfg.line, TAG_ALPHA) : cfg.line;
}
// The faintest a fighter's color is drawn in full: its name tag
const TAG_ALPHA = 0.85;
// Unique colors: newRound spreads the hues, and fighters take three lightness levels in turn by
// number, so neighbors in hue differ in lightness too and 16 fighters still look apart (issue
// #727). A level is a CIE L* (perceived lightness), the same for every hue, each standing more
// than 4:1 on the dark default. On a light backdrop a level is a share of the highest L* of that
// hue that stands 3:1 there at TAG_ALPHA, so the levels stay apart once darkened (issue #724).
const SHADE = [86, 58, 72], SHADE_LIGHT = [1, 0.5, 0.75];
// CIE L* of r, g, b in 0 to 255
const lstarOf = (r, g, b) => { const y = luminance(r, g, b); return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : y * 24389 / 27; };
// The highest x in [0, hi] for which ok(x) holds, ok being true up to some x and false after
function highest(ok, hi) {
  let lo = 0;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  return lo;
}
// The color of hue at level shade, on a dark backdrop or on the light cfg.bg. Kept per hue, level
// and backdrop, as every frame asks for it.
const tintCache = new Map();
function tint(hue, shade, light) {
  const key = hue + '|' + shade + '|' + (light ? cfg.bg : '');
  let c = tintCache.get(key);
  if (c === undefined) {
    if (tintCache.size > 200) tintCache.clear();
    const rgb = l => rgbaOf(`hsl(${hue},80%,${l}%)`), lstar = l => lstarOf(...rgb(l).slice(0, 3));
    let l;
    if (!light) l = highest(m => lstar(m) <= SHADE[shade], 100);
    else {
      const B = rgbaOf(cfg.bg), lb = luminance(B[0], B[1], B[2]);
      const stands = m => (lb + 0.05) / (luminance(...rgb(m).slice(0, 3).map((v, i) => TAG_ALPHA * v + (1 - TAG_ALPHA) * B[i])) + 0.05) >= 3.1;
      const top = highest(stands, 100), want = lstar(top) * SHADE_LIGHT[shade];
      l = highest(m => lstar(m) <= want, top);
    }
    // Rounded down: never lighter than found
    tintCache.set(key, (c = `hsl(${hue},80%,${Math.floor(l * 10) / 10}%)`));
  }
  return c;
}
// ---------- Name tags and head gear ----------
// Names come from the owner as one comma-separated text (an ASCII comma, or the full-width
// ， or 、 a Chinese keyboard types): trimmed, cut to 12 characters,
// given to fighters in order; an empty entry leaves that fighter as #n.
// A character is what the reader sees as one (a grapheme), so an emoji joined from several code
// points is never split and a flag counts once (issue #252); code points where there is no
// Intl.Segmenter.
const graphemes = typeof Intl === 'object' && Intl.Segmenter
  ? (seg => t => Array.from(seg.segment(t), s => s.segment))(new Intl.Segmenter(undefined, { granularity: 'grapheme' }))
  : t => Array.from(t);
const parseNames = s => String(s ?? '').split(/[,，、]/).map(t => graphemes(t.trim()).slice(0, 12).join(''));
const nameOf = f => cfg.names[f.id] || '';
const labelOf = f => nameOf(f).toUpperCase() || '#' + (f.id + 1);
// The joints a health bar and a name tag are placed from: the drawn ones, which the crown and the
// head gear are drawn on, so breathing, a taunt or the head's lag lifting the drawn head above the
// game head does not slide the crown or the bun under the bar (issue #589)
const tagJoints = f => f.V || f.W;
// Where a health bar starts: centred on the head, kept inside the side walls (issue #352)
const hpBarX = f => clamp(tagJoints(f).head.x - 13, 0, worldW - 26);
// How far above the head (or 30 above the hip, if higher) a health bar's top is: clear of the
// King's crown and the topknot's bun, which reach 17.3 above the head (issue #544), while at the
// jump ceiling, the head about 20.7 below the screen top, the bar still starts on screen
const HP_BAR_UP = 20.5;
// The y a health bar's top is HP_BAR_UP above: the head, or 30 above the hip if higher. Never
// less than HP_BAR_UP, so a drawn head lifted at the jump ceiling keeps the bar on screen
const hpBarY = f => { const J = tagJoints(f); return Math.max(Math.min(J.head.y, J.hip.y - 30), HP_BAR_UP); };
function drawNameTags(list) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = '700 9px sans-serif';
  for (const f of list) {
    const name = nameOf(f);
    if (!name || !f.alive || !f.W || f.invis) continue;
    const hx = tagJoints(f).head.x, hy = hpBarY(f);
    ctx.globalAlpha = 0.85 * f.alpha; ctx.fillStyle = colorOf(f);
    // Near the top of a high jump the tag above the health bar would leave the screen:
    // there it moves beside the bar instead, its 9 px text kept below the top edge
    // Either way it is kept inside the side walls (issue #248): centred on the head but moved in,
    // or by the right wall put left of the bar instead of right of it
    const m = ctx.measureText(name).width, w = typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
    if (hy - HP_BAR_UP - 12 >= 0) ctx.fillText(name, clamp(hx, w / 2, worldW - w / 2), hy - HP_BAR_UP - 3);
    else {
      ctx.textAlign = 'left';
      // Placed from the bar, which a wall may have moved in from the head
      const bx = hpBarX(f), x = bx + 29 + w <= worldW ? bx + 29 : Math.max(0, bx - 3 - w);
      ctx.fillText(name, x, Math.max(hy - HP_BAR_UP + 5, 9)); ctx.textAlign = 'center';
    }
  }
  ctx.globalAlpha = 1;
}
// Chosen by index, so a fighter keeps the same gear every round
const GEAR = ['headband', 'mask', 'cap', 'topknot'];
const gearOf = f => GEAR[f.id % GEAR.length];
// fac is the way the face looks: the body's, or a mirrored shadow clone's (issue #590)
function drawHeadgear(f, J, col, alpha, fac = f.drawFacing()) {
  const h = J.head, r = L.head;
  // u points from the neck up through the head; v points the way the face looks, which is the
  // way the body is drawn, reversed in a spinning move (issue #250)
  const dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d, vx = -uy * fac, vy = ux * fac;
  const at = (a, b) => ({ x: h.x + (vx * a + ux * b) * r, y: h.y + (vy * a + uy * b) * r });
  const wave = Math.sin(f.time * 9) * 0.25;
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
  switch (gearOf(f)) {
    case 'headband':   // a band across the forehead, two tails flying from a knot at the back
      path(at(-1, 0.4), at(1, 0.4));
      path(at(-1, 0.4), at(-1.9, 0.5 + wave), at(-2.6, 0.2 + wave));
      path(at(-1, 0.4), at(-1.8, 0 - wave), at(-2.4, -0.3 - wave));
      break;
    case 'mask':       // an eye slit over the face and a short knot at the back
      path(at(0, 0.4), at(1, 0.4)); path(at(0, -0.1), at(1, -0.1));
      path(at(-1, 0.2), at(-1.7, 0.1 + wave));
      break;
    case 'cap':        // a band with a brim to the front and a button on top
      path(at(-1, 0.3), at(1.9, 0.3)); path(at(0, 1), at(0, 1.3));
      break;
    default:           // topknot: a small bun on a short stalk at the top of the head
      path(at(-0.2, 1), at(-0.3, 1.3));
      ctx.beginPath(); const k = at(-0.35, 1.65); ctx.arc(k.x, k.y, r * 0.35, 0, Math.PI * 2); ctx.stroke();
  }
}
function path(...pts) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}
const LIMB_UPPER = 0.9, LIMB_LOWER = 0.72;
function drawSkeleton(J, col, alpha, width, headFill) {
  ctx.strokeStyle = col; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const glow = musicGlow(); if (glow) { ctx.shadowColor = col; ctx.shadowBlur = glowBlur(10 * glow); }
  // Line weight thins from the torso out, as a brush stroke does toward the hands and feet:
  // upper arms and thighs at LIMB_UPPER of the width, forearms and shins at LIMB_LOWER
  const limb = (a, b, c) => {
    ctx.lineWidth = width * LIMB_UPPER; path(a, b);
    ctx.lineWidth = width * LIMB_LOWER; path(b, c);
  };
  ctx.globalAlpha = alpha * 0.55;
  limb(J.sh, J.eB, J.hB); limb(J.hip, J.kB, J.fB);
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  path(J.hip, J.sh, J.head);
  ctx.beginPath(); ctx.arc(J.head.x, J.head.y, L.head, 0, Math.PI * 2);
  if (headFill) { ctx.fillStyle = headSky ? bg.dayNightAt(headSky, J.head.x, J.head.y) : headCol; ctx.fill(); }
  ctx.stroke();
  limb(J.hip, J.kF, J.fF); limb(J.sh, J.eF, J.hF);
  if (glow) ctx.shadowBlur = 0;
}
// Glows add light on a dark backdrop. On a light Background color added light saturates to
// white, so there they darken it as ink would ('multiply'), and a white core takes the glow's
// own color (issue #532). Set by render() from the backdrop.
let glowOp = 'lighter';
const glowCore = col => (glowOp === 'lighter' ? '#ffffff' : col);
// A plain effect's color (a ring, a spark, the hit flash, the heart's outline). On a dark
// backdrop it is drawn as it is. On a light Background color a white or pale one would all but
// vanish, so there it is darkened, keeping its hue and alpha, until it stands 3:1 or more
// against the backdrop (issue #671), when drawn at alpha (a fighter's name tag, #724). Kept per
// color, alpha and backdrop, as sparks ask every frame.
const inkCache = new Map();
function ink(col, alpha = 1) {
  if (glowOp === 'lighter') return col;
  const key = cfg.bg + '|' + col + '|' + alpha;
  let c = inkCache.get(key);
  if (c === undefined) {
    if (inkCache.size > 200) inkCache.clear();
    inkCache.set(key, (c = inkOn(col, cfg.bg, alpha)));
  }
  return c;
}
// '#rgb', '#rrggbb', 'rgb()', 'rgba()' or 'hsl()' as [r, g, b, a], r, g and b in 0 to 255
function rgbaOf(c) {
  if (c[0] === '#') {
    const h = c.length === 4 ? [...c.slice(1)].map(d => d + d).join('') : c.slice(1);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  const v = c.match(/[\d.]+/g).map(Number);
  if (c.startsWith('hsl')) {
    const s = v[1] / 100, l = v[2] / 100, a = s * Math.min(l, 1 - l);
    const f = n => { const k = (n + v[0] / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4), v[3] ?? 1];
  }
  return [v[0], v[1], v[2], v[3] ?? 1];
}
// Relative luminance (WCAG) of r, g, b in 0 to 255
const luminance = (r, g, b) => [r, g, b].map(x => (x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
// col as it is if it stands 3:1 against bg when drawn over it at alpha, else scaled toward black
// just far enough
function inkOn(col, bg, alpha = 1) {
  const [r, g, b, a] = rgbaOf(col), B = rgbaOf(bg), lb = luminance(B[0], B[1], B[2]);
  const at = (v, i) => alpha * v + (1 - alpha) * B[i];
  const ok = k => (lb + 0.05) / (luminance(at(r * k, 0), at(g * k, 1), at(b * k, 2)) + 0.05) >= 3.1;
  if (ok(1)) return col;
  let lo = 0, hi = 1;   // ok(lo) holds; a light backdrop stands more than 5:1 against black
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  return `rgba(${Math.floor(r * lo)},${Math.floor(g * lo)},${Math.floor(b * lo)},${a})`;
}
// Whether the Plain backdrop's color is light: its luma ('#rrggbb' or 'rgb(r,g,b)') over half
function lightBackdrop() {
  if (cfg.bgTheme !== 'plain') return false;
  const c = cfg.bg, v = c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).map(Number);
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 127.5;
}
function drawAura(f, col) {
  const J = f.V || f.W;
  ctx.save();
  // The wisps stray up to 16 to a side of a joint and 6 below it (below), each 2 wide
  let x1 = -Infinity, y1 = -Infinity;
  for (const k of JOINTS) { x1 = Math.max(x1, J[k].x); y1 = Math.max(y1, J[k].y); }
  glowClip(x1, y1, 18, 12);
  ctx.globalCompositeOperation = glowOp;
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.shadowColor = col; ctx.shadowBlur = glowBlur(12);
  // Places come from drawRand and the fighter's clock, so a paused redraw draws the same wisps
  const k = Math.floor(f.time * 30);
  for (let i = 0; i < 12; i++) {
    const s = f.id * 977 + k * 61 + i * 13;
    const j = J[JOINTS[Math.floor(bgHash(s) * JOINTS.length)]];
    const x = j.x + drawRand(s + 0.1, -9, 9), y = j.y + drawRand(s + 0.2, -6, 6);
    ctx.globalAlpha = drawRand(s + 0.3, 0.2, 0.6) * f.aura;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + drawRand(s + 0.4, -7, 7), y - drawRand(s + 0.5, 8, 16), x + drawRand(s + 0.6, -4, 4), y - drawRand(s + 0.7, 18, 32));
    ctx.stroke();
  }
  ctx.restore();
}
function drawFighter(f) {
  const J = f.V || f.W;
  if (!J || f.invis) return;
  const col = colorOf(f);
  for (const tr of f.trail) drawSkeleton(tr.p, col, tr.life * 0.3 * f.alpha, 2, false);
  // Speed lines streaming behind a dashing fighter; their places come from bgHash and the
  // fighter's clock, so a paused redraw draws the same lines
  if (f.dash > 0 && Math.abs(f.vx) > 300 && !cfg.reduceMotion) {
    const back = -sgn(f.vx), top = J.head.y, bot = Math.max(J.fF.y, J.fB.y), k = Math.floor(f.time * 30);
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const h = bgHash(f.id * 97 + k * 7 + i), y = top + (bot - top) * (i + 0.2 + h * 0.6) / 5;
      const x = f.x + back * (10 + h * 8), len = 25 + bgHash(f.id * 53 + k * 5 + i) * 35;
      ctx.globalAlpha = (0.2 + h * 0.25) * f.alpha;
      path({ x, y }, { x: x + back * len, y });
    }
    ctx.globalAlpha = 1;
  }
  // The smear of a strike (updSmear): the tip's path out and the root's path back
  if (f.smear.length > 1) {
    const s = f.smear, a = s[0], b = s[s.length - 1];
    if (Math.hypot(b.ex - a.ex, b.ey - a.ey) > 8) {
      ctx.globalAlpha = 0.35 * f.alpha; ctx.fillStyle = col;
      ctx.beginPath();
      for (const p of s) ctx.lineTo(p.ex, p.ey);
      for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(s[i].rx, s[i].ry);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  if (f.aura > 0 && f.alive) drawAura(f, col);
  if (f.move && f.move.type === 'clones' && f.md && f.md.clones) {
    // Shadow clones: faded copies in the fighter's pose; fac -1 mirrors one to face the other way.
    // They wear the caster's head gear, faded as they are (issue #590)
    for (const c of f.md.clones) {
      const C = {};
      for (const k of JOINTS) C[k] = { x: c.x + (J[k].x - f.x) * c.fac, y: J[k].y - c.alt };
      drawSkeleton(C, col, 0.5 * c.a, 3, true);
      if (cfg.headgear) drawHeadgear(f, C, col, 0.5 * c.a, f.drawFacing() * c.fac);
    }
  }
  const base = (f.alive ? 1 : 0.5) * f.alpha;
  const frozen = f.state === 'frozen';
  drawSkeleton(J, f.flash > 0 ? ink('#ffffff') : frozen ? ELEMENT.ice : col, base, 3.2, true);
  if (cfg.headgear) drawHeadgear(f, J, col, base);
  if (f.king && f.alive) drawCrown(J, f.alpha);
  if (frozen) {
    // A block of ice around the body
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of JOINTS) { const p = J[k]; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    x0 -= 8; y0 -= L.head + 4; x1 += 8; y1 += 4;
    ctx.globalAlpha = 0.18; ctx.fillStyle = ELEMENT.ice; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 0.6; ctx.strokeStyle = ELEMENT.ice; ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    path({ x: x0 + 4, y: y0 + 10 }, { x: x0 + 12, y: y0 + 2 });
  }
  ctx.globalAlpha = 1;
  const m = f.move;
  if (m && f.md && m.type === 'fireball' && f.md.ph === 'charge') {
    // The fireball growing between the hands
    const H = mid(J.hF, J.hB), r = 3 + Math.min(1, f.st / 0.4) * 8 + Math.sin(f.time * 40);
    ctx.save(); ctx.globalCompositeOperation = glowOp;
    const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.6);
    g.addColorStop(0, '#ffe28a'); g.addColorStop(0.5, ELEMENT.fire); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(H.x, H.y, r * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (m && f.md && m.type === 'shield' && f.md.ph === 'up') {
    // A curved barrier in front of the open palm
    const c = mid(J.sh, J.hip), fac = f.facing, flick = 0.85 + Math.sin(f.time * 30) * 0.1;
    ctx.save(); glowClip(c.x, c.y, 42, 12); ctx.globalCompositeOperation = glowOp;
    ctx.shadowColor = col; ctx.shadowBlur = glowBlur(12); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (fac > 0) ctx.arc(c.x - 6, c.y, 34, -1, 1); else ctx.arc(c.x + 6, c.y, 34, Math.PI - 1, Math.PI + 1);
    ctx.globalAlpha = 0.18 * flick; ctx.fill();
    ctx.globalAlpha = 0.8 * flick; ctx.stroke();
    ctx.restore();
  }
  if (f.ghost) {
    // Rapid punches: several afterimage fists, placed by drawRand and the fighter's clock
    ctx.strokeStyle = col; ctx.lineWidth = 2.5;
    const k = Math.floor(f.time * 30);
    for (let i = 0; i < 7; i++) {
      const s = f.id * 769 + k * 59 + i * 17;
      const p = { x: J.sh.x + f.facing * drawRand(s, 16, 38), y: J.sh.y + drawRand(s + 0.1, -16, 10) };
      ctx.globalAlpha = drawRand(s + 0.2, 0.25, 0.6);
      path(J.sh, p);
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (m && m.type === 'beam' && f.md) {
    const md = f.md, H = mid(J.hF, J.hB);
    ctx.save();
    ctx.globalCompositeOperation = glowOp; ctx.lineCap = 'round';
    if (md.ph === 'charge') {
      const r = 3 + Math.min(1, f.st / 0.75) * 8 + Math.sin(f.time * 50);
      const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.8);
      g.addColorStop(0, glowCore(col)); g.addColorStop(0.4, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(H.x, H.y, r * 1.8, 0, Math.PI * 2); ctx.fill();
    } else if (md.ph === 'fire' && md.w > 0 && md.O) {
      // Its widest line is 2.8 w across and its end 2.8 w in radius
      glowClip(Math.max(md.O.x, md.E.x), Math.max(md.O.y, md.E.y), 3 * md.w, 25);
      ctx.shadowColor = col; ctx.shadowBlur = glowBlur(25);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.lineWidth = md.w * 2.8; path(md.O, md.E);
      ctx.globalAlpha = 0.85; ctx.lineWidth = md.w * 1.7; path(md.O, md.E);
      ctx.strokeStyle = glowCore(col); ctx.globalAlpha = 1; ctx.lineWidth = md.w * 0.8; path(md.O, md.E);
      ctx.fillStyle = glowCore(col);
      ctx.beginPath(); ctx.arc(md.O.x, md.O.y, md.w * 1.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(md.E.x, md.E.y, md.w * drawRand(f.id * 397 + Math.floor(f.time * 30) * 53, 1.8, 2.8), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawFx(o, layer) {
  // Full-screen effects that flash or flicker; Reduce motion hides them
  if (cfg.reduceMotion && (o.type === 'flash' || o.type === 'focus')) return;
  const u = o.t / o.dur;
  if (o.type === 'crack' && layer === 0) {
    const a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
    if (o.kind === 'ground') {
      ctx.globalAlpha = 0.35 * a; ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.ellipse(o.x, o.y, o.size * 0.35, o.size * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.55 * a; ctx.strokeStyle = cfg.line; ctx.lineWidth = 0.9;
    for (const pts of o.lines) {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  } else if (o.type === 'dust' && layer === 0) {
    const k = easeOut(u);
    ctx.fillStyle = cfg.line;
    for (const b of o.balls) {
      ctx.globalAlpha = 0.22 * (1 - u);
      ctx.beginPath();
      ctx.ellipse(o.x + b.dx + b.vx * o.dur * k, o.y + b.vy * o.dur * k, b.r * (0.7 + u), b.r * (0.4 + u * 0.5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (o.type === 'debris' && layer === 1) {
    ctx.fillStyle = cfg.line; ctx.globalAlpha = 0.8 * (1 - u * u);
    for (const b of o.bits) {
      const t = Math.min(o.t, b.tl);
      const x = clamp(o.x + b.vx * t, 0, worldW) + (b.dx || 0), y = o.y + b.vy * t + DEBRIS_G * t * t + (b.dy || 0);
      ctx.save(); ctx.translate(x, y); ctx.rotate(b.spin * t);
      ctx.fillRect(-b.s / 2, -b.s / 2, b.s, b.s);
      ctx.restore();
    }
  } else if (o.type === 'planks' && layer === 1) {
    // A broken prop's planks tumble, land flat as debris chips do, and fade (#625)
    ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
    ctx.fillStyle = WOOD; ctx.strokeStyle = PROP_DARK; ctx.lineWidth = 0.8;
    for (const b of o.bits) {
      const t = Math.min(o.t, b.tl);
      const x = clamp(o.x + b.vx * t, 0, worldW) + (b.dx || 0), y = o.y + b.vy * t + DEBRIS_G * t * t + (b.dy || 0);
      ctx.save(); ctx.translate(x, y - 1.5); ctx.rotate(o.t < b.tl ? b.spin * t : 0);
      ctx.fillRect(-b.len / 2, -1.5, b.len, 3); ctx.strokeRect(-b.len / 2, -1.5, b.len, 3);
      ctx.restore();
    }
  } else if (o.type === 'puff' && layer === 1) {
    ctx.fillStyle = SMOKE;
    for (const b of o.balls) {
      ctx.globalAlpha = 1 - u;
      ctx.beginPath(); ctx.arc(o.x + b.dx * (1 + u), o.y + b.dy * (1 + u) - u * 10, b.r * (0.6 + u * 0.8), 0, Math.PI * 2); ctx.fill();
    }
  } else if (o.type === 'log' && layer === 0) {
    // The log left in the fighter's place topples over, then fades
    const fall = Math.min(1, o.t / 0.35), a = o.dir * Math.PI / 2 * ease(fall);
    const H = 46, R = 6;
    ctx.save();
    ctx.translate(o.x, o.y); ctx.rotate(a);
    ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
    ctx.fillStyle = WOOD; ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 1.2;
    ctx.fillRect(-R, -H, R * 2, H); ctx.strokeRect(-R, -H, R * 2, H);
    ctx.beginPath(); ctx.moveTo(-R, -H * 0.6); ctx.lineTo(0, -H * 0.55); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -H, R, 2.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#c99a63'; ctx.fill(); ctx.stroke();
    ctx.restore();
  } else if (o.type === 'mark' && layer === 0) {
    // Where lightning will strike: a pulsing ring on the floor
    const p = 0.6 + Math.sin(o.t * 30) * 0.4;
    ctx.globalAlpha = 0.7 * p; ctx.strokeStyle = o.col; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(o.x, o.y, 24, 5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 0.15 * p; ctx.fillStyle = o.col; ctx.fill();
  } else if (o.type === 'bolt' && layer === 1) {
    let x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of o.pts) { x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    ctx.save(); glowClip(x1, y1, 4, 18); ctx.globalCompositeOperation = glowOp; ctx.lineJoin = 'round';
    ctx.shadowColor = o.col; ctx.shadowBlur = glowBlur(18);
    for (const [w, col, a] of [[7, o.col, 0.5], [2.5, glowCore(o.col), 1]]) {
      ctx.globalAlpha = a * (1 - u); ctx.strokeStyle = col; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(o.pts[0][0], o.pts[0][1]);
      for (let i = 1; i < o.pts.length; i++) ctx.lineTo(o.pts[i][0], o.pts[i][1]);
      ctx.stroke();
    }
    ctx.restore();
  } else if (o.type === 'flame' && layer === 1) {
    // A few flickering tongues of fire that shrink away
    // Their flicker comes from drawRand and the effect's clock, so a paused redraw keeps it
    ctx.save(); ctx.globalCompositeOperation = glowOp;
    const k = Math.floor(o.t * 30);
    for (let i = 0; i < 5; i++) {
      const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
      const x = o.x + (i - 2) * 5, h = (14 + drawRand(s, 0, 8)) * (1 - u) * (i % 2 ? 0.7 : 1);
      ctx.globalAlpha = 0.7 * (1 - u); ctx.fillStyle = i % 2 ? '#ffe28a' : ELEMENT.fire;
      ctx.beginPath(); ctx.moveTo(x - 4, o.y); ctx.quadraticCurveTo(x + drawRand(s + 0.1, -3, 3), o.y - h * 1.4, x + 4, o.y); ctx.fill();
    }
    ctx.restore();
  } else if (o.type === 'ring' && layer === 1) {
    const r = o.r0 + (o.r1 - o.r0) * easeOut(u);
    ctx.globalAlpha = 1 - u; ctx.strokeStyle = ink(o.col || '#ffffff'); ctx.lineWidth = o.w * (1 - u * 0.6);
    ctx.beginPath();
    if (o.flat) ctx.ellipse(o.x, o.y, r, r * 0.22, 0, 0, Math.PI * 2);
    else ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (o.type === 'focus' && layer === 2) {
    // Speed lines, placed by drawRand and the effect's clock like the flames above
    const R = Math.hypot(worldW, worldH), k = Math.floor(o.t * 30);
    ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = cfg.line;
    for (let i = 0; i < 46; i++) {
      const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
      const a = drawRand(s, 0, Math.PI * 2), w = drawRand(s + 0.1, 0.004, 0.014), rin = drawRand(s + 0.2, 70, 130);
      ctx.beginPath();
      ctx.moveTo(o.x + Math.cos(a) * rin, o.y + Math.sin(a) * rin);
      ctx.lineTo(o.x + Math.cos(a - w) * R, o.y + Math.sin(a - w) * R);
      ctx.lineTo(o.x + Math.cos(a + w) * R, o.y + Math.sin(a + w) * R);
      ctx.fill();
    }
  } else if (o.type === 'flash' && layer === 3) {
    ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = '#ffffff';
    ctx.fillRect(-50, -50, worldW + 100, worldH + 100);
  }
  ctx.globalAlpha = 1;
}
let headCol = cfg.bg;      // This frame's head fill, set by render()
let headSky = null;        // This frame's Day and night sky stops, or null under any other theme
function render() {
  if (replay.phase === 'play' && replay.buf.length) renderReplay();
  else drawScene();
}
// Draws the fight as it stands, or the replay's frame that renderReplay() has put in its place
function drawScene() {
  setRedraw(false);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = cfg.bg; ctx.fillRect(0, 0, SW, SH);
  // Shake only decays in a running step, so a paused redraw (a setting changed) draws without
  // it instead of moving the picture by a new random offset each time (issue #424)
  const sk = cfg.reduceMotion || paused ? 0 : shake;
  const ox = sk ? shakeRand(-sk, sk) : 0, oy = sk ? shakeRand(-sk, sk) : 0;
  if (cfg.bgTheme !== 'plain') drawBackground(ox, oy);
  else if (bg.canvas) {
    // Back to Plain: free the cache's pixels (about 33 MB at 4K) instead of holding them
    bg.canvas.width = bg.canvas.height = 0; bg.canvas = null; bg.key = '';
  }
  headCol = bg.headFill(cfg.bgTheme, bg.now());
  glowOp = lightBackdrop() ? 'multiply' : 'lighter';
  headSky = cfg.bgTheme === 'daynight' ? bg.SKY[bg.skyPhase(bg.now())] : null;
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
  setView({ z: 1, x: ox, y: oy });
  slowmoView(ox, oy);
  if (weather) drawWeather();
  ctx.fillStyle = cfg.line;
  ctx.globalAlpha = 0.035; ctx.fillRect(-20, floorTop - 6, worldW + 40, DEPTH + 12);
  ctx.globalAlpha = 0.12; ctx.fillRect(-20, floorTop + DEPTH + 6, worldW + 40, 0.7);
  ctx.globalAlpha = 1;
  drawPlatforms();
  for (const o of fx) drawFx(o, 0);
  drawItems();

  const list = fighters.slice().sort((a, b) => (a.alive - b.alive) || (a.z - b.z));
  for (const f of list) {
    if (f.invis) continue;
    const x = f.rag ? f.rag.pts.hip.x : f.state === 'thrown' ? f.th.hx : f.x;
    // On the surface under it, the floor or a platform top, as an item's shadow is (issue #173)
    const s = platformAlt(x, f.z, f.rag ? f.rag.pts.hip.y : groundY(f.z) - f.alt);
    // A ragdoll's height is that of its lowest point now, since ko() leaves f.alt as it was (issue #218)
    // A thrown body's is that of its flying hip, less the 14 a launched hip is drawn above f.alt,
    // since f.alt is already its landing altitude (issue #353)
    const h = f.rag ? groundY(f.z) - 1.5 - Math.max(...Object.values(f.rag.pts).map(o => o.y))
      : f.state === 'thrown' ? Math.max(f.alt, groundY(f.z) - 14 - f.th.hy) : f.alt;
    const k = 1 - Math.min(0.7, Math.max(0, h - s) / 300);
    // Fades with the fighter, as its health bar and crown do (issue #218)
    ctx.globalAlpha = 0.12 * k * f.alpha; ctx.fillStyle = cfg.line;
    ctx.beginPath(); ctx.ellipse(x, groundY(f.z) - s, 14 * k, 2.5 * k, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // A held item is drawn with its holder, so a fighter in front covers it (issue #251)
  // Props stand among the bodies by depth, so a fighter in front of one covers it (#625), and so
  // does a knocked-out body (#674): the props cut the depth into bands, and each band's bodies
  // are drawn between the props around it, the knocked-out ones first as in list
  const ps = props.length > 1 ? props.slice().sort((a, b) => a.z - b.z) : props;
  const bodies = list.map((f, i) => {
    let band = 0;
    while (band < ps.length && ps[band].z <= f.z) band++;
    return { f, band, i };
  });
  if (ps.length) bodies.sort((a, b) => a.band - b.band || a.i - b.i);
  let pi = 0;
  for (const { f, band } of bodies) {
    while (pi < band) drawProp(ps[pi++]);
    drawFighter(f); drawHeld(f);
  }
  while (pi < ps.length) drawProp(ps[pi++]);

  ctx.save();
  ctx.globalCompositeOperation = glowOp;
  for (const s of shots) {
    // Each shot is clipped to its own box (glowClip; the largest, a fireball, is 12.5 in
    // radius). Each sets its own alpha, so none takes the one the shot before it left (#672)
    ctx.save(); glowClip(s.x, s.y, 14, 14);
    drawShot(s);
    ctx.restore();
  }
  ctx.restore();

  for (const o of fx) drawFx(o, 1);
  ctx.lineWidth = 1.2;
  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, s.life); ctx.strokeStyle = ink(s.col);
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (cfg.showHP) {
    for (const f of list) {
      if (!f.alive || !f.W || f.invis) continue;
      const hy = hpBarY(f);
      // Kept inside the side walls, so a fighter lying at one shows all its fill (issue #352)
      const bx = hpBarX(f);
      ctx.globalAlpha = 0.25 * f.alpha; ctx.fillStyle = cfg.line; ctx.fillRect(bx, hy - HP_BAR_UP, 26, 2.5);
      ctx.globalAlpha = 0.9 * f.alpha; ctx.fillStyle = colorOf(f); ctx.fillRect(bx, hy - HP_BAR_UP, 26 * clamp(f.hp / f.maxHp, 0, 1), 2.5);
    }
  }
  drawNameTags(list);
  for (const o of fx) drawFx(o, 2);
  for (const o of fx) drawFx(o, 3);
  // The score and the win text stay where they are while the slow-motion finish zooms the fight
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
  if (cfg.showScore) { drawScore(); drawBracket(ox, oy); }
  if (replay.phase === 'play') drawReplayTag();
  // The win banner waits for a knockout replay to end (#624)
  else if (roundOver && !replay.phase) {
    ctx.globalAlpha = clamp(roundTimer, 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const text = winnerText();
    fitFont('900', 26, text, worldW - 28);
    ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000';
    ctx.strokeText(text, worldW / 2, worldH * 0.2);
    ctx.fillStyle = winnerColor(); ctx.fillText(text, worldW / 2, worldH * 0.2);
  }
  ctx.globalAlpha = 1;
}

export {
  glowBlur, colorOf, parseNames, nameOf, labelOf, gearOf, path, glowCore, ink, lightBackdrop, render,
  drawScene
};
