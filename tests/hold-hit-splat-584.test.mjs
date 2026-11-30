// Runs main.js in a sandbox and checks that a hold hit, the barrage's rapid punches and the
// shadow clones' strikes, on a fighter splatted against a side wall or frozen in the ice while
// held by its hip does not move its body in one frame (issue #584): the #535 fix kept the hip
// anchor only for a tumbling fighter. Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

function load() {
  const { game } = loadMain({ random: 0.5 });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 60, z: 50, alt: 60, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  return { game, a, b };
}

// The largest distance any joint moved between two sets of joints
function worst(J0, J1) {
  let d = 0;
  for (const k in J0) d = Math.max(d, Math.hypot(J1[k].x - J0[k].x, J1[k].y - J0[k].y));
  return d;
}

function splatted() {
  const { game, a, b } = load();
  b.launch(-900, 0, true);
  for (let i = 0; i < 60 && b.state !== 'splat'; i++) { b.update(DT); b.W = b.joints(); }
  assert.equal(b.state, 'splat', 'never splatted');
  for (let i = 0; i < 10; i++) { b.update(DT); b.W = b.joints(); }
  assert.equal(b.state, 'splat');
  return { game, a, b };
}

test('#584: a hold hit on a splatted fighter does not move its body', () => {
  const { game, a, b } = splatted();
  const J0 = b.joints(), hp = b.hp;
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint(), { hold: true });
  assert.ok(b.hp < hp, 'the hit did not land');
  const d = worst(J0, b.joints());
  assert.ok(d < 5, `a joint moved ${d.toFixed(1)} in the frame of the hit`);
  // and over the next frame either
  const J1 = b.joints();
  b.update(DT);
  const d2 = worst(J1, b.joints());
  assert.ok(d2 < 8, `a joint moved ${d2.toFixed(1)} in the frame after the hit`);
});

test('#584: a hold hit on a fighter frozen while held by its hip does not move its body', () => {
  const { game, a, b } = splatted();
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint(), { freeze: 1, dmg: 0.1 });
  assert.equal(b.state, 'frozen');
  assert.ok(b.iceHip, 'not held by the hip in the ice');
  for (let i = 0; i < 5; i++) { b.update(DT); b.W = b.joints(); }
  assert.equal(b.state, 'frozen');
  const J0 = b.joints(), hp = b.hp;
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint(), { hold: true });
  assert.ok(b.hp < hp, 'the hit did not land');
  const d = worst(J0, b.joints());
  assert.ok(d < 5, `a joint moved ${d.toFixed(1)} in the frame of the hit`);
});
