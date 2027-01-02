// Rendering: name tags, head gear, the fighters, effects and the scene (issue #620)
import { cfg, teamCount } from './config.js';
import { clamp, approach, ease, easeOut, sgn, shakeRand, mid } from './util.js';
import { L, JOINTS } from './skeleton.js';
import { ELEMENT, SMOKE, WOOD } from './moves.js';
import {
  ctx, SW, SH, dpr, S, worldW, worldH, floorTop, DEPTH, G, groundY, maxAlt, setRedraw, TEAM_COLOR, fighters,
  sparks, fx, shots, shake, view, setView, slowmoView
} from './world.js';
import { platformAlt, crackRoom, drawPlatforms } from './platforms.js';
import { DEBRIS_G, fxKept } from './fx.js';
import { musicGlow } from './music.js';
import {
  roundOver, roundTimer, drawScore, winnerText, winnerColor, drawBracket, drawCrown, drawHorns
} from './rounds.js';
import { drawShot } from './shots.js';
import { drawItems, drawHeld } from './items.js';
import { props, PROP_DARK, drawProp } from './props.js';
import { weather, drawWeather } from './weather.js';
import { bg, bgHash, drawRand, shownTheme, drawBackground, backdropInside, dropBackground } from './background.js';
import { replay, renderReplay, drawReplayTag } from './replay.js';
import { SECS, FALL, wayOf, leftOf } from './entrance.js';
import { bannerSpot, asOne, drawTitle } from './letters.js';
import { paused } from './main.js';

// A shadowBlur of px device pixels as at 1280 x 720, dpr 1 and figure size 100% (a world scale
// of 4/3), scaled with the world: canvas blur is in device pixels and does not follow the
// transform, so a fixed one shrank against the figure on a high-DPI, larger or zoomed screen (issue #545)
const glowBlur = px => px * 0.75 * dpr * S * view.z;
// Clips the canvas, until the next restore(), from its top left corner to the whole device pixel
// past the world point (x, y) grown by pad (what is drawn reaches past the points it is given: a
// line's half width, an arc's radius) and by how far a glow of glowBlur(px) spreads; (x, y) is
// the bottom right corner of what is drawn. Chrome draws a shadow under a compositing mode other
// than source-over (glowOpFor) through a layer as large as the clip, and blends all of it:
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
// A fighter's color: its team's, its own (Unique colors) or the Line color. On a Plain Background
// color the fighters, their health bars and their name tags could all but vanish, so there it is
// darkened or lightened until it stands 3:1 or more against the backdrop when drawn at TAG_ALPHA
// (issues #724, #745), and the Line color on a painted theme too (lineInk, issue #783). text: the
// color for text drawn inside a black outline (the score, the win banner, the bracket), which is
// light on any backdrop.
function colorOf(f, text = false) {
  if (teamCount()) return text ? TEAM_COLOR[f.team] : ink(TEAM_COLOR[f.team], TAG_ALPHA);
  if (cfg.colorful) return tint(f.hue, f.id % 3, text);
  return text ? lineText() : lineInk();
}
// The Line color for text drawn inside a black outline: as it is if it stands 3:1 on black, else
// lightened to 4.5:1, which small text needs (issue #746)
const lineText = () => kept('text|' + cfg.line, () => inkOn(cfg.line, '#000000', 1, 3, 4.5));
// The faintest a fighter's color is drawn in full: its name tag
const TAG_ALPHA = 0.85;
// What the Line color must stand out from: the Plain Background color, or a painted theme's dark
// tone, the dojo's wall or Comic's paper. Under a sky it is the lightest that sky gets, the rooftop's
// at night and Day and night's by day, over the arena the lightest row of its crowd, and over a picture the lightest
// its veil lets one be: what stands out from that stands out from all its darker parts too.
const lineBackdrop = () => {
  const theme = shownTheme();
  return theme === 'plain' ? cfg.bg : theme === 'dojo' ? bg.WALL : theme === 'daynight' ? bg.SKY.day[2] : theme === 'rooftop' ? bg.SKY.night[2] :
    theme === 'arena' ? bg.ROWS[0] : theme === 'picture' ? bg.LIGHTEST : bg.BASE.comic;
};
// The Line color for what is drawn in it at alpha, a ledge or a shadow. It is drawn as it is where
// it stands 3:1 at TAG_ALPHA, as the default does on the dark default and on every painted theme.
// Else it is darkened or lightened until it stands 3:1 at alpha (issues #780, #783). A part drawn
// too faint for that, as the floor and the shadows are on purpose, takes black or white, the one
// that shows more.
const lineInk = (alpha = TAG_ALPHA) => {
  const on = lineBackdrop();
  return kept('line|' + on + '|' + cfg.line + '|' + alpha, () => {
    const c = inkOn(cfg.line, on, TAG_ALPHA);
    return c === cfg.line || alpha === TAG_ALPHA ? c : inkOn(cfg.line, on, alpha);
  });
};
// The Line color for a line that has to stand 3:1 at alpha itself, as the bracket's faint ones do:
// lineInk keeps a color that stands only at TAG_ALPHA (issue #807)
const lineClear = alpha => kept('clear|' + lineBackdrop() + '|' + cfg.line + '|' + alpha, () => inkOn(cfg.line, lineBackdrop(), alpha, 3, INK_MIN));
// Unique colors: newRound spreads the hues, and fighters take three lightness levels in turn by
// number, so neighbors in hue differ in lightness too and 16 fighters still look apart (issue
// #727). A level is a CIE L* (perceived lightness), the same for every hue: SHADE thirds of the way
// from the lowest one, 58, to white (86, 58 and 72), each standing more than 4:1 on the dark
// default. Where 58 does not stand 3:1 at TAG_ALPHA on the Plain Background color, the lowest is
// the L* of that hue that does (issue #745). On a light backdrop a level is a share of the highest
// L* of that hue that stands 3:1 there, so the levels stay apart once darkened (issue #724). The
// darker that backdrop, the nearer that highest one is to black: below a luminance of 0.78 the
// shares spread, to the widest apart that 16 fighters get, at 0.65 and under (issue #745).
const SHADE = [2, 0, 1], SHADE_LOW = 58;
const shadeLight = (shade, lb) => {
  const low = 0.25 + 0.25 * clamp((lb - 0.65) / 0.13, 0, 1);
  return low + (1 - low) * SHADE[shade] / 2;
};
// CIE L* of r, g, b in 0 to 255
const lstarOf = (r, g, b) => { const y = luminance(r, g, b); return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : y * 24389 / 27; };
// The highest x in [0, hi] for which ok(x) holds, ok being true up to some x and false after
function highest(ok, hi) {
  let lo = 0;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  return lo;
}
// The color of hue at level shade, standing 3:1 on a Plain cfg.bg; free: as on a dark backdrop,
// for text in a black outline and for a painted theme. Kept per hue, level and backdrop, as every
// frame asks for it.
const tintCache = new Map();
function tint(hue, shade, free) {
  const on = free || shownTheme() !== 'plain' ? '' : cfg.bg, key = hue + '|' + shade + '|' + on;
  let c = tintCache.get(key);
  if (c === undefined) {
    if (tintCache.size > 200) tintCache.clear();
    const rgb = l => rgbaOf(`hsl(${hue},80%,${l}%)`), lstar = l => lstarOf(...rgb(l).slice(0, 3));
    const dark = on && lightBackdrop();
    const stands = m => standing(rgb(m), rgbaOf(on), TAG_ALPHA, dark) >= INK_MIN;
    let l;
    if (dark) {
      const B = rgbaOf(on), top = highest(stands, 100), want = lstar(top) * shadeLight(shade, luminance(B[0], B[1], B[2]));
      l = Math.floor(highest(m => lstar(m) <= want, top) * 10) / 10;   // Rounded down: never lighter than found
    } else {
      const first = on ? highest(m => !stands(m), 100) : 0, low = Math.max(SHADE_LOW, lstar(first));
      l = highest(m => lstar(m) <= low + (100 - low) * SHADE[shade] / 3, 100);
      // Rounded down, or up where rounding down could leave it fainter than found
      l = low > SHADE_LOW ? Math.min(100, Math.ceil(Math.max(l, first) * 10) / 10) : Math.floor(l * 10) / 10;
    }
    tintCache.set(key, (c = `hsl(${hue},80%,${l}%)`));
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
const NAME_MAX = 12;   // The characters of a name that are kept
const parseNames = s => String(s ?? '').split(/[,，、]/).map(t => graphemes(t.trim()).slice(0, NAME_MAX).join(''));
const nameOf = f => cfg.names[f.id] || '';
// A fighter's name in capitals, or its number. A name longer than most characters is cut to that many,
// the last an ellipsis; a number never is, as another fighter may have the digits left of it.
function labelOf(f, most = Infinity) {
  const name = nameOf(f).toUpperCase(), cs = graphemes(name);
  if (!name) return '#' + (f.id + 1);
  return cs.length <= most ? name : cs.slice(0, most - 1).join('').trimEnd() + '…';
}
// The smallest a name or the score is drawn, in CSS pixels
const TEXT_MIN = 11;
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
// A name tag's text size: 9, as the figures scale, but never under TEXT_MIN CSS pixels, which a low
// Figure size on a small screen would make it (issue #869)
const tagSize = () => Math.max(9, TEXT_MIN / S);
// How far above the health bar a tag's baseline is
const tagGap = () => tagSize() / 3;
// Near the top of the screen a tag has no room above its health bar and goes beside it: right of it,
// or left where the longest name (NAME_MAX characters of a full width) would not fit before the
// right wall; in a narrow world, on the side with more room. A head swaying right where the tag
// changes places does not make the text hop (issue #990): the tag goes at a pace of its own, TAG_PACE
// places a second, and it leaves a place beside the bar only once the head is TAG_STAY past where it
// would have gone there.
// f.tag is where it is on a loop of four places round the bar, so that the text goes round the bar and
// not across it (issue #1035): 0 above it, 1 right, 2 under and 3 left of it, then 4, above it again;
// -1 is left too. It rests at all but the one under, which it passes from one side to the other: at the
// top of the screen there is no room over the bar. Undefined, the tag is where it goes.
const TAG_PACE = 3, TAG_STAY = 12;
// The states in which a body stands, or is about to: on the ledge under it, if in the air
const UPRIGHT = new Set(['idle', 'air', 'attack', 'hit', 'block', 'getup']);
// The room there will be above the health bar once a jump or a launch is at its peak and once the body
// stands on what is under it: a tag that waited for the bar to come up would be caught over it
function roomSoon(f) {
  const peak = f.va > 0 ? f.alt + f.va * f.va / (2 * G) : -Infinity;
  return maxAlt(f.z) - Math.max(peak, UPRIGHT.has(f.state) ? f.surfaceAlt() : -Infinity);
}
// The place a tag at at goes to
function tagGoal(f, at) {
  const top = Math.floor(at / 4) * 4, from = at - top;
  // One getting up stands at its x, far from where its head lay
  const x = f.state === 'getup' ? f.x : tagJoints(f).head.x;
  const turn = Math.max(worldW / 2, worldW - 16 - NAME_MAX * tagSize() - TAG_STAY);
  const right = x <= turn + TAG_STAY * (from ? sgn(2 - from) : 0);
  const room = Math.min(hpBarY(f) - HP_BAR_UP, roomSoon(f) + tagGap());
  if (room >= tagGap() + tagSize() + (from ? TAG_STAY : 0)) return from <= 1 || (from < 3 && right) ? top : top + 4;
  return right ? top + 1 : from ? top + 3 : top - 1;
}
const tagAt = f => f.tag ?? tagGoal(f, 0);
// Moves a tag on by a step of dt. One out of sight has no way to go: it comes back in its place
function stepTag(f, dt) {
  const at = tagAt(f);
  f.tag = f.invis ? undefined : approach(at, tagGoal(f, at), dt * TAG_PACE);
}
function drawNameTags(list) {
  const size = tagSize(), gap = tagGap(), tall = size * 0.8;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '700 ' + size + 'px sans-serif';
  for (const f of list) {
    const name = nameOf(f);
    if (!name || !f.alive || !f.W || f.invis) continue;
    const hx = tagJoints(f).head.x, bx = hpBarX(f), bar = hpBarY(f) - HP_BAR_UP;
    // Centred on the head above or under the bar, or beside the bar, which a wall may have moved in from
    // the head. Either way it is kept inside the side walls (issue #248) and its text below the top edge.
    // Between two places it goes all the way across before it goes down or up beside the bar, and back
    // the other way
    const m = ctx.measureText(name).width, w = typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
    const inside = x => Math.max(0, Math.min(x, worldW - w));
    const at = tagAt(f), from = at - Math.floor(at / 4) * 4;
    const mid = inside(hx - w / 2), beside = inside(from < 2 ? bx + 29 : bx - 3 - w);
    const y0 = from > 1 && from < 3 ? bar + 4.5 + tall : bar - gap, y1 = bar + 5, across = Math.abs(beside - mid);
    const gone = (1 - Math.abs(from % 2 - 1)) * (across + Math.abs(y1 - y0));
    const x = approach(mid, beside, gone), y = Math.max(approach(y0, y1, Math.max(gone - across, 0)), size);
    // A body may leap to the top faster than the text gets out of the way: on its way, the text fades
    // where it comes within 2 of the bar, rather than lie across it. So it does beside one getting up,
    // whose head may swing toward a wall. In place it never fades, not even where a wall pushes it over
    // the bar in a narrow world
    const off = Math.max(bx - x - w, x - bx - 26, bar - y, y - tall - bar - 2.5);
    ctx.globalAlpha = 0.85 * f.shown * (from % 1 || f.state === 'getup' ? clamp(off / 2, 0, 1) : 1); ctx.fillStyle = colorOf(f);
    ctx.fillText(name, x, y);
  }
  ctx.globalAlpha = 1;
}
// Chosen by its main style (#1167), or by index without one, so a fighter keeps the same gear every round
const GEAR = ['headband', 'mask', 'cap', 'topknot'];
const STYLE_GEAR = {
  boxing: 'headband', muaythai: 'headband', taekwondo: 'headband', super: 'headband', sumo: 'topknot', judo: 'topknot',
  ninjutsu: 'mask', wrestling: 'mask', capoeira: 'cap', magic: 'cap'
};
const gearOf = f => STYLE_GEAR[f.main] ?? GEAR[f.id % GEAR.length];
// fac is the way the face looks: the body's, or a mirrored shadow clone's (issue #590)
function drawHeadgear(f, J, col, alpha, fac = f.viewGear(), g = ctx) {
  const h = J.head, r = L.head;
  // u points from the neck up through the head; v points the way the face looks, which is the
  // way the body is drawn, reversed in a spinning move (issue #250)
  const dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d, vx = -uy * fac, vy = ux * fac;
  const at = (a, b) => ({ x: h.x + (vx * a + ux * b) * r, y: h.y + (vy * a + uy * b) * r });
  const wave = Math.sin(f.time * 9) * 0.25;
  g.strokeStyle = col; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
  g.globalAlpha = alpha;
  switch (gearOf(f)) {
    case 'headband':   // a band across the forehead, two tails flying from a knot at the back
      pathOn(g, at(-1, 0.4), at(1, 0.4));
      pathOn(g, at(-1, 0.4), at(-1.9, 0.5 + wave), at(-2.6, 0.2 + wave));
      pathOn(g, at(-1, 0.4), at(-1.8, 0 - wave), at(-2.4, -0.3 - wave));
      break;
    case 'mask':       // an eye slit over the face and a short knot at the back
      pathOn(g, at(0, 0.4), at(1, 0.4)); pathOn(g, at(0, -0.1), at(1, -0.1));
      pathOn(g, at(-1, 0.2), at(-1.7, 0.1 + wave));
      break;
    case 'cap':        // a band with a brim to the front and a button on top
      pathOn(g, at(-1, 0.3), at(1.9, 0.3)); pathOn(g, at(0, 1), at(0, 1.3));
      break;
    default:           // topknot: a small bun on a short stalk at the top of the head
      pathOn(g, at(-0.2, 1), at(-0.3, 1.3));
      g.beginPath(); const k = at(-0.35, 1.65); g.arc(k.x, k.y, r * 0.35, 0, Math.PI * 2); g.stroke();
  }
}
// All that a body wears on its head
function drawWorn(f, J, col, alpha, g) {
  if (cfg.headgear) drawHeadgear(f, J, col, alpha, f.viewGear(), g);
  if (f.king && f.alive) drawCrown(J, alpha, g);
  if (f.boss && f.alive) drawHorns(J, alpha, g);
}
// The y of the highest point of a body's head as it is drawn, with what it wears, which a zoom keeps
// on the screen (#1068). What it wears is drawn onto a stand-in for a context that only notes how high
// it goes, so no height is written down beside the drawing for a change of it to leave behind. Lines
// count without their width, as the head's circle does, and a curve by its control point, so the
// horns of a tilted head count up to 3 more than they are. A drawing call the stand-in lacks throws.
function headTop(f) {
  let top = f.V.head.y - L.head;
  const see = (x, y) => { top = Math.min(top, y); }, skip = () => {};
  drawWorn(f, f.V, '', 1, {
    beginPath: skip, closePath: skip, fill: skip, stroke: skip, moveTo: see, lineTo: see,
    quadraticCurveTo(cx, cy, x, y) { see(cx, cy); see(x, y); }, arc: (x, y, r) => see(x, y - r)
  });
  return top;
}
const path = (...pts) => pathOn(ctx, ...pts);
function pathOn(g, ...pts) {
  g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke();
}
// A boss is drawn in heavier lines than the others (issue #936)
const BOSS_LINE = 1.8;
const LIMB_UPPER = 0.9, LIMB_LOWER = 0.72;
// Adds a line from a to b, r to each side and with round ends, to the path as a shape to fill. Each
// runs the same way round, so a fill of several that overlap covers them once.
function lineShape(g, a, b, r) {
  const t = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
  g.moveTo(a.x + Math.cos(t) * r, a.y + Math.sin(t) * r);
  g.arc(a.x, a.y, r, t, t + Math.PI); g.arc(b.x, b.y, r, t + Math.PI, t + Math.PI * 2);
}
// headFill false leaves the head an empty circle: what is in it is rubbed out, so g is then a canvas
// of the body's own (asOne), never the screen
function drawSkeleton(J, col, alpha, width, headFill, g = ctx) {
  g.strokeStyle = col; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  const glow = musicGlow(); if (glow) { g.shadowColor = col; g.shadowBlur = glowBlur(10 * glow); }
  // Line weight thins from the torso out, as a brush stroke does toward the hands and feet:
  // upper arms and thighs at LIMB_UPPER of the width, forearms and shins at LIMB_LOWER
  const limb = (a, b, c) => {
    g.lineWidth = width * LIMB_UPPER; pathOn(g, a, b);
    g.lineWidth = width * LIMB_LOWER; pathOn(g, b, c);
  };
  // The back limbs are see-through on every body, so their parts are one fill: stroked apart, they
  // showed through each other at the elbow and the knee (issue #1033)
  const up = width * LIMB_UPPER / 2, low = width * LIMB_LOWER / 2;
  g.globalAlpha = alpha * 0.55; g.fillStyle = col;
  g.beginPath();
  lineShape(g, J.sh, J.eB, up); lineShape(g, J.eB, J.hB, low); lineShape(g, J.hip, J.kB, up); lineShape(g, J.kB, J.fB, low);
  g.fill();
  g.globalAlpha = alpha;
  pathOn(g, J.hip, J.sh, J.head);
  const circle = () => { g.beginPath(); g.arc(J.head.x, J.head.y, L.head, 0, Math.PI * 2); };
  circle();
  // What is behind the head, as drawScene() lays it on the screen: one color, and the backdrop over it
  if (headFill) {
    g.fillStyle = baseFill(); g.fill();
    if (shownTheme() !== 'plain') { backdropInside(g, J.head, L.head); circle(); }
  }
  else {
    // Without the glow, which would rub out a ring around the head too
    g.save(); g.shadowBlur = 0; g.globalCompositeOperation = 'destination-out'; g.fill(); g.restore();
  }
  g.stroke();
  limb(J.hip, J.kF, J.fF); limb(J.sh, J.eF, J.hF);
  if (glow) g.shadowBlur = 0;
}
// Draws a body and what it wears, as paint(g, a) does, as one picture at alpha: a faded one, knocked out,
// a shadow clone, in smoke or an afterimage (#1033), would show through itself stroke by stroke, dark at
// every joint, with the neck in its head (asOne, issue #991). BODY_REACH: how far past its joints anything of it is drawn, the
// tails of a headband the farthest; with the music, its glow of up to glowBlur(10) past that (glowClip).
// IMAGE_REACH: the same of an afterimage, which wears nothing, so its head's circle: up to ten a fighter
// are laid down, and each costs by its size.
const BODY_REACH = 23, IMAGE_REACH = L.head + 2;
// How far past the hand it is in an item held reaches: a corner of the hammer's head the farthest
const HELD_REACH = 31;
function drawWhole(J, alpha, paint, reach = BODY_REACH) {
  const [x0, y0, x1, y1] = boundsOf(J), r = reach + musicGlow() * 15 + 2;
  asOne(alpha, x0 - r, y0 - r, x1 + r, y1 + r, paint);
}
// The box around a body's joints: its left, top, right and bottom
function boundsOf(J) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of JOINTS) { const p = J[k]; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return [x0, y0, x1, y1];
}
// The compositing mode for a glow of color col. Glows add light on a dark backdrop and on a painted
// theme. On a light Background color added light saturates to white, so there they darken it as ink
// would ('multiply'), and a white core takes the glow's own color (issue #532). On a medium one a
// pale glow, ice or fire, would all but vanish as ink, and a fighter's dark color as light, so each
// takes the one of the two that changes the backdrop more, over its three channels (issue #745).
function glowOpFor(col) {
  if (shownTheme() !== 'plain') return 'lighter';
  const C = rgbaOf(col), B = rgbaOf(cfg.bg);
  let light = 0, dark = 0;
  for (let i = 0; i < 3; i++) { light += Math.min(C[i], 255 - B[i]); dark += B[i] * (1 - C[i] / 255); }
  return light >= dark ? 'lighter' : 'multiply';
}
const glowCore = col => (glowOpFor(col) === 'lighter' ? '#ffffff' : col);
// The see-through color the gradient of a glow of color col ends in. A canvas fades the color along
// with its alpha, so under 'multiply' one that ended in black darkened the backdrop to a gray ring
// halfway: there it ends in its own color (issue #827). Added light keeps black, as before.
const glowRim = col => (glowOpFor(col) === 'lighter' ? 'rgba(0,0,0,0)' : `rgba(${rgbaOf(col).slice(0, 3).map(Math.round).join(',')},0)`);
// A plain effect's or item's color (a ring, a spark, the hit flash, a staff). On a painted theme,
// and wherever it stands 3:1 or more against the Plain Background color when drawn at alpha, it is
// drawn as it is. Else it is darkened or lightened, keeping its hue and alpha, until it stands 3:1:
// a white or pale one would all but vanish on a light backdrop (issue #671), as would a fighter's
// color there (#724) or on a medium one (issue #745). Kept per color, alpha and backdrop, as sparks
// ask every frame.
const ink = (col, alpha = 1) => (shownTheme() !== 'plain' ? col
  : kept(cfg.bg + '|' + col + '|' + alpha, () => inkOn(col, cfg.bg, alpha)));
// The outline of what is made of wood (a prop, its planks, the substitution's log): dark, as the
// lines on the wood are, wherever the wood itself stands out from the backdrop, as on the dark
// default; else moved until it stands out in the wood's place (issue #960)
const woodEdge = () => (ink(WOOD) === WOOD ? PROP_DARK : ink(PROP_DARK));
const inkCache = new Map();
function kept(key, make) {
  let c = inkCache.get(key);
  if (c === undefined) {
    if (inkCache.size > 200) inkCache.clear();
    inkCache.set(key, (c = make()));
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
// The contrast (WCAG) of color c ([r, g, b]) drawn at alpha over B, over 1 if it is darker than B
// (dark), or lighter (not dark), and under 1 if it is not
function standing(c, B, alpha, dark) {
  const at = i => alpha * c[i] + (1 - alpha) * B[i];
  const r = (luminance(at(0), at(1), at(2)) + 0.05) / (luminance(B[0], B[1], B[2]) + 0.05);
  return dark ? 1 / r : r;
}
// The contrast a color is darkened or lightened to: 3:1, with room for rounding
const INK_MIN = 3.1;
// Whether black stands out more than white against r, g, b, as it does over a luminance of 0.179
const isLight = (r, g, b) => (luminance(r, g, b) + 0.05) ** 2 > 1.05 * 0.05;
// col as it is if it stands min:1 against bg when drawn over it at alpha, darker or lighter, else
// scaled toward black or toward white until it stands to:1, whichever changes it less: a light bg
// allows only black, a dark one only white, and a medium one both. A faint alpha may leave no color
// that does: then it goes all the way, to the one that stands out more at that alpha, which on a
// saturated purple is not always the one that does at full opacity (issue #782).
function inkOn(col, bg, alpha = 1, min = INK_MIN, to = min) {
  const c = rgbaOf(col), B = rgbaOf(bg);
  if (standing(c, B, alpha, true) >= min || standing(c, B, alpha, false) >= min) return col;
  const at = (dark, k) => c.slice(0, 3).map(v => (dark ? v * k : 255 + (v - 255) * k));   // k of col is left
  const left = dark => (standing(at(dark, 0), B, alpha, dark) < to ? 0 : highest(k => standing(at(dark, k), B, alpha, dark) >= to, 1));
  const kd = left(true), kl = left(false), dark = kd === kl ? standing(at(true, 0), B, alpha, true) >= standing(at(false, 0), B, alpha, false) : kd > kl;
  // Rounded toward black or white: never fainter than found
  return `rgba(${at(dark, dark ? kd : kl).map(dark ? Math.floor : Math.ceil).join(',')},${c[3]})`;
}
// Whether the Plain backdrop's color is light: dark ink stands out on it more than light ink does.
// Unique colors are darkened on a light one and lightened on any other; a medium one is light from
// about the gray #767676 (issue #745).
function lightBackdrop() {
  if (shownTheme() !== 'plain') return false;
  const [r, g, b] = rgbaOf(cfg.bg);
  return isLight(r, g, b);
}
// The one of two colors that stands out more against the Plain backdrop, each drawn at its own
// alpha; on a painted theme, light (issue #745)
function clearer(light, dark) {
  if (shownTheme() !== 'plain') return light;
  const B = rgbaOf(cfg.bg), by = col => { const c = rgbaOf(col), r = standing(c, B, c[3], false); return Math.max(r, 1 / r); };
  return by(light) >= by(dark) ? light : dark;
}
function drawAura(f, col) {
  const J = f.V || f.W;
  ctx.save();
  // The wisps stray up to 16 to a side of a joint and 6 below it (below), each 2 wide
  let x1 = -Infinity, y1 = -Infinity;
  for (const k of JOINTS) { x1 = Math.max(x1, J[k].x); y1 = Math.max(y1, J[k].y); }
  glowClip(x1, y1, 18, 12);
  ctx.globalCompositeOperation = glowOpFor(col);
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
  const col = colorOf(f), heft = f.boss ? BOSS_LINE : 1;
  for (const tr of f.trail) drawWhole(tr.p, tr.life * 0.3 * f.shown, (g, a) => drawSkeleton(tr.p, col, a, 2 * heft, false, g), IMAGE_REACH);
  // Speed lines streaming behind a dashing fighter; their places come from bgHash and the
  // fighter's clock, so a paused redraw draws the same lines
  if (f.dash > 0 && Math.abs(f.vx) > 300 && !cfg.reduceMotion) {
    const back = -sgn(f.vx), top = J.head.y, bot = Math.max(J.fF.y, J.fB.y), k = Math.floor(f.time * 30);
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const h = bgHash(f.id * 97 + k * 7 + i), y = top + (bot - top) * (i + 0.2 + h * 0.6) / 5;
      const x = f.x + back * (10 + h * 8), len = 25 + bgHash(f.id * 53 + k * 5 + i) * 35;
      ctx.globalAlpha = (0.2 + h * 0.25) * f.shown;
      path({ x, y }, { x: x + back * len, y });
    }
    ctx.globalAlpha = 1;
  }
  // The smear of a strike (updSmear): the tip's path out and the root's path back
  if (f.smear.length > 1) {
    const s = f.smear, a = s[0], b = s[s.length - 1];
    if (Math.hypot(b.ex - a.ex, b.ey - a.ey) > 8) {
      ctx.globalAlpha = 0.35 * f.shown; ctx.fillStyle = col;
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
    // They wear the caster's head gear (issue #590) and hold what it holds (#1037), faded as they are
    for (const c of f.md.clones) {
      const C = {};
      for (const k of JOINTS) C[k] = { x: c.x + (J[k].x - f.x) * c.fac, y: J[k].y - c.alt };
      drawWhole(C, 0.5 * c.a, (g, a) => {
        drawSkeleton(C, col, a, 3 * heft, true, g);
        if (cfg.headgear) drawHeadgear(f, C, col, a, f.viewGear() * c.fac, g);
        g.save(); g.translate(c.x - f.x * c.fac, -c.alt); g.scale(c.fac, 1);
        drawHeld(f, a, g);
        g.restore();
      }, f.held ? HELD_REACH : BODY_REACH);
    }
  }
  const base = (f.alive ? 1 : 0.5) * f.shown;
  const frozen = f.state === 'frozen';
  drawWhole(J, base, (g, a) => {
    drawSkeleton(J, f.flash > 0 ? ink('#ffffff') : frozen ? ink(ELEMENT.ice) : col, a, 3.2 * heft, true, g);
    drawWorn(f, J, col, a, g);
  });
  if (frozen) {
    // A block of ice around the body, its outline as readable as the body on any backdrop (#748)
    let [x0, y0, x1, y1] = boundsOf(J);
    x0 -= 8; y0 -= L.head + 4; x1 += 8; y1 += 4;
    ctx.globalAlpha = 0.18; ctx.fillStyle = ELEMENT.ice; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 0.6; ctx.strokeStyle = ink(ELEMENT.ice, 0.6); ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    path({ x: x0 + 4, y: y0 + 10 }, { x: x0 + 12, y: y0 + 2 });
  }
  ctx.globalAlpha = 1;
  const m = f.move;
  if (m && f.md && m.type === 'fireball' && f.md.ph === 'charge') {
    // The fireball growing between the hands
    const H = mid(J.hF, J.hB), r = 3 + Math.min(1, f.st / 0.4) * 8 + Math.sin(f.time * 40);
    ctx.save(); ctx.globalCompositeOperation = glowOpFor(ELEMENT.fire);
    const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.6);
    g.addColorStop(0, '#ffe28a'); g.addColorStop(0.5, ELEMENT.fire); g.addColorStop(1, glowRim(ELEMENT.fire));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(H.x, H.y, r * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (m && f.md && m.type === 'shield' && f.md.ph === 'up') {
    // A curved barrier in front of the open palm
    const c = mid(J.sh, J.hip), fac = f.facing, flick = 0.85 + Math.sin(f.time * 30) * 0.1;
    ctx.save(); glowClip(c.x, c.y, 42, 12); ctx.globalCompositeOperation = glowOpFor(col);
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
    ctx.globalCompositeOperation = glowOpFor(col); ctx.lineCap = 'round';
    if (md.ph === 'charge') {
      const r = 3 + Math.min(1, f.st / 0.75) * 8 + Math.sin(f.time * 50);
      const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.8);
      g.addColorStop(0, glowCore(col)); g.addColorStop(0.4, col); g.addColorStop(1, glowRim(col));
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
// ---------- Effects ----------
// Each type of effect has a function that draws effect o, u (0 to 1) of the way through its time
function fx_crack(o, u) {
  const a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
  const room = o.kind === 'ground' ? crackRoom(o.x, o.y) : null;
  if (room) {
    // The dark oval fills what its box has in common with the surface (#989)
    const rx = o.size * 0.35, ry = o.size * 0.08;
    const l = Math.max(o.x - rx, room.left), r = Math.min(o.x + rx, room.right);
    const t = Math.max(o.y - ry, room.top), b = Math.min(o.y + ry, room.bottom);
    ctx.globalAlpha = 0.35 * a; ctx.fillStyle = '#000000';
    ctx.beginPath(); ctx.ellipse((l + r) / 2, (t + b) / 2, (r - l) / 2, (b - t) / 2, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 0.55 * a; ctx.strokeStyle = lineInk(0.55); ctx.lineWidth = 0.9;
  for (const pts of o.lines) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }
}
function fx_dust(o, u) {
  const k = easeOut(u);
  ctx.fillStyle = lineInk(0.22);
  for (const b of o.balls) {
    ctx.globalAlpha = 0.22 * (1 - u);
    ctx.beginPath();
    ctx.ellipse(o.x + b.dx + b.vx * o.dur * k, o.y + b.vy * o.dur * k, b.r * (0.7 + u), b.r * (0.4 + u * 0.5), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
function fx_debris(o, u) {
  ctx.fillStyle = lineInk(0.8); ctx.globalAlpha = 0.8 * (1 - u * u);
  for (const b of o.bits) {
    const t = Math.min(o.t, b.tl);
    const x = clamp(o.x + b.vx * t, 0, worldW) + (b.dx || 0), y = o.y + b.vy * t + DEBRIS_G * t * t + (b.dy || 0);
    ctx.save(); ctx.translate(x, y); ctx.rotate(b.spin * t);
    ctx.fillRect(-b.s / 2, -b.s / 2, b.s, b.s);
    ctx.restore();
  }
}
function fx_planks(o, u) {
  // A broken prop's planks tumble, land flat as debris chips do, and fade (#625)
  ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
  ctx.fillStyle = WOOD; ctx.strokeStyle = woodEdge(); ctx.lineWidth = 0.8;
  for (const b of o.bits) {
    const t = Math.min(o.t, b.tl);
    const x = clamp(o.x + b.vx * t, 0, worldW) + (b.dx || 0), y = o.y + b.vy * t + DEBRIS_G * t * t + (b.dy || 0);
    ctx.save(); ctx.translate(x, y - 1.5); ctx.rotate(o.t < b.tl ? b.spin * t : 0);
    ctx.fillRect(-b.len / 2, -1.5, b.len, 3); ctx.strokeRect(-b.len / 2, -1.5, b.len, 3);
    ctx.restore();
  }
}
function fx_puff(o, u) {
  ctx.fillStyle = ink(SMOKE, 0.55);   // Seen on any backdrop at its thickest (#826)
  for (const b of o.balls) {
    ctx.globalAlpha = 1 - u;
    ctx.beginPath(); ctx.arc(o.x + b.dx * (1 + u), o.y + b.dy * (1 + u) - u * 10, b.r * (0.6 + u * 0.8), 0, Math.PI * 2); ctx.fill();
  }
}
function fx_log(o, u) {
  // The log left in the fighter's place topples over, then fades
  const fall = Math.min(1, o.t / 0.35), a = o.dir * Math.PI / 2 * ease(fall);
  const H = 46, R = 6;
  ctx.save();
  ctx.translate(o.x, o.y); ctx.rotate(a);
  ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
  const edge = woodEdge();
  ctx.fillStyle = WOOD; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
  ctx.fillRect(-R, -H, R * 2, H); ctx.strokeRect(-R, -H, R * 2, H);
  ctx.strokeStyle = PROP_DARK;
  ctx.beginPath(); ctx.moveTo(-R, -H * 0.6); ctx.lineTo(0, -H * 0.55); ctx.stroke();
  ctx.strokeStyle = edge;
  ctx.beginPath(); ctx.ellipse(0, -H, R, 2.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#c99a63'; ctx.fill(); ctx.stroke();
  ctx.restore();
}
function fx_mark(o) {
  // Where lightning will strike: a pulsing ring on the floor
  const p = 0.6 + Math.sin(o.t * 30) * 0.4, col = ink(o.col, 0.7);   // Seen on any backdrop at its strongest (#781)
  ctx.globalAlpha = 0.7 * p; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(o.x, o.y, 24, 5, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.15 * p; ctx.fillStyle = col; ctx.fill();
}
function fx_bolt(o, u) {
  // A glow as pale as this one stays near a light Plain Background color, inked into it or not. Where the
  // bolt's color does not stand 3:1 there, it is painted over it instead in one that does, as a shuriken is
  // (solidShot), at the alpha it has faded to 0.02 s in (issue #1040)
  const col = ink(o.col, 0.92), solid = col !== o.col;
  let x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of o.pts) { x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  ctx.save();
  glowClip(x1, y1, 4, 18);
  ctx.globalCompositeOperation = solid ? 'source-over' : glowOpFor(col); ctx.lineJoin = 'round';
  ctx.shadowColor = col; ctx.shadowBlur = glowBlur(18);
  for (const [w, paint, a] of [[7, col, 0.5], [2.5, solid ? col : glowCore(col), 1]]) {
    ctx.globalAlpha = a * (1 - u); ctx.strokeStyle = paint; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(o.pts[0][0], o.pts[0][1]);
    for (let i = 1; i < o.pts.length; i++) ctx.lineTo(o.pts[i][0], o.pts[i][1]);
    ctx.stroke();
  }
  ctx.restore();
}
function fx_flame(o, u) {
  // A few flickering tongues of fire that shrink away
  // Their flicker comes from drawRand and the effect's clock, so a paused redraw keeps it
  ctx.save(); ctx.globalCompositeOperation = glowOpFor(ELEMENT.fire);
  const k = Math.floor(o.t * 30);
  for (let i = 0; i < 5; i++) {
    const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
    const x = o.x + (i - 2) * 5, h = (14 + drawRand(s, 0, 8)) * (1 - u) * (i % 2 ? 0.7 : 1);
    ctx.globalAlpha = 0.7 * (1 - u); ctx.fillStyle = i % 2 ? '#ffe28a' : ELEMENT.fire;
    ctx.beginPath(); ctx.moveTo(x - 4, o.y); ctx.quadraticCurveTo(x + drawRand(s + 0.1, -3, 3), o.y - h * 1.4, x + 4, o.y); ctx.fill();
  }
  ctx.restore();
}
// The whirlwind (#1131): rings of wind on top of each other, wider the higher they are, each an arc that runs round.
// They sway, so the column reads as turning also where it stands still
function fx_wind(o) {
  const k = fxKept(o) * Math.min(1, o.t / 0.15), n = 9, h = Math.max(0, o.h) * Math.min(1, o.t / 0.2);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const v = i / (n - 1), r = 7 + 25 * v, a = o.t * 13 + i * 2.1, x = o.x + Math.sin(o.t * 7 + v * 4) * 4 * v;
    for (const [from, alpha, w] of [[a, 0.9, 2.4], [a + Math.PI, 0.55, 1.5]]) {
      ctx.globalAlpha = alpha * k; ctx.strokeStyle = ink(o.col, alpha); ctx.lineWidth = w;
      ctx.beginPath(); ctx.ellipse(x, o.y - 3 - h * v, r, r * 0.26, 0, from, from + 2.3); ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
}
// A stone spike: up at once, there for a moment, then sinking back as it crumbles. Each leans a little its own way
function fx_spike(o) {
  const up = Math.min(1, o.t / 0.08), left = clamp((o.dur - o.t) / 0.25, 0, 1);
  const h = (o.n % 2 ? 58 : 46) * up * (0.4 + 0.6 * left), lean = (o.n % 2 ? 5 : -4) * up, w = 9;
  ctx.globalAlpha = Math.min(1, left * 1.6); ctx.fillStyle = ink(ELEMENT.stone); ctx.strokeStyle = lineInk(0.85); ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(o.x - w, o.y); ctx.lineTo(o.x - w * 0.55 + lean * 0.4, o.y - h * 0.55); ctx.lineTo(o.x + lean, o.y - h);
  ctx.lineTo(o.x + w * 0.5 + lean * 0.4, o.y - h * 0.45); ctx.lineTo(o.x + w, o.y); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.lineWidth = 0.9; path({ x: o.x + lean, y: o.y - h }, { x: o.x + 1, y: o.y - h * 0.5 }, { x: o.x - 2, y: o.y });
  ctx.lineJoin = 'miter';
}
// A chain from the thrower's hand to its other end (lines): links along a line, which sinks to the floor (fy) once it is let go
function fx_chain(o) {
  const { x: ax, y: ay, lines: [[bx, by]] } = o, k = fxKept(o), slack = 1 - k;
  const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / 7));
  const at = u => ({ x: ax + (bx - ax) * u, y: Math.min(o.fy - 2, ay + (by - ay) * u + Math.sin(Math.PI * u) * (len * 0.04 + slack * 30) + slack * slack * 60) });
  ctx.globalAlpha = Math.min(1, k * 1.5); ctx.strokeStyle = ink(ELEMENT.chain); ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const p = at(i / n), q = at((i + 1) / n);
    ctx.lineWidth = i % 2 ? 1.4 : 3.4;   // Every other link is seen from its edge
    path({ x: p.x + (q.x - p.x) * 0.1, y: p.y + (q.y - p.y) * 0.1 }, { x: p.x + (q.x - p.x) * 0.9, y: p.y + (q.y - p.y) * 0.9 });
  }
  ctx.lineCap = 'butt';
}
// The cut a dash through leaves: one stroke across the body, thin at both ends
function fx_slash(o, u) {
  const l = 46 * easeOut(Math.min(1, u * 3)), w = 8 * (1 - u), dx = l * o.dir, dy = -l * 0.45;
  ctx.globalAlpha = 1 - u * u; ctx.fillStyle = ink('#ffffff');
  ctx.beginPath(); ctx.moveTo(o.x - dx, o.y - dy);
  ctx.quadraticCurveTo(o.x - w * 0.5, o.y - w, o.x + dx, o.y + dy); ctx.quadraticCurveTo(o.x + w * 0.5, o.y + w, o.x - dx, o.y - dy);
  ctx.fill();
}
function fx_ring(o, u) {
  const r = o.r0 + (o.r1 - o.r0) * easeOut(u);
  ctx.globalAlpha = 1 - u; ctx.strokeStyle = ink(o.col || '#ffffff'); ctx.lineWidth = o.w * (1 - u * 0.6);
  ctx.beginPath();
  if (o.flat) ctx.ellipse(o.x, o.y, r, r * 0.22, 0, 0, Math.PI * 2);
  else ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
  ctx.stroke();
}
function fx_focus(o, u) {
  // Speed lines, placed by drawRand and the effect's clock like the flames above
  const R = Math.hypot(worldW, worldH), k = Math.floor(o.t * 30);
  ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = lineInk(0.35);
  for (let i = 0; i < 46; i++) {
    const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
    const a = drawRand(s, 0, Math.PI * 2), w = drawRand(s + 0.1, 0.004, 0.014), rin = drawRand(s + 0.2, 70, 130);
    ctx.beginPath();
    ctx.moveTo(o.x + Math.cos(a) * rin, o.y + Math.sin(a) * rin);
    ctx.lineTo(o.x + Math.cos(a - w) * R, o.y + Math.sin(a - w) * R);
    ctx.lineTo(o.x + Math.cos(a + w) * R, o.y + Math.sin(a + w) * R);
    ctx.fill();
  }
}
function fx_flash(o, u) {
  ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = '#ffffff';
  ctx.fillRect(-50, -50, worldW + 100, worldH + 100);
}

// ---------- Entrances (issue #1147) ----------
// What goes with the entrance f makes (entrance.js), behind its body: all of it from the plan, its time and
// drawRand, so a paused redraw draws the same and nothing of it is left once the plan is gone
function drawEntrance(f) {
  const e = f.entrance;
  if (!e || f.invis) return;
  // No farther than 1: one cut short near its end lasts longer than its kind does (#1157)
  const u = Math.min(1, e.t / SECS[e.kind]), left = leftOf(e), since = Math.min(1, (e.t - FALL) / (SECS[e.kind] - FALL));
  switch (e.kind) {
    case 'drop': if (since > 0) landingPuff(f, e, since, left, 10, 1); break;
    case 'stomp': if (since > 0) landingPuff(f, e, since, left, 18, 1.7); break;
    case 'run': if (!e.cut) runImages(f, e, u); break;
    case 'streaks': streaks(f, e, u, left); break;
    case 'column': column(f, e, u, left); break;
    case 'smoke': smokePuff(f, e, u, left); break;
  }
  ctx.globalAlpha = 1;
}
// Flat puffs of dust that drift out to both sides of where it landed
function landingPuff(f, e, u, left, n, size) {
  ctx.fillStyle = lineInk(0.3); ctx.globalAlpha = 0.3 * (1 - u) * left;
  for (let i = 0; i < n; i++) {
    const s = f.id * 131 + i * 17, out = (i % 2 ? 1 : -1) * drawRand(s, 8, 38) * size * easeOut(u), r = drawRand(s + 0.1, 3, 6.5) * size;
    ctx.beginPath(); ctx.ellipse(e.x + out, e.y - drawRand(s + 0.2, 1, 8) * size * u, r * (0.7 + u), r * (0.4 + u * 0.5), 0, 0, Math.PI * 2); ctx.fill();
  }
}
// The body where it was a moment before: as it slows down, its images catch up with it
function runImages(f, e, u) {
  const J = f.V;
  for (let i = 4; i > 0; i--) {
    const was = e.t - i * 0.045;
    if (was < 0) continue;   // Not there yet
    const K = {}, dx = wayOf(e, was).x - wayOf(e).x;
    for (const k of JOINTS) K[k] = { x: J[k].x + dx, y: J[k].y };
    drawWhole(K, (0.5 - i * 0.09) * (1 - u), (g, a) => drawSkeleton(K, colorOf(f), a, 2 * (f.boss ? BOSS_LINE : 1), false, g), IMAGE_REACH);
  }
}
// Lines that shoot in from both sides and end in the body
function streaks(f, e, u, left) {
  ctx.strokeStyle = colorOf(f); ctx.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const s = f.id * 211 + i * 19, v = clamp(u * 1.5 - drawRand(s, 0, 0.5), 0, 1), side = i % 2 ? 1 : -1;
    const y = e.y - 4 - 84 * (i + 0.5) / 12, reach = drawRand(s + 0.1, 70, 130);
    ctx.globalAlpha = 0.75 * Math.sin(Math.PI * v) * left; ctx.lineWidth = drawRand(s + 0.2, 1, 2.4);
    path({ x: e.x + side * reach * (1 - v), y }, { x: e.x + side * reach * (1 - v) ** 3, y });
  }
  ctx.lineCap = 'butt';
}
// A column of light, or of frost for every other caster, that narrows to nothing, with motes that rise in
// the one and flakes that sink in the other
function column(f, e, u, left) {
  const frost = f.id % 2, col = frost ? ELEMENT.ice : '#ffd873', a = Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.08)) * left;
  const w = 24 * Math.min(1, u * 5) * (1 - u * u) + 1, h = 150;
  ctx.fillStyle = ink(col);
  for (const k of [1, 0.55]) { ctx.globalAlpha = 0.24 * a; ctx.fillRect(e.x - w * k, e.y - h, 2 * w * k, h); }
  ctx.globalAlpha = 0.45 * a; ctx.beginPath(); ctx.ellipse(e.x, e.y, w * 1.4, w * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 10; i++) {
    const s = f.id * 173 + i * 23, v = (drawRand(s, 0, 1) + u * 0.9) % 1, r = drawRand(s + 0.1, 1.2, 2.4);
    ctx.globalAlpha = Math.sin(Math.PI * v) * a;
    ctx.fillRect(e.x + drawRand(s + 0.2, -22, 22) - r, e.y - 100 * (frost ? 1 - v : v) - r, 2 * r, 2 * r);
  }
}
// A cloud of smoke where it stood hidden, as a smoke escape leaves one (fx_puff)
function smokePuff(f, e, u, left) {
  const x = e.x - e.dir * e.far;
  ctx.fillStyle = ink(SMOKE, 0.55); ctx.globalAlpha = Math.min(1, u * 8) * (1 - u) * left;
  for (let i = 0; i < 14; i++) {
    const s = f.id * 149 + i * 29;
    ctx.beginPath(); ctx.arc(x + drawRand(s, -15, 15) * (1 + u), e.y - 42 + drawRand(s + 0.1, -32, 32) * (1 + u * 0.5) - u * 10, drawRand(s + 0.2, 11, 19) * (0.7 + u * 0.7), 0, Math.PI * 2); ctx.fill();
  }
}

// Each type's function, and the layer drawScene() draws it in: 0 on the ground, under the fighters; 1 over
// them; 2 the speed lines; 3 the flash, over everything. Those that flash or flicker over the
// full screen (flicker) are hidden by Reduce motion
const FX_DRAW = {
  crack: { layer: 0, draw: fx_crack },
  dust: { layer: 0, draw: fx_dust },
  debris: { layer: 1, draw: fx_debris },
  planks: { layer: 1, draw: fx_planks },
  puff: { layer: 1, draw: fx_puff },
  log: { layer: 0, draw: fx_log },
  mark: { layer: 0, draw: fx_mark },
  bolt: { layer: 1, draw: fx_bolt },
  flame: { layer: 1, draw: fx_flame },
  wind: { layer: 1, draw: fx_wind },
  spike: { layer: 1, draw: fx_spike },
  chain: { layer: 1, draw: fx_chain },
  slash: { layer: 1, draw: fx_slash },
  ring: { layer: 1, draw: fx_ring },
  focus: { layer: 2, draw: fx_focus, flicker: true },
  flash: { layer: 3, draw: fx_flash, flicker: true }
};
function drawFx(o, layer) {
  const type = FX_DRAW[o.type];
  if (cfg.reduceMotion && type.flicker) return;
  if (type.layer === layer) type.draw(o, o.t / o.dur);
  ctx.globalAlpha = 1;
}
// What the screen is filled with first: the Background color, or under a drawn background its own base
// color, which shows at the edge a shake uncovers (#899)
const baseFill = () => bg.BASE[shownTheme()] ?? cfg.bg;
function render() {
  if (replay.phase === 'play' && replay.buf.length) renderReplay();
  else drawScene();
}
// Draws the fight as it stands, or the replay's frame that renderReplay() has put in its place
function drawScene() {
  setRedraw(false);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;   // A frame that threw can have left any (#1157)
  ctx.fillStyle = baseFill(); ctx.fillRect(0, 0, SW, SH);
  // Shake only decays in a running step, so a paused redraw (a setting changed) draws without
  // it instead of moving the picture by a new random offset each time (issue #424)
  // In px at 1080p, and as far in the world at any other height (#901)
  const sk = cfg.reduceMotion || paused ? 0 : shake * SH / 1080;
  const ox = sk ? shakeRand(-sk, sk) : 0, oy = sk ? shakeRand(-sk, sk) : 0;
  if (shownTheme() !== 'plain') drawBackground(ox, oy);
  else dropBackground();   // Back to Plain
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
  setView({ z: 1, x: ox, y: oy });
  slowmoView(ox, oy);
  if (weather) drawWeather();
  ctx.fillStyle = lineInk(0.035); ctx.globalAlpha = 0.035; ctx.fillRect(-20, floorTop - 6, worldW + 40, DEPTH + 12);
  ctx.fillStyle = lineInk(0.12); ctx.globalAlpha = 0.12; ctx.fillRect(-20, floorTop + DEPTH + 6, worldW + 40, 0.7);
  ctx.globalAlpha = 1;
  drawPlatforms();
  for (const o of fx) drawFx(o, 0);
  drawItems();

  const list = fighters.slice().sort((a, b) => (a.alive - b.alive) || (a.z - b.z));
  for (const f of list) {
    if (f.invis) continue;
    const J = f.rag && (f.V ?? f.rag.pts);   // A ragdoll as it is drawn, between two steps (#879)
    const x = J ? J.hip.x : f.state === 'thrown' ? f.th.hx : f.x;
    // Drawn under the hip of the body as it is drawn, so it goes no farther than the body does as
    // f.x becomes the feet of a landed body, and lies under its middle (issue #939)
    const hip = (J || f.V || f.W)?.hip.x ?? x;
    // On the surface under it, the floor or a platform top, as an item's shadow is (issue #173)
    const s = platformAlt(x, f.z, J ? J.hip.y : groundY(f.z) - f.alt);
    // A ragdoll's height is that of its lowest point now, since ko() leaves f.alt as it was (issue #218)
    // A thrown body's is that of its flying hip, less the 14 a launched hip is drawn above f.alt,
    // since f.alt is already its landing altitude (issue #353)
    const h = J ? groundY(f.z) - 1.5 - Math.max(...Object.values(J).map(o => o.y))
      : f.state === 'thrown' ? Math.max(f.alt, groundY(f.z) - 14 - f.th.hy) : f.alt - wayOf(f.entrance).y;   // As high as it is drawn, dropping in (#1147)
    const k = 1 - Math.min(0.7, Math.max(0, h - s) / 300);
    // Fades with the fighter, as its health bar and crown do (issue #218)
    ctx.globalAlpha = 0.12 * k * f.shown; ctx.fillStyle = lineInk(0.12);
    ctx.beginPath(); ctx.ellipse(hip, groundY(f.z) - s, 14 * k, 2.5 * k, 0, 0, Math.PI * 2); ctx.fill();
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
    drawEntrance(f); drawFighter(f); drawHeld(f);
  }
  while (pi < ps.length) drawProp(ps[pi++]);

  for (const s of shots) {
    // Each shot is clipped to its own box (glowClip; the largest, a fireball, is 12.5 in
    // radius). Each sets its own alpha, so none takes the one the shot before it left (#672)
    ctx.save(); glowClip(s.x, s.y, 14, 14);
    ctx.globalCompositeOperation = glowOpFor(s.col);
    drawShot(s);
    ctx.restore();
  }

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
      ctx.globalAlpha = 0.25 * f.shown; ctx.fillStyle = lineInk(0.25); ctx.fillRect(bx, hy - HP_BAR_UP, 26, 2.5);
      ctx.globalAlpha = 0.9 * f.shown; ctx.fillStyle = colorOf(f); ctx.fillRect(bx, hy - HP_BAR_UP, 26 * clamp(f.hp / f.maxHp, 0, 1), 2.5);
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
    // Lettered in drawn strokes, or in the font for a name the letters do not cover (#731)
    const text = winnerText(), at = bannerSpot(text);
    drawTitle(text, at.x, at.y, at.px, at.max, 'center', winnerColor(), 6, clamp(roundTimer, 0, 1));
  }
  ctx.globalAlpha = 1;
}

export {
  glowBlur, colorOf, parseNames, nameOf, labelOf, TEXT_MIN, gearOf, path, pathOn, glowCore, ink, woodEdge, lineInk, lineClear,
  lineText, clearer, stepTag, headTop, render, drawScene
};
