// Items: the staff, the boomerang, the heart, the bomb and the hammer that drop into the fight (issue #620)
import { cfg } from './config.js';
import { clamp, approach, sgn, rand, pick } from './util.js';
import { P, lerpPose, fk } from './skeleton.js';
import { MOVE_BY, WOOD, ELEMENT } from './moves.js';
import { ctx, worldW, DEPTH, groundY, isEnemy, fighters, shots } from './world.js';
import { FLOOR, ledges, ledgeOf, surfaceUnder, ledgeBetween, placeOn, platformAlt, span, driftReach } from './platforms.js';
import { spawnSparks, addFx, puff, quake, blastThrow } from './fx.js';
import { sfx } from './sound.js';
import { pushRag } from './ragdoll.js';
import { shotPath, REACH, inReach, blastOn } from './reach.js';
import { roundOver } from './rounds.js';
import { burst } from './shots.js';
import { props, clearOfProps, moveClear, breakPropsNear } from './props.js';
import { pathOn, ink, lineInk } from './render.js';

// ---------- Items ----------
// Optional pick-ups (the Items setting): every 8 to 15 s one of the kinds in ITEMS
// drops from the top of the screen, at most two at a time, besides one on each ledge. Everything is
// drawn with lines.
cfg.items = false;
const items = [];
let itemTimer = null;        // Seconds to the next drop; null until the setting is first on in a round
const ITEM_HOLD = new Set(['idle', 'air', 'attack', 'hit', 'block']);   // States an item can be picked up in
const STAFF_LEN = 26, STAFF_USES = 3, HEART_HP = 30 /* % of full health */, BOOMERANG_COL = '#d9a066';
// It slows to a stop at 1 s, so it reaches speed / 2 px out: 600 reaches the end of its range
const BOOMERANG = { id: 'boomerang', type: 'boomerang', style: 'items', range: [70, 300], dmg: 6, speed: 600 };
MOVE_BY.boomerang = BOOMERANG;
// The bomb (#1014) is lobbed at a target far enough away to leave its thrower out of the blast, lies
// there while the last BOMB_FUSE seconds of its fuse burn down, and throws everyone near it, on either
// side, outward as a click does. Its damage is a heavy strike's, so that it seldom ends a round alone.
const BOMB = { id: 'bomb', type: 'bomb', style: 'items', range: [120, 290], dmg: 14 };
MOVE_BY.bomb = BOMB;
const BOMB_FUSE = 0.8, BOMB_R = 6.5, BOMB_COL = '#4a5160';
// The share of those standing by who see it land and jump back; the most speed they do it at, and how
// a dodge slows (updIdle)
const BOMB_HEED = 0.5, HEED_SPEED = 320, HEED_SLOW = 500;
const ITEM_G = 700;   // The pull on a falling item
// A bomb thrown is an item with a fuse: it flies and falls, lies on a ledge that carries it, and is
// cleared as the others are, but nobody can pick it up
const isLit = it => it.fuse !== undefined;
// A drop at world x and depth z, alt above the floor (from just above the top of the screen by default)
function spawnItem(kind, x, z = rand(0, DEPTH), alt = groundY(z) + 20) {
  // rest: lying on the floor or a platform top, and no longer falling
  const it = { kind, x: clamp(x, 40, worldW - 40), z, alt, va: 0, t: rand(0, 10), rest: alt <= 0 };
  if (props.length) clearOfProps(it);
  items.push(it);
  return it;
}
// Where the next one drops: anywhere but on a ledge that holds one already, or they would pile up there
// all through a round as long as Ladder's (#1064). A lit bomb holds none, as it is gone in a moment. The
// stretches such ledges take, as far as a drift may carry them while it falls, are left out of the width
// the place is drawn from, so it takes one random number however many there are, and with none the same place.
function dropX() {
  const holds = p => items.some(it => !isLit(it) && surfaceUnder(it.x, it.z, groundY(it.z) - it.alt) === p);
  // A ledge's end is still on it, so its stretch goes 1 past that
  const stretch = p => { const [a, b] = span(p), [l, r] = driftReach(p); return [Math.max(40, a + l), Math.min(worldW - 40, b + r + 1)]; };
  const taken = ledges().filter(holds).map(stretch).sort(([a], [b]) => a - b);
  let x = rand(40, worldW - 40 - taken.reduce((sum, [a, b]) => sum + b - a, 0));
  for (const [a, b] of taken) if (x >= a) x += b - a;
  return x;
}
// Clears the field; with drop, fighters let go of what they hold too. Dropping also stops a
// boomerang throw still winding up and bursts any boomerang in flight, so none hits once the
// Items setting is off (issue #349), and turns a staff strike under way into the bare move,
// so it hits from the hand that no longer holds a staff (issue #390)
function clearItems(drop) {
  items.length = 0; itemTimer = null;
  if (!drop) return;
  for (const f of fighters) {
    f.held = null;
    if (f.state === 'attack' && f.move && ITEMS[f.move.type] && !f.md.t0) f.endMove();
    if (f.state === 'attack' && f.move && toolOf(f.move)) f.move = withStaff(f, f.move);
  }
  for (let i = shots.length - 1; i >= 0; i--) if (shots[i].kind === 'boomerang') { burst(shots[i]); shots.splice(i, 1); }
}
// Staff strikes: the punches, reaching farther with the staff tip and hitting harder.
// A kick, knee or elbow queued while holding a staff becomes one of them.
const STAFF_STRIKES = ['jab', 'cross', 'hook', 'uppercut'];
const STAFF_MOVE = {};
// The point k of the way along the staff from the hand (0) to its tip (1)
const staffTip = (J, hit, k = 1) => {
  const H = J[hit], E = J[hit === 'hF' ? 'eF' : 'eB'], d = Math.hypot(H.x - E.x, H.y - E.y) || 1;
  return { x: H.x + (H.x - E.x) / d * STAFF_LEN * k, y: H.y + (H.y - E.y) / d * STAFF_LEN * k };
};
// The points of the staff a staff strike hits with (checkHit), tip first, down to its butt end
// behind the hand, as drawHeld draws it (#582)
const STAFF_HITS = [1, 0.5, 0, -0.35];
for (const id of STAFF_STRIKES) {
  const b = MOVE_BY[id], s = Object.create(b);
  const ra = staffTip(fk(b.A), b.hit).x, rw = staffTip(fk(b.W), b.hit).x, go = b.lunge * 0.7;
  Object.assign(s, { staff: true, dmg: b.dmg * 1.5, push: b.push * 1.4,
    // From the tip's reach, 2 px nearer than a bare strike's 4: the staff sweeps the whole of
    // its length past the target, so it lands from there on, the cross from just under it (#582)
    range: [Math.max(4, Math.min(ra, rw) + go - 2), Math.max(ra, rw) + go + 8] });
  STAFF_MOVE[id] = s;
}
// The staff hook lands with the staff near upright, its tip over the head: a target leaning away
// as it reels from a parry passes under its far reach, about 6 nearer than a standing one. A
// parry's counter keeps this much more clear of the far end (#689)
STAFF_MOVE.hook.lean = 8;
// The hammer (#1014): one slow swing from overhead down in front, which any strike becomes. It always
// knocks its target flying (kd). Swung in the front hand, where it is carried.
const HAMMER_LEN = 25, HAMMER_USES = 2, HAMMER_COL = '#8b93a1';
const HAMMER = { id: 'hammer', hammer: true, style: 'items', hit: 'hF', wind: 0.42, act: 0.14, rec: 0.45, dmg: 18, push: 110, lunge: 14, kd: 1,
  W: P({ t: -0.15, aF: 3.0, eF: 0.5, aB: 2.4, eB: 1.0, lF: 0.45, kF: -0.35, lB: -0.4, kB: -0.3 }),
  A: P({ t: 0.55, aF: 0.95, eF: 0.1, aB: 0.9, eB: 0.8, lF: 0.6, kF: -0.4, lB: -0.6, kB: -0.1 }),
  F: P({ t: 0.7, aF: 0.75, eF: 0.05, aB: 0.6, eB: 0.8, lF: 0.65, kF: -0.5, lB: -0.65, kB: -0.1 }) };
// The point k of the way along the hammer from the hand (0) to its head (1): it is held as the staff is
const hammerTip = (J, hit, k = 1) => staffTip(J, hit, k * HAMMER_LEN / STAFF_LEN);
// As far as its head comes down, and from where it does not pass over one a little lower or deeper
HAMMER.range = [40, hammerTip(fk(HAMMER.A), HAMMER.hit).x + HAMMER.lunge * 0.7 + 8];
// The tools follow the style switches: they are used, and picked up, only while a striking
// style is on, or while every style is off (when fighters use every martial-arts move)
const STRIKING = ['boxing', 'muaythai', 'taekwondo'];
function staffUsable() {
  return STRIKING.some(s => cfg.styles[s]) || !Object.values(cfg.styles).some(Boolean);
}
// Whether a martial-arts move of style s may be picked outside pickMove (a combo's next strike, a
// parry counter, a strike meeting a strike): its style is on, or every style is off, when
// fighters use every martial-arts move as pickMove does (#493)
function martialOn(s) {
  return cfg.styles[s] || !Object.values(cfg.styles).some(Boolean);
}
// The bare strike m as a staff strike: a punch is its own; a kick, knee or elbow becomes a swing of
// its own style, so no turned-off style shows; given the distance to the target, one of the swings
// that reach it from there (#582).
function staffSwing(m, dist) {
  const near = dist === undefined ? [] : STAFF_STRIKES.filter(id => dist >= STAFF_MOVE[id].range[0] && dist <= STAFF_MOVE[id].range[1]);
  return STAFF_MOVE[m.id] || Object.assign(Object.create(STAFF_MOVE[pick(near.length ? near : STAFF_STRIKES)]), { style: m.style, bare: m });
}
// Every staff strike it can become: a punch its own, a kick, knee or elbow each of them
function staffSwings(m) {
  if (STAFF_MOVE[m.id]) return [STAFF_MOVE[m.id]];
  return STAFF_STRIKES.map(id => Object.assign(Object.create(STAFF_MOVE[id]), { style: m.style, bare: m }));
}

// Each kind of item, and all that differs between them. A tool is swung in place of bare strikes and
// a throwable thrown once; the heart is used up as it is touched.
//   half         half the width it is drawn at on the ground
//   usable()     whether anyone can use one now: else none drops, lies in a drop's place or stays in a hand
//   wants(f)     whether f picks one up, or walks to one
//   take(f)      what the pick-up does; glow, the color and number of its sparks
//   draw(x, y)   draws it lying or falling, its middle at x, y
//   hold(J, f)   draws it in the hand of f, whose joints are drawn at J
//   swing(m, dist), swings(m)   a tool's: the strike a bare strike m becomes, and each it can become
//   near         a tool's, if any: a strike at a target nearer than this is a bare one, as the swing passes over it
//   tip(J, hit, k), hits        a tool's: the point k of the way along it from the hand hit, and the
//                               ks of the points it hits with, the tip first
//   thrown, release(f, H)       a throwable's: its move, and the throw itself, from the hand at H
const carried = (kind, n) => ({
  usable: () => true,
  wants: f => !f.held && ITEMS[kind].usable(),
  take: f => { f.held = { kind, n }; },
  glow: ['#ffe28a', 6],
});
const ITEMS = {
  staff: {
    ...carried('staff', STAFF_USES), half: 18, usable: staffUsable,
    swing: staffSwing, swings: staffSwings, tip: staffTip, hits: STAFF_HITS,
    draw(x, y) {
      ctx.strokeStyle = ink(WOOD); ctx.lineWidth = 2.5;
      pathOn(ctx, { x: x - 18, y: y + 3 }, { x: x + 18, y: y - 3 });
    },
    // Along the forearm of the striking (or front) hand
    hold(J, f, g = ctx) {
      const hit = f.move && f.move.staff ? f.move.hit : 'hF', H = J[hit], T = staffTip(J, hit);
      g.strokeStyle = ink(WOOD); g.lineWidth = 2.5;
      pathOn(g, { x: H.x - (T.x - H.x) * 0.35, y: H.y - (T.y - H.y) * 0.35 }, T);
    },
  },
  boomerang: {
    ...carried('boomerang'), half: 9, thrown: BOOMERANG, release: throwBoomerang,
    draw(x, y) {
      ctx.strokeStyle = ink(BOOMERANG_COL); ctx.lineWidth = 3;
      boomerangPath(x, y, -Math.PI / 2, 9);
    },
    hold(J, f, g = ctx) {
      g.strokeStyle = ink(BOOMERANG_COL); g.lineWidth = 2.5;
      boomerangPath(J.hF.x, J.hF.y, -Math.PI / 2, 7, g);
    },
  },
  heart: {
    half: 9, usable: () => true, wants: f => f.hp < f.maxHp, glow: ['#ff6b8a', 10],
    take: f => { f.hp = Math.min(f.maxHp, f.hp + f.maxHp * HEART_HP / 100); },
    draw(x, y) {
      ctx.fillStyle = '#ff6b8a'; ctx.strokeStyle = ink('#ffffff'); ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.bezierCurveTo(x - 9, y - 1, x - 5, y - 8, x, y - 3);
      ctx.bezierCurveTo(x + 5, y - 8, x + 9, y - 1, x, y + 6);
      ctx.fill(); ctx.stroke();
    },
  },
  bomb: {
    ...carried('bomb'), half: 9, thrown: BOMB,
    release: (f, H) => { items.push(lob(f, f.target, H)); },
    draw: (x, y, it) => drawBomb(x, y, it),
    hold: (J, f, g) => drawBomb(J.hF.x, J.hF.y - 4, null, g),
  },
  hammer: {
    ...carried('hammer', HAMMER_USES), half: 17, usable: staffUsable, near: HAMMER.range[0],
    // Too slow to meet a strike, or to land before one staggered by a parry is back on guard: no swings there
    swing: m => Object.assign(Object.create(HAMMER), { style: m.style, bare: m }), swings: () => [],
    tip: hammerTip, hits: [1, 0.5, 0],
    draw: (x, y) => drawHammer({ x: x - 15, y: y + 4 }, { x: x + 10, y: y - 2 }),
    hold(J, f, g) {
      const H = J.hF, T = hammerTip(J, 'hF');
      drawHammer({ x: H.x - (T.x - H.x) * 0.3, y: H.y - (T.y - H.y) * 0.3 }, T, g);
    },
  },
};
const ITEM_KINDS = Object.keys(ITEMS);
const itemHalf = it => ITEMS[it.kind].half;

// The tool strike m is swung with, by its kind, or null for a bare one
const toolOf = m => (m.staff ? 'staff' : m.hammer ? 'hammer' : null);
// The tool f swings, by its kind: one held with strikes left, its styles on; or null
function toolInHand(f) {
  return f.held && f.held.n > 0 && ITEMS[f.held.kind].usable() ? f.held.kind : null;
}
// The points tool strike m hits with, of a body with joints J, tip first; null for a bare strike
function toolPoints(J, m) {
  const tool = ITEMS[toolOf(m)];
  return tool ? tool.hits.map(k => tool.tip(J, m.hit, k)) : null;
}
// The move a fighter makes of a queued one: a strike becomes a tool's strike (withStaff's name is from
// when the staff was the only one) while it holds a tool with strikes left, and a tool's strike queued,
// or chained on in a combo (#462), once that tool is used up becomes the bare move again. So does one at
// a target too near for the tool: with its back to a wall, a hammer's holder picked a strike that reached,
// had it made a swing that did not, and picked again every step without ever striking (#1041).
function withStaff(f, m, dist) {
  const tool = toolInHand(f);
  const tooNear = tool && f.target && Math.abs(f.target.x - f.x) < (ITEMS[tool].near ?? 0);
  if (m && toolOf(m) && (tooNear || toolOf(m) !== tool)) m = m.bare || Object.getPrototypeOf(m);
  return tool && !tooNear && m && !m.type && !m.grab && !toolOf(m) ? ITEMS[tool].swing(m, dist) : m;
}
// Every move m can be thrown as by f, as withStaff turns it: with a tool, each strike of the tool it
// can become; else m as withStaff leaves it. A meet or a parry counter chooses among these by their
// own reach and wind-up, not the bare move's, which a tool's strike does not share (#689)
function staffForms(f, m) {
  const tool = toolInHand(f);
  return !tool || !m || m.type || m.grab || toolOf(m) ? [withStaff(f, m)] : ITEMS[tool].swings(m);
}
// With no enemy close, an idle fighter walks to the nearest item it can use. One whose own bomb is
// still to go off waits for it instead of walking after its target into the blast (a dash, a jump or a
// blow may still take it there)
function seekItem(f, dt) {
  if (!cfg.items || !items.length || f.aloft()) return;
  const own = items.find(it => isLit(it) && it.by === f);
  if (own) {
    const dx = own.x - f.x;
    if (Math.abs(dx) < REACH.bomb.radius + 40 && sgn(f.vx) === sgn(dx)) f.vx = approach(f.vx, 0, 1800 * dt);
    return;
  }
  const mine = ledgeOf(f);
  // A fighter waiting at the side under Ladder rules cannot fight, so it is no near enemy (issue #221)
  for (const e of fighters) if (e.alive && e.state !== 'wait' && isEnemy(f, e) && Math.abs(e.x - f.x) < 130 && Math.abs(e.z - f.z) < 30) return;
  let best = null, bd = 320;
  for (const it of items) {
    if (isLit(it) || !ITEMS[it.kind].wants(f)) continue;
    // One resting on another surface (a platform, or the floor below one) is out of reach
    if (it.rest && ledgeOf(it) !== mine) continue;
    const d = Math.abs(it.x - f.x) + Math.abs(it.z - f.z);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return;
  const dx = best.x - f.x;
  if (Math.abs(dx) > 1) f.facing = sgn(dx);
  f.vx = approach(f.vx, Math.abs(dx) > 4 ? f.facing * 110 : 0, 1200 * dt);
  f.vz = approach(f.vz, clamp((best.z - f.z) * 4, -45, 45), 600 * dt);
}
// The throw of a held item, a special as those in specials.js, whose table names it
function u_throw(f, dt) {
  const md = f.md, t = f.target, ledge = f.standingLedge();
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(ledge, dt);
  const [pose, hand] = REACH[f.move.type].aims[0];
  if (!md.t0) {
    lerpPose(f.pose, pose, Math.min(1, dt * 20), f.pose);
    if (f.st >= 0.16 && f.W) {
      md.t0 = f.st; f.held = null;
      ITEMS[f.move.type].release(f, f.W[hand]);
      sfx('toss', f.x);
    }
  } else {
    lerpPose(f.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
}
function throwBoomerang(f, H) {
  const R = REACH.boomerang, s = f.castShot(H, 'boomerang', BOOMERANG.speed, R.spread);
  // Slowing to a stop at 1 s, the outbound flight rises half its upward speed. On the short
  // world of a large figure size a steep throw at a high target would leave the top of the
  // screen, where a shot bursts, so it is flattened to turn back 10 px below it (issue #348).
  // A throw toward a near side wall is slowed along its line, so it turns back 10 px inside
  // the wall and comes no lower than it would have (#423)
  s.vy = Math.max(s.vy, -2 * Math.max(0, s.y - 10));
  const room = 2 * Math.max(0, s.vx > 0 ? worldW - 10 - s.x : s.x - 10);
  if (Math.abs(s.vx) > room) { const k = room / Math.abs(s.vx); s.vx *= k; s.vy *= k; }
  Object.assign(s, { col: BOOMERANG_COL, life: 2.6, age: 0, v0x: s.vx, v0y: s.vy });
  // Its outbound flight, from the hand to where it turns back (half its starting speed, as
  // it slows to a stop at 1 s), or to where it would burst first: only an enemy along it
  // reacts (#461). The way back retraces it toward the thrower.
  const p = shotPath(s), out = Math.min(R.out(), Math.hypot(s.vx, s.vy) / 2), len = Math.hypot(p.E.x - p.O.x, p.E.y - p.O.y);
  if (len > out) p.E = { x: p.O.x + (p.E.x - p.O.x) * out / len, y: p.O.y + (p.E.y - p.O.y) * out / len };
  f.warn(9999, false, false, [p]);
}
// A boomerang slows, turns at about 1 s and flies back; its thrower catches it. On the way
// back it heads for the thrower's front hand, at the speed it would have retracing its path:
// it leaves from the low throwing pose, and the hand it comes back to is higher (issue #211).
function steerBoomerang(s, dt) {
  s.age += dt;
  const o = s.owner;
  if (s.age > 1 && (!o.alive || !o.W || Math.hypot(o.W.hF.x - s.x, o.W.hF.y - s.y) < 24)) { s.life = 0; return; }
  if (s.age <= 1) { s.vx -= s.v0x * dt; s.vy -= s.v0y * dt; return; }
  const dx = o.W.hF.x - s.x, dy = o.W.hF.y - s.y, d = Math.hypot(dx, dy);
  const v = Math.hypot(s.v0x, s.v0y) * (s.age - 1);
  s.vx = dx / d * v; s.vy = dy / d * v;
}
// The bomb f lobs from its hand at H at t: an arc onto the spot where t stands, or the surface under it,
// clear of a prop there, which would hide it, and never over the top of the screen, however short the
// world of a large figure size. It is lit as it leaves the hand, for as long as it flies and BOMB_FUSE more.
function lob(f, t, H) {
  const spot = { kind: 'bomb', x: t.x, z: t.z, alt: platformAlt(t.x, t.z, groundY(t.z) - t.alt), rest: true };
  if (props.length) clearOfProps(spot);
  // Seen at the target's depth from the start, at the screen height of the hand
  const alt = groundY(spot.z) - H.y, high = Math.max(alt, spot.alt);
  const top = Math.max(high + 1, Math.min(high + 50, groundY(spot.z) - 2 * BOMB_R));
  const va = Math.sqrt(2 * ITEM_G * (top - alt)), T = va / ITEM_G + Math.sqrt(2 * (top - spot.alt) / ITEM_G);
  return { kind: 'bomb', x: H.x, z: spot.z, alt, va, vx: (spot.x - H.x) / T, t: 0, rest: false, fuse: T + BOMB_FUSE, by: f };
}
// One step of an item in the air; true when it comes down, on the floor or a platform top. The reach
// model follows a bomb's flight with it too (bombFits)
function fall(it, dt) {
  if (it.vx) it.x = placeOn(FLOOR, it.x + it.vx * dt);
  const base = platformAlt(it.x, it.z, groundY(it.z) - it.alt);
  it.va -= ITEM_G * dt; it.alt += it.va * dt;
  if (it.alt > base) return false;
  it.alt = base; it.va = 0; it.rest = true;
  if (it.vx) it.vx = 0;
  return true;
}
// Some of those who stand in reach of a bomb as it lands jump back as from any attack, but far enough
// to be out of its reach, unless a wall or the end of their ledge is in the way
function heedBomb(it) {
  for (const f of fighters) {
    if (f.state !== 'idle' || f.evade > 0 || !blastOn(it, f) || rand(0, 1) >= BOMB_HEED) continue;
    const need = REACH.bomb.radius + 10 - Math.abs(f.x - it.x), v = Math.min(HEED_SPEED, Math.sqrt(2 * HEED_SLOW * need));
    f.vx = sgn(f.x - it.x) * v; f.evade = v / HEED_SLOW;
    f.dash = 0; f.trailOn = false;   // As a dodge ends it (warn, #586)
  }
}
function explode(it) {
  const R = REACH.bomb.radius, y = groundY(it.z) - it.alt;
  quake(it.x, y, 90, groundY(it.z));
  addFx({ type: 'ring', x: it.x, y: y - BOMB_R, r0: 8, r1: R, dur: 0.35, w: 5, col: ELEMENT.fire });
  spawnSparks(it.x, y - BOMB_R, ELEMENT.fire, 26, false, 1.8);
  puff(it.x, y - 14, 1.6);
  breakPropsNear(it.x, y, it.z, REACH.bomb);
  // Read from the fighters, not from the setting: in teams Boss plays as Normal, and nobody is a boss (#1034)
  const bossRound = fighters.some(f => f.boss);
  for (const f of fighters) {
    if (f.rag) {
      if (Math.abs(f.z - it.z) <= REACH.bomb.depth && !ledgeBetween({ x: it.x, y }, f.rag.pts.hip)) pushRag(f.rag, it.x, y, R);
      continue;
    }
    const b = f.hittable && f.W && blastOn(it, f);
    if (!b) continue;
    const launch = blastThrow(b.dx, b.dy, b.d, R);
    // In a Boss round health is lost only to the other side (#936): the thrower's own side is thrown unhurt
    if (bossRound && f.boss === it.by.boss) f.blow(launch.vx, launch.va);
    else f.takeHit({ facing: sgn(b.dx), owner: it.by }, BOMB, 'body', f.bodyPoint(), { launch });
  }
}
function updateItems(dt) {
  if (!cfg.items) { if (items.length || itemTimer !== null) clearItems(true); return; }
  for (const f of fighters) {
    if (!f.held) continue;
    // It disappears with a knockout; a tool goes once its last strike ends, or once no striking style is on
    const { usable, thrown } = ITEMS[f.held.kind];
    if (!f.alive || ((f.held.n <= 0 || !usable()) && !(f.move && toolOf(f.move)))) { f.held = null; continue; }
    // A throwable is thrown once at a target in range on the same line
    const t = f.target;
    if (thrown && f.state === 'idle' && !f.aloft() && f.cool <= 0 && t && t.alive && t.hittable &&
        Math.abs(t.z - f.z) < 9 && inReach(f, thrown, t)) {
      f.facing = sgn(t.x - f.x);
      f.startMove(thrown, true);
    }
  }
  if (itemTimer === null) itemTimer = rand(8, 15);
  if (!roundOver && (itemTimer -= dt) <= 0) {
    itemTimer = rand(8, 15);
    // No tool drops while nobody can use one: it would hold an item slot all round (issue #340).
    // One already down holds none then either (#886)
    // One resting on a ledge holds no slot: only fighters on that ledge reach it, so two there
    // could stop every drop for the rest of the round (issue #591); each ledge has a limit of its own (dropX)
    const usable = k => ITEMS[k].usable();
    if (items.filter(it => !isLit(it) && !(it.rest && it.alt > 0) && usable(it.kind)).length < 2) spawnItem(pick(ITEM_KINDS.filter(usable)), dropX());
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    it.t += dt;
    if (!it.rest) {
      // A moving ledge may carry a prop under it as it falls: the prop pushes it along (#792, #805)
      if (props.length && !isLit(it)) moveClear(it);
      if (fall(it, dt)) {
        spawnSparks(it.x, groundY(it.z) - it.alt, 'rgba(200,200,200,0.6)', 4, true);
        if (isLit(it)) heedBomb(it);
      }
    }
    if (isLit(it)) {
      // Its fuse goes out once the round is decided, or it could knock out the winner under its banner
      if (roundOver) puff(it.x, groundY(it.z) - it.alt - BOMB_R, 0.4);
      // One whose ledge went from under it goes off where it lands
      else if ((it.fuse -= dt) > 0 || !it.rest) continue;
      items.splice(i, 1);
      if (!roundOver) explode(it);
      continue;
    }
    // Once the round is decided nobody picks one up: Survival would carry a heart taken during
    // the win banner into the next round, and items vanish with the round (issue #314)
    if (roundOver) continue;
    const y = groundY(it.z) - it.alt - 6, kind = ITEMS[it.kind];
    for (const f of fighters) {
      if (!f.alive || f.invis || !f.W || !ITEM_HOLD.has(f.state) || Math.abs(f.z - it.z) > 16) continue;
      if (Math.abs(f.W.hip.x - it.x) > 16 || y < f.W.head.y - 10 || y > groundY(f.z) - f.alt + 6) continue;
      // One at rest on a platform is reached only from its top or above, never through it from below
      if (it.rest && it.alt > 0 && groundY(f.z) - f.alt > groundY(it.z) - it.alt + 0.5) continue;
      if (!kind.wants(f)) continue;
      kind.take(f);
      spawnSparks(it.x, y, ...kind.glow, true);
      sfx('shield', it.x, 0.4);
      items.splice(i, 1);
      break;
    }
  }
}
// A boomerang shape: two arms meeting at an angle, centred on x, y and turned by a
function boomerangPath(x, y, a, r, g = ctx) {
  const tip = b => ({ x: x + Math.cos(b) * r, y: y + Math.sin(b) * r });
  pathOn(g, tip(a - 1), { x, y }, tip(a + 1));
}
// A round bomb, its middle at x, y; one that is lit (it) has a spark at the end of a fuse that shortens
// as it burns, and glows red for its last third of a second
function drawBomb(x, y, it, g = ctx) {
  const lit = it && isLit(it), left = lit ? clamp(it.fuse / BOMB_FUSE, 0, 1) : 1;
  const tip = { x: x + 3 + 6 * left, y: y - BOMB_R - 6 * left };
  g.strokeStyle = ink(WOOD); g.lineWidth = 1.6;
  pathOn(g, { x: x + 2, y: y - BOMB_R + 1 }, tip);
  g.fillStyle = lit && it.fuse < 0.33 ? '#ff5a3d' : BOMB_COL; g.strokeStyle = ink('#ffffff'); g.lineWidth = 1.2;
  g.beginPath(); g.arc(x, y, BOMB_R, 0, Math.PI * 2); g.fill(); g.stroke();
  if (!lit) return;
  const r = 4 + Math.sin(it.t * 45) * 1.5;   // The spark
  g.strokeStyle = ink(ELEMENT.fire); g.lineWidth = 1.5;
  for (let k = 0; k < 4; k++) {
    const a = it.t * 9 + k * Math.PI / 4, dx = Math.cos(a) * r, dy = Math.sin(a) * r;
    pathOn(g, { x: tip.x - dx, y: tip.y - dy }, { x: tip.x + dx, y: tip.y + dy });
  }
}
// A hammer from the end of its handle at A to the middle of its head at B
function drawHammer(A, B, g = ctx) {
  const d = Math.hypot(B.x - A.x, B.y - A.y) || 1, nx = -(B.y - A.y) / d * 9, ny = (B.x - A.x) / d * 9;
  g.strokeStyle = ink(WOOD); g.lineWidth = 2.5;
  pathOn(g, A, B);
  g.strokeStyle = ink(HAMMER_COL); g.lineWidth = 9; g.lineCap = 'butt';
  pathOn(g, { x: B.x - nx, y: B.y - ny }, { x: B.x + nx, y: B.y + ny });
  g.lineCap = 'round';
}
function drawItems() {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const it of items) {
    const x = it.x, y = groundY(it.z) - it.alt - 6 - (it.rest && !isLit(it) ? Math.abs(Math.sin(it.t * 3)) * 3 : 0);
    ctx.globalAlpha = 0.12; ctx.fillStyle = lineInk(0.12);
    // On the surface under it the whole fall, a platform top or the floor (issue #218)
    const s = it.rest ? it.alt : platformAlt(x, it.z, groundY(it.z) - it.alt);
    ctx.beginPath(); ctx.ellipse(x, groundY(it.z) - s, 8, 1.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ITEMS[it.kind].draw(x, y, it);
  }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
}
// What a fighter holds, at its holder's fade, or as a shadow clone of it holds it: at alpha, on g, which
// is moved and mirrored as the clone is (issue #1037)
function drawHeld(f, alpha = f.shown, g = ctx) {
  const J = f.V || f.W;
  if (!f.held || !J || !f.alive || f.invis) return;
  g.globalAlpha = alpha; g.lineCap = 'round';
  ITEMS[f.held.kind].hold(J, f, g);
  g.globalAlpha = 1; g.lineCap = 'butt';
}

export {
  items, itemHalf, BOOMERANG, HAMMER, lob, fall, spawnItem, clearItems, STAFF_STRIKES, STAFF_MOVE, staffTip, toolOf, toolPoints,
  martialOn, withStaff, staffForms, seekItem, u_throw, steerBoomerang, updateItems, boomerangPath,
  drawItems, drawHeld
};
