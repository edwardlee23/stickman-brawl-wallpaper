// Runs main.js in a sandbox with floating platforms on and checks that a body taken down in
// mid-air beside the wall end of a side ledge lies along the ledge once it is on it (issue
// #653). Falling with its head toward the near wall, the body is pushed out from the wall a
// little each step (inWalls()), and that push can carry x over the ledge's end with the feet at
// its top. It ran after alongLedge(), which had found no ledge under x, so for that step the body
// stood on the ledge with its hip and head past the end, in mid-air. Math.random is fixed, so
// each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const LYING = ['fall', 'down', 'getup'];

test('at 1280x1024, a body taken down in mid-air beside a side ledge lies along it once on it (#653)', () => {
  const load = () => loadMain({ random: 0.5, width: 1280, height: 1024, properties: { platforms: { value: true } } }).game;
  const probe = load();
  const W = probe.worldW;
  // The ends of side ledges that face their near wall, with the way to that wall
  const ends = [];
  probe.platforms.forEach((p, n) => {
    if (p.x0 < 120) ends.push([n, -1]);
    if (p.x1 > W - 120) ends.push([n, 1]);
  });
  assert.equal(ends.length, 2, 'no side ledges');
  let runs = 0, on = 0;
  // The height it is taken down at, in fine steps: the push carries x over the end with the
  // feet at the ledge's top (within half a unit) only from some heights
  for (const [n, side] of ends) for (let h = 25; h <= 45; h += 0.5) {
    const game = load();
    const [a, e] = game.fighters;
    Object.assign(e, { x: W / 2, z: 0, alt: 0, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
    const p = game.platforms[n], z = 80, top = game.groundY(z) - p.y;
    const x = side < 0 ? p.x0 - 14.5 : p.x1 + 14.5;
    // Facing away from the wall, it falls backward, its head toward the wall
    Object.assign(a, { x, z, alt: top + h, va: 0, vx: 0, vz: 0, rot: 0, rotV: 0, facing: -side, state: 'air', st: 0, hp: 1000, cool: 99, retarget: 99 });
    a.knockDown(side, 0.25);
    const tag = `ledge ${p.x0.toFixed(0)}..${p.x1.toFixed(0)}, taken down ${h} above it at x ${x.toFixed(1)}`;
    let was = false;
    for (let i = 0; i < 240; i++) {
      game.update(1 / 60);
      if (!LYING.includes(a.state)) break;
      // On this ledge: x over its span and the feet at its top
      if (a.x < p.x0 || a.x > p.x1 || Math.abs(a.alt - top) > 0.5) continue;
      was = true;
      for (const j of ['hip', 'head']) {
        const past = Math.max(p.x0 - a.W[j].x, a.W[j].x - p.x1);
        // Pushed over the end in one step, it is drawn coming in over a few (#846)
        const left = a.ease ? Math.abs(a.ease.dx) * (1 - a.ease.t / a.ease.secs) : 0;
        assert.ok(past <= 1 + left, `${tag}: step ${i + 1}, ${a.state}, ${j} ${past.toFixed(1)} past the ledge`);
      }
    }
    if (was) on++;
    runs++;
  }
  assert.ok(on >= 10, 'only ' + on + ' of ' + runs + ' came down on the ledge');
});
