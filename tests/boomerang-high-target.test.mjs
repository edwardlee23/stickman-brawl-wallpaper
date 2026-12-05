// Runs main.js in a sandbox with a stubbed canvas and window, and checks that a boomerang
// thrown at a target high in the air stays on the screen and comes back at every figure size
// (issue #348). The throw aims at the target's body, up to 1 rad upward, and flies about 300 px
// out; on the short world of a large figure size that line left the top of the screen, where
// the boomerang burst and its thrower lost it. A target that high is out of the boomerang's reach,
// so the fighter no longer throws at it of its own accord (#626): the test throws it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const FIG_TOP = 110;   // As in main.js: the jump ceiling is groundY(z) - FIG_TOP

function load(size) {
  // A fixed Math.random of 0.99 turns off the random jumps, dashes and blocks
  const { game, window } = loadMain({ random: 0.99, properties: { figurescale: { value: size } }, expose: 'window.__B = BOOMERANG;' });
  game.B = window.__B;
  game.cfg.items = true;
  // With no move style on, the thrower picks no move of its own, so it throws as soon as it can
  for (const k in game.cfg.styles) game.cfg.styles[k] = false;
  return game;
}

// a, on the floor, throws at e, gap away and held at its jump ceiling; once the boomerang is
// out, e moves out of its way (as a dodge or smoke escape would). Returns the least y the
// boomerang reached and how it ended.
function throwHigh(size, gap) {
  const game = load(size);
  const [a, e] = game.fighters;
  Object.assign(a, { x: 150, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, state: 'idle', cool: 0, retarget: 99, target: e, hp: 100 });
  a.W = a.joints();
  a.held = { kind: 'boomerang' };
  let s = null, x0 = a.x, minY = Infinity, minD = Infinity;
  for (let t = 0; t < 5; t += 1 / 60) {
    if (!s) {
      Object.assign(e, { x: 150 + gap, z: 50, alt: game.groundY(50) - FIG_TOP, va: 0, vx: 0, vz: 0, facing: -1,
        state: 'hit', st: 0, dur: 99, hp: 100, cool: 99, target: a });
      e.W = e.joints();
    }
    if (!s && a.state !== 'attack') { a.facing = 1; a.startMove(game.B, true); }
    game.update(1 / 60);
    if (!s) {
      s = game.shots.find(q => q.kind === 'boomerang');
      if (s) { x0 = a.x; e.z = 5; e.x = 450; }
      continue;
    }
    if (a.state !== 'attack') { a.x = x0; a.vx = 0; a.cool = 99; }
    minY = Math.min(minY, s.y);
    if (s.age > 1 && a.W) minD = Math.min(minD, Math.hypot(a.W.hF.x - s.x, a.W.hF.y - s.y));
    if (!game.shots.includes(s)) return { thrown: true, minY, minD, age: s.age };
  }
  return { thrown: !!s, minY, minD, age: s ? s.age : 0 };
}

test('a boomerang thrown at a target at its jump ceiling stays on screen and is caught at every figure size (#348)', () => {
  for (const size of [200, 150, 100]) {
    for (const gap of [80, 90, 100]) {
      const r = throwHigh(size, gap);
      const at = 'size ' + size + '%, gap ' + gap;
      assert.ok(r.thrown, at + ': no boomerang thrown');
      assert.ok(r.minY >= 0, at + ': the boomerang flew above the top of the screen, to y ' + r.minY.toFixed(1));
      assert.ok(r.minD < 24 && r.age < 2.6, at + ': passed ' + r.minD.toFixed(1) + ' from the hand, gone at age ' + r.age.toFixed(2));
    }
  }
});

// a, on the floor holding a boomerang, with e held still gap away at alt; steps up to a second and
// returns whether a threw it of its own accord, and whether a boomerang thrown at e (by a, or
// thrown for it) hit e
function pick(gap, alt) {
  const game = load(100);
  const [a, e] = game.fighters;
  Object.assign(a, { x: 150, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, state: 'idle', cool: 0, retarget: 99, target: e, hp: 100 });
  Object.assign(e, { x: 150 + gap, z: 50, alt, va: 0, vx: 0, vz: 0, facing: -1, state: 'hit', st: 0, dur: 99, hp: 100, cool: 99,
    hover: alt > 0, target: a });
  a.W = a.joints(); e.W = e.joints();
  a.held = { kind: 'boomerang' };
  let threw = false;
  for (let i = 0; i < 60 && !threw; i++) {
    game.update(1 / 60);
    threw = a.state === 'attack' && a.move === game.B;
  }
  if (!threw) a.startMove(game.B, true);
  let hit = false;
  for (let i = 0; i < 180 && !hit; i++) {
    Object.assign(e, { x: 150 + gap, alt, va: 0, vx: 0 });
    if (e.state !== 'hit') { e.setState('hit'); e.dur = 99; }
    game.update(1 / 60);
    hit = e.hp < 100;
  }
  return { threw, hit };
}

test('a held boomerang is thrown at a target its flight reaches, and not at one high above it (#626)', () => {
  // On the floor, 150 away: its flight passes through the body, and it is thrown
  assert.deepEqual(pick(150, 0), { threw: true, hit: true });
  // At the jump ceiling, 90 away: its flight, slowing to a stop and turning back, passes under
  // the body, so it is not thrown; thrown anyway, it misses
  const g = load(100), top = g.groundY(50) - FIG_TOP;
  assert.deepEqual(pick(90, top), { threw: false, hit: false });
});
