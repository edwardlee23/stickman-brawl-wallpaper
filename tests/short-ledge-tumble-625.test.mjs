// A body knocked tumbling onto a ledge shorter than a lying body's hip is from its feet (a side
// ledge at large figure sizes on a portrait screen, #633), beside a side wall: lying on it, the
// body slid off the ledge's far end at once, as the wall left no room past the near one, and its
// hip crossed the whole ledge in one step, past a body length (the soak's jump rule). Found by the
// soak with Moving platforms on (#625); the ledges were the same without it. The body now falls
// past such a ledge to the floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { hipStep, TOL } from './soak.mjs';

const DT = 1 / 60;

test('a body tumbling onto a short side ledge by the wall does not jump a body length (#625)', () => {
  let worst = 0, what = '';
  for (const rot of [1.7, 3.1, 4.5]) for (const x of [166, 170, 173.5]) for (const vx of [-60, 60]) for (const va of [-120, -400]) {
    // 504 x 1408: a side ledge 43 long, 19 from the right wall
    const { game } = loadMain({ search: '?count=2&mode=ffa', width: 504, height: 1408, seed: 1, look: false, properties: { platforms: { value: true } } });
    const p = game.platforms.find(q => q.x0 > game.worldW / 2);
    assert.ok(p.x1 - p.x0 < 44 && game.worldW - p.x1 < 25, 'the right ledge is ' + (p.x1 - p.x0).toFixed(1) + ' long');
    const [a, b] = game.fighters;
    Object.assign(b, { x: 30, z: 0, alt: 0, state: 'hit', st: 0, dur: 999, hp: 1e6 });
    Object.assign(a, { x, z: 20, va: 0, vx: 0, hp: 1e6, facing: 1, state: 'idle' });
    a.alt = game.groundY(20) - p.y + 4;
    a.launch(vx, 0); Object.assign(a, { rot, rotV: 0, va, vx });
    a.W = a.joints();
    for (let i = 0; i < 60; i++) {
      const was = { J: { hip: { ...a.W.hip } }, state: a.state, move: a.move, vx: a.vx, va: a.va };
      game.update(DT);
      b.st = 0;
      const d = hipStep(a, was, []);
      if (d !== null && d > worst) { worst = d; what = 'rot ' + rot + ', x ' + x + ', vx ' + vx + ', va ' + va + ', ' + was.state + '->' + a.state; }
    }
  }
  assert.ok(worst <= TOL.jump, 'the hip moved ' + worst.toFixed(1) + ' past its speed in a step (' + what + ')');
});
