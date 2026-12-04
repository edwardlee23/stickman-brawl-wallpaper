// A body at a side wall, in any state, keeps its head and shoulders inside the walls (#632).
// Only the hip anchor was held inside them, so a lean, a kick, a throw or a tumble put the whole
// head past the wall. Each case here is one the soak test (#629) found it in, replayed with the
// off-screen rule checking the head and shoulders of every body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe, KNOWN } from './soak.mjs';
import { loadMain } from './load-main.mjs';

const cases = matrix();
// The exemption the soak test kept for this issue, and the rule checked here without it
const filed = KNOWN.wall;
KNOWN.wall = null;
// Case, seed, and the step the issue found the head past the wall at
const FOUND = [
  ['8f ledges noitems all 100% landscape normal ffa steady', 1, 1697],   // attack osotogari
  ['8f ledges items all 200% portrait normal ffa steady', 1, 425],       // attack backkick
  ['8f flat items all 100% portrait normal ffa steady', 1, 649],         // frozen
  ['8f ledges items all 100% landscape king ffa steady', 1, 132],        // launched
  ['8f ledges items all 200% landscape normal ffa steady', 3, 53],       // air, attack wallrun
  ['16f ledges noitems all 100% landscape normal ffa steady', 1, 1026],  // attack slam
  ['8f ledges items all 100% landscape survival ffa steady', 1, 174],    // idle
  ['8f flat items all 100% landscape normal teams steady', 1, 121],      // attack sidekick
  ['8f flat items all 200% portrait normal ffa steady', 1, 1077],        // attack seoinage
];

test('the soak test checks the head and shoulders of every body at a wall (#632)', () => {
  assert.equal(filed, null);
});

for (const [name, seed, step] of FOUND) {
  test('no head or shoulders past a side wall: ' + name + ', seed ' + seed + ' (#632)', () => {
    const c = cases.find((d) => d.name === name);
    assert.ok(c, 'no case ' + name + ' in the matrix');
    const fails = soak(c, { seed, seconds: Math.max(step / 60 + 1, 10), only: ['off-screen'] });
    assert.deepEqual(fails.slice(0, 10).map((f) => describe(c, seed, f)), []);
  });
}

// A run leans forward, so at large figure sizes its head reaches the wall before its feet do. The
// head is held inside the wall, so the climb starts once the head or the feet reach it, or the
// runner would run in place at the wall and never climb
for (const scale of [50, 100, 200]) {
  for (const dir of [-1, 1]) {
    test('a wall runner at ' + scale + '% climbs the ' + (dir < 0 ? 'left' : 'right') + ' wall, its head inside it (#632)', () => {
      const { game } = loadMain({ search: '?count=2', properties: { figurescale: { value: scale } } });
      for (let i = 0; i < 30; i++) game.update(1 / 60);
      const f = game.fighters[0], W = game.worldW;
      Object.assign(f, { x: dir < 0 ? 60 : W - 60, alt: 0, va: 0, vx: 0 });
      f.startMove(game.MOVE_BY.wallrun, true);
      f.md.dir = dir;
      for (let i = 0; i < 60 && f.md && f.md.ph !== 'climb'; i++) {
        game.update(1 / 60);
        for (const k of ['head', 'sh']) assert.ok(f.W[k].x >= -1e-6 && f.W[k].x <= W + 1e-6, k + ' at x ' + f.W[k].x.toFixed(1) + ', walls at 0 and ' + W.toFixed(0));
      }
      assert.equal(f.md && f.md.ph, 'climb', 'the runner never climbed the wall');
      assert.ok(dir < 0 ? f.x < 30 : f.x > W - 30, 'climbing at x ' + f.x.toFixed(1) + ', the wall is at ' + (dir < 0 ? 0 : W.toFixed(0)));
    });
  }
}
