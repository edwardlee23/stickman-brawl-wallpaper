// The specials: beams, blasts, dives, teleports, ninjutsu and spells, one function per type
// (issue #743)
import { cfg } from './config.js';
import { clamp, approach, ease, sgn, fxRand, rand, pick, mid } from './util.js';
import {
  L, KEYS, GUARD, clonePose, lerpPose, CROUCH, AIR, CHARGE, FIRE, RISE, DIVE, SLAM_UP, SLAM_DN,
  FLYKICK, RUN, CALL, SEAL, WARD, fk
} from './skeleton.js';
import {
  SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS, BLAST_GAP, CLONES_RUSH, MOVE_BY, ELEMENT
} from './moves.js';
import {
  worldW, groundY, maxAlt, SETTLE, TURN_EASE, isEnemy, fighters, shots, shake, setShake, hitStop
} from './world.js';
import {
  isFloor, ledgeOf, surfaceOf, surfaceUnder, topY, fits, placeOn, atWall, ceilingOver
} from './platforms.js';
import { spawnSparks, addFx, crack, puff, quake } from './fx.js';
import { sfx } from './sound.js';
import { segDist, lineEnd, shotPath, WARN_PAD, REACH, poseJoint, inBand, aheadX } from './reach.js';
import { favored } from './ai.js';
import { shotLife, fanComing } from './shots.js';
import { withStaff, u_boomerang } from './items.js';
import { props, breakProp, propOnPath } from './props.js';
import { TURN_VIEW } from './motion.js';
import { colorOf } from './render.js';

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
  fireball: 'charge', lightning: 'cast', ice: 'cast', shield: 'up',
  shuriken: 'cast', clones: 'split', smoke: 'out', substitute: 'in' };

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
  f.vz = clamp((t.z - f.z) * 6, -120, 120);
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
        e.takeHit(f, m, 'body', e.bodyPoint(), { launch: { vx: d.x * 780, va: -d.y * 780 + 220 }, big: true });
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
  if (t && t.alive) f.facing = sgn(t.x - f.x);
  f.vx = approach(f.vx, 0, 600 * dt);
  const k = Math.floor(f.st / gap);
  if (k < N) {
    // Each shot from the hand of its aim, the two taking turns. The arm is out as its shot leaves:
    // the pose is the aim's in the step a shot fires, so the shot leaves from where the hand is
    // drawn, as the reach model takes it; eased out from the guard, the first shot left about 15
    // ahead of the hand (#626)
    const [pose, hand] = R.aims[k % 2], fire = k >= md.fired && f.W;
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
    if (f.st > N * gap + 0.25) f.endMove();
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
        e.takeHit(f, m, 'body', pt, { dmg: m.dmg, hold: true });
        spawnSparks(pt.x, pt.y, '#ffe28a', 4);
      }
    }
  } else if (!md.fin) {
    md.fin = true; f.ghost = false;
    f.pose = clonePose(MOVE_BY.cross.A);
    const e = frontEnemy(f, REACH.barrage.fin, REACH.barrage);
    if (e) e.takeHit(f, m, 'head', e.bodyPoint(), { dmg: m.finDmg, launch: { vx: f.facing * 720, va: 260 }, big: true });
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
        e.takeHit(f, m, 'head', f.W.hF, { launch: { vx: f.facing * 160, va: 860 }, big: true });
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
      const r = f.sweepHit(P0, H, R.pad, R);
      if (r) {
        const [e, zone] = r;
        // In the air means above the surface it stands on: a target on a ledge is launched up (#417)
        e.takeHit(f, m, zone, H, { launch: { vx: f.facing * 680, va: e.alt - e.surfaceAlt() > 30 ? -650 : 300 }, big: true });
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
        e.takeHit({ facing: sgn(e.x - gx), owner: f }, m, 'leg', { x: e.x, y: groundY(e.z) - 10 },
          { dmg: m.dmg * (1 - d / 200), launch: { vx: sgn(e.x - gx) * 330, va: 540 } });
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
      c.x = c.from + (place(gx) - c.from) * u; c.alt = ga * Math.sin(Math.PI / 2 * u);
      c.fac = u > 0.5 ? gf : 1;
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
        // behind this fighter, the target is not hittable (#643), so the loop stops there.
        let log = false;
        for (const c of md.clones) {
          if (!t.hittable) break;
          const pt = t.bodyPoint();
          if (t.takeHit({ facing: c.fac * f.facing, owner: f }, m, 'body', pt, { dmg: m.dmg, hold: true }) === 'sub') log = true;
        }
        if (!log && t.hittable) t.takeHit(f, m, 'head', t.bodyPoint(), { dmg: m.dmg * 1.6, launch: { vx: f.facing * 520, va: 360 }, big: true });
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
      f.invis = false;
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

// ---- Eased turns (#803) ----
// Starts easing a turn made at once in this step of dt: from the joints of the last step, which
// were turned by angle, faced fac and were in pose, as seen from the way the body faces now
function startTurn(f, dt, angle, fac = f.drawFacing(), pose = f.pose) {
  if (!f.W) return;
  const { x, y } = f.W.hip;
  f.turn = { t: 0, x: x + f.vx * dt, y: y - f.va * dt, off: null, angle, fac, pose: clonePose(pose), time: f.time, last: null };
}
// How f was last drawn, as { rot, pose } for its facing now: part of the way through a turn being eased,
// or as the game has it
function drawnTilt(f) {
  const last = f.turn && f.turn.last;
  if (!last) return { rot: f.rot, pose: clonePose(f.pose) };
  // Faced the other way, the same body has every angle turned the other way, as in keepTilt()
  const s = last.fac * f.drawFacing() < 0 ? -1 : 1, pose = clonePose(last.pose);
  for (const k of KEYS) pose[k] *= s;
  return { rot: last.a * s, pose };
}
// The joints of a body that a change of a wall run's phase, or the end of a spin at a side wall,
// turned round and pushed in from the wall in one step, in place of its own joints J (in pose):
// its hip, its turn, its facing and its pose ease to them over TURN_EASE seconds (#803). The hip
// keeps its distance from J's, so the body goes on at its own speed meanwhile. As in settled(),
// only the joints the step keeps, and draws, are eased: a wall run's leap aims and lands its kick by its own
function turned(f, J, pose) {
  const from = f.turn;
  if (!from) return J;
  // A throw, a launch or a hit in the middle of a turn moves the hip and turns the body at once,
  // and the rest of the old turn, added on top, put it past the wall: a new one starts there, from
  // how the last step drew the body (#813)
  const dt = f.time - from.time, last = from.last;
  if (last && last.state !== f.state) {
    const a = last.a - f.rot;   // The short way round: a tumble's rot goes on past a whole turn (#848)
    Object.assign(from, { t: 0, off: null, angle: Math.atan2(Math.sin(a), Math.cos(a)), fac: last.fac, pose: last.pose,
      x: f.W.hip.x + f.vx * dt, y: f.W.hip.y - f.va * dt });
  }
  if (!from.off) from.off = { x: from.x - J.hip.x, y: from.y - J.hip.y };
  const v = 1 - from.t / TURN_EASE, P = lerpPose(pose, from.pose, v, {}), K = fk(P);
  const now = f.drawFacing(), fac = now + (from.fac - now) * v;
  const a = f.rot + from.angle * v, c = Math.cos(a), s = Math.sin(a);
  // The game's joints, taken first in each step, and not the drawn ones after them
  if (!last || dt > 0) Object.assign(from, { time: f.time, last: { state: f.state, a, fac, pose: P } });
  // Inside the walls: a body flying at one stops there while the rest of the distance is still to go
  const hx = clamp(J.hip.x + from.off.x * v, 0, worldW), hy = J.hip.y + from.off.y * v, S = {};
  for (const k in K) {
    const lx = K[k].x - K.hip.x, ly = K[k].y - K.hip.y;
    S[k] = { x: hx + fac * (lx * c - ly * s), y: hy + lx * s + ly * c };
  }
  // Kept off its surface and inside the walls as its own joints are (place(), headInWalls())
  const fy = groundY(f.z) - f.surfaceAlt(), dx = f.wallLean(S);
  let lift = 0;
  for (const k in S) lift = Math.max(lift, S[k].y - Math.max(fy - (k === 'head' ? L.head : 1.5), J[k].y));
  for (const k in S) { S[k].x += dx; S[k].y -= lift; }
  return S;
}

// For a throw or a click blast, which ends a turned body's move and stands it upright or turns it
// round: called before it, returns what to call after it, which goes on from how the last step
// drew the body (#819). A launched body keeps its turn, and tumbles about where its hip was; the
// rest is eased. An upright body is left alone. Taken from the drawn joints, as a landing (settled())
// or a climb's start may still be easing its turn
function keepTilt(f) {
  const { W, rot } = f, fac = f.drawFacing();
  // A body settling from a landing is drawn on the way to the pose it has (#848)
  const pose = f.settle && f.state === 'down' && f.st < SETTLE ? lerpPose(f.settle.pose, f.pose, f.st / SETTLE, {}) : drawnTilt(f).pose;
  return () => {
    if (!rot || !W) return;
    if (f.state === 'launched') {
      f.rot = rot; f.x = W.hip.x;
      f.alt = Math.max(f.alt, groundY(f.z) - 14 - W.hip.y);   // Never lower: a body lying on a ledge stays over it
    }
    // Faced the other way, the same body has every angle of its pose turned the other way (#803)
    const now = f.drawFacing();
    if (now !== fac) for (const k of KEYS) pose[k] = -pose[k];
    const J = fk(pose), a = Math.atan2(W.sh.y - W.hip.y, now * (W.sh.x - W.hip.x)) - Math.atan2(J.sh.y - J.hip.y, J.sh.x - J.hip.x) - f.rot;
    startTurn(f, 0, Math.atan2(Math.sin(a), Math.cos(a)), now, pose);   // The short way round
    f.retake();
  };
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
function u_wallrun(f, dt) {
  const md = f.md, m = f.move, t = f.target;
  if (md.ph === 'run') {
    if (md.dir === undefined) md.dir = f.x < worldW / 2 ? -1 : 1;
    if (md.from === undefined) md.from = f.facing;
    f.facing = md.dir; f.vx = md.dir * 450; f.trailOn = true;
    f.runStep(dt);
    const p = Object.assign(SPOSE, RUN);
    p.lF += Math.sin(f.walk) * 0.7; p.lB -= Math.sin(f.walk) * 0.7;
    lerpPose(f.pose, p, Math.min(1, dt * 20), f.pose);
    // At the wall once the feet are, or the head and shoulders a run leans forward: those are
    // held inside the wall (#632), which at large figure sizes keeps the feet from reaching it
    const J = f.joints(), lead = md.dir > 0 ? Math.max(J.head.x, J.sh.x) - worldW : -Math.min(J.head.x, J.sh.x);
    if ((md.dir < 0 && f.x <= 16) || (md.dir > 0 && f.x >= worldW - 16) || lead > -1) {
      md.ph = 'climb'; md.t0 = f.st; md.dur = rand(0.35, 0.75);
      // A ledge between the wall and a target below its top would catch a leap that comes down
      // over it, so the climb stops with the feet 10 below the lowest such top and the leap
      // flies under it (#422)
      md.under = -Infinity;
      if (t && t.alive) {
        const tFeet = groundY(t.z) - t.alt;
        md.under = ceilingOver(tFeet, f.x, t.x) + 10;
      }
      f.vx = 0; f.hover = true; f.va = 440; f.alt = Math.max(f.alt, 1);
      f.rot = -Math.PI / 2;                       // Body turns sideways, feet on the wall, running upward
      // From upright, over a few steps (#803), and from the facing it had, if the run was too short to
      // turn round in (#848): worked out as stepFace() does, as the fight reads nothing of the drawn body
      startTurn(f, dt, Math.PI / 2, approach(md.from, md.dir, (f.st - dt) * 2 / TURN_VIEW));
    }
    // A guard: a wall run is picked within 320 of a wall, which 450 a second reaches in under a
    // second, so the run ends here only if something holds it back from the wall (#691)
    if (f.st > 2.5) f.endMove();
  } else if (md.ph === 'climb') {
    f.runStep(dt);
    const p = Object.assign(SPOSE, RUN);
    p.lF += Math.sin(f.walk) * 0.7; p.lB -= Math.sin(f.walk) * 0.7;
    lerpPose(f.pose, p, Math.min(1, dt * 20), f.pose);
    if (fxRand(0, 1) < 0.3 * dt * 60) spawnSparks(f.x, groundY(f.z) - f.alt, 'rgba(200,200,200,0.6)', 1, false);   // Per second (#593)
    if (f.st - md.t0 > md.dur || f.alt >= maxAlt(f.z) || groundY(f.z) - f.alt <= md.under) {
      const was = drawnTilt(f);
      md.ph = 'leap'; f.rot = 0; f.hover = false; md.prev = null;
      f.facing = -md.dir;
      f.hover = true; md.t0 = f.st;
      f.va = 0; f.vx = f.facing * 700;
      // Kick off the wall aimed at the target, not level: turning at 3 rad/s, a level leap
      // flies past a target near the wall and lands behind it (#530). At most 1.5 rad off
      // level, so it still leaves the wall
      f.pose = clonePose(FLYKICK);
      aimKick(f, t, 1.5, 1, f.joints());
      // From sideways, or as far as a short climb had turned it (#848), the head away from the wall it
      // now has behind it. Every key of a pose is an angle, so the climb's pose with each one turned
      // the other way is the same body facing back (#803)
      for (const k of KEYS) SPOSE[k] = -was.pose[k];
      startTurn(f, dt, -was.rot, f.facing, SPOSE);
    }
  } else {
    lerpPose(f.pose, FLYKICK, Math.min(1, dt * 20), f.pose);
    f.aura = 0.5;
    // With its target gone there is nothing to steer at: fall like any airborne fighter
    if (!t || !t.alive) { f.endMove(); return; }
    // The kicking foot, where it is once the turn off the wall is through: eased with the body, it
    // trailed the leap and missed targets near the wall (#803)
    const J = f.turn ? f.joints() : f.W, foot = J.fF;
    // Steered by the kicking foot, which leads the body by most of a leg: aimed from the leg's
    // middle, a leap that comes down steeply on a target near the wall put the foot past it (#530)
    aimKick(f, t, 3, dt, J);
    // Steering upward at a target that cannot be hit means the leap has missed (#261, as #215
    // for the dive): stop climbing and fall like any airborne fighter.
    if (f.va > 0 && !t.hittable) {
      f.va = 0; f.hover = false; f.vz = 0; f.endMove(); return;
    }
    // So does one at the top of the screen, except at a target standing on a ledge: at large
    // figure sizes the side ledges sit at or near the jump ceiling, and a target on one has its
    // body above it, in reach of a kick that flies level along the ceiling (#498)
    if (f.va > 0 && f.alt >= maxAlt(f.z) - 1) {
      if (t.aloft() || t.alt <= 0) { f.va = 0; f.hover = false; f.vz = 0; f.endMove(); return; }
      f.va = 0;
    }
    // Turns to kick back at the wall once the turn off it is through and the foot has room there. The foot
    // changes sides without striking what is between them
    if (md.back && f.facing !== md.dir && !f.turn && (md.dir < 0 ? J.hip.x : worldW - J.hip.x) > Math.abs(foot.x - J.hip.x)) {
      startTurn(f, dt, 0, f.facing);
      f.facing = md.dir; md.prev = null;
    }
    // End on landing, hitting the other wall, or flying too long
    if (!f.aloft() || f.st - md.t0 > 1.6 ||
        (f.st - md.t0 > 0.2 && atWall(f.x))) {
      f.hover = false; f.vz = 0;
      f.endMove();
      return;
    }
    if (!f.hitDone) {
      const H = foot, P0 = md.prev || H;
      md.prev = { x: H.x, y: H.y };
      const r = f.sweepHit(P0, H, 8, REACH.wallrun);
      if (r) {
        const [e, zone] = r;
        e.takeHit(f, m, zone, H, { dmg: 12, launch: { vx: f.facing * 720, va: 320 }, big: true });
        f.hitDone = true; f.hover = false; f.vz = 0; f.va = 320; f.vx = -f.facing * 120;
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
        e.takeHit(f, m, 'head', e.bodyPoint(),
          { launch: { vx: (e.x >= md.x ? 1 : -1) * 150, va: 420 }, big: true, unblockable: true });
      }
    }
  } else {
    lerpPose(f.pose, GUARD, Math.min(1, dt * 8), f.pose);
    if (f.st - md.t0 > 0.3) f.endMove();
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

// Each special's function by its type (updAttack); the boomerang's is with the items (items.js)
const SPECIAL_RUN = {
  beam: u_beam, blast: u_blast, barrage: u_barrage, rising: u_rising, dive: u_dive, slam: u_slam,
  teleport: u_teleport, wallrun: u_wallrun, fireball: u_fireball, lightning: u_lightning, ice: u_ice,
  shield: u_shield, shuriken: u_shuriken, clones: u_clones, smoke: u_smoke, substitute: u_substitute,
  boomerang: u_boomerang
};

export { INIT_PHASE, SPECIAL_RUN, startTurn, turned, keepTilt, drawnTilt };
