// A dash ends near its target (#1065): in the air it is no longer than the way to it, and in the air
// and on the ground it leaves its fighter at walking speed, where it slid on for half the width of the
// screen. Lightning's aim (aheadX, #750) follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// a, at x 300, with e standing dist to its right, doing nothing. Every roll comes out as roll: with 0.2 a
// dashes in the air, with 0.99 it starts nothing of its own
function pair(dist, state, roll) {
  const { game, window } = loadMain({ random: () => roll, look: false, expose: 'window.__in = { aheadX };' });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 300, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, hp: 1000, cool: 0, retarget: 99, target: e, evade: 0 });
  Object.assign(e, { x: 300 + dist, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, hp: 1000, retarget: 99, target: a });
  e.setState('hit'); e.dur = 99;
  a.setState(state);
  if (state === 'air') Object.assign(a, { alt: 60, va: 300 });
  for (const f of [a, e]) f.W = f.joints();
  return { game, a, e, aheadX: window.__in.aheadX };
}

for (const dist of [90, 98, 150, 400]) {
  test('a dash in the air at a target ' + dist + ' away does not fly past it (#1065)', () => {
    const { game, a, e } = pair(dist, 'air', 0.2);
    a.rushing = true;   // Left over from its last rush
    game.update(DT);
    assert.equal(a.vx, 560);
    assert.equal(a.dash, dist === 400 ? 0.25 : (dist - 40) / 560);
    assert.ok(a.trailOn && Math.abs(a.cool - 0.14) < 1e-9, 'trail ' + a.trailOn + ', it waits ' + a.cool);
    a.dj = true; a.cool = 99;
    while (a.dash > 0) game.update(DT);
    assert.equal(a.trailOn, false);
    const from = a.x;
    assert.ok(a.x < e.x, 'the dash ended ' + (a.x - e.x) + ' past the target');
    assert.equal(a.x > e.x - 60, dist < 200, 'it ended at ' + a.x + ', the target is at ' + e.x);
    assert.equal(a.vx, 110);
    for (let i = 0; i < 60; i++) game.update(DT);
    assert.ok(a.x - from < 110, 'it slid on by ' + (a.x - from));
  });
}

for (const state of ['idle', 'air']) {
  test('a dash either way (' + state + ') ends at walking speed, in the step its time is up (#1065)', () => {
    for (const way of [1, -1]) {
      const { game, a } = pair(400 * way, state, 0.99);
      Object.assign(a, { x: 600, facing: way, vx: 520 * way, dash: 2 * DT, trailOn: true, rushing: false, cool: 99 });
      a.target.x = 600 + 400 * way;
      game.update(DT);
      assert.equal(a.vx, 520 * way);
      game.update(DT);
      assert.equal(a.vx, 110 * way);
    }
  });
}

test('a rush stops where it was aimed and goes on in depth toward its target, 45 a second at most (#494)', () => {
  for (const [dz, vz] of [[8, 32], [-8, -32], [40, 45], [-40, -45]]) {
    const { game, a, e } = pair(60, 'idle', 0.99);
    e.z = a.z + dz;
    Object.assign(a, { vx: 520, dash: DT, trailOn: true, rushing: true, cool: 99 });
    a.act(DT);
    assert.equal(a.vz, vz, 'dz ' + dz);
    assert.ok(Math.abs(a.vx) <= 10, 'it goes on at ' + a.vx);
  }
});

test('lightning is aimed at one that does not dash whatever its last dash was (#1065)', () => {
  const { a, aheadX } = pair(600, 'air', 0.99);
  Object.assign(a, { vx: 250, dash: 0, rushing: false });
  const aim = aheadX(a, 0.6);
  a.rushing = true;
  assert.equal(aheadX(a, 0.6), aim);
});

// A rush out of a standoff may leave the ground, as a jump keeps the dash it starts from
for (const [state, rushing] of [['air', false], ['air', true], ['idle', false]]) {
  test('lightning is aimed at where a dash (' + state + ', rushing ' + rushing + ') leaves its fighter (#1065)', () => {
    const { game, a, aheadX } = pair(600, state, 0.99);
    Object.assign(a, { vx: 520, dash: 0.15, trailOn: true, rushing, cool: 99 });
    const aim = aheadX(a, 0.6), x = a.x;
    for (let i = 0; i < 36; i++) game.update(DT);
    assert.ok(a.x - x > 60 && a.x - x < 160, 'it went ' + (a.x - x));
    assert.ok(Math.abs(a.x - aim) < 1, 'aimed at ' + aim + ', it is at ' + a.x);
  });
}
