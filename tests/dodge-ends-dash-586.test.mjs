// Pins #586: a dodge started in the middle of a dash ends the dash, as a block does (#169). The
// afterimage trail goes off, and the end of a standoff rush no longer stops the back-step or the
// depth sidestep short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

// a stands at 600 facing left; e is 55 px away in the middle of a ground dash toward it,
// a standoff rush when rushing is set. Math.random is state.fixed when set, else a seeded LCG
function dashing(rushing) {
  const state = { fixed: null };
  let s = 1;
  const { game } = loadMain({ ctx: stubContext(), random: () => state.fixed ?? (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, alt: 0, state: 'idle', facing: -1, cool: 99, hp: 1000, vx: 0, vz: 0, target: e });
  Object.assign(e, { x: 545, z: 50, alt: 0, state: 'idle', facing: 1, cool: 99, hp: 1000, vx: 520, vz: 0,
    dash: 0.22, trailOn: true, rushing, retarget: 99, target: a, evade: 0 });
  for (const f of game.fighters) f.W = f.joints();
  return { game, a, e, state };
}
const move = (game, id) => [...game.MOVES, ...game.SUPER].find(m => m.id === id);

for (const rushing of [false, true]) {
  test('#586 a fighter that dodges a jab mid-dash (rushing ' + rushing + ') stops dashing and steps back with no trail', () => {
    const { game, a, e, state } = dashing(rushing);
    state.fixed = 0.3;   // The warn roll picks a dodge (0.25 to 0.37)
    a.startMove(move(game, 'jab')); a.warnStrike();
    state.fixed = null;
    assert.ok(e.evade > 0, 'no dodge');
    assert.ok(e.dash <= 0, 'the dash is still running: ' + e.dash);
    assert.equal(e.trailOn, false, 'the afterimage trail is still on');
    const x0 = e.x;
    let trail = 0, steps = 0;
    while (e.evade > 0 && steps < 100) { game.update(1 / 120); steps++; if (e.trailOn) trail++; }
    assert.equal(trail, 0, 'the trail was on for ' + trail + ' of ' + steps + ' steps');
    // The back-step is not frozen by the end of the dash: it keeps going away from a
    assert.ok(x0 - e.x > 28, 'stepped back ' + (x0 - e.x).toFixed(1));
  });

  test('#586 a fighter that dodges a beam mid-dash (rushing ' + rushing + ') sidesteps 35 or more in depth', () => {
    const { game, a, e, state } = dashing(rushing);
    e.dash = 0.1;   // 0.1 s of the rush left
    state.fixed = 0.99;   // a's own start draws no reaction
    a.startMove(move(game, 'beam'), true);
    state.fixed = 0.3;
    a.warn(9999, false);
    state.fixed = null;
    assert.ok(e.evade > 0, 'no dodge');
    assert.ok(e.dash <= 0, 'the dash is still running: ' + e.dash);
    assert.equal(e.trailOn, false, 'the afterimage trail is still on');
    const z0 = e.z;
    for (let i = 0; i < 60; i++) game.update(1 / 120);
    assert.ok(Math.abs(e.z - z0) >= 35, 'sidestepped ' + Math.abs(e.z - z0).toFixed(1) + ' in depth');
  });
}
