// Ladder's next in line (issue #592): the waiting rows were filled from the edge inward in queue
// order, so the fighter that stepped in after a knockout stood at the wall, the farthest spot
// from the bout, and walked through everyone else on its side. Each row now runs from the bout
// outward, so the next in line stands nearest the bout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

for (const seed of [1, 2, 3]) {
  test('Ladder with 8 fighters, seed ' + seed + ': each fighter that steps in is the waiting fighter nearest the bout on its side', () => {
    let next = null;
    const { game, window } = loadMain({
      search: '?count=8&mode=ffa', seed, look: false,
      globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
    });
    window.wallpaperPropertyListener.applyUserProperties({ roundrules: { value: 'ladder' } });
    let t = 0, steppedIn = 0;
    // Where each waiting fighter stood, and which way it faced, the frame before
    let before = new Map(game.fighters.filter(f => f.state === 'wait').map(f => [f, { x: f.x, facing: f.facing }]));
    for (let i = 0; i < 60 * 300 && steppedIn < 2; i++) {
      next(t += 1000 / 60);
      const now = game.fighters.filter(f => f.state === 'wait');
      // A new round lays the rows out again: start over from it
      if (now.some(f => !before.has(f))) { before = new Map(now.map(f => [f, { x: f.x, facing: f.facing }])); continue; }
      for (const [f, was] of before) {
        if (f.state === 'wait' || !f.alive) continue;
        const side = [...before].filter(([, o]) => o.facing === was.facing).map(([, o]) => Math.abs(o.x - 480));
        assert.equal(Math.abs(was.x - 480), Math.min(...side),
          'fighter #' + f.id + ' stepped in from x ' + was.x.toFixed(1) + ', not the waiter nearest the bout on its side (' + side.map(d => (480 - d).toFixed(1)) + ')');
        steppedIn++;
      }
      before = new Map(now.map(f => [f, { x: f.x, facing: f.facing }]));
    }
    assert.ok(steppedIn >= 1, 'nobody stepped in within 300 s');
  });
}
