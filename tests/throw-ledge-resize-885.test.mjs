// A throw onto a drifting ledge lands on it with a resize on the way (issue #885): the resize laid
// the ledges out anew, the throw went on to the old one, and the body came down beside the new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const on = { value: true };
// How far above or below the ledge a body thrown on it lands, and how far the ledge went meanwhile
function throwOn(seed, cut) {
  const listeners = {};
  const { game, window } = loadMain({ seed, search: '?count=2&mode=ffa', properties: { platforms: on, movingplatforms: on },
    window: { addEventListener: (k, f) => { listeners[k] = f; } } });
  for (let i = 0; i < 60; i++) game.update(1 / 60);
  const k = game.platforms.findIndex(p => p.drift && p.drift.axis === 'y');
  if (k < 0) return null;
  const [a, b] = game.fighters, p = game.platforms[k], x = (p.x0 + p.x1) / 2;
  for (const [f, dx, facing] of [[a, 0, 1], [b, 25, -1]]) {
    f.clearMove();
    Object.assign(f, { x: x + dx, z: 40, alt: game.groundY(40) - p.y, va: 0, vx: 0, vz: 0, facing, state: 'idle', hp: 1000, cool: 99, retarget: 99 });
  }
  game.update(1 / 60);
  a.move = game.MOVES.find(m => m.id === 'seoinage'); a.facing = 1;
  a.applyGrab(b); a.clearMove();
  assert.equal(b.th.on, p, 'the throw does not land on the ledge');
  const y = p.y;
  cut({ listeners, window });
  for (let i = 0; i < 60 && b.state === 'thrown'; i++) game.update(1 / 60);
  assert.equal(b.state, 'down');
  const q = game.platforms[k];
  return { off: Math.abs(game.groundY(b.z) - b.alt - q.y), went: Math.abs(q.y - y) };
}

for (const [how, cut] of [['a resize', w => w.listeners.resize()],
  ['Floating platforms sent again', w => w.window.wallpaperPropertyListener.applyUserProperties({ platforms: on })]]) {
  test('a throw onto a drifting ledge lands on it with ' + how + ' on the way (#885)', () => {
    let most = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = throwOn(seed, cut);
      if (!r) continue;
      most = Math.max(most, r.went);
      assert.ok(r.off < 0.6, 'seed ' + seed + ': landed ' + r.off.toFixed(1) + ' off the ledge');
    }
    assert.ok(most > 4, 'the ledges went only ' + most.toFixed(1));
  });
}
