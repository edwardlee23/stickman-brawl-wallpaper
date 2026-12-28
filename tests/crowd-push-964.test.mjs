// Pins how fighters standing too close are kept apart (issue #964). The pushes were applied pair by
// pair with no limit on their sum, so in a crowd a body jumped 15 to 23 units sideways in one step
// and two that overlapped could swap sides. Now a body moves at most 8 in a step, half the gap kept,
// two never swap sides through it, and a crowd still opens at least as fast as it did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';
import { soak, matrix } from './soak.mjs';

const DT = 1 / 60, APART = 16, MAX = APART / 2 + 1e-9;

// Runs the code between the fighters' own moves and the props' as the fight does, and hands spread
// the fighters with where each stood before and after they were kept apart
const BEFORE = '  for (const f of fighters) f.update(dt);\n', AFTER = '  if (props.length) standClear(dt);\n';
function patch(source) {
  for (const at of [BEFORE, AFTER]) assert.equal(source.split(at).length, 2, 'main.js has one ' + JSON.stringify(at));
  return source.replace(BEFORE, () => BEFORE + '  const __from = fighters.map(f => ({ f, x: f.x, z: f.z, alt: f.alt, state: f.state }));\n')
    .replace(AFTER, () => '  (window.__spread ||= []).push(__from.map(p => ({ ...p, f: p.f.id, x1: p.f.x, z1: p.f.z })));\n' + AFTER);
}
const SOLID = new Set(['idle', 'attack', 'hit', 'block', 'frozen']);
const touch = (a, b) => SOLID.has(a.state) && SOLID.has(b.state) && Math.abs(b.x - a.x) < APART &&
  Math.abs(b.z - a.z) <= 10 && Math.abs(b.z1 - a.z1) <= 10 && Math.abs(b.alt - a.alt) <= 20;
// What one step of keeping apart did wrong: a push past the limit, or two that touched swapping sides
function wrongs(step) {
  const out = [];
  for (const [i, a] of step.entries()) {
    if (Math.abs(a.x1 - a.x) > MAX) out.push('#' + a.f + ' pushed ' + (a.x1 - a.x).toFixed(1));
    for (const b of step.slice(i + 1)) {
      if (touch(a, b) && (b.x - a.x) * (b.x1 - a.x1) < 0) out.push('#' + a.f + ' and #' + b.f + ' swapped sides');
    }
  }
  return out;
}

for (const [name, seconds] of [
  ['16f flat items all 100% landscape normal ffa steady', 27],
  ['8f flat items all 100% landscape boss ffa steady', 30],
]) {
  test('no body is pushed more than 8 in a step, and no two swap sides: ' + name + ', seed 2', () => {
    const c = matrix().find(m => m.name === name);
    assert.ok(c, 'the soak matrix has the case');
    const bad = [];
    let pushed = 0;
    soak(c, { seed: 2, seconds, stressRate: 0, only: [], patch, trace: ({ game }, step) => {
      for (const s of game.window.__spread.splice(0)) {
        if (s.some(p => p.x1 !== p.x)) pushed++;
        for (const w of wrongs(s)) bad.push('step ' + step + ': ' + w);
      }
    } });
    assert.ok(pushed > 20, 'bodies were pushed apart in ' + pushed + ' steps');
    assert.deepEqual(bad, []);
  });
}

// Fighters held flinching in place at one depth, at the given x from the middle of the floor
function crowd(xs, mode = 'ffa') {
  const { game, window } = loadMain({ search: '?count=' + xs.length + '&mode=' + mode, patch, look: false });
  const mid = game.worldW / 2;
  game.fighters.forEach((f, i) => {
    Object.assign(f, { state: 'hit', x: mid + xs[i], z: 50, alt: 0, vx: 0, vz: 0, va: 0, st: 0, dur: 999, cool: 999, retarget: 999, hp: 1000 });
    f.W = f.joints();
  });
  return { game, window, x: () => game.fighters.map(f => f.x - mid) };
}
const near = (got, want) => got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-6, 'at ' + got.map(v => v.toFixed(3)) + ', not ' + want));

test('two alone stand 16 apart after one step, the lower number on the left when they stood on one spot', () => {
  for (const [from, to] of [[[-2, 2], [-8, 8]], [[3, -3], [8, -8]], [[0, 0], [-8, 8]]]) {
    const { game, x } = crowd(from);
    game.update(DT);
    near(x(), to);
  }
});

test('one between two others stays between them, and the outer two move 8 at most a step', () => {
  const { game, x } = crowd([-1, 0, 1]);
  game.update(DT);
  near(x(), [-9, 0, 9]);
  game.update(DT);
  // Each of the four passes in a step halves the 7 the outer two still lack
  near(x(), [-16 + 7 / 16, 0, 16 - 7 / 16]);
});

// Which of two at the middle of the floor, 4 apart, are pushed, with first and second changed so.
// The step takes no time, so a body in the air is still at the height given
function pushed(second, first = {}) {
  const { game, window } = crowd([-2, 2]);
  Object.assign(game.fighters[0], first);
  Object.assign(game.fighters[1], second);
  game.update(0);
  return [...window.__spread[0].map(p => p.x1 !== p.x)];   // An array of this realm, for deepEqual
}
test('two are pushed only when both stand, near in depth and in height', () => {
  const both = [true, true], none = [false, false];
  for (const [name, want, ...how] of [
    ['9 apart in depth', both, { z: 59 }], ['12 apart in depth', none, { z: 62 }],
    ['one 20 up, in a hop', both, { alt: 20 }], ['one 23 up', none, { alt: 23 }],
    ['both 23 up, in the air', none, { alt: 23 }, { alt: 23 }], ['one lying', none, { state: 'down' }],
  ]) assert.deepEqual(pushed(...how), want, name);
});
test('teammates also spread in depth, 0.8 each from one spot, and enemies do not', () => {
  for (const [mode, dz] of [['ffa', 0], ['teams', 0.8]]) {
    const { game, window } = crowd([0, 0], mode);
    for (const f of game.fighters) f.team = 0;
    game.update(DT);
    const moved = [...window.__spread[0].map(p => p.z1 - p.z)];
    assert.ok(Math.abs(moved[0] + dz) < 1e-9 && Math.abs(moved[1] - dz) < 1e-9, mode + ': moved ' + moved.join(', ') + ' in depth');
  }
});
test('one on the floor and one on a ledge more than 20 higher are not pushed', () => {
  for (const [top, want] of [[18, true], [23, false]]) {
    const { game, window } = loadMain({ search: '?count=2&mode=ffa', patch, look: false, properties: { platforms: { value: true } } });
    const p = game.platforms[0];
    p.y = game.groundY(50) - top;
    game.fighters.forEach((f, i) => {
      Object.assign(f, { state: 'hit', x: p.x1 + (i ? 2 : -2), z: 50, alt: i ? 0 : top, vx: 0, vz: 0, va: 0, st: 0, dur: 999, cool: 999, retarget: 999 });
      f.W = f.joints();
    });
    game.update(DT);
    const [a, b] = window.__spread[0];
    assert.equal(b.x1 !== b.x, want, 'the one on the floor by a ledge ' + top + ' high');
    assert.ok(a.x1 <= p.x1, 'the one on the ledge stays on it');
  }
});

// Steps until no two of the crowd at one depth overlap by more than half a unit. With the pushes
// added up pair by pair, before #964, these crowds took 98 to 100 steps, and teams 38 to 63
function opens(mode, seed) {
  const rnd = lcg(seed);
  const { game, window } = crowd(Array.from({ length: 16 }, () => (rnd() - 0.5) * 60), mode);
  for (let step = 1; step <= 200; step++) {
    game.update(DT);
    const [s] = window.__spread.splice(0);
    assert.deepEqual(wrongs(s), [], mode + ' seed ' + seed + ' step ' + step);
    if (!s.some((a, i) => s.slice(i + 1).some(b => Math.abs(b.z1 - a.z1) <= 10 && Math.abs(b.x1 - a.x1) < APART - 0.5))) return step;
  }
  return Infinity;
}
test('a crowd of 16 on one spot opens no slower than with the pushes added up', () => {
  for (const [mode, was] of [['ffa', 98], ['teams', 38]]) {
    for (let seed = 1; seed <= 3; seed++) {
      const steps = opens(mode, seed);
      assert.ok(steps <= was, mode + ' seed ' + seed + ' took ' + steps + ' steps, not ' + was + ' or fewer');
    }
  }
});
