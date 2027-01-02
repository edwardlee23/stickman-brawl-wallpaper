// The hits and holds of a fighter (issue #1084): what its strike or throw meets, how a hit lands, and
// what it does to the one it lands on: clashes, parries, combos, throws and loss of health.
//
// A class Fighter extends, as DrawnBody is (motion.js), and not functions that take the fighter, as the
// specials are (specials.js): the methods call the fighter's own by name (launch, setState, startMove),
// and shots, items, specials and the pointer call these on a fighter. A class has one parent, so
// this one extends the walls' (walls.js), of which it uses nothing itself
import { clamp, ease, sgn, wrap, rand, pick } from './util.js';
import { clonePose, lerpPose, armTo, turnedPose, FLINCH, DOUBLED, DRAGGED, DOWN, fk } from './skeleton.js';
import { MOVES, MOVE_BY } from './moves.js';
import {
  worldW, groundY, LANDED, SUB_STATES, isEnemy, fighters, shake, setShake, KO_STOP, hitStop, stats
} from './world.js';
import { isFloor, surfaceOf, surfaceUnder, topY, span, fits, placeOn, ceilingOver, inLedge } from './platforms.js';
import {
  spawnSparks, shatterIce, addFx, impact, clash, CLASH_DIST, PARRY_CHANCE, PARRY_STAGGER, RING_VA,
  BELT_THROW, reelSlide, dust
} from './fx.js';
import { sfx } from './sound.js';
import { segDist, hitOnPath, struckAt, burstAt, REACH, reachOf, inBand, meetsFall } from './reach.js';
import { JOLT_MOST, joltOf, stoppedAt } from './contact.js';
import { favored } from './ai.js';
import { roundOver, setRoundTime } from './rounds.js';
import { toolPoints, martialOn, withStaff, staffForms } from './items.js';
import { colorOf } from './render.js';
import { turnOver } from './ease.js';
import { WalledBody } from './walls.js';

// Combos: a strike that lands and leaves its target reeling may run straight on into the next
// strike of a chain, cancelling the rest of its recovery. Each strike lists what it can lead on
// to; the uppercut, overhand, spinning elbow, flying knee, back kick, axe kick, tornado kick and flying side
// kick end a chain, as they launch or knock down.
const COMBO_NEXT = {
  jab: ['jab', 'cross', 'hook', 'bodyhook', 'lowkick'],
  cross: ['hook', 'bodyhook', 'overhand', 'uppercut', 'lowkick', 'roundhouse'],
  hook: ['uppercut', 'cross', 'bodyhook', 'elbow', 'roundhouse'],
  bodyhook: ['hook', 'uppercut'],   // At the head it has brought down (#1117)
  elbow: ['knee', 'spinelbow', 'uppercut', 'hook'],
  knee: ['elbow', 'clinch', 'uppercut'],
  lowkick: ['roundhouse', 'cross', 'sidekick'],
  teep: ['roundhouse', 'sidekick', 'backkick'],
  roundhouse: ['backkick', 'axekick', 'cross'],
  sidekick: ['narae', 'dolgae', 'backkick', 'axekick'],
  narae: ['sidekick', 'dolgae', 'backkick', 'axekick'],   // The double kick runs on once it has landed (#1102)
  tsuppari: ['harite', 'tsuppari', 'oshidashi'],
  harite: ['tsuppari', 'oshidashi'],
  tachiai: ['tsuppari', 'harite', 'oshidashi'],
  cabecada: ['rasteira', 'armada'],
  armada: ['meialua', 'rasteira', 'aubatido'],
  deashibarai: ['osotogari', 'haraigoshi', 'seoinage'],   // A strike that sets up a throw (#1092)
};
// The throws that send a body along an arc (throwAlong), by the kind of hold (#1092):
//   way    which way it goes: 1 out in front of the thrower, -1 back over it
//   far    how far from the thrower its hip lands
//   rise   the most its arc rises over the straight way there
//   secs   how long it flies
//   turn   the turn it lands with: over forward, onto its back; or on its back all the way
//   slam   driven straight down, its head away from the thrower instead of its feet
const OVER = 1.5 * Math.PI;
const THROWS = {
  over: { way: -1, far: 68, rise: 150, secs: 0.75, turn: OVER },
  wheel: { way: 1, far: 50, rise: 34, secs: 0.5, turn: OVER },
  sacrifice: { way: -1, far: 150, rise: 90, secs: 0.8, turn: OVER },
  slam: { way: 1, far: 50, rise: 0, secs: 0.2, turn: -Math.PI / 2, slam: true },
};
const LIFT_UP = 0.45;       // The share of a lift's wind-up in which the body goes up; the rest it is held there
const LIFT_REACH = 0.12;    // Seconds a lift's hands take to the body and, once it lies, back: put on it at once, they jumped an arm's length (#1101)
const LIFT_HALF = 52;       // Half as long as a body held up level: it is kept this far from the walls
const FLINCH_HELD = 0.3;    // The share of a flinch in which its pose is held; the rest it straightens up
const CLASP_GAP = 42;       // How far apart two stand in a clinch, the one bent toward the other (#1117)
const CLASP_LOST = 60;      // Farther apart than this, a push or a resize has torn them out of it
const CLASP_SPEED = 180;    // The most either is moved at to get there
const CLASP_SECS = 0.35;    // The flinch of one just taken hold of: the held share of it lasts until it is let go
const COMBO_MAX = 4;        // Strikes at most in one combo
const COMBO_CHANCE = 0.7;   // Chance that a strike which lands leads on to the next
const STANDING = new Set(['idle', 'attack', 'block', 'hit']);   // The states a clinch takes hold of a body in
const ASTRIDE = 8;          // One less than this behind counts as in front: it all but stands in the one that takes or strikes it
const BUMP = 16;   // How near two who leap at each other come before they clash: as near as two on their feet stand
// The joint each one a strike hits with hangs from
const HANGS_FROM = { head: 'sh', hF: 'eF', hB: 'eB', eF: 'sh', eB: 'sh', fF: 'kF', fB: 'kB', kF: 'hip', kB: 'hip' };
// The share of plain hits a boss takes on its feet without a flinch (issue #936)
const BOSS_POISE = 0.8;

class HittingBody extends WalledBody {
  // Of the enemies within R's depth and height band, the one touched first by the points sweeping
  // from those in from to those in to, the nearer along x when two are touched at once: the first in
  // the list took the hit before, through a nearer body (#966). As [enemy, zone, the point that hit it].
  // A strike hits only those in front, unless its body turns round: a kick with the rear leg starts at the foot behind
  // the kicker, where it hit another than the one it is aimed at and drove it through the kicker (#1121)
  sweepHit(from, to, pad = 0, R = REACH.strike) {
    let best = null, first = Infinity, near = Infinity;
    const m = this.move, ahead = m && !m.type && !m.spin && !m.whirl;
    // A strike with a jump in it (hop) reaches from the height it jumped off, as inReach() reads it (#1092)
    const base = this.md?.hopAlt ?? this.alt;
    for (const e of fighters) {
      if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > R.depth || !inBand(R, e.alt - base) || !e.W || (ahead && !this.faces(e))) continue;
      const d = Math.abs(e.x - this.x);
      to.forEach((P, i) => {
        const h = hitOnPath(from[i], P, e.W, pad);
        if (h && (h.u < first || (h.u === first && d < near))) { best = [e, h.zone, P]; first = h.u; near = d; }
      });
    }
    return best;
  }

  // Whether e is in front of this fighter
  faces(e) { return (e.x - this.x) * this.facing > -ASTRIDE; }
  // The side of this fighter e is on, the way its strike drives e: one that turns round may hit behind it, and drove
  // that one through the striker (#1129)
  sideOf(e) { return this.faces(e) ? this.facing : -this.facing; }

  // The special under way hits e at H, from the side dir faces: kept for landHit(), which lands it once
  // every fighter has taken the step. Landed at once, of two who hit each other in one step the first
  // in the list cut the other's special short, and won up to 56% of the rounds (#993)
  strike(e, zone, H, o, dir = this.facing) {
    this.struck.push({ m: this.move, e, zone, H, o, dir, order: this.hitOrder(e) });
  }
  // When among the hits of a step one on e lands: before the others where a substitution waits for it
  hitOrder(e) { return e.subFrom === this ? 1 : 2; }

  // What this fighter's strike or throw meets in this step, or null, for landHit(): its move m, the
  // enemy e, and when among what the others meet it lands (order). Looked up for every fighter before any of
  // them lands, so neither of two who strike each other in one step is first (#982)
  checkHit() {
    if (this.state !== 'attack' || this.hitDone || this.move.type) return null;
    const m = this.move, T1 = m.wind;
    if (this.st > T1 + m.act * 0.85 || (m.grab && this.st < T1)) { this.prevHP = null; return null; }
    // In the wind-up the strike's point is only followed, so its first sweep starts where the
    // wind-up left it: from where its first step carried it, a body close in was passed unhit (#626)
    if (this.st < T1) {
      this.prevHP = this.W ? this.hitPoints(m).map(p => ({ x: p.x, y: p.y })) : null;
      const e = this.bumps();
      return e ? { m, e, H: this.prevHP[0], E: e.hitPoints(e.move)[0], order: 0 } : null;
    }
    if (m.grab) {
      if (this.st < T1 + m.act * 0.35) return null;
      let best = null, bd = Infinity;
      for (const e of fighters) {
        if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > REACH.grab.depth || !inBand(REACH.grab, e.alt - this.alt)) continue;
        if (m.holds && !this.mayClasp(e)) continue;
        const d = Math.abs(e.x - this.x);
        if (d < m.reach && this.faces(e) && d < bd) { bd = d; best = e; }
      }
      return best && { m, e: best, order: 3 };
    }
    const pts = this.hitPoints(m);
    const prev = this.prevHP || pts, H = pts[0], P0 = prev[0];
    this.prevHP = pts.map(p => ({ x: p.x, y: p.y }));
    const R = reachOf(m), r = this.sweepHit(prev, pts, R.pad, R);
    const c = this.clashWith(P0, H, r && r[0]);
    if (c) return { m, e: c[0], H, E: c[1], order: 0 };
    return r && { m, e: r[0], zone: r[1], H: r[2], order: this.hitOrder(r[0]) };
  }

  // Lands what checkHit() or a special (strike()) found. The clashes come first, as strikes that meet land
  // on nobody, then the hits a substitution waits for, as whoever slips away strikes nobody, then the other
  // hits, and then the throws of those no strike has shaken off (order). A strike lands even when its thrower
  // was hit in this step: the two trade blows (traded), and neither is drawn at its contact
  landHit({ m, e, zone, H, E, order, o, dir }, traded = false) {
    // Away from there by a substitution
    if (!e.hittable || this.move?.type === 'substitute') return;
    if (m.type) {
      e.takeHit({ facing: dir, owner: this }, m, zone, H, o);
      if (o.lifts && this.move === m && (e.state === 'hit' || e.state === 'launched')) this.uphold(e, e.facing, 1);
      return;
    }
    if (this.hitDone) return;   // Clashed already
    if (order === 0) { clash(this, e, H, E); return; }
    if (order === 3) {
      if (!this.move) return;
      // Each has hold of the other: neither throws, and they break apart as strikes that meet do
      if (e.move?.grab && e.checkHit()?.e === this) { clash(this, e, this.W.hF, e.W.hF); return; }
      // A strike that landed just before, in this step, may have launched the one a clinch was to hold (#1122)
      if (m.holds && !this.mayClasp(e)) return;
      this.hitDone = true; this.applyGrab(e);
      return;
    }
    this.hitDone = true;
    const clasp = m.again && this.md?.clasp, own = clasp && clasp.e === e && clasp.starts === e.starts;
    const way = this.sideOf(e), at = struckAt(H, e.W, zone, way), held = !traded && !this.entrance && !toolPoints(this.W, m);
    const got = e.takeHit(this, m, zone, at, { dir: way, burst: held ? this.contactPoint(m, e) : at });
    if (own && e.state === 'hit') clasp.starts = e.starts;   // Its own knee does not break its hold, unless it is met by a substitution
    if (got === 'sub' || !LANDED.has(e.state)) return;
    this.combo++;
    // Only a target still reeling on its feet can be caught by the next strike
    if (this.move && e.state === 'hit' && this.combo < COMBO_MAX && COMBO_NEXT[(m.bare || m).id] && (m.hop || !this.aloft()) && rand(0, 1) < COMBO_CHANCE) this.chain = e;
  }

  // Has the body that struck e with m drawn at the contact (contact.js). Called once every hit of the step has
  // landed: one that was hit itself, or whose strike met another, is in no strike any more. What strikes along its
  // whole length, a tool or a limb, reaches past the body it hits. One still on the glide of an entrance cut short is
  // drawn elsewhere than it strikes, and the two ways together would be a jump
  showContact({ m, e }) {
    if (this.entrance || this.move !== m || m.type || m.grab || !this.hitDone || e.move?.type === 'substitute') return;
    this.contact = { pose: this.contactWith(m, e), left: 1 };
  }
  // The pose it is drawn in at the contact of strike m with e
  contactWith(m, e) {
    return m.limb || toolPoints(this.W, m) ? clonePose(m.A) : stoppedAt(m.A, m.hit, this.place(fk(m.A)), e.V || e.W, this.drawFacing());
  }
  // Where strike m is seen to meet e: on the near side of e's drawn body, at the fist or foot as it is about to be drawn (#1182)
  contactPoint(m, e) {
    const J = this.place(fk(this.contactWith(m, e)), this.viewFacing()), lean = this.wallLean(J);
    const limb = [];
    for (let k = m.hit; k; k = HANGS_FROM[k]) limb.unshift({ x: J[k].x + lean, y: J[k].y });
    return burstAt(limb, e.V || e.W);
  }

  // The points strike m hits with: its fist, foot, elbow or knee. A tool strikes with its whole
  // length, from the tip back to the hand, not with its tip alone: in the hook the forearm points
  // up and the tip passes over the head (#582). So do a lariat's arm and a dropkick's legs, which run and jump into a
  // target that may have come nearer than the hand or the foot meanwhile (#1092)
  hitPoints(m) {
    return toolPoints(this.W, m) ?? (m.limb ?? [m.hit]).map(k => this.W[k]);
  }

  // An enemy that leaps at this one as it leaps itself, the two about to pass each other in the air with neither
  // leg out: they clash where they meet (#1109). Two who close in on each other reach the distance of the same
  // kick in the same step, so many such kicks begin together
  bumps() {
    if (!this.move.hop || !this.aloft()) return null;
    return fighters.find(e => {
      const n = e.move, gap = (e.x - this.x) * this.facing;
      return isEnemy(this, e) && n?.hop && e.st < n.wind && !e.hitDone && e.aloft() &&
        e.facing === -this.facing && gap >= 0 && gap <= BUMP &&
        Math.abs(e.z - this.z) <= REACH.strike.depth && inBand(REACH.strike, e.alt - this.alt);
    }) ?? null;
  }

  // An enemy striking back at this one whose fist or foot (or tool's tip) is within CLASH_DIST
  // of this strike's point as it moved from P0 to H, or struck, the enemy it is landing on, as
  // [enemy, its point]: the two strikes meet
  clashWith(P0, H, struck) {
    for (const e of fighters) {
      const n = e.move;
      if (!isEnemy(this, e) || e.state !== 'attack' || !n || n.type || n.grab || e.hitDone || !e.W) continue;
      if (e.st < n.wind || e.st > n.wind + n.act * 0.85 || e.facing !== -this.facing) continue;
      if (Math.abs(e.z - this.z) > REACH.strike.depth || !inBand(REACH.strike, e.alt - this.alt)) continue;
      // Measured against this step's sweep of the point, P0 to H: fists closing at speed pass
      // each other between two steps
      const E = e.hitPoints(n)[0];
      // or the enemy this strike is about to land on strikes back with the same kind of limb
      if (segDist(E.x, E.y, P0, H) < CLASH_DIST || (e === struck && n.hit[0] === this.move.hit[0])) return [e, E];
    }
    return null;
  }

  // This fighter's strike is stopped, by one that meets it or by a parry: it reels for secs seconds, driven
  // back at speed. One in the air drops from there: to its feet, or, where it is tipped over as in a dropkick,
  // turned as it is, to land lying (#1099)
  stagger(secs, speed) {
    const vx = -this.facing * speed;
    this.chain = null; this.combo = 0;
    if (this.tipped) { this.drop(vx); return; }
    this.reel(secs, vx);
    if (this.aloft()) this.va = Math.min(this.va, 0);
  }
  // A flinch of secs seconds, driven at vx. In the air its hip stays where it is, or the body would stand up to its
  // full height there (#1099)
  reel(secs, vx) {
    const { hip } = this.joints(), base = this.surfaceAlt(), aloft = this.aloft();
    this.setState('hit'); this.dur = secs; this.vx = vx;
    if (!aloft) return;
    this.pose = clonePose(FLINCH);
    this.alt = Math.max(base, groundY(this.z) - hip.y + fk(FLINCH).hip.y);
  }

  // A block made in time turns att's strike aside at H: no damage, the attacker thrown off
  // balance, and this fighter strikes straight back with a martial-arts strike that reaches it.
  // dir is the way the strike came, against which the attacker goes
  parry(att, H, dir = att.facing) {
    stats.parries++;
    addFx({ type: 'ring', x: H.x, y: H.y, r0: 3, r1: 30, dur: 0.2, w: 2.5 });
    spawnSparks(H.x, H.y, '#ffffff', 10);
    sfx('block', H.x, 1.4); hitStop(0.06);
    att.stagger(PARRY_STAGGER, 90 * dir * att.facing);
    this.setState('idle');
    const dist = Math.abs(att.x - this.x);
    // The staggered attacker slides back and leans away, so a counter reaches past where it will
    // be when the strike lands, halfway through its active time, by a margin of 10 (#583). Each
    // as it is thrown: with a staff held, a staff swing with its own reach, short of its far end
    // by more where the swing leans over a leaning target (lean, #689). One that falls instead of
    // reeling is struck only by a counter that meets it on its way down (#1110)
    const fits = MOVES.filter(n => martialOn(n.style) && !n.grab).flatMap(n => staffForms(this, n))
      .filter(n => att.state === 'launched' ? meetsFall(this, n, att) :
        dist >= n.range[0] && dist + reelSlide(90, n.wind + n.act * 0.5) + 10 + (n.lean || 0) <= n.range[1]);
    if (!fits.length) { this.rest(); return; }
    if (dist > 1) this.facing = sgn(att.x - this.x);
    this.target = att; stats.counters++;
    // A surprise: the staggered attacker gets no warning to block it
    this.startMove(pick(favored(this, fits)), true);
  }

  // Starts the next strike of a combo at this.chain, from those of this strike's chain whose
  // style is on and that reach the target; false when none can be thrown, which ends the combo
  chainOn() {
    const e = this.chain, m = this.move;
    this.chain = null;
    if (!e.alive || !e.hittable || Math.abs(e.z - this.z) > REACH.strike.depth || !inBand(REACH.strike, e.alt - this.alt)) return false;
    const dx = e.x - this.x, dist = Math.abs(dx);
    // A reeling target slides on, slowing at 520 a second each second (update()), so a strike is
    // aimed at where it will be when the strike lands, halfway through its active time
    const away = e.vx * sgn(dx), slide = T => reelSlide(away, T);
    // Each candidate as it would be thrown: with a staff held, a staff strike with its own reach
    const next = COMBO_NEXT[(m.bare || m).id].filter(id => martialOn(MOVE_BY[id].style)).map(id => withStaff(this, MOVE_BY[id]));
    const fits = next.filter(n => {
      const T = n.wind + n.act * 0.5, d = dist + slide(T);
      // In the far half of the reach, short of its very end: thrown from closer, the fist or foot
      // sweeps past the target's body between two frames, and at its farthest it can fall short. A hold takes one as near as it likes
      const span = n.range[1] - n.range[0];
      return d >= n.range[0] + (n.grab ? 0 : span * 0.5) && d <= n.range[1] - span * 0.1;
    });
    if (!fits.length) return false;
    if (dist > 1) this.facing = sgn(e.x - this.x);
    this.target = e; stats.combos++;
    const n = pick(favored(this, fits));
    // The combo keeps its target reeling until the next strike lands, or it would be back on
    // guard and walk out of reach of a slower strike. Its time in the flinch is stretched with
    // it, so its pose (st / dur) holds where it was and recovers on from there (#465)
    const keep = n.wind + n.act * 0.5 + 0.05;
    if (e.state === 'hit' && e.st < e.dur && e.dur - e.st < keep) {
      const p = e.st / e.dur;
      e.dur = keep / (1 - p); e.st = p * e.dur;
    } else e.dur = Math.max(e.dur, e.st + keep);
    this.startMove(n, false, true);
    return true;
  }

  applyGrab(e) {
    const m = this.move, loose = e.aloft() || e.rot;
    if (m.holds) { this.takeClasp(e); return; }
    e.rot = e.turn;
    // Its back turned in, the thrower now faces the way the body goes, and goes on facing it
    if (m.turns) { this.facing = -this.facing; this.spin = false; this.md.turned = true; }
    const af = this.facing;
    if (e.state === 'frozen') shatterIce(e.bodyPoint());   // A throw shatters the ice as a hit does (#389)
    e.loseHp(m.dmg * rand(0.9, 1.1), this); e.flash = 0.12;
    e.va = 0; e.vx = 0;   // A victim grabbed while rising must not keep floating up once down
    stats.hits[m.id] = (stats.hits[m.id] || 0) + 1; stats.throws++;
    spawnSparks(e.W.sh.x, e.W.sh.y, '#ffe28a', 6);
    if (m.lift) this.hoist(e);
    else if (THROWS[m.grab]) this.throwAlong(e, THROWS[m.grab]);
    else if (m.grab === 'belt') {
      // Lifted by the belt and swung on out in front, low: out toward the wall or off its ledge,
      // as a shove's ring-out (#622)
      e.tumbleOn(af * BELT_THROW.vx, BELT_THROW.va);
    } else {
      e.knockDown(af, m.grab === 'takedown' ? 0.25 : 0.3);
    }
    if (loose) e.retake();   // From how a tumbling body was drawn, not upright in one step (#819)
  }

  // Takes hold of e to throw it: it faces face from now on, and its turn goes to turn. One tipped over in the air is
  // taken on from the way it is (#1107): its lean becomes a part of its turn, it is seen as before though it
  // faces the other way, and it turns on the way it is tipped, not back up past its feet
  grip(e, face, turn) {
    const { tipped, tilt } = e;
    e.clearMove(); e.setState('thrown'); e.rot = wrap(e.rot);
    if (tipped) {
      e.pose = turnedPose(e.pose, e.pose.t); e.rot = tilt;
      if (face !== e.facing) turnOver(e);
      if (e.rot * turn < 0) e.rot += sgn(turn) * 2 * Math.PI;
    }
    e.facing = face; e.from = clonePose(e.pose);
  }

  // Sends e, held by this fighter, along the arc of a kind of throw (THROWS) from where its hip is
  throwAlong(e, { way, far, rise, secs, turn, slam }) {
    // The hip lands on the highest surface under it at or below the thrower's feet: its
    // platform, say, with the body pulled back to lie on it, or the floor (issue #165). A
    // landing just past a platform's end is moved out until the arc clears its corner.
    const feet = groundY(this.z) - this.alt, { x: hx0, y: hy0 } = e.th ? { x: e.th.hx, y: e.th.hy } : e.W.hip;
    // The body lies from the hip by the lying pose's hip height, not the one at the grab:
    // a crouched victim's hip is lower than once it lies down (issue #216)
    const lie = -fk(DOWN).hip.y;
    // out: the way it goes; face: the way it faces, in which its feet lie from its hip
    const out = way * this.facing, face = slam ? -out : out;
    let hx1 = clamp(this.x + out * far, 40, worldW - 40), land, hy1, arc, to;
    // The surface q under a hip at x, the x that lays the body on it, and whether q holds that hip
    const lay = x => {
      const q = surfaceUnder(x, e.z, feet);
      // The feet half a unit in from the ledge's end: laid at the end itself, the body's x found
      // from the hip again on landing can round to just past it, over the floor (#634)
      if (!isFloor(q)) x = placeOn(q, x + face * lie, 0.5) - face * lie;
      return { q, x, holds: isFloor(q) || fits(q, x) };
    };
    for (let n = 0; n < 80; n++) {
      let { q, x: hx, holds } = lay(hx1);
      hx1 = hx;
      // A ledge shorter than the hip is from the feet (a side ledge at large figure sizes on a
      // portrait screen) holds no lying hip: the body lands on the surface below, beside the
      // ledge, with its feet just past the end its head points to or its hip just past the other,
      // whichever is nearer and inside the walls (issue #633). In a world so narrow that neither
      // is, or that the one inside is over the other side ledge, as short, it lands on the floor
      // in the middle, between the two (#952)
      if (!holds) {
        const [a, b] = span(q), head = face > 0 ? a : b, foot = face > 0 ? b : a;
        const ok = [head - face * (lie + 4), foot + face * 4].filter(x => x >= 40 && x <= worldW - 40 && lay(x).holds);
        ({ q, x: hx1 } = lay(ok.length ? ok.reduce((m, x) => (Math.abs(x - hx1) < Math.abs(m - hx1) ? x : m)) : worldW / 2));
      }
      land = groundY(e.z) - topY(q, e.z); to = q;
      hy1 = groundY(e.z) - land - 5;
      // The arc over the thrower's head, lower on a short screen: the health bar can be
      // about 70 above the spinning hip, and stays on screen
      arc = clamp(Math.min(hy0, hy1) - 72, 0, rise);
      // A ledge above the thrower's feet is one it stands under: the arc is kept low enough that
      // the hip passes under its top, or it would rise up through the ledge and come back down
      // through it from above (issue #528)
      for (let k = 1; k < 40; k++) {
        const u = k / 40, x = hx0 + (hx1 - hx0) * ease(u), y = hy0 + (hy1 - hy0) * ease(u);
        const c = ceilingOver(feet, x);
        if (c > -Infinity) arc = Math.min(arc, Math.max(0, (y - c - 10) / Math.sin(Math.PI * u)));
      }
      let hits = false;
      for (let k = 1; k <= 40 && !hits; k++) {
        const u = k / 40, x = hx0 + (hx1 - hx0) * ease(u), y = hy0 + (hy1 - hy0) * ease(u) - Math.sin(Math.PI * u) * arc;
        if (inLedge(x, y, feet)) hits = true;
      }
      const nx = clamp(hx1 + out * 2, 40, worldW - 40);
      // The search ends on a landing this pass laid out, feet on its surface: at the wall, with
      // the feet at a ledge's end (the next pass would only pull them back), or out of passes,
      // the arc still hitting (#634)
      if (!hits || nx === hx1 || n === 79 || !isFloor(q) && !fits(q, nx + face * lie, 0.5)) break;
      hx1 = nx;
    }
    this.grip(e, face, turn); e.alt = land;
    // on: the ledge it lands on, which carries the landing with it as it drifts (#625)
    e.th = { hx0, hy0, hx1, hy1, hx: hx0, hy: hy0, dur: secs, arc, lie, rot0: e.rot, turn, slam, on: isFloor(to) ? null : to };
  }

  // A bodyslam's lift (#1092): the thrower's move goes on as m.lift, and carry() moves the body until its wind-up is
  // through. The body follows only while the thrower's md names it (held) and its own th names the thrower
  // (by), so whatever ends either one's part, a hit, a hold of the pointer, a new round, ends the other's
  hoist(e) {
    this.uphold(e, -this.facing, THROWS.slam.turn);
    this.move = this.move.lift; this.st = 0; this.from = clonePose(this.pose);
  }
  // Holds e up, off its feet, from where its hip is: facing face, to be turned on to turn. A whirlwind holds one so too (#1131)
  uphold(e, face, turn) {
    const { x, y } = e.W.hip;
    this.grip(e, face, turn);
    // Now, not in the next step: the ease from how it was drawn starts here (applyGrab()), and has to count the lift of a body caught
    // below this fighter's surface, which went up onto it at once (#1136)
    e.alt = this.heldAlt(e);
    e.th = { by: this, hx0: x, hy0: y, hx1: x, hy1: y, hx: x, hy: y, rot0: e.rot, lie: 0, on: null };
    this.md.held = e;
  }
  // The altitude of e, held up: that of the surface this fighter is on, which its joints stay over (place()). One farther off
  // stands on a floor drawn higher
  heldAlt(e) { return Math.max(0, groundY(e.z) - (groundY(this.z) - this.alt)); }
  // Holds e up level over the head, then slams it down, the hands on it all the way. Under a ledge, or near the top
  // of the screen, it is held only as high as there is room: it would come back down through the ledge (#528)
  carry(e) {
    const { wind } = this.move, { sh } = this.joints(), fac = this.drawFacing();
    // ends: when the hands are off it, a moment after it has landed
    const ends = wind + THROWS.slam.secs + LIFT_REACH, lies = e.state === 'down' || e.state === 'ko';
    if (!lies && !(e.state === 'thrown' && (e.th.by === this || e.th.slam))) { this.md.held = null; return; }
    if (e.th?.by && this.st >= wind) this.throwAlong(e, THROWS.slam);
    const { th } = e;
    if (th?.by) {
      const u = ease(Math.min(1, this.st / (wind * LIFT_UP))), feet = groundY(this.z) - this.alt;
      const x = clamp(this.x, LIFT_HALF, worldW - LIFT_HALF);
      const y = Math.min(th.hy0, Math.max(sh.y - 32, ceilingOver(feet, x - LIFT_HALF, x + LIFT_HALF) + 10, 40));
      th.hx = th.hx0 + (x - th.hx0) * u; th.hy = th.hy0 + (y - th.hy0) * u;
      e.alt = this.heldAlt(e); e.rot = th.rot0 + (THROWS.slam.turn - th.rot0) * u;
      lerpPose(e.from, DOWN, u, e.pose);
    }
    // A hand either side of its hip. The arms leave the move's pose for it as the lift begins, and go back to that
    // pose once the body lies, which can be under or behind a thrower with its face to a wall
    const { pose } = this, own = clonePose(pose), hip = th ? { x: th.hx, y: th.hy } : e.W.hip;
    for (const [k, off] of [['F', 9], ['B', -9]]) armTo(pose, k, (hip.x - sh.x) * fac + off, hip.y + 2 - sh.y);
    lerpPose(own, pose, ease(clamp(Math.min(this.st, ends - this.st) / LIFT_REACH, 0, 1)), pose);
  }

  // Whether this fighter's clinch can take hold of e: one that stands on the same surface
  mayClasp(e) {
    return (STANDING.has(e.state) || (e.state === 'frozen' && !e.iceHip)) && !e.aloft() && !this.aloft() && surfaceOf(e) === surfaceOf(this);
  }
  // A clinch takes hold of e (#1117), which stands bent in a flinch until it is let go. The hold is in the holder's md
  // alone, and is over as soon as either one is in another state than it left them in, whatever put it there: a hit, the ice,
  // the pointer, a knockout, a ledge gone from under them. All e keeps is a flinch that then runs out by itself
  // A chain holds one the same way, farther off (far) and in another pose (#1131)
  takeClasp(e, flinch = DOUBLED, far = CLASP_LOST) {
    if (e.state === 'frozen') shatterIce(e.bodyPoint());
    e.clearMove(); e.setState('hit'); e.flinch = flinch; e.dur = CLASP_SECS;   // The glow of its last special goes too (#1127)
    e.facing = -this.facing;
    this.md.clasp = { e, starts: e.starts, secs: 0, far };
  }
  // The weight of this fighter's chain has struck e: it is caught, unless a block, a shield, a boss or a leap was in the way
  hookOn(e) {
    if (e.state === 'hit' && this.mayClasp(e)) this.takeClasp(e, DRAGGED, REACH.chain.far + CLASP_LOST);
  }
  // Holds the one in a clinch or on a chain in its flinch for this step
  keepClasp(dt) { const c = this.md.clasp; c.e.st = Math.min(c.e.st, c.e.dur * FLINCH_HELD); c.secs += dt; }
  // Ends the hold of a clinch or a chain that something has broken
  checkClasp() {
    const { e, starts, far } = this.md.clasp;
    if (e.starts !== starts || roundOver || Math.abs(e.x - this.x) > far || !this.mayClasp(e)) this.md.clasp = null;
  }
  // Keeps the one held bent in front of the holder, whose hands are behind its neck until the shove. Both move, as at a
  // ledge's end or a wall there may be no room for one of them
  clasp(dt) {
    const c = this.md.clasp, { e } = c, s = surfaceOf(this), f = this.facing;
    const to = placeOn(s, this.x + f * CLASP_GAP), pull = d => clamp(d / dt, -CLASP_SPEED, CLASP_SPEED);
    e.vx = pull(to - e.x); this.vx = pull(placeOn(s, to - f * CLASP_GAP) - this.x); e.vz = pull(this.z - e.z);
    this.keepClasp(dt);
    if (!this.move.again) return;
    const { sh } = this.joints(), { pose } = this, own = clonePose(pose), neck = e.W.sh;
    for (const k of ['F', 'B']) armTo(pose, k, (neck.x - sh.x) * f + 4, neck.y - 3 - sh.y);
    lerpPose(own, pose, ease(Math.min(1, c.secs / LIFT_REACH)), pose);
  }

  // The turn a hit or a throw takes its body on with: that of a tumble, kept in the ice too (#347, #389), and of a
  // wall runner's climb, which stood upright in one frame (#631). Any other special's own rotation is dropped
  get turn() { return this.move && this.md.ph !== 'climb' ? 0 : this.rot; }

  // Every loss of health goes through here: it restarts the round's time-out, which ends only a
  // round in which nobody is hurt (issue #744)
  loseHp(n, by) { this.hp -= n * by.might; this.hurtBy = by; setRoundTime(0); }

  // att is the attacker, or a stand-in with its facing: { facing, owner } for a projectile, a clone or a shockwave.
  // The hit drives this fighter the way att faces, or the way o.dir says. Its burst comes up at H, or at o.burst; what a
  // guard or a substitution meets, always at H.
  // Returns 'sub' when a readied substitution took the hit instead.
  takeHit(att, m, zone, H, o = {}) {
    const dir = o.dir ?? att.facing, src = att.owner || att, B = o.burst ?? H;
    if (this.subFrom === src && src.alive && !this.invis && SUB_STATES.has(this.state)) {
      spawnSparks(H.x, H.y, '#ffe28a', 6); sfx('hit', H.x);
      this.substitute(src);
      return 'sub';
    }
    // A star of a fan whose first star broke this shield is stopped too: the fan is one hit
    const fanBroke = o.fan && this.state === 'attack' && this.move && this.move.type === 'shield' && this.md.fan === o.fan;
    if (!o.unblockable && fanBroke && this.facing === -dir) {
      spawnSparks(H.x, H.y, colorOf(this), 6); sfx('shield', H.x, 0.4);
      return;
    }
    if (!o.unblockable && this.shieldUp() && this.facing === -dir) {
      // The shield takes the hit in full and breaks
      this.md.ph = 'rec'; this.md.t0 = this.st; this.md.fan = o.fan;
      addFx({ type: 'ring', x: H.x, y: H.y, r0: 6, r1: 40, dur: 0.25, w: 2.5, col: colorOf(this) });
      spawnSparks(H.x, H.y, colorOf(this), 12); stats.shielded++; sfx('shield', H.x);
      this.vx = dir * 60;
      return;
    }
    if (!o.unblockable && this.state === 'block' && this.facing === -dir) {
      // A martial-arts strike blocked in time is parried, from the attacker itself: a shot's or a special's hit comes
      // from a stand-in, which has no move
      if (att.move === m && rand(0, 1) < PARRY_CHANCE) { this.parry(att, H, dir); return; }
      this.loseHp((o.dmg ?? m.dmg) * 0.15, src);
      this.vx = dir * (o.launch ? Math.abs(o.launch.vx) * 0.5 : (m.push || 30) * 1.2 + 60);
      spawnSparks(H.x, H.y, '#9fd4ff', 8); stats.blocked++; sfx('block', H.x);
      if (this.hp <= 0) this.ko(dir * 300, -250);
      return;
    }
    const dmg = (o.dmg ?? m.dmg) * (zone === 'head' ? 1.35 : zone === 'leg' ? 0.8 : 1) * rand(0.85, 1.15) * 0.85;
    this.loseHp(dmg, src); this.flash = 0.1;
    this.jolt = this.hp > 0 ? joltOf(dmg) : JOLT_MOST;
    // Any hit shatters the ice; another ice shard does not freeze again, so nobody is frozen in a loop
    const wasFrozen = this.state === 'frozen';
    if (wasFrozen) shatterIce(H);
    // A boss on its feet takes most hits without so much as a flinch, or a crowd would never let it strike (#936)
    else if (this.boss && this.hp > 0 && (this.state === 'idle' || this.state === 'attack') && !this.aloft() && rand(0, 1) < BOSS_POISE) {
      stats.hits[m.id] = (stats.hits[m.id] || 0) + 1;
      impact(B.x, B.y, false);
      return;
    }
    this.rot = this.turn;
    const tumbling = this.state === 'launched';
    // A body frozen in the air in a move (a dive, a leap, a wall run's climb) is held by its hip in the ice as well,
    // from where it was: its feet, in no stance, stood the move's pose on them as it came down,
    // and the next hit moved its hip up to 20 in one frame (#626)
    const held = (this.state === 'attack' || this.state === 'air' || this.state === 'hit') && this.aloft() ? this.joints().hip : null;
    stats.hits[m.id] = (stats.hits[m.id] || 0) + 1;
    let Lv = o.launch;
    // A tumbling body is launched again even at the floor, where a hard landing bounces it: the
    // flinch would stand it on its feet in one frame (#629)
    const footing = this.state !== 'splat' && !wasFrozen && !tumbling && !this.aloft();
    if (!Lv && !o.hold && (this.aloft() || tumbling || rand(0, 1) < (m.kd || 0) * 2 + (dmg >= 8 ? 0.3 : 0))) {
      Lv = { vx: dir * ((m.push || 30) * 4 + 200), va: m.down ? -400 : m.up ? 620 : m.ring ? RING_VA : 200 + rand(0, 240) };
    }
    const big = o.big || (Lv && Math.hypot(Lv.vx, Lv.va) > 650);
    impact(B.x, B.y, big);
    if (this.hp <= 0) {
      const v = Lv || { vx: dir * 520, va: 380 };
      hitStop(KO_STOP); setShake(Math.max(shake, 12));
      addFx({ type: 'focus', x: B.x, y: B.y, dur: 0.4 });
      this.ko(v.vx * 1.4, -v.va * 1.3 - 150);
      return;
    }
    if (o.freeze && !wasFrozen) {
      // A body tumbling or splatted, held by its hip, is held by it in the ice too, so it does not jump (#534)
      this.iceHip = this.state === 'launched' || this.state === 'splat' || !!held;
      this.clearMove(); this.setState('frozen'); this.dur = o.freeze;
      this.vx = 0; this.vz = 0; this.va = Math.min(this.va, 0);
      if (held) this.holdAt(held);
      return;
    }
    // A sweep takes the feet from under one that stands on them: it falls on the spot (#1092)
    if (Lv && m.trip && footing) { this.knockDown(dir, 0.32, true); this.vx = dir * 60; return; }
    if (Lv) { this.tumbleOn(Lv.vx, Lv.va, false, m.flip); return; }
    // A hold hit (the barrage's punches, a shadow clone's strike) on a tumbling fighter holds it
    // up in the air as it does a standing one, but keeps it tumbling with its spin, so the body
    // does not snap upright in one frame (#535)
    if (o.hold && tumbling) {
      this.vx = dir * 20; this.va = Math.max(this.va, 90);
      return;
    }
    // One on a fighter splatted against a wall leaves it pinned there, and one that shatters the
    // ice round a body held in it by its hip sets it tumbling from there, so neither body is
    // stood by its feet and jumps in one frame (#584). A plain hit that does not launch shatters
    // that ice the same way (#629), and leaves a splatted body pinned as a hold hit does: stood
    // by its feet, a body that hit the wall tumbling in the same step jumped (#622). A hold hit sets one tipped
    // over in the air tumbling from there too (#1107), a wall runner sideways in its climb among them (#631)
    if (this.state === 'splat') return;
    if ((wasFrozen && this.iceHip) || this.tipped) {
      this.tumbleOn(dir * 20, Math.max(this.va, 90), true);
      return;
    }
    this.clearMove();
    if (o.hold) {
      this.reel(0.22, dir * 20);
      if (this.aloft()) this.va = Math.max(this.va, 90);
      return;
    }
    this.setState('hit');
    if (m.folds && zone === 'body') this.flinch = DOUBLED;
    this.dur = 0.16 + dmg * 0.025;
    this.vx = dir * ((m.push || 30) + dmg * 2) * 2.2;
    // A hard push slides the feet back over the floor, kicking up dust
    if (!this.aloft() && Math.abs(this.vx) > 150) dust(this.x, groundY(this.z) - this.alt, 3, dir, 0.8);
  }
}

export { COMBO_NEXT, COMBO_MAX, FLINCH_HELD, LIFT_HALF, HittingBody };
