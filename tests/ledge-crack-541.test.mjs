// A ground crack on a ledge goes with the ledge: when Floating platforms is turned off or a
// resize moves the ledge, no crack is left drawn on air (issue #541).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load(extra = {}) {
  const listeners = {};
  const l = loadMain({
    seed: 3, expose: 'window.__in = { crack };',
    properties: { platforms: { value: true }, ...extra },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  l.game.update(1 / 60);
  const resize = (w, h) => { l.window.innerWidth = w; l.window.innerHeight = h; listeners.resize(); };
  return { ...l, fn: l.window.__in, resize };
}
const cracks = game => Array.from(game.fx).filter(o => o.type === 'crack' && o.kind === 'ground');
// Whether a ground crack at o sits on a surface: a ledge top under it, or the floor (depth 0 to 120)
const onSurface = (game, o) => game.platforms.some(p => o.x >= p.x0 && o.x <= p.x1 && Math.abs(o.y - p.y) < 1e-6) ||
  (o.y >= game.groundY(0) - 1e-6 && o.y <= game.groundY(120) + 1e-6);

// A crack on the right ledge near its right end, and one on the floor
function setup(l) {
  const p = l.game.platforms.find(q => q.x0 > l.game.worldW * 0.6);
  assert.ok(p, 'no right ledge');
  l.fn.crack(p.x1 - 10, p.y, 'ground', 25);
  l.fn.crack(400, l.game.groundY(30), 'ground', 25);
  assert.equal(cracks(l.game).length, 2);
  return p;
}

test('turning Floating platforms off takes the cracks off the ledges (#541)', () => {
  const l = load();
  const p = setup(l);
  l.window.wallpaperPropertyListener.applyUserProperties({ platforms: { value: false } });
  assert.equal(l.game.platforms.length, 0);
  for (const o of cracks(l.game)) assert.ok(onSurface(l.game, o), 'a crack at x ' + o.x.toFixed(1) + ', y ' + o.y.toFixed(1) + ' is on no surface');
  assert.ok(!cracks(l.game).some(o => o.y === p.y), 'the crack on the ledge is still there');
  assert.equal(cracks(l.game).length, 1, 'the crack on the floor went too');
});

test('a resize that moves a ledge leaves no crack where the ledge was (#541)', () => {
  const l = load();
  setup(l);
  l.resize(900, 720);
  for (const o of cracks(l.game)) assert.ok(onSurface(l.game, o), 'a crack at x ' + o.x.toFixed(1) + ', y ' + o.y.toFixed(1) + ' is on no surface');
  assert.deepEqual(cracks(l.game).map(o => o.x), [400], 'not only the crack on the floor is left');
});

test('a resize to the same size keeps the crack on its ledge (#541)', () => {
  const l = load();
  setup(l);
  l.resize(1280, 720);
  assert.equal(cracks(l.game).length, 2);
});

test('a resize to the same size keeps the crack on a drifting ledge (#541, #675)', () => {
  const l = load({ movingplatforms: { value: true } });
  for (let i = 0; i < 180; i++) l.game.update(1 / 60);
  const p = l.game.platforms.find(q => q.drift);
  assert.ok(p, 'no ledge drifts');
  assert.ok(p.ox || p.oy, 'the ledge has not drifted');
  l.fn.crack((p.x0 + p.x1) / 2, p.y, 'ground', 25);
  assert.equal(cracks(l.game).length, 1);
  l.resize(1280, 720);
  assert.equal(cracks(l.game).length, 1, 'the crack on the drifting ledge went');
  for (const o of cracks(l.game)) assert.ok(onSurface(l.game, o), 'the crack is on no surface');
});
