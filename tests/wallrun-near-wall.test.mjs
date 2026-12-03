// Runs main.js in a sandbox with a stubbed canvas and window, then checks that a wall run
// at a target near the wall it climbs hits about as often as one at a target farther out
// (issue #530). It used to miss for three reasons, and this needs all three fixed: the leap
// started level and turned too slowly to come back down onto a target close to the wall, so
// it flew past and landed behind it; it steered the middle of the leg at the target, so a
// steep leap put the foot past it; and a target between the runner and the wall pushed the
// runner back, so it ran in place until the move timed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

// One wall run from 150 px off the right wall at a target held g px from that wall.
// Returns whether the target's hp dropped.
function hits(seed, g) {
  const { game } = loadMain({ random: mulberry32(seed), look: false });
  const [a, e] = game.fighters;
  const W = game.worldW;
  const ex = W - 16 - g;
  for (const f of game.fighters) Object.assign(f, { state: 'idle', alt: 0, z: 60, cool: 99, retarget: 99, hp: 100 });
  Object.assign(a, { x: W - 150, facing: 1 });
  Object.assign(e, { x: ex, facing: 1 });
  a.target = e; e.target = a;
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(game.MOVE_BY.wallrun);
  for (let i = 0; i < 600 && a.move && a.move.id === 'wallrun'; i++) {
    Object.assign(e, { x: ex, cool: 99, retarget: 99 });
    a.cool = 99; a.retarget = 99;
    game.update(1 / 120);
  }
  return e.hp < 100;
}

function rate(gaps) {
  let n = 0, hit = 0;
  for (const g of gaps) for (let seed = 1; seed <= 20; seed++) { n++; if (hits(seed, g)) hit++; }
  return hit / n;
}

test('a wall run at a target near the wall it climbs hits at least as often as at one farther out (#530)', () => {
  const near = rate([40, 80, 120, 160]), far = rate([300, 400, 500]);
  assert.ok(far > 0.5, 'a target 300-500 px from the wall is hit ' + (far * 100).toFixed(0) + '% of the time');
  // Within one run in twenty: a rare seed misses near the wall (seed 41 at 160 px, seed 3 at
  // 120 px since sparks stopped taking from Math.random, #587), so equal rates need some room
  assert.ok(near >= far - 0.05, 'near the wall ' + (near * 100).toFixed(0) + '% hit, farther out ' + (far * 100).toFixed(0) + '%');
});
