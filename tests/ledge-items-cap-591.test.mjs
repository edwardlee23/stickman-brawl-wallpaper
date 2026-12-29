// Items resting on a floating ledge do not count toward the cap of two items on the field
// (issue #591): only fighters on that ledge pick one up, so two of them could keep any new
// item from dropping for the rest of the round. Each ledge holds one at most instead (issue #1064):
// with no limit of their own they piled up all through a Ladder round, up to 19 at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value });
// Each ledge's items at rest, but for a lit bomb, which goes off in a moment
const onLedges = game => [...game.platforms].map(p => game.items.filter(it => it.rest && it.alt > 0 && it.fuse === undefined &&
  it.x >= p.x0 && it.x <= p.x1 && Math.abs(game.groundY(it.z) - it.alt - p.y) <= 0.5));
const mid = p => (p.x0 + p.x1) / 2;
const lay = (game, p, x = mid(p)) => Object.assign(game.spawnItem('heart', x, 50, game.groundY(50) - p.y), { rest: true });

test('two items resting on ledges do not stop a third from dropping', () => {
  const { game } = loadMain({ seed: 7, properties: { platforms: { value: true }, items: { value: true } } });
  assert.ok(game.platforms.length >= 2, 'platforms: ' + game.platforms.length);
  const z = 50;
  for (const p of game.platforms.slice(0, 2)) game.spawnItem('heart', (p.x0 + p.x1) / 2, z, game.groundY(z) - p.y).rest = true;
  for (const it of game.items) assert.ok(it.rest && it.alt > 0, 'resting on a ledge');
  // Keep everyone fighting on the floor at full health, so no round ends and nobody leaves the floor
  let most = 0;
  for (let t = 0; t < 20; t += 1 / 60) {
    for (const f of game.fighters) { f.hp = f.maxHp; f.alt = 0; f.vy = 0; }
    game.update(1 / 60);
    most = Math.max(most, game.items.length);
  }
  assert.ok(most >= 3, 'most items on the field at once: ' + most);
});

for (const moving of [false, true]) {
  test('a ledge holds one item at most all through a long Ladder round' + (moving ? ', moving or not' : '') + ' (#1064)', () => {
    const { game } = loadMain({ seed: 2, look: false, properties: { roundrules: v('ladder'), fightercount: v(16),
      platforms: v(true), movingplatforms: v(moving), items: v(true) } });
    const first = game.fighters;
    let held = 0, t = 0;
    for (; t < 240 && game.fighters === first; t += 1 / 60) {
      game.update(1 / 60);
      const counts = onLedges(game).map(on => on.length);
      assert.ok(Math.max(...counts) <= 1, 'at ' + t.toFixed(1) + ' s the ledges hold ' + counts);
      held = Math.max(held, counts.reduce((a, b) => a + b));
    }
    assert.ok(t > 200, 'the round lasted only ' + t + ' s');
    assert.ok(held >= 2, 'items lay on ' + held + ' ledges at most');
  });
}

// A game whose every random number is u, with nobody to pick an item up; drop(u) makes the next drop
// with it, and returns the item once it is down
function draws({ ledges = true, moving = false, width = 1280, scale = 100, dir = 0 } = {}) {
  let u = 0.5;
  const listeners = {};
  const { game, window } = loadMain({ random: () => u, look: false, width, window: { addEventListener: (k, f) => { listeners[k] = f; } },
    expose: 'window.__in = { due() { itemTimer = 0; }, driftLedges, setDrift };',
    properties: { figurescale: v(scale), platforms: v(ledges), items: v(true) } });
  for (const f of game.fighters) f.invis = true;
  if (moving) for (const p of game.platforms) window.__in.setDrift(p, 'x', 0, dir);
  const step = () => { window.__in.driftLedges(1 / 60); game.updateItems(1 / 60); };
  const drop = at => {
    const before = new Set(game.items);
    window.__in.due(); u = at; step(); u = 0.5;
    const it = game.items.find(o => !before.has(o));
    for (let i = 0; i < 300 && it && !it.rest; i++) step();
    return it;
  };
  const resize = (w, h) => { window.innerWidth = w; window.innerHeight = h; listeners.resize(); };
  return { game, drop, step, resize };
}

test('a drop falls anywhere but on a ledge that holds an item (#1064)', () => {
  for (const taken of [[], [0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]]) {
    const { game, drop } = draws(), landed = new Set();
    let left = Infinity, right = 0;
    for (let k = 0; k <= 200; k++) {
      game.items.length = 0;
      for (const i of taken) lay(game, game.platforms[i]);
      const it = drop(k / 200), on = onLedges(game);
      assert.ok(on.every(l => l.length <= 1), 'ledges ' + taken + ' taken: a second item on one, from ' + k / 200);
      landed.add(on.findIndex(l => l.includes(it)));
      left = Math.min(left, it.x); right = Math.max(right, it.x);
    }
    // The floor, and each ledge that is free
    assert.deepEqual([...landed].sort(), [-1, 0, 1, 2].filter(i => !taken.includes(i)));
    assert.ok(left === 40 && right > game.worldW - 41 && right <= game.worldW - 39, 'from ' + left + ' to ' + right);
  }
});

test('between two ledges that hold one each, near the walls of a narrow world, a drop falls just clear of both (#1064)', () => {
  for (const [u, side] of [[0, 0], [0.999, 1]]) {
    const { game, drop } = draws({ width: 320 }), [a, b] = game.platforms;
    assert.ok(a.x0 < 40 && b.x1 > game.worldW - 40, 'the ledges reach past where items drop');
    for (const p of [a, b]) lay(game, p);
    const { x } = drop(u), clear = side ? b.x0 - x : x - a.x1;
    assert.ok(clear > 0 && clear < 1.5, clear + ' clear of ledge ' + side);
    assert.ok(onLedges(game).every(l => l.length === 1));
  }
});

test('with no item on a ledge a drop falls where it did before (#1064)', () => {
  for (const on of [false, true]) {
    const { game, drop } = draws();
    // One on the floor under a ledge does not take the ledge, nor does a lit bomb on it
    if (on) { game.spawnItem('heart', mid(game.platforms[0]), 50, 0); Object.assign(lay(game, game.platforms[1]), { kind: 'bomb', fuse: 9, by: game.fighters[0] }); }
    for (const u of [0, 0.2, 0.5, 0.8, 1]) {
      const it = drop(u);
      assert.ok(Math.abs(it.x - (40 + u * (game.worldW - 80))) < 1e-9);
      game.items.splice(game.items.indexOf(it), 1);
    }
  }
});

test('a ledge that drifts sideways does not come under a second item as it falls (#1064)', () => {
  // A tall world, where a drop falls longest
  for (const dir of [-1, 1]) for (let k = 0; k <= 200; k += 4) {
    const { game, drop } = draws({ moving: true, scale: 50, dir });
    for (const p of game.platforms) lay(game, p);
    drop(k / 200);
    const on = onLedges(game).map(l => l.length);
    assert.deepEqual(on, [1, 1, 1], 'a drop from ' + k / 200);
  }
});

test('a resize leaves each item on its ledge, or on the floor where the ledge went (#1064)', () => {
  for (const [w, h] of [[2560, 720], [720, 1280], [400, 720], [1000, 720]]) {
    const { game, resize, step } = draws();
    const its = [...game.platforms].map(p => lay(game, p, p.x0 + 0.9 * (p.x1 - p.x0)));
    const low = [40, 300].map(x => game.spawnItem('heart', x, 50, 0));
    resize(w, h);
    assert.deepEqual(low.map(it => it.x), [40, Math.min(300, game.worldW - 40)], 'an item on the floor stays where it is');
    for (let i = 0; i < 300; i++) step();
    const on = onLedges(game);
    its.forEach((it, i) => assert.equal(on.findIndex(l => l.includes(it)), i < game.platforms.length ? i : -1, 'item ' + i + ' at ' + w + 'x' + h));
    assert.ok(on.every(l => l.length === 1), w + 'x' + h);
  }
});

test('with no ledges an item falling as the window is resized falls straight down (#1064)', () => {
  const { game, resize } = draws({ ledges: false });
  const it = game.spawnItem('heart', 300, 50);
  resize(2560, 720);
  assert.equal(it.x, 300);
});
