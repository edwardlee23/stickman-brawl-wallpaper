// An energy blast turns its caster to a target that crosses over and could fire in the same step: the shot
// left from the hand of the body turned round, while the drawn body had yet to turn, up to 82 away
// (issue #924). Runs the modules in a sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

test('each shot of a blast leaves the drawn hand while its target crosses over (#924)', () => {
  // The target crosses at every step of the volley once
  for (let cross = 0; cross < 48; cross++) {
    const { game } = loadMain({ random: 0.5 });
    const [a, b] = game.fighters, shots = [];
    const push = game.shots.push;
    game.shots.push = function (...s) { shots.push(...s.filter((x) => x.owner === a).map((x) => ({ x: x.x, y: x.y }))); return push.apply(this, s); };
    const hold = (x) => Object.assign(b, { x, z: 0, vx: 0, vz: 0, cool: 99, retarget: 99, target: null, state: 'idle', evade: 0 });
    for (let i = 0; i < 30; i++) { hold(640); Object.assign(a, { x: 560, z: 100, vx: 0, vz: 0, facing: 1, cool: 99, retarget: 99, target: b, state: 'idle' }); game.update(DT); }
    a.startMove(game.MOVE_BY.blast, true);
    let n = 0;
    for (let i = 0; i < 90 && a.move; i++) {
      hold(i >= cross ? 500 : 640); game.update(DT);
      for (; n < shots.length; n++) {
        const H = a.V[n % 2 ? 'hB' : 'hF'], off = Math.hypot(shots[n].x - H.x, shots[n].y - H.y);
        assert.ok(off <= 10, 'crossed at step ' + cross + ': shot ' + (n + 1) + ' left ' + off.toFixed(1) + ' from the hand');
      }
    }
    assert.equal(n, 6, 'crossed at step ' + cross + ': shots fired');
  }
});
