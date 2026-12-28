// Runs main.js in a sandbox with a stubbed canvas and window, then checks that a fighter fading
// in behind its attacker from a substitution cannot be struck before it is there: a strike that
// crossed the spot it appeared at in the same step flinched it there at once, so its body moved
// some 60 px into a flinch in one step, with nothing on screen to show the move (issue #643)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

test('a fighter fading in from a substitution cannot be struck until it has faded in (#643)', () => {
  const { game } = loadMain({ search: '?count=3&mode=ffa', seed: 643 });
  const [a, e, c] = game.fighters;
  const z = 60;
  Object.assign(e, { x: 640, z, alt: 0, va: 0, vx: 0, facing: -1, state: 'idle', cool: 99, target: a });
  Object.assign(a, { x: 610, z, alt: 0, va: 0, vx: 0, facing: 1, state: 'idle', cool: 99, target: e });
  Object.assign(c, { x: 400, z, alt: 0, va: 0, vx: 0, facing: 1, state: 'idle', cool: 99, target: e });
  for (const f of [a, e, c]) f.W = f.joints();
  e.subFrom = a; e.subT = 1;
  assert.equal(e.takeHit(a, game.MOVES.find((m) => m.id === 'jab'), 'head', e.bodyPoint()), 'sub', 'the substitution took the hit');
  assert.equal(e.move && e.move.id, 'substitute');
  // A strike by another enemy sweeping across the body where it appeared, this same step
  const across = () => {
    const H = e.W.hip, S = e.W.sh;
    return c.sweepHit([{ x: H.x - 40, y: (H.y + S.y) / 2 }], [{ x: H.x + 40, y: (H.y + S.y) / 2 }]);
  };
  assert.equal(e.hittable, false, 'hittable as it appears');
  assert.equal(across(), null, 'struck in the step it appeared');
  // Still fading in: not there yet
  e.update(1 / 60); e.W = e.joints();
  assert.ok(e.alpha < 1, 'faded in at once');
  assert.equal(across(), null, 'struck while fading in');
  // Once it is wholly there, it can be struck again
  for (let t = 0; t < 1 && e.alpha < 1; t += 1 / 60) { e.update(1 / 60); e.W = e.joints(); }
  assert.equal(e.alpha, 1, 'never faded in');
  assert.equal(e.hittable, true, 'not hittable once there');
  const r = across();
  assert.ok(r && r[0] === e, 'not struck once it had faded in');
});
