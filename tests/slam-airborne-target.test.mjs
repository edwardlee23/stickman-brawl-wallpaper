// Runs main.js in a sandbox with a stubbed canvas and window, then checks that a slam is not
// picked at a target its shockwave would skip (#539): the shockwave hits only those within 40
// above the slammed surface, so a target more than 40 up, now or when the slam lands, is no slam's
// target. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// a picks a move at e 400 times, 120 px away; returns how many were slams
function slams(aState, eState) {
  const { game } = loadMain({ seed: 539 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 400, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hover: false, ...aState });
  Object.assign(e, { x: 520, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hover: false, ...eState });
  for (const f of game.fighters) f.W = f.joints();
  let n = 0;
  for (let i = 0; i < 400; i++) if (game.pickMove(a, e, 120).id === 'slam') n++;
  return n;
}

const GROUND = { state: 'idle', alt: 0 }, AIR = { state: 'air', alt: 120, va: 0 };
for (const [name, me] of [['on the floor', GROUND], ['in the air', AIR]]) {
  test('a fighter ' + name + ' still picks a slam at a target standing on the floor', () => {
    assert.ok(slams(me, { state: 'idle' }) > 0);
    // Coming down fast enough to be on the floor by the time the slam lands
    assert.ok(slams(me, { state: 'air', alt: 30, va: -500 }) > 0);
  });

  test('a fighter ' + name + ' picks no slam at a target more than 40 up, now or when it lands', () => {
    for (const e of [
      { state: 'air', alt: 100, va: 0 },
      { state: 'air', alt: 45, va: 300 },
      { state: 'launched', alt: 80, va: 200 },
      { state: 'frozen', alt: 90, va: 0, dur: 2 },
      { state: 'air', alt: 20, va: 600 },   // Rising: well up by the time the slam lands
    ]) assert.equal(slams(me, e), 0, JSON.stringify(e));
  });
}
