// Effects: sparks, cracks, impacts, clashes, dust and debris (issue #620)
import { clamp, sgn, fxRand, mid } from './util.js';
import { ELEMENT } from './moves.js';
import { groundY, sparks, fx, shake, setShake, hitStop, stats } from './world.js';
import { chipLand, crackRoom } from './platforms.js';
import { sfx } from './sound.js';
import { weather } from './weather.js';

// ---------- Effects ----------
function spawnSparks(x, y, col, n, up, speed = 1) {
  for (let i = 0; i < n; i++) {
    const a = up ? fxRand(-Math.PI * 0.95, -Math.PI * 0.05) : fxRand(0, Math.PI * 2);
    const v = (up ? fxRand(20, 90) : fxRand(60, 200)) * speed;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col });
  }
}
// Ice sparks and the freeze sound at point H, as a frozen fighter's ice breaks
function shatterIce(H) { spawnSparks(H.x, H.y, ELEMENT.ice, 12); sfx('freeze', H.x); }
const addFx = o => { o.t = 0; fx.push(o); return o; };
// Keeps the effect o of a move under way up for this step: once nobody does, whatever ended the move, it is over within
// FX_LINGER seconds (#1131). fxKept: how far from over it is, 1 while it is kept up
const FX_LINGER = 0.3;
const keepFx = o => { o.dur = o.t + FX_LINGER; };
const fxKept = o => clamp((o.dur - o.t) / (FX_LINGER - 0.04), 0, 1);
function crack(x, y, kind, size) {
  // kind: 'ground' floor crack (squashed for perspective) | 'wall' radial wall crack
  // A ground crack keeps to its surface (#989): a line stops at a ledge's end and turns back at the
  // surface's top edge, and in a ledge, seen from its edge, the lines are squashed until the longest
  // fits its thickness. On air there is nothing to crack.
  const room = kind === 'ground' ? crackRoom(x, y) : null;
  if (kind === 'ground' && !room) return;
  const STEPS = 4, LONGEST = 0.45;
  const flat = room ? Math.min(0.3, (room.bottom - room.top) / (STEPS * LONGEST * size)) : 1;
  const inRoom = (px, py) => (room ? [clamp(px, room.left, room.right), room.top + Math.abs(py - room.top)] : [px, py]);
  const lines = [];
  const n = kind === 'ground' ? 7 : 8;
  for (let b = 0; b < n; b++) {
    let a = kind === 'ground' ? (b % 2 ? 0 : Math.PI) + fxRand(-0.9, 0.9) : fxRand(0, Math.PI * 2);
    let px = x, py = y;
    const pts = [inRoom(px, py)];
    for (let s = 0; s < STEPS; s++) {
      a += fxRand(-0.6, 0.6);
      const l = size * fxRand(0.2, LONGEST);
      px += Math.cos(a) * l; py += Math.sin(a) * l * flat;
      pts.push(inRoom(px, py));
    }
    lines.push(pts);
  }
  addFx({ type: 'crack', x, y, kind, size, lines, dur: 5 });
  if (kind === 'wall') sfx('wall', x);
}
function impact(x, y, big) {
  addFx({ type: 'ring', x, y, r0: 4, r1: big ? 70 : 34, dur: big ? 0.35 : 0.22, w: big ? 3 : 2 });
  spawnSparks(x, y, '#ffe28a', big ? 18 : 10, false, big ? 1.6 : 1);
  sfx(big ? 'hitBig' : 'hit', x);
  setShake(Math.max(shake, big ? 9 : 4));
  hitStop(big ? 0.09 : 0.035);
  if (big) addFx({ type: 'focus', x, y, dur: 0.28 });
}
// Two strikes meeting in mid-air at Ha and Hb: neither lands, both fighters are knocked back
// off balance, and the meeting point bursts in white
function clash(a, b, Ha, Hb) {
  const M = mid(Ha, Hb);
  for (const f of [a, b]) {
    f.hitDone = true; f.stagger(CLASH_STAGGER, 220);
    f.rest();   // Each its own wait, or they would walk back in alike and clash again (#1067)
    if (!f.aloft()) dust(f.x, groundY(f.z) - f.alt, 3, -f.facing, 0.8);
  }
  addFx({ type: 'ring', x: M.x, y: M.y, r0: 4, r1: 46, dur: 0.3, w: 3 });
  spawnSparks(M.x, M.y, '#ffffff', 16, false, 1.4);
  sfx('hitBig', M.x, 0.8);
  setShake(Math.max(shake, 6)); hitStop(0.08);
  stats.clashes++;
}
// Clashes and parries: two strikes that meet knock both fighters back for CLASH_STAGGER s; a
// block parries PARRY_CHANCE of the martial-arts strikes it meets, which leaves the attacker
// off balance for PARRY_STAGGER s while the blocker strikes back. Strikes meet when an enemy
// warned of one answers it with its own (warn, MEET_CHANCE)
const CLASH_DIST = 16, CLASH_STAGGER = 0.3, PARRY_CHANCE = 0.35, PARRY_STAGGER = 0.4;
// A ring-out (#622): a body a shove or charge knocks off its feet goes out flat, thrown up at
// RING_VA instead of 200 to 440, so it slides out toward the wall or off its ledge; the belt
// throw swings its body out in front at BELT_THROW's speeds
const RING_VA = 120, BELT_THROW = { vx: 420, va: 300 };
const MEET_CHANCE = 0.25;   // Share of martial-arts strikes an enemy warned of meets with a strike of its own (warn)
// How far a reeling fighter moving away at speed away slides in T s: it slows at slideDrag() (520
// a second each second, more in snow) (update()) until it stops
const SLIDE_DRAG = 520, SNOW_SLIDE = 1.5;   // Snow slows a slide this many times faster (#625)
const slideDrag = () => (weather === 'snow' ? SLIDE_DRAG * SNOW_SLIDE : SLIDE_DRAG);
const reelSlide = (away, T) => {
  const D = slideDrag();
  return Math.abs(away) / D < T ? away * Math.abs(away) / (2 * D) : away * T - D / 2 * T * T;
};
// Spacing: the chance a second, while a fighter waits with its target in reach, that it backs
// off into a standoff; how far from the target's depth it circles; the speed of the rush in
const STANDOFF_RATE = 0.7, STANDOFF_DZ = 18, RUSH_SPEED = 520;
// A cloud of smoke: a few grey balls that swell and fade
function puff(x, y, size) {
  const balls = [];
  for (let i = 0; i < 7; i++) balls.push({ dx: fxRand(-14, 14) * size, dy: fxRand(-20, 20) * size, r: fxRand(8, 15) * size });
  addFx({ type: 'puff', x, y, balls, dur: 0.5 });
}
// Dust kicked up from the floor at x, y: n flat puffs that drift out toward dir (0: both
// ways), swell and settle, drawn behind the fighters
function dust(x, y, n, dir = 0, size = 1) {
  const balls = [];
  for (let i = 0; i < n; i++) {
    const d = dir || (i % 2 ? 1 : -1);
    balls.push({ dx: fxRand(-4, 4) * size, vx: d * fxRand(25, 80) * size, vy: -fxRand(6, 18) * size, r: fxRand(3, 6) * size });
  }
  addFx({ type: 'dust', x, y, balls, dur: fxRand(0.45, 0.6) });
}
// n chips of wall or floor flung from x, y toward dir (0: both ways) that fall to the floor at
// fy, or onto a platform top they come down on, and stop there
function debris(x, y, n, dir, fy) {
  const bits = [];
  for (let i = 0; i < n; i++) {
    const vx = (dir || (i % 2 ? 1 : -1)) * fxRand(40, 220), vy = -fxRand(60, 260);
    bits.push({ vx, vy, tl: chipLand(x, y, vx, vy, fy), s: fxRand(1.5, 3.5), spin: fxRand(-12, 12) });
  }
  addFx({ type: 'debris', x, y, fy, bits, dur: 0.9 });
}
const DEBRIS_G = 450;   // Half the pull on a chip, in world units a second per second
// fy: the floor under the quake, when it is on a platform at y
function quake(x, y, r, fy = y) {
  addFx({ type: 'ring', x, y, r0: 6, r1: r, dur: 0.4, w: 3, flat: true });
  crack(x, y, 'ground', r * 0.7);
  debris(x, y - 2, Math.round(r / 6), 0, fy);
  dust(x, y, 6, 0, r / 60);
  sfx('boom', x, r / 110);
  spawnSparks(x, y, 'rgba(210,210,210,0.75)', 22, true, 2);
  setShake(Math.max(shake, 10));
}

// The speeds a blast (a click, a bomb) throws a body at whose middle is dx, dy from it, at a distance d
// under its radius R: away from it, harder the closer it is
function blastThrow(dx, dy, d, R) {
  const k = 1 - d / R, uy = d ? dy / d : 0;
  return { vx: sgn(dx) * (260 + 540 * k), va: (220 + 480 * k) * Math.max(0.5 - uy, 0.3) };
}

export {
  spawnSparks, shatterIce, addFx, keepFx, fxKept, crack, impact, clash, CLASH_DIST, PARRY_CHANCE, PARRY_STAGGER,
  RING_VA, BELT_THROW, MEET_CHANCE, slideDrag, reelSlide, STANDOFF_RATE,
  STANDOFF_DZ, RUSH_SPEED, puff, dust, debris, DEBRIS_G, quake, blastThrow
};
