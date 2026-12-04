// Runs main.js in a sandbox and checks that a plain hit, one that neither launches nor holds, on
// a body frozen in the ice while held by its hip does not move it in one frame. #584 kept such
// a body tumbling from where it was under a hold hit only; a plain hit stood it on its feet, so
// its hip jumped about 25: the soak test found it (#629). Math.random is stubbed, so each run is
// the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

function worst(J0, J1) {
  let d = 0;
  for (const k in J0) d = Math.max(d, Math.hypot(J1[k].x - J0[k].x, J1[k].y - J0[k].y));
  return d;
}

test('#629: a plain hit on a body frozen while held by its hip, at rest on the floor, does not move it', () => {
  const { game } = loadMain({ random: 0.5 });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 300, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  // Tumbling, then frozen in the ice held by its hip, and down on the floor still frozen
  b.launch(60, 300);
  for (let i = 0; i < 10; i++) { b.update(DT); b.W = b.joints(); }
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint(), { freeze: 3, dmg: 0.1 });
  assert.equal(b.state, 'frozen');
  assert.ok(b.iceHip, 'not held by the hip in the ice');
  for (let i = 0; i < 120 && b.aloft(); i++) { b.update(DT); b.W = b.joints(); }
  assert.equal(b.state, 'frozen');
  assert.ok(!b.aloft(), 'still in the air');
  const J0 = b.joints(), hp = b.hp;
  b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint());
  assert.ok(b.hp < hp, 'the hit did not land');
  const d = worst(J0, b.joints());
  assert.ok(d < 5, `a joint moved ${d.toFixed(1)} in the frame of the hit (state ${b.state})`);
});

test('a body frozen in the air in a dive comes down in the ice and is hit without its hip moving in one frame', () => {
  const { game } = loadMain({ random: 0.5 });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 300, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 600, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); b.W = b.joints();
  a.startMove(game.MOVE_BY.dive, true);
  for (let i = 0; i < 240 && !(a.md && a.md.ph === 'dive'); i++) { a.update(DT); a.W = a.joints(); }
  assert.equal(a.md && a.md.ph, 'dive', 'the dive never started');
  a.update(DT); a.W = a.joints();
  a.takeHit(b, game.MOVE_BY.jab, 'body', a.bodyPoint(), { freeze: 1.5, dmg: 0.1 });
  assert.equal(a.state, 'frozen');
  for (let i = 0; i < 240 && a.aloft(); i++) { a.update(DT); a.W = a.joints(); }
  assert.equal(a.state, 'frozen');
  assert.ok(!a.aloft(), 'still in the air');
  // Stood by its feet in the dive's pose, a hold hit set it flinching on them, its hip up to 20
  // higher in one frame: the soak test found it (#626). The flinch's pose is taken in the next step.
  const H = a.joints().hip;
  a.takeHit(b, game.MOVE_BY.teep, 'body', a.bodyPoint(), { hold: true });
  a.update(DT); a.W = a.joints();
  const d = Math.hypot(a.W.hip.x - H.x, a.W.hip.y - H.y) - Math.hypot(a.vx, a.va) * DT;
  assert.ok(d < 5, `the hip moved ${d.toFixed(1)} past its speed (state ${a.state})`);
});
