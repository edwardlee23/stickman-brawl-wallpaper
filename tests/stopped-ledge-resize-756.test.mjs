// Moving platforms turned off stops each ledge where it is until the next round, and a resize in
// that round leaves it there (issue #756): it jumped back to where it was laid out, up to 36
// units, from under whoever stood on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__m = { ledgeOf, driftRoom };';

// A fight on moving ledges for 6 s, then the setting turned off
function stopped(seed) {
  const listeners = {};
  const { game, window } = loadMain({
    search: '?count=8&mode=ffa', seed, expose: EXPOSE, look: false,
    properties: { platforms: { value: true }, movingplatforms: { value: true } },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  for (let i = 0; i < 360; i++) game.update(DT);
  const set = on => window.wallpaperPropertyListener.applyUserProperties({ movingplatforms: { value: on } });
  set(false);
  const resize = (w, h) => { window.innerWidth = w; window.innerHeight = h; listeners.resize(); };
  return { game, M: window.__m, set, resize };
}
const snap = game => Array.from(game.platforms, p => ({ x0: p.x0, x1: p.x1, y: p.y }));

test('a resize to the same size leaves the stopped ledges, and whoever is on them, where they are (#756)', () => {
  let away = 0, riders = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { game, M, resize } = stopped(seed);
    const was = snap(game);
    away += game.platforms.filter(p => p.ox || p.oy).length;
    const on = game.fighters.map(f => (f.rag ? -1 : game.platforms.indexOf(M.ledgeOf(f))));
    riders += on.filter(k => k >= 0).length;
    resize(1280, 720);
    assert.deepEqual(snap(game), was, 'seed ' + seed + ': a ledge moved');
    game.fighters.forEach((f, i) => { if (on[i] >= 0) assert.equal(game.platforms.indexOf(M.ledgeOf(f)), on[i], 'seed ' + seed + ': fighter ' + i + ' lost its ledge'); });
  }
  assert.ok(away >= 60 && riders >= 10, away + ' ledges had drifted, ' + riders + ' fighters were on one');
});

test('a resize to another size keeps a stopped ledge as far from its place, within its room (#756)', () => {
  let kept = 0;
  for (const [w, h] of [[900, 720], [720, 1280], [1920, 1080], [1280, 1024]]) for (let seed = 1; seed <= 12; seed++) {
    const { game, M, resize } = stopped(seed);
    const was = Array.from(game.platforms, p => [p.ox, p.oy]);
    resize(w, h);
    game.platforms.forEach((p, i) => {
      const what = w + 'x' + h + ' seed ' + seed + ' ledge ' + i;
      assert.equal(p.drift, null, what + ' drifts');
      for (const [k, axis, o, at] of [[0, 'x', p.ox, p.x0 - p.bx0], [1, 'y', p.oy, p.y - p.by]]) {
        const [lo, hi] = M.driftRoom(p, axis);
        assert.ok(Math.abs(o - Math.min(Math.max(was[i][k], lo), hi)) < 1e-9, what + ': offset ' + o + ' on ' + axis + ', was ' + was[i][k]);
        assert.ok(Math.abs(at - o) < 1e-9, what + ' is not where its offset says');
        if (o) kept++;
      }
      assert.ok(Math.abs(p.x1 - p.x0 - (p.bx1 - p.bx0)) < 1e-9, what + ' changed length');
    });
  }
  assert.ok(kept >= 20, 'only ' + kept + ' ledges were off their place');
});

test('turned off and on again, a resize keeps a ledge that now drifts the other way in place (#756)', () => {
  let both = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { game, set, resize } = stopped(seed);
    set(true);
    for (let i = 0; i < 60; i++) game.update(DT);
    both += game.platforms.filter(p => p.ox && p.oy).length;
    const was = snap(game);
    resize(1280, 720);
    snap(game).forEach((p, i) => { for (const k of ['x0', 'x1', 'y']) assert.ok(Math.abs(p[k] - was[i][k]) < 1e-6, 'seed ' + seed + ': ledge ' + i + ' jumped ' + (p[k] - was[i][k]).toFixed(1) + ' on ' + k); });
  }
  assert.ok(both >= 5, 'only ' + both + ' ledges had drifted both ways');
});
