// Props: breakable crates and barrels (issue #625, issue #620)
import { cfg } from './config.js';
import { clamp, approach, sgn, fxRand, rand } from './util.js';
import { L } from './skeleton.js';
import { WOOD } from './moves.js';
import { ctx, worldW, DEPTH, groundY, fighters, stats } from './world.js';
import { FLOOR, isFloor, surfaceOf, surfaceUnder, topY, span, fits, placeOn, ledgeBetween, chipLand, ledges } from './platforms.js';
import { spawnSparks, addFx, dust, debris } from './fx.js';
import { sfx } from './sound.js';
import { items, itemHalf } from './items.js';
import { path, lineInk, woodEdge } from './render.js';

// ---------- Props (issue #625) ----------
// Optional breakable scenery (the Props setting, off by default): crates and barrels that stand
// on the floor and, with Floating platforms on, on a wide ledge. A prop stands at depth z with its
// base on its surface's top (y, a screen height) and fills a box w wide and h tall, PROP_D deep to
// either side of z. Fighters on their feet step round one in depth: one walking at a prop turns
// aside before it gets there (avoidProps), and one that comes to stand inside one anyway (a
// landing, a push, a teleport) is moved out to its front or back (standClear), so no move leaves a
// fighter in a prop. A body thrown, knocked flying, falling, lying or knocked out into one breaks
// it (bodiesBreakProps), and so does a fireball, an energy blast or an energy beam; a shuriken, an
// ice shard or a boomerang stops at one and cracks it, and a second breaks it. An item dropping
// over one, or onto one a moving ledge carries under it, lands clear of it (#792). Every round lays
// them out again. All of it runs only while there are props, and the layout draws from fightRand
// only with the setting on, so with it off the fight a seed gives, and every picture of it, is what
// it was.
const props = [];
const PROP_D = 9;                 // Half a prop's depth
const PROP_STAND = PROP_D + 7;    // How near in depth to a prop's middle a standing fighter comes
const PROP_PUSH = 180;            // How fast, in depth, a fighter inside a prop is moved out
const PROP_SIZE = { crate: { w: 30, h: 28 }, barrel: { w: 24, h: 32 } };
const PROP_DARK = '#5a3d22';      // The lines on the wood and, where woodEdge keeps it, the outline; the substitution's log has the same
// States a body breaks a prop in: held by the hip or by the pointer, falling, lying, getting up, knocked out
const BREAKING = new Set(['launched', 'splat', 'thrown', 'grabbed', 'fall', 'down', 'getup', 'ko']);
// How far from a body that would break it a prop is laid out or slid to, so the body's next step,
// a lying body breathing or a ragdoll settling, does not reach into it (#677)
const PROP_CLEAR = 12;
// The screen height of prop p's base: the top of the surface it stands on
const propBase = p => topY(p.s, p.z);
// Whether body f, thrown, tumbling, lying or knocked out, has a joint in a prop w wide and h tall
// standing on surface s at x and depth z, or within pad of one on screen (a body lying keeps its depth)
function bodyIn(f, s, x, z, w, h, pad = 0) {
  if (!f.W || f.invis || !BREAKING.has(f.state) || Math.abs(f.z - z) >= PROP_D + 6) return false;
  const base = topY(s, z);
  for (const k in f.W) {
    const j = f.W[k], r = (k === 'head' ? L.head : 1) + pad;
    if (j.x + r > x - w / 2 && j.x - r < x + w / 2 && j.y + r > base - h && j.y - r < base) return true;
  }
  return false;
}
// Whether no body would break a prop of kind laid on surface s at x, depth z (#677)
const clearOfBodies = (kind, s, x, z) => !fighters.some(f => bodyIn(f, s, x, z, PROP_SIZE[kind].w, PROP_SIZE[kind].h, PROP_CLEAR));
// A prop of kind on surface s (li: its index among the ledges, or -1 on the floor) at x, depth z.
// u keeps its place along the surface, for a resize
function addProp(kind, s, li, x, z) {
  const [a, b] = span(s), size = PROP_SIZE[kind];
  props.push({ kind, s, li, u: (x - a) / (b - a), x, z, y: topY(s, z), w: size.w, h: size.h, hp: 2 });
}
// Lays the props of a new round out: two or three on the floor, and one on each wide ledge more
// often than not, apart from each other and clear of where fighters and items are: of a fighter's
// feet, and of the whole of a body lying or knocked out, which reaches well past its x (#677)
let propsLaid = false;   // Whether the props were last laid out with the setting on
function layoutProps() {
  props.length = 0; propsLaid = cfg.props;
  if (!cfg.props || !(worldW > 0)) return;
  const clear = (kind, s, x, z) => !props.some(p => p.s === s && Math.abs(p.x - x) < 80) &&
    !fighters.some(f => surfaceOf(f) === s && Math.abs(f.x - x) < 20 && Math.abs(f.z - z) < PROP_STAND) &&
    !items.some(it => Math.abs(it.x - x) < 30) && clearOfBodies(kind, s, x, z);
  const n = worldW >= 700 ? 3 : 2;
  for (let tries = 0; tries < 40 && props.length < n; tries++) {
    const x = rand(0.15, 0.85) * worldW, z = rand(PROP_STAND, DEPTH - PROP_STAND), kind = rand(0, 1) < 0.5 ? 'crate' : 'barrel';
    if (clear(kind, FLOOR, x, z)) addProp(kind, FLOOR, -1, x, z);
  }
  ledges().forEach((s, li) => {
    const [a, b] = span(s);
    if (b - a < 120 || rand(0, 1) < 0.4) return;
    const x = rand(a + 40, b - 40), z = rand(PROP_STAND, DEPTH - PROP_STAND), kind = rand(0, 1) < 0.5 ? 'crate' : 'barrel';
    if (clear(kind, s, x, z)) addProp(kind, s, li, x, z);
  });
}
// After a resize or a change of the ledges: each prop keeps its place along its surface, brought
// whole inside its ends where the surface is now so short that it would stick out (#792), and one
// whose ledge went goes with it, as a crack in it does (#541). The fighters keep their x, so a prop
// slid onto a body lying or knocked out would break at once: it moves along its surface to the
// nearest spot clear of bodies and of the other props, and goes, unbroken, when there is none (#677).
// So does one that would stand inside another prop, as a far narrower world brings them together,
// and one on a ledge now shorter than the prop goes (#792),
// and an item left inside a prop moves out of it (#755).
// A resize calls this once the bodies and the items are where it puts them.
function placeProps() {
  const ls = ledges();
  for (let i = props.length - 1; i >= 0; i--) {
    const p = props[i];
    if (p.li >= 0) {
      if (!ls[p.li]) { props.splice(i, 1); continue; }
      p.s = ls[p.li];
    }
    const [a, b] = span(p.s);
    p.x = placeOn(p.s, a + p.u * (b - a), p.w / 2); p.y = topY(p.s, p.z);
  }
  for (let i = props.length - 1; i >= 0; i--) {
    const p = props[i];
    // Whether p at x is at least gap away from every other prop on its surface
    const apart = (x, gap) => !props.some(q => q !== p && q.s === p.s && Math.abs(q.x - x) < (q.w + p.w) / 2 + gap);
    if (fits(p.s, p.x, p.w / 2) && apart(p.x, 0) && clearOfBodies(p.kind, p.s, p.x, p.z)) continue;
    const ok = x => fits(p.s, x, p.w / 2) && clearOfBodies(p.kind, p.s, x, p.z) && apart(x, 10);
    let to = null;
    for (let d = 8; d <= 160 && to === null; d += 8) to = ok(p.x - d) ? p.x - d : ok(p.x + d) ? p.x + d : null;
    if (to === null) props.splice(i, 1);
    else p.x = to;
  }
  for (const it of items) moveClear(it);
}
// Planks of a broken prop flung from x, y toward dir (0: both ways), landing as debris chips do
function planks(x, y, n, dir, fy) {
  const bits = [];
  for (let i = 0; i < n; i++) {
    const vx = (dir || (i % 2 ? 1 : -1)) * fxRand(30, 170) * (i % 3 ? 1 : -0.5), vy = -fxRand(80, 240);
    bits.push({ vx, vy, tl: chipLand(x, y, vx, vy, fy), len: fxRand(7, 13), spin: fxRand(-10, 10) });
  }
  addFx({ type: 'planks', x, y, fy, bits, dur: 1.6 });
}
function breakProp(p, dir) {
  const i = props.indexOf(p);
  if (i < 0) return;
  props.splice(i, 1);
  const base = propBase(p), y = base - p.h / 2, fy = groundY(p.z);
  planks(p.x, y, p.kind === 'crate' ? 6 : 5, dir, fy);
  debris(p.x, y, 5, 0, fy);
  dust(p.x, base, 5, 0, 0.8);
  sfx('boom', p.x, 0.5);
  stats.props = (stats.props || 0) + 1;
}
// A blast at x, y and depth z breaks every prop whose middle its reach R (radius, depth) takes in, with no
// ledge between (#1042)
function breakPropsNear(x, y, z, R) {
  for (const p of props.filter(p => Math.abs(p.z - z) <= R.depth && Math.hypot(p.x - x, propBase(p) - p.h / 2 - y) < R.radius &&
    !ledgeBetween({ x, y }, { x: p.x, y: propBase(p) }))) breakProp(p, sgn(p.x - x));
}
// A hit of dmg on prop p (it has 2): a crack, or the break
function hitProp(p, dmg, dir) {
  p.hp -= dmg;
  if (p.hp <= 0) { breakProp(p, dir); return; }
  const base = propBase(p);
  spawnSparks(p.x - dir * p.w / 2, base - p.h / 2, 'rgba(200,160,110,0.8)', 5);
  sfx('block', p.x, 0.5);
}
// Where the segment from A to B, at depth z, first enters a prop (each side pad farther out), as
// { x, y, p }, or null. A prop stops what passes within PROP_D + 4 of its middle in depth, less
// than PROP_STAND, so a fighter standing beside one shoots past it.
function propOnPath(A, B, z, pad = 0) {
  let best = null, bt = Infinity;
  for (const p of props) {
    if (Math.abs(z - p.z) >= PROP_D + 4) continue;
    const base = propBase(p);
    let t0 = 0, t1 = 1;
    for (const [a, d, lo, hi] of [[A.x, B.x - A.x, p.x - p.w / 2 - pad, p.x + p.w / 2 + pad], [A.y, B.y - A.y, base - p.h - pad, base + pad]]) {
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) t0 = 2; continue; }
      const u0 = (lo - a) / d, u1 = (hi - a) / d;
      t0 = Math.max(t0, Math.min(u0, u1)); t1 = Math.min(t1, Math.max(u0, u1));
    }
    if (t0 <= t1 && t0 < bt) { bt = t0; best = { x: A.x + (B.x - A.x) * t0, y: A.y + (B.y - A.y) * t0, p }; }
  }
  return best;
}
// Fighters on their feet (and those waiting their turn) are moved out of any prop on the surface
// they stand on, in depth, to the side of its middle they are on; one on a ledge keeps its feet on
// the top. The props stand at least PROP_STAND from the front and back of the floor, so there is
// room on either side.
function standClear(dt) {
  for (const f of fighters) {
    if (BREAKING.has(f.state) || f.invis || f.aloft()) continue;
    const s = surfaceOf(f);
    for (const p of props) {
      if (p.s !== s || Math.abs(f.x - p.x) >= p.w / 2 + 5 || Math.abs(f.z - p.z) >= PROP_STAND) continue;
      const dz = clamp(p.z + (f.z >= p.z ? 1 : -1) * PROP_STAND - f.z, -PROP_PUSH * dt, PROP_PUSH * dt);
      f.z += dz;
      if (!isFloor(s)) f.alt += dz;
    }
  }
}
// A fighter walking (or dashing) at a prop on its surface turns aside in depth before it gets
// there, to the side of the prop's middle it is on, so it walks round the prop
function avoidProps(f, dt) {
  if (!props.length || Math.abs(f.vx) < 20) return;
  const s = surfaceOf(f), dir = sgn(f.vx);
  for (const p of props) {
    const ahead = (p.x - f.x) * dir;
    if (p.s !== s || ahead < -p.w / 2 - 5 || ahead > p.w / 2 + 10 + Math.abs(f.vx) * 0.3 || Math.abs(f.z - p.z) >= PROP_STAND) continue;
    f.vz = approach(f.vz, (f.z >= p.z ? 1 : -1) * 110, 1500 * dt);
  }
}
// A body thrown, tumbling, falling, lying or knocked out with a joint in a prop breaks it
function bodiesBreakProps() {
  for (const f of fighters) {
    if (!f.W || f.invis || !BREAKING.has(f.state)) continue;
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (!bodyIn(f, p.s, p.x, p.z, p.w, p.h)) continue;
      const h = f.rag && f.rag.pts.hip;
      breakProp(p, sgn(h ? h.x - h.px : f.vx || p.x - f.x));
      if (f.state === 'launched') f.vx *= 0.7;   // The crate takes some of the flight
    }
  }
}
// An item dropping over a prop, or left inside one by a resize, is moved to lie clear of it, on the
// surface it lies on or falls to. On the floor it moves in depth, to the nearest depth clear of
// every prop near its x, as two may stand close together after a resize (#755). There is always
// one: each prop takes 26 of the depth, and few are that near.
function clearOfProps(it) {
  const s = it.rest ? surfaceOf(it) : surfaceUnder(it.x, it.z, groundY(it.z) - it.alt);
  if (!isFloor(s)) { besideProps(it, s); return; }
  const near = props.filter(p => p.s === s && Math.abs(it.x - p.x) < p.w / 2 + 8);
  const clear = z => z >= 0 && z <= DEPTH && !near.some(p => Math.abs(z - p.z) < PROP_D + 4 - 1e-6);   // Give or take float error
  if (clear(it.z)) return;
  const spots = near.flatMap(p => [p.z + PROP_D + 4, p.z - PROP_D - 4]).filter(clear);
  if (spots.length) it.z = spots.reduce((m, z) => (Math.abs(z - it.z) < Math.abs(m - it.z) ? z : m));
}
// A ledge's top is at one screen height at every depth, so an item moved in depth would still be
// drawn behind the prop. It moves along ledge s instead, to the nearest place where it is drawn
// beside every prop there, or on a ledge too short for that to the end farther from them (#805)
function besideProps(it, s) {
  const on = props.filter(p => p.s === s), gap = p => p.w / 2 + itemHalf(it);
  const at = x => on.some(p => Math.abs(x - p.x) < gap(p) - 1e-6);   // Give or take float error
  if (!at(it.x)) return;
  const spots = on.flatMap(p => [p.x - gap(p), p.x + gap(p)]).filter(x => fits(s, x) && !at(x));
  const room = x => Math.min(...on.map(p => Math.abs(x - p.x)));
  it.x = spots.length ? spots.reduce((m, x) => (Math.abs(x - it.x) < Math.abs(m - it.x) ? x : m))
    : span(s).reduce((m, x) => (room(x) > room(m) ? x : m));
}
// Moves an item that is falling, or that a resize left inside a prop, clear of the props (#755,
// #792), at the same screen height
function moveClear(it) {
  const z = it.z;
  clearOfProps(it);
  if (it.alt > 0) it.alt = Math.max(0, it.alt + it.z - z);
}
// A crate (a frame of planks and a brace) or a barrel (bulging staves and two hoops), in wood with
// an outline that reads on every backdrop (woodEdge); the lines on the wood stay dark, which reads on
// it whatever the backdrop; a cracked one shows it
function drawProp(p) {
  const b = propBase(p), l = p.x - p.w / 2, t = b - p.h;
  ctx.globalAlpha = 0.12; ctx.fillStyle = lineInk(0.12);
  ctx.beginPath(); ctx.ellipse(p.x, b, p.w * 0.6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = WOOD; ctx.strokeStyle = woodEdge(); ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
  if (p.kind === 'crate') {
    ctx.fillRect(l, t, p.w, p.h); ctx.strokeRect(l, t, p.w, p.h);
    ctx.strokeStyle = PROP_DARK; ctx.lineWidth = 1;
    ctx.strokeRect(l + 3, t + 3, p.w - 6, p.h - 6);
    path({ x: l + 3, y: b - 3 }, { x: l + p.w - 3, y: t + 3 });
  } else {
    const k = p.w * 0.12;
    ctx.beginPath(); ctx.moveTo(l + k, t); ctx.lineTo(l + p.w - k, t);
    ctx.quadraticCurveTo(l + p.w + k, t + p.h / 2, l + p.w - k, b);
    ctx.lineTo(l + k, b); ctx.quadraticCurveTo(l - k, t + p.h / 2, l + k, t); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = PROP_DARK; ctx.lineWidth = 1.6;
    for (const v of [0.25, 0.75]) path({ x: l + 1, y: t + p.h * v }, { x: l + p.w - 1, y: t + p.h * v });
  }
  if (p.hp < 2) {
    ctx.lineWidth = 1.2;
    path({ x: p.x - 2, y: t + 2 }, { x: p.x + 3, y: t + p.h * 0.35 }, { x: p.x - 1, y: t + p.h * 0.55 }, { x: p.x + 4, y: t + p.h * 0.8 });
  }
  ctx.lineJoin = 'miter';
}

export {
  props, PROP_DARK, propsLaid, layoutProps, placeProps, breakProp, breakPropsNear, hitProp, propOnPath, standClear,
  avoidProps, bodiesBreakProps, clearOfProps, moveClear, drawProp
};
