// Turning Items off turns a staff strike under way into the bare move at the same time in it: the body
// jumped into the middle of the kick, a handstand's upside down (issue #925). It is eased now.
// Runs the modules in a sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

for (const id of ['bananeira', 'aubatido', 'sidekick']) test('Items turned off in the staff form of a ' + id + ' eases the body into the bare move (#925)', () => {
  for (const at of [0.1, 0.2, 0.3]) {
    const { game, window } = loadMain({ random: 0.5, properties: { items: { value: true } } });
    const [a, b] = game.fighters;
    const hold = () => Object.assign(b, { x: 900, z: 0, vx: 0, cool: 99, retarget: 99, state: 'idle' });
    for (let i = 0; i < 30; i++) { hold(); Object.assign(a, { x: 500, z: 80, vx: 0, vz: 0, facing: 1, cool: 99, retarget: 99, target: b, state: 'idle' }); game.update(DT); }
    a.held = { kind: 'staff', n: 3 };
    a.startMove(game.withStaff(a, game.MOVE_BY[id]), true);
    while (a.st < at) { hold(); game.update(DT); }
    const was = a.V;
    window.wallpaperPropertyListener.applyUserProperties({ items: { value: false } });
    assert.equal(a.move.id, id);
    hold(); game.update(DT);
    for (const [k, most] of [['head', 25], ['hip', 15], ['fF', 45], ['fB', 45]]) {
      const d = Math.hypot(a.V[k].x - was[k].x, a.V[k].y - was[k].y);
      assert.ok(d <= most, 'off at ' + at + ': ' + k + ' moved ' + d.toFixed(0) + ' in one step');
    }
  }
});
