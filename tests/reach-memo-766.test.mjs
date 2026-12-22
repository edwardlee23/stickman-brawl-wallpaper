// reachable works its answer out each time it is asked (issue #766). It kept its last answer per
// fighter and move, under a key that needed the same f.W objects, which every step makes anew: it
// answered about one call in seventy from memory, and built the key for every one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// A fighter on the floor facing an opponent 300 away, and reachable and REACH from reach.js
function pair() {
  const { game, window } = loadMain({ look: false, expose: 'window.__in = { reachable, REACH };' });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 400, z: 40, alt: 0, va: 0, vx: 0, facing: 1 });
  Object.assign(e, { x: 700, z: 40, alt: 0, va: 0, vx: 0 });
  for (const f of [a, e]) f.W = f.joints();
  return { ...window.__in, a, e, beam: game.MOVE_BY.beam };
}

test('reachable asks a move what it needs on every call, also twice in one step (#766)', () => {
  const { reachable, REACH, a, e, beam } = pair();
  let calls = 0;
  const fits = REACH.beam.fits;
  REACH.beam.fits = (...args) => { calls++; return fits(...args); };
  assert.equal(reachable(a, beam, e), true);
  assert.equal(reachable(a, beam, e), true);
  assert.equal(calls, 2);
});

test('reachable sees a body whose joints moved since it was last asked (#766)', () => {
  const { reachable, a, e, beam } = pair();
  assert.equal(reachable(a, beam, e), true);
  // Far above the steepest a beam aims
  for (const k in e.W) e.W[k].y -= 600;
  assert.equal(reachable(a, beam, e), false);
});
