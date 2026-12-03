// Runs main.js in a sandbox and checks that a hit on a wall runner in its climb, turned sideways
// with its feet on the wall, does not stand it upright in one frame (issue #631): the hit
// dropped the wall run's turn and stood the body by its feet, so its hip jumped about 50. The
// soak test found it (#629). A hold hit (the barrage, the shadow clones), a plain hit, a freeze
// and a launch each leave the body where it was, held by its hip, still turned. Math.random is
// stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 120;

// The largest distance any joint moved between two sets of joints
function worst(J0, J1) {
  let d = 0;
  for (const k in J0) d = Math.max(d, Math.hypot(J1[k].x - J0[k].x, J1[k].y - J0[k].y));
  return d;
}

// A wall runner a few frames into its climb up the left wall, and a foe beside it
function climbing(seed) {
  const { game } = loadMain({ random: mulberry32(seed) });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 60, z: 40, alt: 0, facing: -1, cool: 99, hp: 1000 });
  Object.assign(e, { x: 300, z: 40, alt: 0, facing: -1, cool: 99, hp: 1000 });
  a.target = e; e.target = a;
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(game.MOVE_BY.wallrun);
  let climbed = 0;
  for (let i = 0; i < 600 && climbed < 6; i++) {
    e.cool = 99;
    game.update(DT);
    assert.ok(a.move && a.move.id === 'wallrun', 'the wall run ended before its climb');
    if (a.md.ph === 'climb') climbed++;
  }
  assert.equal(a.md.ph, 'climb', 'the climb never began');
  return { game, a, e };
}

const HITS = {
  'a hold hit': (game) => [game.MOVE_BY.jab, { hold: true }],
  'a plain hit': (game) => [game.MOVE_BY.jab, {}],
  'a freeze': (game) => [game.MOVE_BY.ice, { freeze: 1 }],
  'a launch': (game) => [game.MOVE_BY.jab, { launch: { vx: 300, va: 300 } }],
};

for (const [name, hit] of Object.entries(HITS)) {
  for (const seed of [1, 2, 3]) {
    test(`#631: ${name} on a wall runner in its climb does not move its body (seed ${seed})`, () => {
      const { game, a, e } = climbing(seed);
      const J0 = a.joints(), hp = a.hp, rot = a.rot;
      const [m, o] = hit(game);
      a.takeHit({ facing: 1, owner: e }, m, 'body', a.bodyPoint(), o);
      assert.ok(a.hp < hp, 'the hit did not land');
      assert.notEqual(a.state, 'attack', 'the hit did not end the wall run');
      assert.ok(Math.abs(a.rot - rot) < 1e-9, `the body turned from ${rot.toFixed(2)} to ${a.rot.toFixed(2)}`);
      const d = worst(J0, a.joints());
      assert.ok(d < 5, `a joint moved ${d.toFixed(1)} in the frame of the hit (state ${a.state})`);
      // and the next frame goes on from there
      const J1 = a.joints();
      a.update(DT); a.W = a.joints();
      const d2 = worst(J1, a.joints());
      assert.ok(d2 < 12, `a joint moved ${d2.toFixed(1)} in the frame after the hit (state ${a.state})`);
    });
  }
}
