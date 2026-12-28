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

// Any throw onto a ledge in a fight, with a change of the layout 0.2 s into it: the body comes to lie on
// what is under it then, and the floor cracks there (#905)
for (const how of ['the window made narrower and wide again', 'Floating platforms turned off']) {
  test('a throw onto a ledge lands on what is there with ' + how + ' on the way (#905)', () => {
    let onLedge = 0, onFloor = 0;
    const enough = () => onFloor >= 3 && onLedge + onFloor >= 7 && (onLedge >= 3) !== how.startsWith('Floating');
    // How often a seed's fight throws onto a ledge shifts with any change to the fight, so seeds run
    // until there are throws enough, 8 at most
    for (let seed = 1; seed <= 8 && !enough(); seed++) {
      const listeners = {}, off = Object.fromEntries(['boxing', 'muaythai', 'taekwondo', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'].map(s => ['style' + s, { value: false }]));
      const { game, window } = loadMain({ seed, search: '?count=8&mode=ffa', properties: { platforms: on, movingplatforms: on, ...off },
        window: { addEventListener: (k, f) => { listeners[k] = f; } }, expose: 'window.__fx = fx;' });
      const set = p => window.wallpaperPropertyListener.applyUserProperties(p);
      let f = null, wide = true;
      for (let i = 0; i < 60 * 240; i++) {
        if (!f && (f = game.fighters.find(o => o.th && o.th.on && o.st > 0.2))) {
          if (how.startsWith('Floating')) set({ platforms: { value: false } });
          else { wide = !wide; window.innerWidth = wide ? 1280 : 1000; listeners.resize(); }
        }
        const had = new Set(window.__fx);
        game.update(1 / 60);
        if (!f || f.state === 'thrown') continue;
        if (f.state === 'down') {
          const feet = game.groundY(f.z) - f.alt, p = game.platforms.find(q => f.x >= q.x0 && f.x <= q.x1 && Math.abs(q.y - feet) < 1);
          const where = 'seed ' + seed + ' step ' + i + ': ';
          assert.ok(p || f.alt < 0.5, where + 'the body lies ' + f.alt.toFixed(0) + ' up on air');
          p ? onLedge++ : onFloor++;
          const c = window.__fx.find(o => !had.has(o) && o.type === 'crack' && o.kind === 'ground');
          if (c) assert.ok(c.y >= game.groundY(0) - 1 || game.platforms.some(q => c.x >= q.x0 && c.x <= q.x1 && Math.abs(c.y - q.y) < 1), where + 'a crack on air');
        }
        f = null; set({ platforms: on });
      }
    }
    assert.ok(enough(), onLedge + ' landed on a ledge, ' + onFloor + ' on the floor');
  });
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
