// Runs main.js in a sandbox and checks that a hold hit, the barrage's rapid punches and the
// shadow clones' strikes, on a fighter tumbling through the air keeps it tumbling with its
// spin instead of standing it upright in one frame (issue #535), as a launching hit does
// (#347). Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

function load() {
  const { game } = loadMain({ random: 0.5 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: 430, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  a.W = a.joints(); e.W = e.joints();
  return { game, a, e };
}

// The worst one-step change of e's rotation and of its head while it is in the air
function watch(game, e, steps, step) {
  let rot = e.rot, head = e.joints().head, worstRot = 0, worstHead = 0, hits = 0, hp = e.hp;
  for (let i = 0; i < steps; i++) {
    step();
    if (e.hp < hp) { hits++; hp = e.hp; }
    const now = e.joints().head;
    if (e.aloft()) {
      worstRot = Math.max(worstRot, Math.abs(e.rot - rot));
      worstHead = Math.max(worstHead, Math.hypot(now.x - head.x, now.y - head.y));
    }
    rot = e.rot; head = now;
  }
  return { worstRot, worstHead, hits };
}

test('#535: the barrage on a tumbling fighter keeps it tumbling with its spin', () => {
  const { game, a, e } = load();
  e.launch(0, 350);
  for (let i = 0; i < 10; i++) { game.update(DT); a.cool = 99; e.cool = 99; }
  assert.equal(e.state, 'launched');
  assert.ok(Math.abs(e.rot) > 0.5, 'no spin to keep: rot ' + e.rot.toFixed(2));
  a.startMove(game.MOVE_BY.barrage, true);
  const r = watch(game, e, 120, () => { game.update(DT); e.cool = 99; });
  assert.ok(r.hits > 0, 'the barrage never hit');
  assert.ok(r.worstRot < 0.3, `the rotation changed by ${r.worstRot.toFixed(2)} in one step in the air`);
  assert.ok(r.worstHead < 20, `the head moved ${r.worstHead.toFixed(1)} in one step in the air`);
});

test("#535: the shadow clones' strikes on a tumbling fighter keep it tumbling with its spin", () => {
  const { game, a, e } = load();
  a.startMove(game.MOVE_BY.clones, true);
  for (let i = 0; i < 90 && !(a.md && a.md.clones); i++) a.update(DT);
  assert.ok(a.md && a.md.clones, 'the clones never appeared');
  e.launch(0, 350);
  for (let i = 0; i < 10; i++) { e.update(DT); e.W = e.joints(); }
  assert.equal(e.state, 'launched');
  const rot = e.rot;
  assert.ok(Math.abs(rot) > 0.5, 'no spin to keep: rot ' + rot.toFixed(2));
  // Straight to the strike, next to the target
  Object.assign(a, { x: e.x - 26, alt: e.alt });
  Object.assign(a.md, { ph: 'strike', t0: a.st, hit: false });
  const hp = e.hp;
  a.update(DT);
  assert.ok(a.md.hit && e.hp < hp, 'the strike never hit');
  assert.equal(e.state, 'launched');
  assert.equal(e.rot, rot, `rotation ${rot.toFixed(2)} became ${e.rot.toFixed(2)}`);
});
