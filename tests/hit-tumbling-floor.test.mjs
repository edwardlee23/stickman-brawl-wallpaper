// Runs main.js in a sandbox and checks that a plain hit, one that neither launches nor holds, on
// a tumbling body at the floor (as a hard landing leaves it, bouncing off the floor) does not stand
// it on its feet in one frame. In the air a hit on a tumbling body launches it again (aloft()); at
// the floor it set the flinch, which holds the body by its feet instead of its hip, so the hip jumped
// about 30 up: the soak test found it (#629), a sibling of #535 and #584. Math.random is stubbed,
// so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

test('#629: a plain hit on a tumbling body at the floor keeps it tumbling, with no jump', () => {
  const { game } = loadMain({ random: 0.5 });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 300, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  b.launch(-160, 300);
  // Coming down near the floor, then on it, as a hard landing leaves it bouncing off the floor
  for (let i = 0; i < 120 && (b.va > 0 || b.alt > 15); i++) { b.update(DT); b.W = b.joints(); }
  assert.equal(b.state, 'launched');
  b.alt = 0;
  b.W = b.joints();
  const hip = { ...b.W.hip }, hp = b.hp;
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint());
  assert.ok(b.hp < hp, 'the hit did not land');
  assert.equal(b.state, 'launched', 'the hit stood the body up');
  b.update(DT);
  const J = b.joints(), carry = Math.hypot(b.vx, b.va) * DT;
  const d = Math.hypot(J.hip.x - hip.x, J.hip.y - hip.y) - carry;
  assert.ok(d < 10, `the hip moved ${d.toFixed(1)} past its speed in the step after the hit`);
});
