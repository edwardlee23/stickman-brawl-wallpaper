// Hit detection, and the reach of each move (#626) that the AI plans with (issue #620)
import { clamp, approach, sgn, mid, easeOut } from './util.js';
import { L, P, clonePose, lerpPose, CHARGE, FIRE, DIVE, FLING, fk } from './skeleton.js';
import { BEAM_FIRE } from './moves.js';
import { worldW, G, groundY, maxAlt, SOLID } from './world.js';
import {
  WALL, FLOOR, isFloor, surfaceOf, surfaceUnder, ledgeOf, topY, span, fits, placeOn, firstHitDown, ledgeBetween, platformAlt
} from './platforms.js';
import { altSeen } from './ai.js';
import { BOOMERANG, lob, fall, toolPoints } from './items.js';
import { wallrunFits, wallrunReady, homeDepth } from './specials.js';
import { reelSlide } from './fx.js';

// ---------- Hit detection ----------
function segDist(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy;
  const t = l ? clamp(((px - a.x) * vx + (py - a.y) * vy) / l, 0, 1) : 0;
  return Math.hypot(px - a.x - vx * t, py - a.y - vy * t);
}
// Where a straight line from O in unit direction d at depth z ends: at the screen edge, the
// floor (ground) or the first platform top it comes down onto (with margin m, see firstHitDown)
function lineEnd(O, d, z, m = 0) {
  let tt = d.x > 0 ? (worldW - O.x) / d.x : -O.x / d.x, ground = false;
  const gy = groundY(z);
  if (d.y > 0.01) { const tg = (gy - O.y) / d.y; if (tg < tt) { tt = tg; ground = true; } }
  if (d.y < -0.01) tt = Math.min(tt, -O.y / d.y);
  let E = { x: O.x + d.x * tt, y: O.y + d.y * tt };
  // A beam or shot coming down stops at the first platform top it meets (issue #217)
  const lh = firstHitDown(O, E, m);
  if (lh) { E = { x: lh.x, y: lh.y }; ground = false; }
  return { E, ground };
}
// The path of shot s, from where it is to where it bursts, as a segment for warn()
function shotPath(s) {
  const v = Math.hypot(s.vx, s.vy) || 1, O = { x: s.x, y: s.y };
  return { O, E: lineEnd(O, { x: s.vx / v, y: s.vy / v }, s.z).E };
}
// The parts of a body a hit lands on: a joint (a circle round it) or a bone between two joints,
// with its radius, in the order hitTest tries them: the head, the body, the legs
const HIT_SHAPES = [['head', 'head', null, L.head + 3], ['body', 'hip', 'sh', 7],
  ['leg', 'hip', 'kF', 5.5], ['leg', 'hip', 'kB', 5.5], ['leg', 'kF', 'fF', 4.5], ['leg', 'kB', 'fB', 4.5]];
const shapeDist = (x, y, J, [, a, b]) => b ? segDist(x, y, J[a], J[b]) : Math.hypot(x - J[a].x, y - J[a].y);
function hitTest(P0, P1, J, pad = 0) {
  const hit = hitOnPath(P0, P1, J, pad);
  return hit && hit.zone;
}
// The same, with u, how far along the way from P0 to P1 (0 to 1) it hits
function hitOnPath(P0, P1, J, pad = 0) {
  for (let i = 0; i <= 4; i++) {
    const u = i / 4, x = P0.x + (P1.x - P0.x) * u, y = P0.y + (P1.y - P0.y) * u;
    for (const s of HIT_SHAPES) if (shapeDist(x, y, J, s) < s[3] + pad) return { zone: s[0], u };
  }
  return null;
}
// Where a strike that drives its target toward dir shows, its point being at H as it hits zone of the body with
// joints J: where it is, or, as it has often gone through the body by the end of that step, on the side of the zone it
// came from, at its own height or the nearest the zone has (#1166). For effects alone
function struckAt(H, J, zone, dir) {
  const shapes = HIT_SHAPES.filter(s => s[0] === zone).map(([, a, b, r]) => [J[a], J[b ?? a], r]);
  const y = clamp(H.y, Math.min(...shapes.map(([a, b, r]) => Math.min(a.y, b.y) - r)), Math.max(...shapes.map(([a, b, r]) => Math.max(a.y, b.y) + r)));
  let x = H.x * dir;
  for (const [a, b, r] of shapes) {
    const u = a.y === b.y ? 0 : clamp((y - a.y) / (b.y - a.y), 0, 1);
    for (const c of [a, b, { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }]) {
      if (Math.abs(y - c.y) <= r) x = Math.min(x, c.x * dir - Math.sqrt(r * r - (y - c.y) ** 2));
    }
  }
  return { x: x * dir, y };
}
// Where a limb drawn through the joints of limb, from where it hangs to its end, goes into the body with joints J (#1182):
// looked for from the end back, a unit at a time, so the part nearest to the end is the one; the end itself where the
// limb meets no part. One that ends in the body is followed no farther back than the head, the thickest part, is
// round: a shin that comes down along another goes in far above the heel. For effects alone
function burstAt(limb, J) {
  const end = limb[limb.length - 1], line = [];
  limb.slice(1).forEach((b, j) => {
    const a = limb[j], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let i = 0; i < n; i++) line.push({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n });
  });
  line.push(end);
  const inside = p => HIT_SHAPES.some(s => shapeDist(p.x, p.y, J, s) < s[3]);
  let i = line.length - 1;
  while (i >= 0 && !inside(line[i])) i--;
  if (i < 0) return end;
  for (let back = i === line.length - 1 ? L.head + 3 : Infinity; i > 0 && back > 0 && inside(line[i]); back--) i--;
  return line[i];
}
// The distance between the segments a-b and c-d: 0 where they cross
function segSegDist(a, b, c, d) {
  const cr = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return 0;
  return Math.min(segDist(a.x, a.y, c, d), segDist(b.x, b.y, c, d), segDist(c.x, c.y, a, b), segDist(d.x, d.y, a, b));
}
// Whether something flying straight from O to E, hitting with pad as hitTest does, passes through
// the body with joints J
function pathHits(O, E, J, pad = 0) {
  return HIT_SHAPES.some(([, a, b, r]) => (b ? segSegDist(O, E, J[a], J[b]) : segDist(J[a].x, J[a].y, O, E)) < r + pad);
}

// ---------- Reach (#626) ----------
// Where each move can hit, in one place next to the hit code, which reads the same numbers from
// here: change one and both change. Not so for the numbers specials.js has as literals of its own, to
// be changed in both places: the wall run's run, climb and leap (u_wallrun), the cast of the
// fireball, ice and shuriken (u_fireball, u_ice, u_shuriken), and the 0.75 s an energy beam charges
// before it fires, which the beam's soonest below counts (u_beam). Two questions are kept apart:
//   reachable(me, m, t): can m hit t once me has walked in to the distance m.range asks for and to
//     t's depth? Everything walking does not change: heights, surfaces, a beam or shot that would
//     come down on a ledge first, a bolt stopped by a ledge over t, a slam that would land on a
//     ledge, a dive with no room to jump. pickMove picks only reachable specials; updIdle waits on
//     a queued move that is not, then picks again (reachT).
//   inReach(me, m, t): does m started now hit t? Reachable, t within m.range, within the move's
//     depth and its height band where it has one.
// Each entry of REACH: depth, how far in depth it hits (a homing move steers its depth, a teleport
// appears at the target's); alt, the band above and below its own height it hits in, for moves
// that hit at their own height; fits(me, t), what else it needs; ready(me, t), what is looked into only
// when it is about to start (inReach alone): a wall run's leap, over a few steps, and a dive's flight from
// the depth it starts at (#1017); parts, the joints warn() measures
// its line or flight against; soonest(me, t, R, m), the soonest a move that takes a while can hit t,
// in seconds, before which t must not have come down lying from a tumble (#668); and the numbers
// of its hit code. tests/reach-grid.test.mjs runs every
// move over a grid of cells and checks that inReach agrees with where it lands.
const SHOT_PARTS = ['head', 'sh', 'hip', 'kF', 'kB', 'fF', 'fB'];
const WARN_PAD = 25;   // How far from a beam's line or a shot's flight a body still reacts to it
// The move each kind of shot is thrown with (castShot); an energy blast's shots have no kind
const SHOT_MOVE = { fire: 'fireball', ice: 'ice', star: 'shuriken', chain: 'chain', boomerang: 'boomerang' };
const REACH = {
  // sweepHit's depth, and the height a strike lands at: a body more than 35 above or below is
  // out of reach of a fist or foot swung at its own height (#536). One band for picking,
  // warning, chaining, a clash and the hit itself (sweepHit), which before #626 alone took any
  // body the fist met: the feet of a fighter jumping over, a few hits in a hundred, which no
  // strike is picked or warned for
  strike: { depth: 16, alt: 35, ready: lungeReady },
  // checkHit's grab: within 14 in depth and 30 in height. A warning of a throw reaches as far
  // (#626), where it took the strikes' 16 and 35 before
  grab: { depth: 14, alt: 30 },
  // A clinch takes only a body it can hold on to where it stands (#1117)
  clinch: { depth: 14, alt: 30, ready: (me, t) => me.mayClasp(t) },
  // The hammer's head and handle hit with pad round their middle line (#1014); as high as a strike,
  // since one more than 40 lower is passed over
  hammer: { depth: 16, alt: 35, pad: 5 },
  // The punches land on the nearest body in front, within reach, then the finisher's (frontEnemy,
  // 45 above or below): picked as far, where the pick took 35 before #626
  barrage: { depth: 16, alt: 45, reach: 48, fin: 56 },
  // It jumps at jump after delay, drifting forward at drift, and lands on the nearest body in
  // front within reach and within band of its height as it rises: from 70 below, as its hit has
  // always landed. The pick kept to 35 below before #626 (#393), short of where it lands
  rising: { depth: 16, band: 70, reach: 46, jump: 720, drift: 150, delay: 0.1, fits: risingFits },
  // The real fighter rushes in to stop short of its target and strikes it only, within reach and
  // 45 above or below, as u_clones has it (#345, #382, #415): picked as far, 35 before #626
  clones: { depth: 16, alt: 45, reach: 60, stop: 26, only: true, fits: clonesFit },
  // Jumps at jump, drifting toward the target at carry of its distance (at most drift), until rising
  // slower than turn or cap above where it started; then dives at speed, aimed aimUp above the
  // target's feet at minA to maxA down, turning at most turnRate toward its body, its foot hitting with pad
  dive: { homing: true, depth: 16, jump: 660, turn: 120, cap: 230, speed: 860, drift: 260, carry: 0.6, aimUp: 30,
    minA: 0.3, maxA: 1.25, turnRate: 2.5, pad: 8, fits: diveFits, ready: diveReady, soonest: diveSoonest },
  // Jumps at jump, carried forward at carry times the distance (at most maxVx), turns down at the
  // top (after at least up seconds, or after airDelay in the air) and comes down at fall, keeping
  // keep of its speed; the shockwave runs radius along the surface it lands on, up to height above it
  slam: { depth: 50, height: 40, radius: 150, jump: 720, carry: 1.1, maxVx: 320, up: 0.25, airDelay: 0.12,
    fall: 1300, keep: 0.2, fits: slamFits },
  // It appears next to the target, at its height and depth, and strikes (TELEPORT_FOLLOW)
  teleport: { homing: true },
  // The leap kicks homing in on the target, from the wall it ran up; with ledges, from a height that they
  // leave it a way from (#951)
  wallrun: { homing: true, depth: 16, run: 450, climb: 0.35, leap: 700, fits: wallrunFits, ready: wallrunReady, soonest: wallrunSoonest },
  // The beam's half width (it flickers by 1.8 either way) and margin, and the shooter's recoil;
  // it fires 0.75 s in, its width growing from nothing, so it reaches a body a step later
  beam: { depth: 22, width: 11, margin: 8, recoil: 25, graze: 0, parts: ['head', 'sh', 'hip'], fits: beamFits, soonest: () => 0.77 },
  // The mark goes down mark seconds into the cast where the target will be lead seconds later
  // (aheadX), at its depth; the bolt falls on it strike seconds in, lead after the mark, so on where
  // a target that does nothing new is by then (#669, #750), and hits within radius and depth of it
  lightning: { homing: true, depth: 20, mark: 0.15, strike: 0.75, lead: 0.6, radius: 24, fits: boltFits, soonest: (me, t, R) => R.strike },
  // Shots: each aim is a throwing pose, the hand it leaves (null for both hands) and a turn off the
  // aim at the target's body; spread, the random turn; pad, hitTest's pad; graze, see shotsFit;
  // cast, the seconds from the move's start to its first shot
  fireball: { depth: 16, graze: 2, pad: 7, spread: 0.05, aims: [[CHARGE, null, 0]], parts: SHOT_PARTS, fits: shotsFit, cast: 0.4, soonest: shotSoonest },
  ice: { depth: 16, graze: 2, pad: 4, spread: 0.04, aims: [[FLING, 'hF', 0]], parts: SHOT_PARTS, fits: shotsFit, cast: 0.2, soonest: shotSoonest },
  shuriken: { depth: 16, graze: 2, pad: 4, spread: 0.02, aims: [[FLING, 'hF', -0.16], [FLING, 'hF', 0], [FLING, 'hF', 0.16]], parts: SHOT_PARTS, fits: shotsFit,
    cast: 0.16, soonest: shotSoonest },
  blast: { depth: 16, graze: 2, volley: true, pad: 4, spread: 0.12, aims: [[P({ aF: 1.6, eF: 0, t: 0.25 }), 'hF', 0], [P({ aB: 1.6, eB: 0, t: 0.3 }), 'hB', 0]],
    parts: SHOT_PARTS, fits: shotsFit, cast: 0, soonest: shotSoonest },
  // Four more (#1131). The whirlwind starts from ahead of its caster and runs far along the surface the caster
  // stands on; it takes up a body within radius of its middle and no higher than height over that surface
  whirlwind: { depth: 16, cast: 0.35, from: 26, far: 420, radius: 13, height: 60, parts: SHOT_PARTS, fits: windFits, soonest: shotSoonest },
  // The caster's fist lands strike seconds in; lead later the first of count spikes comes up where the target will be then, and
  // the others gap seconds after each other, step apart. Each hits who stands on its surface within radius. jumped: an enemy
  // warned of it may jump over it
  spikes: { homing: true, depth: 16, strike: 0.32, lead: 0.3, count: 4, step: 24, gap: 0.05, radius: 14, jumped: true, fits: spikesFit, soonest: (me, t, R) => R.strike + R.lead },
  // The chain is far long, and holds one that stands on the thrower's own surface (hookOn), which it pulls in at pull to stop in
  // front of the thrower, whose kick takes wind; one not there after most seconds is let go
  chain: { depth: 16, graze: 2, pad: 5, spread: 0.02, aims: [[FLING, 'hF', 0]], parts: SHOT_PARTS, cast: 0.2, far: 300, pull: 430, stop: 34, wind: 0.13, most: 1.1,
    out: () => REACH.chain.far, fits: chainFits, soonest: shotSoonest },
  // After crouch seconds it dashes to past beyond its target, through every enemy on the way, and what it passed is hit beat
  // seconds after it has stopped. It leans lean ahead of its feet, so it stops that far from a wall
  flash: { depth: 16, alt: 35, crouch: 0.24, past: 46, lean: 42, beat: 0.15, fits: flashFits },
  // Its outbound flight slows to a stop after half its speed (see steerBoomerang), so it reaches no
  // farther; the way back retraces it
  boomerang: { depth: 16, graze: 2, pad: 4, spread: 0.02, aims: [[FLING, 'hF', 0]], parts: SHOT_PARTS, fits: shotsFit, out: () => BOOMERANG.speed / 2 },
  // The bomb homes in on its target's depth as it is lobbed. Its blast takes in every body whose middle is
  // within radius of it, and which is within depth of it (blastOn, #1014)
  bomb: { homing: true, depth: 40, radius: 110, aims: [[FLING, 'hF', 0]], fits: bombFits },
};
// The turns across a volley's spread its reach model tries, as shares of the spread
const VOLLEY = Array.from({ length: 25 }, (_, i) => i / 12 - 1);
// The joints of a pose that never changes, worked out once
const FK = new Map();
function fkOf(pose) {
  if (!FK.has(pose)) FK.set(pose, fk(pose));
  return FK.get(pose);
}
// Where joint k of pose is (both hands' middle for null) for fighter f where it stands, facing
// dir: the hand a shot leaves, as the reach model takes it. An energy blast fires from here, with
// its pose set to the aim's in the step it fires, so its hand is drawn there too (#626).
function poseJoint(f, pose, k, dir = f.facing) {
  const J = fkOf(pose), h = k ? J[k] : mid(J.hF, J.hB);
  return { x: f.x + dir * h.x, y: groundY(f.z) - f.alt + h.y };
}
// The reach of move m
function reachOf(m) {
  return m.type ? REACH[m.type] || {} : m.holds && m.grab ? REACH.clinch : m.grab ? REACH.grab : m.hammer ? REACH.hammer : REACH.strike;
}
// Whether a height difference d is inside reach R's band, when it has one
const inBand = (R, d) => R.alt === undefined || Math.abs(d) < R.alt;
function reachable(me, m, t) {
  const R = reachOf(m);
  return inBand(R, altSeen(me, t) - me.alt) && (!R.fits || R.fits(me, t, R)) &&
    !(R.soonest && liesBy(t, R.soonest(me, t, R, m)));
}
// Whether t, tumbling through the air (launched), will have come down lying within T seconds, as
// updLaunched has it fall: it lands lying on the first surface it comes down onto slower than a
// bounce, and lying it cannot be hit until it is up again (#668). A body that is not tumbling, or that
// splats against a side wall (which can be hit), does not. Counted in steps: a body that lands in
// the step the move hits in lies already, as one in a special looks for whom it hits after the others have
// taken the step (update(), main.js, #993).
function liesBy(t, T) {
  if (t.state !== 'launched') return false;
  const dt = 1 / 60, top = maxAlt(t.z), n = Math.round(T / dt);
  let { x, alt, va, vx } = t;
  for (let k = 1; k <= n; k++) {
    const feet = groundY(t.z) - alt;
    va -= G * dt; x += vx * dt; alt += va * dt;
    if (!fits(FLOOR, x)) { if (Math.abs(vx) > 380) return false; x = placeOn(FLOOR, x); vx = -vx * 0.5; }
    if (alt > top) { alt = top; if (va > 0) va = -va * 0.4; }
    const base = platformAlt(x, t.z, feet);
    if (alt <= base && va < 0) {
      if (va >= -450) return true;
      alt = base; va = -va * 0.42; vx *= 0.6;
    }
  }
  return false;
}
// The soonest a shot hits: its cast, then its flight at the move's speed to t's body (#668)
function shotSoonest(me, t, R, m) {
  return R.cast + Math.max(0, Math.abs(t.x - me.x) - 40) / m.speed;
}
// The soonest a dive hits: its jump up to where it turns down, then its dive at speed the rest of
// the way, less the jump's drift (#668)
function diveSoonest(me, t, R) {
  const air = me.aloft(), rise = ((air ? Math.max(me.va, R.turn) : R.jump) - R.turn) / G;
  const dx = Math.abs(t.x - me.x), drift = air ? 0 : Math.min(R.drift, dx * R.carry) * rise;
  return rise + Math.max(0, dx - drift - 40) / R.speed;
}
// The soonest a wall run hits: its run to the nearer wall, its shortest climb, then its leap at
// speed back to t (#668)
function wallrunSoonest(me, t, R) {
  const wall = me.x < worldW / 2 ? 16 : worldW - 16;
  return Math.abs(me.x - wall) / R.run + R.climb + Math.max(0, Math.abs(t.x - wall) - 40) / R.leap;
}
function inReach(me, m, t) {
  const R = reachOf(m), dist = Math.abs(t.x - me.x);
  return dist >= m.range[0] && dist <= m.range[1] && (R.homing || Math.abs(t.z - me.z) <= R.depth) &&
    inBand(R, t.alt - me.alt) && reachable(me, m, t) && (!R.ready || R.ready(me, t, R, m));
}
// A strike's range counts on its lunge, which stops at the end of the ledge it stands on: a flying side
// kick begun near one falls that much short (#1102)
function lungeReady(me, t, R, m) {
  const ledge = ledgeOf(me);
  if (!ledge) return true;
  const [x0, x1] = span(ledge), dir = sgn(t.x - me.x), room = dir > 0 ? x1 - me.x : me.x - x0;
  // As far as it goes by the middle of its active time, at the speed updAttack() gives it
  return Math.abs(t.x - me.x) <= m.range[1] - Math.max(0, runIn(m, m.wind + m.act / 2) - room);
}
// How far strike m's lunge carries it in T seconds, as updAttack() has it go until it is through
const runIn = (m, T) => m.lunge * 1.4 * T / (m.wind + m.act);
// Whether strikes m and n, begun together d apart at each other, would carry the two past each other before both
// are out (#1109), n answering m. Only where m leaves the floor (hop): two on their feet cannot pass, they push
// each other apart, and what may answer a strike from the floor runs too short a way to pass it. Two that would
// end their wind-ups closer than PASS_PAD are past each other before a leg is straight
const PASS_PAD = 4;
function passBy(d, m, n) {
  return !!m.hop && d < runIn(m, m.wind) + runIn(n, n.wind) + PASS_PAD;
}
const GRAZE = 2;   // A strike must go this much deeper into a falling body than a hit asks, as its limbs move while it falls
// Whether strike m, begun now, lands on t, which falls tipped over (stagger()) and cannot be hit once it lies
// (#1110). Flown step by step, as updAttack() swings it and updLaunched() has t fall: a body on its way
// down is at the height of each strike for a few steps only
function meetsFall(me, m, t) {
  const dir = sgn(t.x - me.x), side = m.spin ? -dir : dir;   // A spinning kick strikes with its back turned
  const dt = 1 / 60, J = t.joints(), pose = clonePose(m.W);
  let from = null;
  for (let T = Math.ceil(m.wind / dt) * dt; T <= m.wind + m.act * 0.5; T += dt) {
    if (liesBy(t, T)) return false;
    lerpPose(m.W, m.A, easeOut((T - m.wind) / (m.act * 0.5)), pose);
    const up = T - m.wind * 0.6, S = fk(pose);   // Since its jump, when it has one
    const x = placeOn(surfaceOf(me), me.x + dir * runIn(m, T)), y = groundY(me.z) - me.alt - (m.hop ? m.hop * up - G * up * up / 2 : 0);
    const to = (toolPoints(S, m) ?? [S[m.hit]]).map(p => ({ x: x + side * p.x, y: y + p.y }));
    const body = {}, down = G * T * T / 2 - t.va * T;
    for (const k in J) body[k] = { x: J[k].x + t.vx * T, y: J[k].y + down };
    if (to.some((p, i) => pathHits((from ?? to)[i], p, body, -GRAZE))) return true;
    from = to;
  }
  return false;
}
// The rising uppercut: from band below it up to its rise plus band above, not so high that its drift
// carries it past the target before it rises there. Its rise stops at the jump ceiling.
function risingFits(me, t, R) {
  const d = t.alt - me.alt, rise = Math.min(R.jump * R.jump / (2 * G), maxAlt(me.z) - me.alt);
  if (d < -R.band || d > rise + R.band) return false;
  const h = d - R.band, tau = h > 0 ? (R.jump - Math.sqrt(Math.max(0, R.jump * R.jump - 2 * G * h))) / G : 0;
  return Math.abs(t.x - me.x) - R.drift * tau >= -6;
}
// The dive: from a ledge at the jump ceiling (large figure sizes) there is no room to jump, and it
// lands at once (#498). It dives down at the target and stops when it would steer upward (#215),
// so the target's body must be below where the jump tops out (#339). Asked twice: fits, for reachable, as
// if me had walked to t's depth, and ready, for inReach, from the depth me is at now, gliding on in depth
// through the jump at the speed it has. Flown from t's depth alone, a dive at a target 60 deeper counted as
// a hit, and at large figure sizes one at a target a step nearer the viewer started below the ledge that
// caught the real one (#1017).
function diveFits(me, t, R) { return diveHits(me, t, R, t.z, 0); }
function diveReady(me, t, R) { return diveHits(me, t, R, me.z, me.vz); }
// Whether a dive that starts at depth z, gliding at vz, hits t
function diveHits(me, t, R, z, vz) {
  // A ledge's top is at one screen height at every depth, so its altitude is the one at z
  const air = me.aloft(), base = air ? me.alt : groundY(z) - topY(surfaceOf(me), z);
  if (!air && base >= maxAlt(z) - 1) return false;
  if (!t.W) return true;
  const va = air ? Math.max(me.va, R.turn) : R.jump;
  const top = Math.min(base + (va * va - R.turn * R.turn) / (2 * G), base + R.cap, maxAlt(z));
  // Where the dive starts: the jump drifts toward t
  const f = sgn(t.x - me.x), rise = (va - R.turn) / G;
  const drift = air ? 0 : Math.min(R.drift, Math.abs(t.x - me.x) * R.carry) * rise;
  z += vz * rise;
  let P = { x: me.x + f * drift, y: groundY(z) - top };
  // Its flight, as u_dive steers it: aimed at a point above t's feet, then turning at most turnRate
  // toward t's body, and toward t's depth as homeTo does, which moves it on the screen too. It misses once
  // it would steer upward (#215), and lands on the first surface it comes down onto. Its foot, held out
  // ahead, sweeps through t with pad, once within R.depth of it, as sweepHit does.
  const c = mid(t.W.sh, t.W.hip), dt = 1 / 60;
  let a = clamp(Math.atan2(groundY(t.z) - t.alt - R.aimUp - P.y, Math.abs(t.x - P.x)), R.minA, R.maxA);
  const pose = clonePose(DIVE);
  pose.lF = Math.PI / 2 - a + 0.15;
  const J = fk(pose), from = mid(J.hip, J.fF), foot = { x: J.fF.x - from.x, y: J.fF.y - from.y };
  P = { x: P.x + f * from.x, y: P.y + from.y };
  let F0 = null;
  for (let k = 0; k < 2.5 / dt; k++) {
    const want = Math.atan2(c.y - P.y, Math.abs(c.x - P.x));
    a += clamp(want - a, -R.turnRate * dt, R.turnRate * dt);
    if (a < 0) return false;
    z += vz * dt;
    const Q = { x: P.x + f * Math.cos(a) * R.speed * dt, y: P.y + (Math.sin(a) * R.speed + vz) * dt };
    // Its feet come down on a ledge top, or on the floor, in a step in which it still hits: one that turns
    // down level with a ledge stands on it before its kick is out
    const feet = p => ({ x: p.x - f * from.x, y: p.y - from.y });
    if (firstHitDown(feet(P), feet(Q))) return false;
    const F = { x: Q.x + f * foot.x, y: Q.y + foot.y };
    if (Math.abs(t.z - z) <= R.depth && pathHits(F0 || F, F, t.W, R.pad)) return true;
    if (feet(Q).y >= groundY(z)) return false;
    P = Q; F0 = F;
    vz = homeDepth(t.z - z);   // From its second step on: the first still glides as the jump did
  }
  return false;
}
// The slam: where it comes down, and whether the shockwave there reaches t (see u_slam). From the
// floor or a ledge it jumps toward t and comes down from the top of the jump, onto the first
// surface under it, a ledge over where it started included; in the air it comes down where it is.
// The shockwave skips anyone more than height above that surface, now or when it lands (#539).
function slamFits(me, t, R) {
  const f = sgn(t.x - me.x) || me.facing, air = me.aloft();
  let x = me.x, top = me.alt, T;
  if (air) T = R.airDelay + (me.alt - me.surfaceAlt()) / R.fall;
  else {
    const vx = Math.min(Math.abs(t.x - me.x) * R.carry, R.maxVx);
    // The top of the jump, or the jump ceiling it stops at, and when it gets there
    top = Math.min(me.alt + R.jump * R.jump / (2 * G), maxAlt(me.z));
    const up = Math.max(R.up, (R.jump - Math.sqrt(Math.max(0, R.jump * R.jump - 2 * G * (top - me.alt)))) / G);
    const down = (top - me.surfaceAlt()) / R.fall;
    x = me.x + f * vx * (up + R.keep * down); T = up + down;
  }
  x = placeOn(FLOOR, x);
  const s = surfaceUnder(x, me.z, groundY(me.z) - top);
  // Height above the slammed surface, as u_slam measures it
  const h0 = isFloor(s) ? t.alt : topY(s, t.z) - (groundY(t.z) - t.alt);
  // A target in the air falls meanwhile; one held up does not
  const hT = t.hover || h0 <= 0.5 ? h0 : h0 + t.va * T - G * T * T / 2;
  if (h0 > R.height || hT > R.height || h0 < -1) return false;
  // A tumbling target that comes down lying before the slam lands is not hit (#668)
  if (liesBy(t, T)) return false;
  if (isFloor(s) ? t.surfaceAlt() > 0 : !fits(s, t.x)) return false;
  return Math.abs(t.x - x) <= R.radius;
}
// The shadow clones: the rush stops short of t, or at the end of the caster's ledge (#345), and
// strikes only from within reach
function clonesFit(me, t, R) {
  const f = sgn(t.x - me.x) || me.facing;
  return Math.abs(t.x - placeOn(surfaceOf(me), t.x - f * R.stop)) < R.reach;
}
// Specials that carry their fighter along at a speed of their own instead of slowing it
const CARRIED = new Set(['barrage', 'rising', 'dive', 'slam', 'teleport', 'wallrun', 'clones', 'smoke']);
// The speed a dash at speed vx leaves its fighter: at most its walking speed, or it would slide on
// past the target (#1065), and none after a rush, which ends where it was aimed (#494)
const afterDash = (vx, rushing) => rushing ? 0 : clamp(vx, -110, 110);
// The depth speed a strike begun in a rush keeps, from vz with its target dz off in depth: at most the one
// that updAttack's slowing (300 a second) brings to a stop there. The whole of it slid on past the target
// (#1089), and none would leave the gap the rush was closing (#494)
const rushDepth = (vz, dz) => sgn(dz) * Math.min(Math.abs(vz), Math.sqrt(2 * 300 * Math.abs(dz)));
// The x t will be at T seconds from now if it does nothing new (#750): a dash or a dodge runs for
// what is left of it, then t slows to its walking speed, or stops, as after a dodge or a rush; a
// leap slows to the speed it drifts at in the air until it lands; a strike lunges on until it is
// out, then slows; a cast, a flinch, a block or ice slows to a stop. The rates are those of updIdle,
// updAir, updAttack and update(). A tumbling body, or one a special carries along, goes on at its
// speed. Its own target, standing in its way, slows it as the two push each other apart (#832).
// It stops at the side walls, and a move or a dodge at the ends of its ledge too.
function aheadX(t, T) {
  const m = t.state === 'attack' ? t.move : null;
  if (t.state === 'launched' || (m && CARRIED.has(m.type))) return placeOn(FLOOR, t.x + t.vx * T);
  if (!m && t.state !== 'idle' && t.state !== 'air') return placeOn(FLOOR, t.x + reelSlide(t.vx, T));
  const dt = 1 / 60, n = Math.round(T / dt), out = m && !m.type ? m.wind + m.act : 0;
  const on = m || t.evade > 0 ? surfaceOf(t) : FLOOR;
  const o = t.target, meets = o && SOLID.has(o.state) && Math.abs(o.alt - t.alt) <= 20 && Math.abs(o.z - t.z) <= 10;
  let tx = o ? o.x : 0;
  let { x, alt, va, vx, dash, evade } = t, air = t.state === 'air', dodged = false;
  for (let k = 1; k <= n; k++) {
    if (dash > 0 && dash <= dt) vx = afterDash(vx, t.rushing);
    if (m) {
      if (m.type) vx = approach(vx, 0, 700 * dt);
      else vx = t.st + k * dt < out ? t.facing * m.lunge * 1.4 / out : approach(vx, 0, 500 * dt);
    } else if (air) {
      if (evade > 0) evade -= dt;   // Runs on through a leap (#786)
      if (dash > 0) dash -= dt;
      else vx = approach(vx, t.facing * 90, 200 * dt);
      const feet = groundY(t.z) - alt;
      va -= G * dt; alt = Math.min(alt + va * dt, maxAlt(t.z));
      if (va <= 0 && alt <= platformAlt(x, t.z, feet)) air = false;
    } else {
      if (evade > 0) { evade -= dt; vx = approach(vx, 0, 500 * dt); dodged = true; }
      if (dash > 0) dash -= dt;
      if (evade <= 0 && dash <= 0) vx = approach(vx, dodged ? 0 : clamp(vx, -110, 110), 600 * dt);
    }
    x = placeOn(on, x + vx * dt);
    // It cannot run through its own target: the two push each other apart (keepApart in main.js, #832)
    const near = 16 - Math.abs(x - tx);
    if (meets && !air && near > 0) { const s = x < tx ? -1 : 1; x = placeOn(on, x + s * near / 2); tx -= s * near / 2; }
  }
  return x;
}
// The bolt falls strike seconds from now where t will be by then (aheadX, #669, #750). It stops at
// the highest surface over that point, so it does not reach t under a ledge (#174, #421). A wall
// runner leaps off its wall before the bolt falls, at a moment not known yet, so none is cast at it (#853).
function boltFits(me, t, R) {
  if (t.state === 'attack' && t.move && t.move.type === 'wallrun') return false;
  return groundY(t.z) - t.alt <= topY(surfaceUnder(aheadX(t, R.strike), t.z, -Infinity), t.z) + 0.5;
}
// How high the feet of e are over the top of surface s, which is what they are over; Infinity over another
function heightOver(s, e) {
  const feet = groundY(e.z) - e.alt;
  return surfaceUnder(e.x, e.z, feet) === s ? topY(s, e.z) - feet : Infinity;
}
// The whirlwind runs along the caster's surface to its end, and takes t up from there or from a low jump over it
function windFits(me, t, R) {
  return heightOver(surfaceOf(me), t) <= R.height;
}
// The spikes come up through the caster's surface, under one that stands on it by then: an enemy in the air is over them
function spikesFit(me, t, R) {
  const s = surfaceOf(me);
  return !t.aloft() && surfaceOf(t) === s && fits(s, aheadX(t, R.strike + R.lead));
}
// The chain pulls along a surface, so t is over the thrower's own
function chainFits(me, t, R) {
  return heightOver(surfaceOf(me), t) < Infinity && shotsFit(me, t, R);
}
// The dash needs room to stop beyond t, on the dasher's own surface
function flashFits(me, t, R) {
  const s = surfaceOf(me), x = t.x + sgn(t.x - me.x) * R.past;
  return heightOver(s, t) < Infinity && fits(s, x) && fits(FLOOR, x, R.lean - WALL);
}
// The beam: its line, aimed from the hands at t's body as the charge ends, passes within its half
// width and margin of t's head, shoulders or hips: as it starts, from the hands still in the charge
// pose while the beam is a quarter of its width; once the arms point along the aim, after its first
// 0.1 s of recoil; or at the end of the recoil, which pushes the shooter back along its surface. It
// ends at the first ledge top it comes down onto (#217), the shooter's own included (#387); one
// that comes down within graze of a ledge's end stops there too, as good as grazing its corner.
function beamFits(me, t, R) {
  if (!me.W || !t.W) return true;
  const f = sgn(t.x - me.x) || me.facing, feet = groundY(me.z) - me.alt, s = surfaceOf(me);
  const hands = (J, x) => ({ x: x + f * (J.hF.x + J.hB.x) / 2, y: feet + (J.hF.y + J.hB.y) / 2 });
  const charge = fkOf(CHARGE), aim = me.beamAim(t, hands(charge, me.x)), fire = clonePose(FIRE), d = { x: f * Math.cos(aim), y: Math.sin(aim) };
  fire.aF = 1.57 - aim; fire.aB = 1.52 - aim;
  const J = fk(fire);
  const lines = [[charge, me.x, R.width / 4], [J, placeOn(s, me.x - f * R.recoil * 0.1), R.width], [J, placeOn(s, me.x - f * R.recoil * BEAM_FIRE), R.width]];
  return lines.some(([P, x, w]) => {
    const O = hands(P, x), E = lineEnd(O, d, me.z, R.graze).E;
    return R.parts.some(k => segDist(t.W[k].x, t.W[k].y, O, E) < w + R.margin);
  });
}
// Shots: some shot, from its throwing hand along its aim at t's body (castShot), flies through
// t's body before it bursts on the floor, a ledge top (#217, #420) or the screen's edge, or before
// it turns back. One that comes down within graze of a ledge's end may pass it. A volley of many
// shots, each turned at random by up to spread either way, is taken across its spread.
function shotsFit(me, t, R) {
  if (!t.W) return true;
  const f = sgn(t.x - me.x) || me.facing, c = mid(t.W.sh, t.W.hip);
  return R.aims.some(([pose, hand, off]) => (R.volley ? VOLLEY : [0]).some(k => {
    const O = poseJoint(me, pose, hand, f);
    const a = clamp(Math.atan2(c.y - O.y, Math.abs(c.x - O.x) + 1) + off + k * R.spread, -1, 1.1);
    let E = lineEnd(O, { x: f * Math.cos(a), y: Math.sin(a) }, me.z, -R.graze).E;
    const len = Math.hypot(E.x - O.x, E.y - O.y), out = R.out ? R.out() : Infinity;
    if (len > out) E = { x: O.x + (E.x - O.x) * out / len, y: O.y + (E.y - O.y) * out / len };
    return pathHits(O, E, t.W, R.pad);
  }));
}
// Where the middle of t's body is from a bomb at it (x, z, alt), as { dx, dy, d }, or null when its blast
// does not reach there, or a ledge between the two stops it, as one stops lightning and a slam (#1042).
// Heights are seen from the bomb's depth (altSeen), as everywhere else (#350)
function blastOn(it, t) {
  const { depth, radius } = REACH.bomb, c = t.bodyPoint();
  const dx = c.x - it.x, dy = c.y - (groundY(t.z) - t.alt) - (altSeen(it, t) - it.alt), d = Math.hypot(dx, dy);
  const feet = b => ({ x: b.x, y: groundY(b.z) - b.alt });
  return Math.abs(t.z - it.z) <= depth && d < radius && !ledgeBetween(feet(it), feet(t)) ? { dx, dy, d } : null;
}
// The bomb: its flight, followed as updateItems() has it fly, ends in reach of t and on the surface t is on
// or over, not on a ledge on the way there (#1042), and t, if it is tumbling, will not lie there by the time
// the bomb goes off (#668)
function bombFits(me, t, R) {
  if (!t.W) return true;
  const [pose, hand] = R.aims[0], it = lob(me, t, poseJoint(me, pose, hand, sgn(t.x - me.x) || me.facing));
  if (liesBy(t, it.fuse)) return false;
  for (let s = it.fuse; s > 0 && !it.rest; s -= 1 / 60) fall(it, 1 / 60);
  return surfaceOf(it) === surfaceUnder(t.x, t.z, groundY(t.z) - t.alt) && !!blastOn(it, t);
}

export {
  segDist, lineEnd, shotPath, hitTest, hitOnPath, struckAt, burstAt, WARN_PAD, SHOT_MOVE, REACH, fkOf, poseJoint, reachOf, inBand,
  reachable, inReach, afterDash, rushDepth, aheadX, heightOver, blastOn, passBy, meetsFall
};
