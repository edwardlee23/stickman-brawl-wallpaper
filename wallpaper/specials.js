// The specials: beams, blasts, dives, teleports, ninjutsu and spells, one function per type
// (issue #743)
import { cfg } from './config.js';
import { clamp, approach, ease, sgn, fxRand, rand, pick, mid } from './util.js';
import {
  L, GUARD, clonePose, lerpPose, CROUCH, AIR, CHARGE, FIRE, RISE, DIVE, SLAM_UP, SLAM_DN,
  FLYKICK, RUN, CALL, SEAL, WARD, TUMBLE, FLING, HAUL, POUND, SPRING, DASH, CUT
} from './skeleton.js';
import {
  SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS, BLAST_GAP, CLONES_RUSH, MOVE_BY, ELEMENT
} from './moves.js';
import {
  worldW, DEPTH, G, groundY, maxAlt, isEnemy, fighters, shots, shake, setShake, hitStop, SOLID
} from './world.js';
import {
  isFloor, ledgeOf, surfaceOf, surfaceUnder, topY, span, fits, placeOn, atWall, platformAlt, firstHitDown, ledges, FLOOR,
  ceilingOver, roomUnder
} from './platforms.js';
import { spawnSparks, addFx, keepFx, crack, puff, quake, debris } from './fx.js';
import { sfx } from './sound.js';
import { segDist, lineEnd, shotPath, hitTest, WARN_PAD, REACH, poseJoint, inBand, aheadX, heightOver } from './reach.js';
import { favored } from './ai.js';
import { shotLife, fanComing } from './shots.js';
import { withStaff, u_throw } from './items.js';
import { props, breakProp, hitProp, propOnPath } from './props.js';
import { LIFT_HALF } from './hits.js';
import { roundOver } from './rounds.js';
import { colorOf } from './render.js';
import { TURN_VIEW } from './motion.js';
import { takeJoints, stepEase } from './ease.js';

// ---------- Specials ----------
// Moves with a type each run a small state machine of their own (md.ph, its phase) in place of a
// strike's wind-up, active time and recovery. updAttack runs a special's function every step, with
// the fighter and the step's time; what other modules or the fighter itself use too (castShot,
// beamAim, appearBehind, ...) are methods of the fighter.
const SPOSE = clonePose(GUARD);   // Scratch pose for a pose turned or stepped before it is eased to
// Attacks made right after appearing next to a target (teleport, substitution). Each lands from
// where appearBehind puts the fighter, 28 px away; the back kick, which reaches from 34, does not (#531).
const TELEPORT_FOLLOW = ['hook', 'roundhouse', 'uppercut', 'elbow', 'rising', 'barrage', 'clones'];
// The phase each special starts in (startMove)
const INIT_PHASE = { beam: 'charge', blast: 0, barrage: 0, rising: 0, dive: 'jump', slam: 'up', teleport: 'out', wallrun: 'run',
  fireball: 'charge', lightning: 'cast', ice: 'cast', shield: 'up', whirlwind: 'cast', spikes: 'cast',
  shuriken: 'cast', clones: 'split', chain: 'cast', flash: 'crouch', smoke: 'out', substitute: 'in' };

// Nearest enemy in front (for moves like rapid punches and the rising uppercut that don't use skeleton hit detection)
// within reach in front, and within R's depth and height band (its band, or else its alt)
function frontEnemy(f, reach, R = REACH.barrage) {
  const band = { alt: R.band ?? R.alt };
  let best = null, bd = Infinity;
  for (const e of fighters) {
    if (!isEnemy(f, e) || !e.hittable || Math.abs(e.z - f.z) > R.depth) continue;
    const d = (e.x - f.x) * f.facing;
    if (d < -6 || d > reach || !inBand(band, e.alt - f.alt)) continue;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
// How fast a homing flight closes a gap of dz in depth; a dive's reach (diveHits) follows it too
const homeDepth = dz => clamp(dz * 6, -120, 120);
// Steer the flight toward the target (comic homing); turn is the max turn rate in radians per second
function homeTo(f, t, speed, turn, dt, from) {
  if (!t || !t.alive || !t.W) return;
  const me = from || (f.W ? mid(f.W.hip, f.W.fF) : { x: f.x, y: groundY(f.z) - f.alt });
  const c = mid(t.W.sh, t.W.hip);
  const want = Math.atan2(c.y - me.y, c.x - me.x);
  let cur = Math.atan2(-f.va, f.vx);
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  cur += clamp(d, -turn * dt, turn * dt);
  f.vx = Math.cos(cur) * speed; f.va = -Math.sin(cur) * speed;
  f.vz = homeDepth(t.z - f.z);
}

// ---- Energy and flight ----
// The beam's line at aim: from the hands (O) to where it ends (E), at the screen edge, the
// floor (ground) or the first platform top it comes down onto; d is its unit direction
function beamLine(f, aim) {
  const O = mid(f.W.hF, f.W.hB);
  const d = { x: f.facing * Math.cos(aim), y: Math.sin(aim) };
  const { E, ground } = lineEnd(O, d, f.z);
  return { O, E, d, ground };
}
function u_beam(f, dt) {
  const md = f.md, m = f.move, t = f.target;
  // Standing on a platform it does not hover, and its recoil and leftover walking speed stop
  // at the platform's ends instead of carrying it past them into mid-air (issue #344)
  const ledge = f.standingLedge();
  if (f.alt > 0 && !ledge) { f.hover = true; f.va = 0; }
  f.vx = approach(f.vx, 0, 800 * dt);
  if (md.ph === 'charge') {
    f.aura = 1;
    lerpPose(f.pose, CHARGE, Math.min(1, dt * 10), f.pose);
    if (!md.chargeSfx) { md.chargeSfx = true; sfx('charge', f.x); }
    if (t && t.alive) f.facing = sgn(t.x - f.x);
    // It warns BEAM_WARN before it fires, along the line it would fire on now: the beam hits
    // as it fires, so a dodge needs that long to step out of its depth (#416)
    if (f.st >= 0.75 - BEAM_WARN && !md.warned) {
      md.warned = true;
      // Only opponents along the beam, up to where it ends, react to it (issue #343). Those far
      // above or below its line do not either (#382)
      const line = beamLine(f, f.beamAim(t));
      f.warn(Math.abs(line.E.x - f.x) + WARN_PAD, false, false, [line]);
    }
    if (f.st >= 0.75) {
      md.ph = 'fire'; md.t0 = f.st; sfx('fire', f.x, 1.5); md.hit = new Set();
      md.aim = f.beamAim(t);
      addFx({ type: 'flash', dur: 0.15 });
      setShake(Math.max(shake, 7));
    }
  } else if (md.ph === 'fire') {
    f.aura = 1;
    const p = Object.assign(SPOSE, FIRE);
    p.aF = 1.57 - md.aim; p.aB = 1.52 - md.aim;
    lerpPose(f.pose, p, Math.min(1, dt * 25), f.pose);
    const ft = f.st - md.t0;
    const R = REACH.beam;
    md.w = Math.min(1, ft / 0.08) * (R.width + Math.sin(f.time * 70) * 1.8) * (ft > 0.5 ? Math.max(0, 1 - (ft - 0.5) / 0.15) : 1);
    const { O, E, d, ground } = beamLine(f, md.aim);
    md.O = O; md.E = E; md.ground = ground;
    f.vx = -f.facing * R.recoil;
    setShake(Math.max(shake, 3));
    if (ground && !md.cracked) { md.cracked = true; quake(md.E.x, md.E.y, 110, groundY(f.z)); }
    if (fxRand(0, 1) < 0.5 * dt * 60) spawnSparks(md.E.x, md.E.y, '#ffffff', 2, false, 1.5);   // Per second, as the fire trail (#593)
    for (const e of fighters) {
      if (!isEnemy(f, e) || md.hit.has(e) || !e.hittable || Math.abs(e.z - f.z) > R.depth || !e.W) continue;
      const dd = Math.min(...R.parts.map(k => segDist(e.W[k].x, e.W[k].y, md.O, md.E)));
      if (dd < md.w + R.margin) {
        md.hit.add(e);
        f.strike(e, 'body', e.bodyPoint(), { launch: { vx: d.x * 780, va: -d.y * 780 + 220 }, big: true });
      }
    }
    // It breaks every prop along it (#625)
    for (let ph; props.length && (ph = propOnPath(md.O, md.E, f.z, md.w)); ) breakProp(ph.p, f.facing);
    if (ft >= BEAM_FIRE) { md.ph = 'rec'; md.t0 = f.st; md.w = 0; }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 8), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

// A caster in the air hovers through its cast. One standing on a platform does not, and the
// ledge returned lets the move stop its leftover walking speed at the platform's ends instead
// of carrying it past them into mid-air (issue #383, as the beam does for #344)
function castFooting(f) {
  const ledge = f.standingLedge();
  if (f.alt > 0 && !ledge) { f.hover = true; f.va = 0; }
  return ledge;
}

function u_blast(f, dt) {
  const md = f.md, t = f.target, N = BLAST_SHOTS, gap = BLAST_GAP, R = REACH.blast;
  const ledge = castFooting(f);
  const was = f.facing;
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 600 * dt);
  // While the drawn body turns round, its hand is on the other side: a shot due then waits, and the rest
  // of the volley with it, by no more than the volley takes (#924). Counted here, not read off the drawn
  // body, since a fight runs the same with nothing drawn
  md.turn = f.facing !== was ? TURN_VIEW : md.turn - dt;
  const hold = md.turn > 0 && md.wait < N * gap && Math.floor((f.st - md.wait) / gap) >= md.fired;
  if (hold) md.wait += dt;
  const st = f.st - md.wait, k = Math.floor(st / gap);
  if (k < N) {
    // Each shot from the hand of its aim, the two taking turns. The arm is out as its shot leaves:
    // the pose is the aim's in the step a shot fires, so the shot leaves from where the hand is
    // drawn, as the reach model takes it; eased out from the guard, the first shot left about 15
    // ahead of the hand (#626)
    const [pose, hand] = R.aims[k % 2], fire = !hold && k >= md.fired && f.W;
    lerpPose(f.pose, pose, fire ? 1 : Math.min(1, dt * 30), f.pose);
    f.aura = 0.6;
    if (fire) {
      md.fired = k + 1;
      const H = poseJoint(f, pose, hand);
      let a = 0;
      if (t && t.W) { const c = mid(t.W.sh, t.W.hip); a = Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1); }
      a = clamp(a + rand(-R.spread, R.spread), -1, 1.1);
      const sp = f.move.speed;
      // The shots of one blast share a fan token, so a shield takes the whole volley as one hit
      if (!md.fan) md.fan = {};
      shots.push({ x: H.x, y: H.y, vx: f.facing * Math.cos(a) * sp, vy: Math.sin(a) * sp, z: f.z, owner: f, m: f.move, dmg: f.move.dmg, life: shotLife(Math.cos(a) * sp), col: colorOf(f), fan: md.fan }); sfx('fire', H.x, 0.5);
      spawnSparks(H.x, H.y, '#ffffff', 3);
      // The first shot warns: a guard raised then lasts until it can arrive. The rest aim
      // at the target again, each turned up to the spread either way, so the warning covers
      // the first shot's path turned by up to twice the spread either way (#382)
      if (k === 0) {
        const paths = [-2, -1, 0, 1, 2].map(i => {
          const O = { x: H.x, y: H.y }, b = a + i * R.spread;
          return { O, E: lineEnd(O, { x: f.facing * Math.cos(b), y: Math.sin(b) }, f.z).E };
        });
        f.warn(9999, false, false, paths);
      }
    }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    if (st > N * gap + 0.25) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

function u_barrage(f, dt) {
  const md = f.md, m = f.move, ledge = f.standingLedge();
  if (f.st < 0.95) {
    const k = Math.floor(f.st / 0.045) % 2;
    lerpPose(f.pose, k ? MOVE_BY.cross.A : MOVE_BY.jab.A, Math.min(1, dt * 40), f.pose);
    f.ghost = true; f.vx = f.facing * 25;
    if (f.st >= md.next) {
      md.next += 0.08;
      const e = frontEnemy(f, REACH.barrage.reach, REACH.barrage);
      if (e) {
        const pt = e.bodyPoint();
        f.strike(e, 'body', pt, { dmg: m.dmg, hold: true });
        spawnSparks(pt.x, pt.y, '#ffe28a', 4);
      }
    }
  } else if (!md.fin) {
    md.fin = true; f.ghost = false;
    f.pose = clonePose(MOVE_BY.cross.A);
    const e = frontEnemy(f, REACH.barrage.fin, REACH.barrage);
    if (e) f.strike(e, 'head', e.bodyPoint(), { dmg: m.finDmg, launch: { vx: f.facing * 720, va: 260 }, big: true });
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 8), f.pose);
    if (f.st > 1.3) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

function u_rising(f, dt) {
  const md = f.md, m = f.move, R = REACH.rising;
  if (md.ph === 0) {
    lerpPose(f.pose, MOVE_BY.uppercut.W, Math.min(1, dt * 20), f.pose);
    // The crouch before the leap stops the walking speed at its ledge's ends, as the casts do
    // (#505), or it carries the fighter off the end before it jumps (#688)
    f.keepOnLedge(f.standingLedge(), dt);
    if (f.st > R.delay) {
      md.ph = 1; f.va = R.jump; f.alt = Math.max(f.alt, 1); f.vx = f.facing * R.drift; f.trailOn = true;
    }
  } else {
    lerpPose(f.pose, RISE, Math.min(1, dt * 25), f.pose);
    f.aura = 0.7;
    if (!f.hitDone) {
      const e = frontEnemy(f, R.reach, R);
      if (e) {
        f.hitDone = true;
        f.strike(e, 'head', f.W.hF, { launch: { vx: f.facing * 160, va: 860 }, big: true });
      }
    }
    // A jump that landed has va 0 for good: at large figure sizes on a side ledge at the jump
    // ceiling, where it slid on in this pose off the ledge's end (#751, as #460 for the slam)
    if (f.va < 0 || (f.va === 0 && !f.aloft())) f.endMove();
  }
}

function u_dive(f, dt) {
  const md = f.md, m = f.move, t = f.target, R = REACH.dive;
  f.trailOn = md.ph !== 'rec';
  if (md.ph === 'jump') {
    if (!md.jumped) {
      md.jumped = true;
      md.base = f.surfaceAlt();   // The cap below is measured from here, the floor or a ledge (#315)
      if (!f.aloft()) {
        f.va = R.jump; f.alt += 1;
        f.vx = f.facing * Math.min(R.drift, (t ? Math.abs(t.x - f.x) : 100) * R.carry);
      }
    }
    lerpPose(f.pose, AIR, Math.min(1, dt * 12), f.pose);
    if (f.va < R.turn || f.alt - md.base > R.cap) {
      md.ph = 'dive'; f.hover = true; md.prev = null;
      let a = 0.8;
      if (t) {
        const tx = t.x, ty = groundY(t.z) - t.alt - R.aimUp, my = groundY(f.z) - f.alt;
        if (Math.abs(tx - f.x) > 1) f.facing = sgn(tx - f.x);
        a = clamp(Math.atan2(ty - my, Math.abs(tx - f.x)), R.minA, R.maxA);
      }
      md.a = a;
      f.vx = f.facing * Math.cos(a) * R.speed; f.va = -Math.sin(a) * R.speed;
    }
  } else if (md.ph === 'dive') {
    const p = Object.assign(SPOSE, DIVE);
    p.lF = Math.PI / 2 - md.a + 0.15;
    lerpPose(f.pose, p, Math.min(1, dt * 25), f.pose);
    f.aura = 0.5;
    // With its target gone there is nothing to steer at: fall like any airborne fighter
    if (!t || !t.alive) { f.endMove(); return; }
    homeTo(f, t, R.speed, R.turnRate, dt);
    // Steering upward means the dive has missed (#215): stop climbing and fall like any airborne fighter
    if (f.va > 0) { f.va = 0; f.endMove(); return; }
    if (f.vx !== 0) f.facing = sgn(f.vx);
    md.a = clamp(Math.atan2(-f.va, Math.abs(f.vx)), 0, 1.4);
    if (f.W) {
      const H = f.W.fF, P0 = md.prev || H;
      md.prev = { x: H.x, y: H.y };
      const r = f.sweepHit([P0], [H], R.pad, R);
      if (r) {
        const [e, zone] = r;
        // In the air means above the surface it stands on: a target on a ledge is launched up (#417)
        f.strike(e, zone, H, { launch: { vx: f.facing * 680, va: e.alt - e.surfaceAlt() > 30 ? -650 : 300 }, big: true });
        f.hover = false; f.va = 400; f.vx = -f.facing * 160;
        f.hitDone = true; f.endMove();
        return;
      }
    }
    // Out of time in the air: fall from here instead of snapping to the floor
    if (f.aloft() && f.st > 2.5) { f.endMove(); return; }
    if (!f.aloft()) {
      f.alt = f.surfaceAlt(); f.va = 0; f.hover = false; f.vx = 0; f.vz = 0;
      quake(f.x, groundY(f.z) - f.alt, 70, groundY(f.z));
      md.ph = 'rec'; md.t0 = f.st;
    }
  } else {
    lerpPose(f.pose, CROUCH, Math.min(1, dt * 15), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
}

function u_slam(f, dt) {
  const md = f.md, m = f.move, t = f.target, R = REACH.slam;
  if (md.ph === 'up') {
    if (!md.jumped) {
      md.jumped = true; md.wasAir = f.aloft();
      if (!md.wasAir) {
        f.va = R.jump; f.alt += 1;
        f.vx = f.facing * clamp((t ? Math.abs(t.x - f.x) : 0) * R.carry, 0, R.maxVx);
      }
    }
    lerpPose(f.pose, SLAM_UP, Math.min(1, dt * 12), f.pose);
    f.aura = 0.8;
    // A jump that landed has va 0 for good: at large figure sizes on a side ledge at the jump
    // ceiling, or on the floor of a small screen before 0.25 s (issue #460)
    if ((f.va < 0 && f.st > R.up) || (f.va === 0 && !f.aloft() && f.st > R.airDelay) ||
        (md.wasAir && f.st > R.airDelay)) {
      md.ph = 'down'; f.hover = true; f.va = -R.fall; f.vx *= R.keep; f.trailOn = true;
    }
  } else if (md.ph === 'down') {
    lerpPose(f.pose, SLAM_DN, Math.min(1, dt * 25), f.pose);
    if (!f.aloft()) {
      f.alt = f.surfaceAlt(); f.va = 0; f.hover = false; f.vx = 0; f.trailOn = false;
      const gx = f.x, gy = groundY(f.z) - f.alt;
      // Landed on a platform: the shockwave runs along its top, and the floor below is out of reach
      const ledge = ledgeOf(f);
      quake(gx, gy, 160, groundY(f.z));
      setShake(Math.max(shake, 13)); hitStop(0.08);
      for (const e of fighters) {
        const h = ledge ? topY(ledge) - (groundY(e.z) - e.alt) : e.alt;   // Height above the slammed surface
        if (!isEnemy(f, e) || !e.hittable || h > R.height || h < -1 || Math.abs(e.z - f.z) > R.depth) continue;
        // Landed on the floor: one on or over a platform has the platform between it and the
        // shockwave, as the floor is out of reach from a ledge (issue #262)
        if (!ledge && e.surfaceAlt() > 0) continue;
        // Landed on a platform: only one over its span is on it, not one on another ledge at the
        // same height across a gap, or in the air past its end (issue #308)
        if (ledge && !fits(ledge, e.x)) continue;
        const d = Math.abs(e.x - gx);
        if (d > R.radius) continue;
        // The shockwave spreads both ways: each target is hit from the impact's side, not the slammer's front
        f.strike(e, 'leg', { x: e.x, y: groundY(e.z) - e.alt - 10 },
          { dmg: m.dmg * (1 - d / 200), launch: { vx: sgn(e.x - gx) * 330, va: 540 } }, sgn(e.x - gx));
      }
      md.ph = 'rec'; md.t0 = f.st;
    }
  } else {
    lerpPose(f.pose, CROUCH, Math.min(1, dt * 15), f.pose);
    if (f.st - md.t0 > 0.35) f.endMove();
  }
}

function u_teleport(f, dt) {
  const md = f.md, t = f.target;
  if (!t || !t.alive) {
    // Unseen or fading when the target went down: come back where it vanished, with the ring a teleport ends with (#260)
    if (f.invis || f.alpha < 1) {
      f.trail.length = 0;
      addFx({ type: 'ring', x: f.x, y: groundY(f.z) - f.alt - 45, r0: 2, r1: 40, dur: 0.2, w: 2 });
    }
    f.endMove(); return;
  }
  // Fading out and unseen, the fighter stays where it vanished: the walking speed stops at its
  // ledge's ends, or it slides off the end and falls while it fades (#688)
  if (md.ph === 'out' || md.ph === 'gone') f.keepOnLedge(f.standingLedge(), dt);
  if (md.ph === 'out') {
    f.alpha = Math.max(0, 1 - f.st / 0.12); f.trailOn = true;
    if (f.st >= 0.12) {
      md.ph = 'gone'; f.invis = true;
      addFx({ type: 'ring', x: f.x, y: groundY(f.z) - f.alt - 45, r0: 30, r1: 2, dur: 0.15, w: 1.5 });
    }
  } else if (f.st >= 0.24) {
    f.invis = false; f.alpha = 1; f.trailOn = false; f.trail.length = 0;
    f.appearBehind(t);
    addFx({ type: 'ring', x: f.x, y: groundY(f.z) - f.alt - 45, r0: 2, r1: 40, dur: 0.2, w: 2 });
    followUp(f);
  }
}
// Attacks right after appearing, with a move from the styles that are turned on
function followUp(f) {
  // Not at a target knocked down while it was unseen: as everywhere else (#338), no move starts
  // at a target that cannot be hit, and it picks a move again instead (#419)
  if (!f.target || !f.target.hittable) { f.endMove(); return; }
  const ids = TELEPORT_FOLLOW.filter(id => cfg.styles[MOVE_BY[id].style]);
  // Through withStaff, as parries, meets and combos are: a held staff swings it (#504), with a
  // swing that reaches the target from where the fighter appeared (#582)
  const moves = (ids.length ? ids : TELEPORT_FOLLOW).map(id => MOVE_BY[id]);
  f.startMove(withStaff(f, pick(favored(f, moves)), Math.abs(f.target.x - f.x)), true);
}

// ---- Ninjutsu ----
function u_shuriken(f, dt) {
  const md = f.md, t = f.target;
  const ledge = castFooting(f);
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 700 * dt);
  if (md.ph === 'cast') {
    lerpPose(f.pose, REACH.shuriken.aims[0][0], Math.min(1, dt * 20), f.pose);
    if (f.st >= 0.16 && f.W) {
      // A fan of three stars, spread a little above and below the aim. They share one
      // fan token, so a shield takes the whole fan as one hit.
      md.ph = 'throw'; md.t0 = f.st;
      const fan = {}, paths = [], R = REACH.shuriken;
      for (const [, hand, off] of R.aims) {
        const s = f.castShot(f.W[hand], 'star', f.move.speed, R.spread, off);
        s.fan = fan; paths.push(shotPath(s));
      }
      sfx('toss', f.x);
      f.warn(9999, false, false, paths);
    }
  } else {
    lerpPose(f.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

const CLONES_TURN = 900;   // How fast, in units a second, a clone's goal follows its target
function u_clones(f, dt) {
  const md = f.md, m = f.move, t = f.target;
  // Lost the target before the strike lands: stop. Once it has landed (a knockout included),
  // the clones still vanish in their smoke.
  if ((!t || !t.alive) && !md.hit) { f.endMove(); return; }
  // The clones stand at the caster's altitude, so on a ledge they keep within its ends (#345)
  const s = surfaceOf(f), place = x => placeOn(s, x);
  if (md.ph === 'split') {
    if (!md.clones) {
      // Two faded copies step out to either side
      md.clones = [{ x: f.x, off: -40, alt: 0, fac: 1, a: 0 }, { x: f.x, off: 40, alt: 0, fac: 1, a: 0 }];
      for (const c of md.clones) puff(place(f.x + c.off), groundY(f.z) - f.alt - 40, 0.8);
      sfx('poof', f.x);
    }
    lerpPose(f.pose, SEAL, Math.min(1, dt * 20), f.pose);
    for (const c of md.clones) { c.x = place(f.x + c.off); c.a = Math.min(1, f.st / 0.15); }
    f.vx = approach(f.vx, 0, 700 * dt);
    // The split slows the walking speed, and stops it at its ledge's ends as the rush does (#688)
    f.keepOnLedge(f.standingLedge(), dt);
    if (f.st >= 0.25) {
      md.ph = 'rush'; md.t0 = f.st;
      for (const c of md.clones) c.from = c.x;
      f.warn(Math.abs(t.x - f.x) + 30, false, true);
    }
  } else if (md.ph === 'rush') {
    // The real fighter runs in from the front; one clone circles behind the target, one leaps over it
    f.facing = sgn(t.x - f.x) || f.facing;
    const gap = t.x - f.x - f.facing * REACH.clones.stop;
    // Fast enough that a rush from the top of the range, 220 px, ends within the strike's 60 (#538)
    f.vx = clamp(gap * 12, -520, 520);
    // It rushes along its own surface, as the clones keep to it (#345): not off a ledge's end
    f.keepOnLedge(f.standingLedge(), dt);
    f.runStep(dt);
    const p = Object.assign(SPOSE, RUN);
    p.lF += Math.sin(f.walk) * 0.7; p.lB -= Math.sin(f.walk) * 0.7;
    lerpPose(f.pose, p, Math.min(1, dt * 20), f.pose);
    const u = ease(Math.min(1, (f.st - md.t0) / 0.3));
    const goals = [[t.x + f.facing * 26, 0, -1], [t.x - f.facing * 6, 34, 1]];
    md.clones.forEach((c, i) => {
      const [gx, ga, gf] = goals[i];
      // A target moved at once (a landing, a teleport) or passed is followed at the rush's pace (#910)
      c.goal = approach(c.goal ?? gx, gx, dt * CLONES_TURN);
      c.x = c.from + (place(c.goal) - c.from) * u; c.alt = ga * Math.sin(Math.PI / 2 * u);
      c.fac = approach(c.fac, u > 0.5 ? gf : 1, dt * 2 / TURN_VIEW);   // Round through edge on, as fighters turn (#883)
    });
    if (f.st - md.t0 >= CLONES_RUSH) { md.ph = 'strike'; md.t0 = f.st; f.vx = 0; }
  } else if (md.ph === 'strike') {
    lerpPose(f.pose, MOVE_BY.cross.A, Math.min(1, dt * 30), f.pose);
    if (!md.hit) {
      md.hit = true;
      const R = REACH.clones, near = t.hittable && Math.abs(t.x - f.x) < R.reach && Math.abs(t.z - f.z) <= R.depth && inBand(R, t.alt - f.alt);
      if (near) {
        // Both clones land a hit, then the real fighter's launches the target. A substitution
        // readied against this fighter takes the first hit, and the rest go to the log: fading in
        // behind this fighter, the target is not hittable (#643), so they do not land.
        const pt = t.bodyPoint();
        for (const c of md.clones) f.strike(t, 'body', pt, { dmg: m.dmg, hold: true }, c.fac * f.facing);
        f.strike(t, 'head', pt, { dmg: m.dmg * 1.6, launch: { vx: f.facing * 520, va: 360 }, big: true });
      } else sfx('whiff', f.x);
    }
    if (f.st - md.t0 > 0.2) {
      md.ph = 'vanish'; md.t0 = f.st;
      for (const c of md.clones) puff(c.x, groundY(f.z) - f.alt - c.alt - 40, 0.8);
      sfx('poof', f.x, 0.7);
    }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    md.clones = null;
    if (f.st - md.t0 > 0.15) f.endMove();
  }
}

// The chain (#1131): its weight flies as a shot (shots.js), and one it catches is held as a clinch holds (hookOn), so
// whatever happens to either ends the hold. The chain between them is an effect (keepChains) that falls slack once nobody keeps it up
function u_chain(f, dt) {
  const md = f.md, m = f.move, t = f.target, R = REACH.chain, c = md.clasp;
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(f.standingLedge(), dt);
  if (md.ph === 'cast') {
    if (t && t.alive) f.facing = sgn(t.x - f.x);
    lerpPose(f.pose, FLING, Math.min(1, dt * 18), f.pose);
    if (f.st < R.cast || !f.W) return;
    md.ph = 'fly';
    md.shot = f.castShot(f.W.hF, 'chain', m.speed, R.spread);
    md.shot.life = R.far / m.speed;
    sfx('toss', f.x);
    f.warn(R.far, false, false, [shotPath(md.shot)]);
  } else if (md.ph === 'fly') {
    lerpPose(f.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), f.pose);
    if (c) { md.ph = 'haul'; sfx('block', c.e.x, 0.7); }
    else if (!shots.includes(md.shot)) { md.ph = 'rec'; md.t0 = f.st; }
  } else if (md.ph === 'haul' || md.ph === 'kick') {
    if (!c || c.secs > R.most) { md.clasp = null; md.ph = 'rec'; md.t0 = f.st; return; }
    if (md.ph === 'haul') lerpPose(f.pose, HAUL, Math.min(1, dt * 16), f.pose);
    else lerpPose(f.pose, f.st - md.t0 < R.wind ? MOVE_BY.sidekick.W : MOVE_BY.sidekick.A, Math.min(1, dt * 25), f.pose);
    const left = reelIn(f, c.e, dt);
    if (md.ph === 'haul' && left < R.pull * R.wind) { md.ph = 'kick'; md.t0 = f.st; }
    else if (md.ph === 'kick' && left < R.stop && f.st - md.t0 >= R.wind + KICK_OUT) {
      f.strike(c.e, 'body', c.e.bodyPoint(), { dmg: m.kick, launch: { vx: f.facing * 460, va: 320 }, big: true });
      md.clasp = null; md.ph = 'rec'; md.t0 = f.st;
    } else f.keepClasp(dt);
  } else {
    if (f.st - md.t0 > 0.12) lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    if (f.st - md.t0 > 0.35) f.endMove();
  }
}
// Keeps up each chain that is not let go, from the thrower's hand as it is drawn to the weight, or to the one it holds. At the
// end of the step, once all three are where the step leaves them: put there in u_chain, it ended a step's flight short of the weight (#1140)
function keepChains() {
  for (const f of fighters) {
    const md = f.md;
    if (f.move?.type !== 'chain' || md.ph === 'cast' || md.ph === 'rec') continue;
    const a = (f.V || f.W).hF, b = md.clasp ? md.clasp.e.bodyPoint() : md.shot;
    md.rope ??= addFx({ type: 'chain', fy: groundY(f.z) - f.alt });
    Object.assign(md.rope, { x: a.x, y: a.y, lines: [[b.x, b.y]] });
    keepFx(md.rope);
  }
}
const KICK_OUT = 0.07;   // Seconds after its wind-up that the kick at the end of a chain is stretched out
// Pulls e along its surface to where it stops in front of f, through a crate or a barrel in the way, which breaks. How far it has to go
function reelIn(f, e, dt) {
  const R = REACH.chain, to = f.x + f.facing * R.stop - e.x, y = groundY(e.z) - e.alt - 12;
  e.vx = clamp(to / dt, -R.pull, R.pull); e.vz = clamp((f.z - e.z) / dt, -120, 120);
  const hit = props.length && propOnPath({ x: e.x, y }, { x: e.x - f.facing * 16, y }, e.z);
  if (hit) breakProp(hit.p, -f.facing);
  return Math.abs(to);
}

// The dash through (#1131): whom it passes stands there untouched, until the cuts land behind its back. Passed is who was
// in front of the dasher in the last step (md.ahead) and is behind it in this one, whichever of the two moved (#1139)
function u_flash(f, dt) {
  const md = f.md, t = f.target, R = REACH.flash, ledge = f.standingLedge();
  if (md.ph === 'crouch') {
    f.vx = approach(f.vx, 0, 900 * dt);
    if (t && t.alive) f.facing = sgn(t.x - f.x);
    lerpPose(f.pose, SPRING, Math.min(1, dt * 18), f.pose);
    if (f.st >= R.crouch) {
      if (!t || !t.alive) { f.endMove(); return; }
      const to = placeOn(surfaceOf(f), t.x + f.facing * R.past);
      // It is over in time, reached or not: a body leaning into a wall is held off it (headInWalls)
      Object.assign(md, { ph: 'dash', dir: f.facing, to, ends: f.st + Math.abs(to - f.x) / f.move.speed + 0.05, ahead: [], cut: new Map() });
      f.trailOn = true; sfx('whiff', f.x, 1.5);
      f.warn(Math.abs(md.to - f.x));
    }
  }
  if (md.ahead) {
    const behind = e => (e.x - f.x) * md.dir < 0;
    for (const e of md.ahead) {
      if (behind(e) && isEnemy(f, e) && e.hittable && Math.abs(e.z - f.z) <= R.depth && inBand(R, e.alt - f.alt)) md.cut.set(e, e.x);
    }
    md.ahead = md.ph === 'dash' ? fighters.filter(e => !behind(e)) : [];   // The beat's first step looks back on the dash's last
  }
  if (md.ph === 'dash') {
    lerpPose(f.pose, DASH, Math.min(1, dt * 30), f.pose);
    // A crate or a barrel in the way takes the hit, and ends the dash
    const step = Math.min(f.move.speed * dt, Math.max(0, (md.to - f.x) * md.dir)), y = groundY(f.z) - f.alt - 12;
    const hit = props.length && propOnPath({ x: f.x, y }, { x: f.x + md.dir * (step + 10), y }, f.z);
    if (hit) hitProp(hit.p, 2, md.dir);
    else f.vx = md.dir * step / dt;
    if (hit || step < 1 || f.st >= md.ends) { f.vx = 0; f.trailOn = false; md.ph = 'beat'; md.t0 = f.st; }
  } else if (md.ph === 'beat') {
    f.vx = 0;
    lerpPose(f.pose, CUT, Math.min(1, dt * 25), f.pose);
    if (f.st - md.t0 >= R.beat) {
      for (const [e, x] of md.cut) {
        // One that got well away since is not there to be hit
        if (!e.hittable || Math.abs(e.x - x) > R.past) continue;
        const p = e.bodyPoint();
        addFx({ type: 'slash', x: p.x, y: p.y, dir: md.dir, dur: 0.28 });
        // It came from the way the dasher did, so a guard held up to that stops it. Struck, the body flies up and back, not
        // through the dasher (#1121)
        f.strike(e, 'body', p, { launch: { vx: -md.dir * 150, va: 380 }, big: true }, md.dir);
      }
      md.ph = 'rec'; md.t0 = f.st;
    }
  } else if (md.ph === 'rec') {
    if (f.st - md.t0 > 0.15) lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    if (f.st - md.t0 > 0.35) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

function u_smoke(f, dt) {
  const md = f.md;
  if (md.ph === 'out') {
    if (!md.puffed) {
      md.puffed = true; f.invis = true;
      puff(f.x, groundY(f.z) - f.alt - 40, 1);
      sfx('poof', f.x);
    }
    f.vx = 0;
    if (f.st >= (md.hold || SMOKE_OUT)) {
      // Reappear a short way off, away from the attacker; at a wall, the other way. On a ledge,
      // past its end is in mid-air, so the other way too, and never past its ends (#345).
      const s = surfaceOf(f);
      const away = md.from === undefined ? -f.facing : sgn(f.x - md.from);
      let x = f.x + away * rand(70, 110);
      if (!fits(s, x)) x = f.x - away * rand(70, 110);
      f.x = placeOn(s, x);
      f.invis = false; f.face = f.gear = null;   // Drawn facing the way it now does, with no turn to go on with (#883)
      if (md.from !== undefined && Math.abs(md.from - f.x) > 1) f.facing = sgn(md.from - f.x);
      puff(f.x, groundY(f.z) - f.alt - 40, 0.7);
      f.endMove();
    }
  }
}

function u_substitute(f, dt) {
  // Fades in behind the attacker, then strikes
  f.alpha = Math.min(1, f.st / 0.12);
  lerpPose(f.pose, GUARD, Math.min(1, dt * 20), f.pose);
  if (f.st >= 0.15) { f.alpha = 1; followUp(f); }
}

// ---- Wall run ----
// A target less than this share of the foot's lead ahead of the hip is kicked from past it, facing the wall.
// At the whole lead, a kick that arrives a little late would turn in front of its target
const KICK_BACK = 0.7;
// Steers a wall run's leap, its body with joints J, so that its kicking foot meets t. It aims with the
// foot on the side it will kick from, a point that the turn itself does not move: steered by the foot
// where it was, each turn put the foot past the target, and the next step steered and turned back (#816).
// Once it is to kick back at the wall it stays so, so a leap turns once at most
function aimKick(f, t, turn, dt, J) {
  const md = f.md, lead = Math.abs(J.fF.x - J.hip.x);
  if (t && (J.hip.x - t.x) * md.dir < lead * KICK_BACK) md.back = true;
  homeTo(f, t, 700, turn, dt, { x: J.hip.x + (md.back ? md.dir : -md.dir) * lead, y: J.fF.y });
}
// Moves f's pose on to where its running cycle is, on its way to the wall and up it
function stride(f, dt) {
  const p = Object.assign(SPOSE, RUN);
  p.lF += Math.sin(f.walk) * 0.7; p.lB -= Math.sin(f.walk) * 0.7;
  lerpPose(f.pose, p, Math.min(1, dt * 20), f.pose);
}
// Turns f, up the wall on side f.md.dir, off it into its leap at t
function leaveWall(f, t) {
  const md = f.md;
  md.ph = 'leap'; f.rot = 0; f.hover = false; md.prev = null;
  f.facing = -md.dir;
  f.hover = true; md.t0 = f.st;
  f.va = 0; f.vx = f.facing * 700;
  // Kick off the wall aimed at the target, not level: turning at 3 rad/s, a level leap
  // flies past a target near the wall and lands behind it (#530). At most 1.5 rad off
  // level, so it still leaves the wall
  f.pose = clonePose(FLYKICK);
  aimKick(f, t, 1.5, 1, f.joints());
}
// Steers the leap of f at t for one step. Whether it is over without a kick
function steerLeap(f, t, dt) {
  const md = f.md;
  // Steered by the kicking foot where it is once the turn off the wall is through: eased with the
  // body, it trailed the leap and missed targets near the wall (#803)
  const J = f.ease ? f.joints() : f.W, foot = J.fF;
  // Steered by the kicking foot, which leads the body by most of a leg: aimed from the leg's
  // middle, a leap that comes down steeply on a target near the wall put the foot past it (#530)
  aimKick(f, t, 3, dt, J);
  // Steering upward at a target that cannot be hit means the leap has missed (#261, as #215
  // for the dive): stop climbing and fall like any airborne fighter.
  if (f.va > 0 && !t.hittable) { f.va = 0; return true; }
  // So does one at the top of the screen, except at a target standing on a ledge: at large
  // figure sizes the side ledges sit at or near the jump ceiling, and a target on one has its
  // body above it, in reach of a kick that flies level along the ceiling (#498)
  if (f.va > 0 && f.alt >= maxAlt(f.z) - 1) {
    f.va = 0;
    if (t.aloft() || t.alt <= 0) return true;
  }
  // Turns to kick back at the wall once the turn off it is through and the foot has room there. The foot
  // changes sides without striking what is between them
  if (md.back && f.facing !== md.dir && !f.ease && (md.dir < 0 ? J.hip.x : worldW - J.hip.x) > Math.abs(foot.x - J.hip.x)) {
    f.facing = md.dir; md.prev = null;
  }
  // End on landing, hitting the other wall, or flying too long. Landing is coming down onto a surface:
  // level along the ceiling the feet pass a side ledge at the height of its top, on the way to a target
  // farther along it (#937)
  return (!f.aloft() && f.va < 0) || f.st - md.t0 > 1.6 || (f.st - md.t0 > 0.2 && atWall(f.x));
}
// The altitude f's run reaches the wall on side dir at: off the end of a ledge it drops on the way
function wallAlt(f, dir) {
  const dt = 1 / 60, end = dir < 0 ? 16 : worldW - 16;
  let { x, alt } = f, va = 0;
  while ((end - x) * dir > 0) {
    const feet = groundY(f.z) - alt;
    x += dir * REACH.wallrun.run * dt; va -= G * dt;
    const base = platformAlt(x, f.z, feet);
    if ((alt += va * dt) <= base) { alt = base; va = 0; }
  }
  return alt;
}
// Whether a leap at t that f makes off the wall on side dir, climbing on to the altitude alt first, kicks it,
// and comes past the end of every ledge on the way: tried by a stand-in for f, from the altitude at, which flies it as f will, so
// what it meets, a ledge it comes down on above all, need not be named here. The target is taken to stay
// where it is, or to fall there. Kept as a flight that tryLeap() moves on, some steps at a time
function newLeap(f, t, dir, at, alt) {
  const dt = 1 / 60, there = f.state === 'attack' && f.move.type === 'wallrun' && f.md.ph === 'climb';
  const md = { ph: there ? 'climb' : 'run', dir }, g = Object.assign(Object.create(Object.getPrototypeOf(f)), f);
  Object.assign(g, { state: 'attack', move: MOVE_BY.wallrun, md, st: 1, vx: 0, vz: 0, spin: false });
  if (there) { g.pose = clonePose(f.pose); g.ease = f.ease && { ...f.ease }; }
  else {
    Object.assign(g, { x: dir < 0 ? 16 : worldW - 16, alt: at, facing: dir, rot: 0, pose: clonePose(RUN), ease: null, drawn: null });
    g.headInWalls();   // Where the run will stop, its head at the wall before its feet (#632)
    g.W = takeJoints(g);
  }
  let climb = Math.ceil((alt - at) / CLIMB_STEP - 1e-6), s = 0, now = there;   // now: in a step already begun
  // Of a longer climb only the last TURNED steps are looked at, from a body turned to the wall; a leap out of
  // a shorter one can start from a body still turning
  const skip = climb - TURNED;
  if (skip > 0) {
    s = skip * dt; climb = TURNED; md.ph = 'climb'; now = false;
    Object.assign(g, { alt: at + skip * CLIMB_STEP, walk: f.walk + skip * dt * 26, rot: -Math.PI / 2, ease: null, drawn: null });
    g.W = takeJoints(g);
  }
  // Flown for as long as straight to the target takes and LEAP_TURN more: a leap past that has missed it
  const end = s + Math.max(0, climb) * dt + Math.hypot(t.x - g.x, t.alt - alt) / 700 + LEAP_TURN;
  const e = Object.create(t, { hittable: { value: true } });
  Object.assign(e, { x: t.x, z: t.z, alt: t.alt, va: t.va, W: t.W });
  return { g, e, climb, s, now, end, falls: t.aloft() && !t.hover, from: t.alt, W: t.W, base: t.surfaceAlt() };
}
// Flies the leap l on for as many steps as this step of the fight has left (LEAP_STEPS). Whether it kicks,
// undefined while it is still under way
function tryLeap(l) {
  const dt = 1 / 60, { g, e } = l, md = g.md;
  for (; l.s < l.end; l.s += dt) {   // Each step as update() takes it
    if (leapSteps <= 0) return;
    leapSteps--;
    if (!l.now) { g.st += dt; g.time += dt; stepEase(g, dt); }
    if (l.falls) {
      e.alt = Math.max(l.base, l.from + e.va * l.s - G * l.s * l.s / 2); e.W = {};
      for (const k in l.W) e.W[k] = { x: l.W[k].x, y: l.W[k].y + l.from - e.alt };
    }
    if (l.climb-- > 0) {
      if (!l.now && md.ph === 'climb') { g.walk += dt * 26; stride(g, dt); }   // As runStep() does, with no sound
      md.ph = 'climb'; g.rot = -Math.PI / 2; g.va = CLIMB;
    }
    else if (md.ph !== 'leap') leaveWall(g, e);
    else {
      if (steerLeap(g, e, dt)) return false;
      const H = g.W.fF, P0 = md.prev || H;
      md.prev = H;
      if (Math.abs(e.z - g.z) <= REACH.wallrun.depth && hitTest(P0, H, e.W, 8 - LEAP_GRAZE)) return true;
    }
    l.now = false;
    const { x } = g, feet = groundY(g.z) - g.alt;
    g.x = placeOn(FLOOR, g.x + g.vx * dt); g.z = clamp(g.z + g.vz * dt, 0, DEPTH);
    g.alt = clamp(g.alt + g.va * dt, platformAlt(g.x, g.z, feet), maxAlt(g.z));
    if (firstHitDown({ x, y: feet }, { x: g.x, y: groundY(g.z) - g.alt }, LEAP_CLEAR)) return false;
    // Low over a target's surface the two push each other apart (keepApart in main.js)
    const near = 16 - Math.abs(e.x - g.x);
    if (near > 0 && g.alt - g.surfaceAlt() <= 20 && Math.abs(e.alt - g.alt) <= 20 && Math.abs(e.z - g.z) <= 10 && SOLID.has(e.state)) {
      const d = (sgn(e.x - g.x) || g.facing) * near / 2, W = e.W;
      g.x = placeOn(FLOOR, g.x - d); e.x += d; e.W = {};
      for (const k in W) e.W[k] = { x: W[k].x + d, y: W[k].y };
    }
    g.headInWalls();
    g.W = takeJoints(g);
  }
  return false;
}
// The steps of leaps tried ahead that this step of the fight has left, for all its fighters
let leapSteps = 0;
function newLeapSteps() { leapSteps = LEAP_STEPS; }
// Looks for the altitude f leaps at t from, off the wall on side dir: the first found whose leap kicks t,
// tried from want, its own one after the next, coarsely and then between, LEAP_TRIES of them. A leap ends on
// the first surface it comes down on, which with ledges can be one beside its target or its own (#422,
// #951). It takes a few steps: f.seek.top is undefined till then, and null when none kicks
function seekLeap(f, t, dir, want) {
  const from = f.md && f.md.ph === 'climb' ? f.alt : wallAlt(f, dir);
  const top = Math.min(maxAlt(f.z), from + CLIMB * CLIMB_MAX), alts = [];
  for (let a = from + CLIMB_STEP; a < top; a += LEAP_GAP) alts.push(a);
  alts.push(top);
  want = Math.min(want, top);
  const near = l => l.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  const coarse = near(alts.filter((a, i) => (alts.length - 1 - i) % 3 === 0));
  const tries = [want, ...coarse, ...near(alts.filter(a => !coarse.includes(a)))].slice(0, LEAP_TRIES);
  f.seek = { t, dir, from, x: t.x, alt: t.alt, at: f.time, tries, leap: null, top: undefined };
}
function stepSeek(f) {
  const k = f.seek;
  while (k.top === undefined && leapSteps > 0) {
    if (!k.tries.length) { k.top = null; break; }
    k.leap ||= newLeap(f, k.t, k.dir, f.md && f.md.ph === 'climb' ? f.alt : k.from, k.tries[0]);
    const hits = tryLeap(k.leap);
    if (hits) k.top = k.tries[0];
    else if (hits === false) { k.tries.shift(); k.leap = null; }
  }
  return k.top;
}
const nearWall = f => f.x < worldW / 2 ? -1 : 1;
// Whether f's last look for a leap was at t, off the wall on side dir, and t is about where it was
const seeks = (f, t, dir) => f.seek && f.seek.t === t && f.seek.dir === dir && Math.max(Math.abs(t.x - f.seek.x), Math.abs(t.alt - f.seek.alt)) < SEEK_NEAR;
// Whether that look still tells before a run
const sought = (f, t) => seeks(f, t, nearWall(f)) && f.time - f.seek.at < (f.seek.top === null ? SEEK_AGAIN : SEEK_OLD);
// Whether t can be kicked off the wall nearer to me, from some height, as far as is known (REACH): only a run
// about to start is looked into (wallrunReady)
function wallrunFits(me, t) {
  return !ledges().length || !sought(me, t) || me.seek.top !== null;
}
// Whether a wall run at t can start: once the height it leaps from is found
function wallrunReady(me, t) {
  if (!ledges().length || !t.W) return true;
  if (!sought(me, t)) seekLeap(me, t, nearWall(me), me.alt + CLIMB * rand(0.35, CLIMB_MAX));
  return stepSeek(me) > 0;
}
const CLIMB = 440;                 // How fast a wall run goes up the wall
const CLIMB_STEP = CLIMB / 60;     // The same, a step
const LEAP_GAP = 2 * CLIMB_STEP;   // How far apart the heights it may leap from are
const CLIMB_MAX = 0.75;            // The longest a wall run climbs, in seconds
const LEAP_TURN = 0.25;            // The seconds a leap that hits loses at most on its way round to the target
const LEAP_STEPS = 40;             // The most steps of leaps tried ahead in a step of the fight
const LEAP_TRIES = 12;             // The most heights tried for a wall run
const SEEK_NEAR = 60;              // How far its target may move before the height is looked for again
const SEEK_OLD = 0.4;              // How long a look is kept for a run to start, in seconds
const SEEK_AGAIN = 3;              // How long after none was found it is looked for again
const LOOK_NEAR = 90;              // How near the wall a runner looks at its leap again
const LOOK_AGAIN = 10;             // How many steps before its leap a wall runner looks at it again
const TURNED = 12;                 // The steps of a climb after which the body is turned to the wall, its feet in stride
const LEAP_CLEAR = 4;              // How far a target that turns as it is passed can move a leap toward a ledge
const LEAP_GRAZE = 2;              // How much deeper than a graze a leap must hit to count
function u_wallrun(f, dt) {
  const md = f.md, m = f.move, t = f.target;
  if (md.ph === 'run') {
    if (md.dir === undefined) md.dir = f.x < worldW / 2 ? -1 : 1;
    f.facing = md.dir; f.vx = md.dir * 450; f.trailOn = true;
    f.runStep(dt);
    stride(f, dt);
    // One started with no height found for its leap looks for it on the way, and stops when there is none (#951)
    const looks = ledges().length && t && t.alive && t.W;
    if (looks) {
      if (!seeks(f, t, md.dir)) seekLeap(f, t, md.dir, f.alt + CLIMB * rand(0.35, CLIMB_MAX));
      // Once more near the wall, where the target is by then, from the height found first
      else if (!md.near && f.seek.top !== undefined && (md.dir < 0 ? f.x : worldW - f.x) < LOOK_NEAR) {
        md.near = true; seekLeap(f, t, md.dir, f.seek.top ?? f.alt + CLIMB * rand(0.35, CLIMB_MAX));
      }
      const top = stepSeek(f);
      if (top === null && md.near) { f.vx = 0; f.endMove(); return; }
      if (top) md.top = top;
    }
    // At the wall once the feet are, or the head and shoulders a run leans forward: those are
    // held inside the wall (#632), which at large figure sizes keeps the feet from reaching it
    const J = f.joints(), lead = md.dir > 0 ? Math.max(J.head.x, J.sh.x) - worldW : -Math.min(J.head.x, J.sh.x);
    if ((md.dir < 0 && f.x <= 16) || (md.dir > 0 && f.x >= worldW - 16) || lead > -1) {
      // It climbs for a while, or with ledges to the height found for its leap: under the one between the
      // wall and a target below its top (#422), or higher over its own (#951)
      const want = Math.max(f.alt, 1) + CLIMB * rand(0.35, CLIMB_MAX);
      md.top ??= want;
      md.ph = 'climb'; md.t0 = f.st;
      f.vx = 0; f.hover = true; f.va = CLIMB; f.alt = Math.max(f.alt, 1);
      f.rot = -Math.PI / 2;                       // Body turns sideways, feet on the wall, running upward
    }
    // A guard: a wall run is picked within 320 of a wall, which 450 a second reaches in under a
    // second, so the run ends here only if something holds it back from the wall (#691)
    if (f.st > 2.5) f.endMove();
  } else if (md.ph === 'climb') {
    f.runStep(dt);
    stride(f, dt);
    if (fxRand(0, 1) < 0.3 * dt * 60) spawnSparks(f.x, groundY(f.z) - f.alt, 'rgba(200,200,200,0.6)', 1, false);   // Per second (#593)
    // The target may have moved since: looked at again shortly before the leap, which is then made from another
    // height, or with none left it lets go of the wall
    if (!md.last && ledges().length && t && t.alive && t.W && md.top - f.alt <= LOOK_AGAIN * CLIMB_STEP) {
      md.last = true; seekLeap(f, t, md.dir, Math.max(md.top, f.alt));
    }
    if (md.last) md.top = stepSeek(f) === undefined ? md.top : f.seek.top;
    if (md.top === null) { f.hover = false; f.va = 0; f.endMove(); }
    else if (f.alt >= Math.min(md.top, maxAlt(f.z)) - 1e-6) leaveWall(f, t);
  } else {
    lerpPose(f.pose, FLYKICK, Math.min(1, dt * 20), f.pose);
    f.aura = 0.5;
    // With its target gone there is nothing to steer at: fall like any airborne fighter
    if (!t || !t.alive) { f.endMove(); return; }
    if (steerLeap(f, t, dt)) {
      f.hover = false; f.vz = 0;
      f.endMove();
      return;
    }
    if (!f.hitDone) {
      // Strikes with the foot as it is drawn, still coming round with the body (#881)
      const H = f.W.fF, P0 = md.prev || H;
      md.prev = { x: H.x, y: H.y };
      const r = f.sweepHit([P0], [H], 8, REACH.wallrun);
      if (r) {
        const [e, zone] = r;
        // While the body still turns the foot can hit a target behind it: away from the kicker on that side (#907)
        const side = sgn(e.bodyPoint().x - f.W.hip.x) || f.facing;
        f.strike(e, zone, H, { dmg: m.dmg, launch: { vx: side * 720, va: 320 }, big: true }, side);
        f.hitDone = true; f.hover = false; f.vz = 0; f.va = 320; f.vx = -side * 120;
        f.endMove();
      }
    }
  }
}

// ---- Spells ----
function u_fireball(f, dt) {
  const md = f.md, t = f.target;
  const ledge = castFooting(f);
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 700 * dt);
  if (md.ph === 'charge') {
    f.aura = 0.8;
    const R = REACH.fireball, [pose, hand] = R.aims[0];
    lerpPose(f.pose, pose, Math.min(1, dt * 12), f.pose);
    if (!md.chargeSfx) { md.chargeSfx = true; sfx('charge', f.x, 0.6); }
    if (f.st >= 0.4 && f.W) {
      md.ph = 'throw'; md.t0 = f.st;
      const s = f.castShot(hand ? f.W[hand] : mid(f.W.hF, f.W.hB), 'fire', f.move.speed, R.spread);
      sfx('fire', f.x);
      f.warn(9999, false, false, [shotPath(s)]);
    }
  } else {
    lerpPose(f.pose, FIRE, Math.min(1, dt * 20), f.pose);
    if (f.st - md.t0 > 0.35) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

function u_ice(f, dt) {
  const md = f.md, t = f.target;
  const ledge = castFooting(f);
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 700 * dt);
  if (md.ph === 'cast') {
    const R = REACH.ice, [pose, hand] = R.aims[0];
    lerpPose(f.pose, pose, Math.min(1, dt * 18), f.pose);
    if (f.st >= 0.2 && f.W) {
      md.ph = 'throw'; md.t0 = f.st;
      const s = f.castShot(f.W[hand], 'ice', f.move.speed, R.spread);
      sfx('freeze', f.x, 0.7);
      f.warn(9999, false, false, [shotPath(s)]);
    }
  } else {
    lerpPose(f.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
  f.keepOnLedge(ledge, dt);
}

// The bolt ends at the floor or at the first platform top over it, which stops it (issue #174)
function boltEnd(f) {
  const md = f.md;
  // The highest top over it: the surface under a point above the top of the screen
  const s = surfaceUnder(md.x, md.z, -Infinity);
  md.ledge = isFloor(s) ? null : s; md.gy = topY(s, md.z);
}
function u_lightning(f, dt) {
  const md = f.md, m = f.move, t = f.target, ledge = f.standingLedge(), R = REACH.lightning;
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(ledge, dt);
  if (md.ph === 'cast') {
    lerpPose(f.pose, CALL, Math.min(1, dt * 14), f.pose);
    f.aura = 0.6;
    if (f.st >= R.mark) {
      if (!t || !t.alive) { f.endMove(); return; }
      // Mark where the target will be when the bolt falls there, lead seconds later (#669, #750)
      md.ph = 'mark'; md.x = aheadX(t, R.lead); md.z = t.z;
      boltEnd(f);
      md.mark = addFx({ type: 'mark', x: md.x, y: md.gy, z: md.z, dur: 0.6, col: ELEMENT.bolt }); md.markX = md.x;
    }
  } else if (md.ph === 'mark') {
    lerpPose(f.pose, CALL, Math.min(1, dt * 14), f.pose);
    f.aura = 0.8;
    if (f.st >= R.strike) {
      md.ph = 'rec'; md.t0 = f.st;
      // Found again as it falls: platforms turned off or a resize since the mark move it (issue #390).
      // It falls as far from where it was aimed as a drifting ledge (#673) or a resize (#753)
      // carried the mark
      if (md.mark) md.x += md.mark.x - md.markX;
      boltEnd(f);
      const gy = md.gy, pts = [];
      for (let y = 0, x = md.x; y < gy; y += rand(18, 32)) { pts.push([x, y]); x = md.x + rand(-12, 12); }
      pts.push([md.x, gy]);
      addFx({ type: 'bolt', pts, dur: 0.25, col: ELEMENT.bolt });
      addFx({ type: 'flash', dur: 0.12 });
      crack(md.x, gy, 'ground', 40);
      spawnSparks(md.x, gy, ELEMENT.bolt, 14, true, 1.5);
      sfx('zap', md.x, 1.3);
      setShake(Math.max(shake, 8));
      for (const e of fighters) {
        if (!isEnemy(f, e) || !e.hittable || !e.W || Math.abs(e.x - md.x) > R.radius || Math.abs(e.z - md.z) > R.depth) continue;
        if (md.ledge && groundY(e.z) - e.alt > gy + 0.5) continue;   // Under the platform that stopped it
        f.strike(e, 'head', e.bodyPoint(),
          { launch: { vx: (e.x >= md.x ? 1 : -1) * 150, va: 420 }, big: true, unblockable: true });
      }
    }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 8), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
  }
}

// Whether surface s is still there: a new layout of the ledges makes new ones (layoutPlatforms)
const stands = s => isFloor(s) || ledges().includes(s);
// The whirlwind (#1131). Its column of wind is an effect that lasts as long as its caster keeps it up (keepFx), and
// the body in it is held as one lifted overhead is (uphold): it falls as soon as the caster does anything else
function u_whirlwind(f, dt) {
  const md = f.md, t = f.target, R = REACH.whirlwind;
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(f.standingLedge(), dt);
  if (md.ph === 'cast') {
    if (t && t.alive) f.facing = sgn(t.x - f.x);
    f.aura = 0.6;
    lerpPose(f.pose, CHARGE, Math.min(1, dt * 12), f.pose);
    if (f.st < R.cast) return;
    const on = surfaceOf(f), x = placeOn(on, f.x + f.facing * R.from), y = topY(on, f.z);
    Object.assign(md, { ph: 'blow', on, left: R.far, wind: addFx({ type: 'wind', x, y, z: f.z, h: 0, col: ELEMENT.wind, dur: 1 }) });
    sfx('gust', x);
    f.warn(R.far, false, false, [{ O: { x, y: y - 45 }, E: { x: placeOn(on, x + f.facing * R.far), y: y - 45 } }]);
  } else if (md.ph === 'rec') {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 8), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
    return;
  } else {
    // The caster stirs the air with both arms
    f.aura = 0.6;
    const p = Object.assign(SPOSE, WARD), a = f.st * 16;
    p.aF += Math.sin(a) * 0.4; p.aB = p.aF - 0.3; p.eB = p.eF + 0.3 + Math.cos(a) * 0.3;
    lerpPose(f.pose, p, Math.min(1, dt * 20), f.pose);
    if (!stands(md.on) || !(md.ph === 'blow' ? blow(f, dt) : whirl(f, dt))) { md.held = null; md.ph = 'rec'; md.t0 = f.st; return; }
  }
  const w = md.wind;
  w.y = topY(md.on, w.z);
  w.h = Math.min(WIND_H, roomUnder(w.y, w.x, WIND_HALF, WIND_SLOPE) - WIND_CLEAR);
  keepFx(w);
}
const WIND_H = 125;       // The height of the column of wind, less under a ledge
const WIND_HALF = 36;     // Half its width at the top, its sway with it (fx_wind)
const WIND_CLEAR = 24;    // How far its height is under a ledge's top: the ledge is drawn 6.5 deep, the top ring goes 12 higher, and one that
                          // drifts comes 5 lower while the wind fades
const WIND_SLOPE = 2;     // How much lower it is for each unit nearer to a ledge's end (#1137): so its speed sets how fast its height changes
const WHIRL_UP = 105;     // How high it takes a body's hip,
const WHIRL_SECS = 0.7;   // in how many seconds,
const WHIRL_TURN = 3 * Math.PI;   // and how far round it turns it on the way
// The wind runs on along its surface. Whether it goes on: not past the surface's end or its own reach, nor through a crate or a barrel
function blow(f, dt) {
  const md = f.md, w = md.wind, R = REACH.whirlwind, dir = f.facing, step = f.move.speed * dt, x = w.x + dir * step, y = w.y - 14;
  const hit = props.length && propOnPath({ x: w.x, y }, { x: x + dir * R.radius, y }, w.z);
  if (hit) hitProp(hit.p, 1, dir);
  if (hit || !fits(md.on, x) || (md.left -= step) < 0) return false;
  let best = null, near = step + R.radius;
  for (const e of fighters) {
    const d = (e.x - w.x) * dir;
    if (!isEnemy(f, e) || !e.hittable || d < -R.radius || d > near || Math.abs(e.z - w.z) > R.depth || heightOver(md.on, e) > R.height) continue;
    best = e; near = d;
  }
  w.x = x;
  // It holds whom its hit does not leave behind a guard (landHit)
  if (best) { f.strike(best, 'body', best.bodyPoint(), { hold: true, lifts: true }); md.ph = 'whirl'; md.t0 = f.st; }
  return true;
}
// Turns the body it holds round and up, and at the top throws it out. Whether it still holds it. Under a ledge it goes only as high
// as there is room, as a lifted body does (carry())
function whirl(f, dt) {
  const md = f.md, w = md.wind, e = md.held, th = e && e.th;
  if (!th || th.by !== f || roundOver) return false;
  const u = Math.min(1, (f.st - md.t0) / WHIRL_SECS);
  w.x = approach(w.x, clamp(w.x, LIFT_HALF, worldW - LIFT_HALF), f.move.speed * dt);
  const top = Math.min(th.hy0, Math.max(w.y - WHIRL_UP, ceilingOver(w.y, w.x - LIFT_HALF, w.x + LIFT_HALF) + 10, 50));
  th.hx = th.hx0 + (w.x - th.hx0) * Math.min(1, u * 5); th.hy = th.hy0 + (top - th.hy0) * ease(u);
  e.alt = Math.max(0, groundY(e.z) - w.y); e.rot = th.rot0 + WHIRL_TURN * u;
  lerpPose(e.from, TUMBLE, Math.min(1, u * 5), e.pose);
  if (u < 1) return true;
  e.slip(f.facing * 380, 240);
  e.rotV = Math.abs(e.rotV);   // On round the way the wind turned it: a launch takes its way from how the body is tipped (#1137)
  return false;
}

// The stone spikes (#1131): cracks run out from the caster's fist to where its target will be, and the spikes come up there one after
// another. They stand and crumble by themselves (fx_spike); each hits as it comes up
function u_spikes(f, dt) {
  const md = f.md, t = f.target, R = REACH.spikes;
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(f.standingLedge(), dt);
  if (md.ph === 'cast') {
    if (t && t.alive) f.facing = sgn(t.x - f.x);
    f.aura = 0.6;
    lerpPose(f.pose, f.st < R.strike - 0.1 ? CALL : POUND, Math.min(1, dt * (f.st < R.strike - 0.1 ? 14 : 30)), f.pose);
    if (f.st < R.strike) return;
    if (!t || !t.alive) { f.endMove(); return; }
    // at: where on the surface the middle one comes up, from its end, as a ledge may drift meanwhile, in the target's depth
    const on = surfaceOf(f);
    Object.assign(md, { ph: 'run', t0: f.st, on, z: t.z, at: aheadX(t, R.lead) - span(on)[0], cracks: 0, up: 0, hit: new Set() });
    sfx('boom', f.x); setShake(Math.max(shake, 6));
    f.warn(Math.max(Math.abs(t.x - f.x), spikeRow(f).mid) + 40, false, true);
  } else if (md.ph === 'run') {
    lerpPose(f.pose, POUND, Math.min(1, dt * 30), f.pose);
    if (!stands(md.on)) { md.ph = 'rec'; md.t0 = f.st; return; }
    const T = f.st - md.t0, row = spikeRow(f), x = f.x + f.facing * row.mid, to = placeOn(md.on, x), y = topY(md.on, md.z), from = f.x + f.facing * 24, y0 = topY(md.on, f.z);
    for (; md.cracks < CRACKS && T >= R.lead * md.cracks / CRACKS; md.cracks++) {
      const k = md.cracks / CRACKS, cx = from + (to - from) * k, cy = y0 + (y - y0) * k;
      crack(cx, cy, 'ground', 22); spawnSparks(cx, cy, ELEMENT.stone, 3, true);
    }
    for (; md.up < R.count && T >= R.lead + md.up * R.gap; md.up++) spikeUp(f, x + f.facing * R.step * (md.up - (R.count - 1) / 2), y, md.up ? 0 : row.moved);
    if (md.up === R.count) { md.ph = 'rec'; md.t0 = f.st; }
  } else {
    if (f.st - md.t0 > 0.1) lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    if (f.st - md.t0 > 0.35) f.endMove();
  }
}
const CRACKS = 4;   // How many cracks lead to the spikes
const SPIKE_HALF = 9;   // Half a spike's width (fx_spike)
// The row of spikes: how far ahead of the caster its middle is, and how much farther that is than the place of the target. It is moved
// on so that the first comes up clear of the caster, whose head hangs over its fist, where the target has come close or behind (#1138)
function spikeRow(f) {
  const md = f.md, R = REACH.spikes, at = (span(md.on)[0] + md.at - f.x) * f.facing;
  const head = (poseJoint(f, POUND, 'head').x - f.x) * f.facing;
  const mid = Math.max(at, head + L.head + SPIKE_HALF + R.step * (R.count - 1) / 2);
  return { mid, moved: mid - at };
}
// back: how much farther it strikes back toward the caster. The first of a row that was moved on strikes as far back as it would have
// before, or it would miss the target that stands there. It does so too where a wall or a ledge's end leaves no room for the stone
// itself: the ground breaks there, or nothing would meet a target with its back to a wall (#1138)
function spikeUp(f, at, y, back) {
  const md = f.md, R = REACH.spikes, dir = f.facing;
  const room = fits(md.on, at), x = placeOn(md.on, at);
  if (!room && !back) return;
  if (room) addFx({ type: 'spike', x, y, z: md.z, n: md.up, dur: 0.95 });
  debris(x, y, 3, 0, groundY(md.z)); sfx('wall', x, 0.5);
  for (const e of fighters) {
    if (md.hit.has(e) || !isEnemy(f, e) || !e.hittable || e.aloft() || surfaceOf(e) !== md.on || Math.abs(e.z - md.z) > R.depth) continue;
    const d = (e.x - at) * dir;
    if (d > R.radius || d < -R.radius - back || (e.x - f.x) * dir < 0) continue;
    md.hit.add(e);
    f.strike(e, 'body', { x: e.x, y: y - 30 }, { launch: { vx: dir * 90, va: 480 }, big: true, unblockable: true });
  }
}

function u_shield(f, dt) {
  // Faces the attacker it was raised against, which need not be its own target
  const md = f.md, t = md.from && md.from.alive ? md.from : f.target, ledge = f.standingLedge();
  f.vx = approach(f.vx, 0, 700 * dt);
  f.keepOnLedge(ledge, dt);
  if (md.ph === 'up') {
    if (t && t.alive && Math.abs(t.x - f.x) > 1) f.facing = sgn(t.x - f.x);
    lerpPose(f.pose, WARD, Math.min(1, dt * 20), f.pose);
    if (!md.upSfx) { md.upSfx = true; sfx('shield', f.x, 0.6); }
    if (f.st >= (md.hold || SHIELD_UP)) { md.ph = 'rec'; md.t0 = f.st; }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 10), f.pose);
    // A broken shield stays until the rest of the fan that broke it has come (a blast fires for a while)
    if (f.st - md.t0 > 0.2 && !fanComing(md.fan, f)) f.endMove();
  }
}

// Each special's function by its type (updAttack); a held item's throw is with the items (items.js)
const SPECIAL_RUN = {
  beam: u_beam, blast: u_blast, barrage: u_barrage, rising: u_rising, dive: u_dive, slam: u_slam,
  teleport: u_teleport, wallrun: u_wallrun, fireball: u_fireball, lightning: u_lightning, ice: u_ice,
  whirlwind: u_whirlwind, spikes: u_spikes, chain: u_chain, flash: u_flash,
  shield: u_shield, shuriken: u_shuriken, clones: u_clones, smoke: u_smoke, substitute: u_substitute,
  boomerang: u_throw, bomb: u_throw
};
// The specials that go by what the others do in the step: those that strike a body themselves, not with a
// shot, and the shield, which waits for the fan that broke it. They take the step after the others who are
// not free to choose, so whom they find does not go by who in the list had moved (update(), main.js)
const LATE = new Set(['beam', 'barrage', 'rising', 'dive', 'slam', 'wallrun', 'lightning', 'clones', 'shield', 'whirlwind', 'spikes', 'chain', 'flash']);

export { INIT_PHASE, SPECIAL_RUN, LATE, keepChains, wallrunFits, wallrunReady, newLeapSteps, homeDepth };
