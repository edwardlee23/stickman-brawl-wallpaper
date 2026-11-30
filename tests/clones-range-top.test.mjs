// Runs main.js in a sandbox with a stubbed canvas and window, then checks that shadow clones
// started anywhere in their range rush close enough to strike a standing target (#538): from the
// top of the range, 220 px, the rush used to end 77 px away, past the 60 px the strike reaches.
// Math.random is held at 0.99, so the target never reacts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

// Casts the clones from dist px at a standing target; returns the gap when the strike lands and the hits
function clones(dist) {
  const { game, window } = loadMain({ random: 0.99, expose: 'window.__in = { MOVE_BY };' });
  const [a, e] = game.fighters;
  Object.assign(e, { x: 600, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: a });
  Object.assign(a, { x: 600 - dist, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  for (const f of game.fighters) f.W = f.joints();
  let hits = 0, gap = null;
  const takeHit = e.takeHit;
  e.takeHit = function (...args) { hits++; return takeHit.apply(this, args); };
  a.startMove(window.__in.MOVE_BY.clones, true);
  for (let t = 0; t < 2 && a.move; t += DT) {
    a.update(DT);
    if (gap === null && a.md && a.md.ph === 'strike') gap = Math.abs(e.x - a.x);
  }
  return { gap, hits };
}

test('shadow clones cast from anywhere in their range strike a standing target', () => {
  const [lo, hi] = loadMain({ expose: 'window.__in = { MOVE_BY };' }).window.__in.MOVE_BY.clones.range;
  for (const dist of [lo, (lo + hi) / 2, hi - 20, hi]) {
    const r = clones(dist);
    assert.ok(r.gap !== null && r.gap < 60, `from ${dist} px the rush ended ${r.gap && r.gap.toFixed(0)} px away`);
    assert.ok(r.hits > 0, `from ${dist} px the clones never hit`);
  }
});
