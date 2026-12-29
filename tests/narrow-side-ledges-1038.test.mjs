// In a very narrow world a side ledge's inner end is nearer the wall than a leaning body's head
// reaches, so a throw at the wall there put the whole head past the screen's side (#1038). Such
// ledges are left out; wherever a side ledge has the room they stay as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe } from './soak.mjs';

const load = (width, height, scale) => loadMain({ width, height, look: false, properties: { platforms: { value: true }, figurescale: { value: scale } } }).game;

test('side ledges too short for a body that leans to the wall are left out (#1038)', () => {
  for (const [w, h, scale] of [[1440, 3440, 200], [1440, 3440, 190], [1080, 2520, 200], [505, 1439, 175], [505, 1439, 200]]) {
    assert.equal(load(w, h, scale).platforms.length, 0, w + 'x' + h + ' at ' + scale + '%');
  }
});

test('side ledges with the room stay where they were (#1038)', () => {
  for (const [w, h, scale] of [[1080, 2160, 200], [1440, 3440, 180], [720, 1280, 200], [1440, 3440, 100]]) {
    const { platforms: [a, b], platforms, worldW } = load(w, h, scale), at = w + 'x' + h + ' at ' + scale + '%';
    assert.equal(platforms.length, 2, at);
    for (const [got, share] of [[a.x0, 0.1], [a.x1, 0.32], [b.x0, 0.68], [b.x1, 0.9]]) assert.ok(Math.abs(got - worldW * share) < 1e-9, at + ': an end at ' + got);
  }
});

test('the shortest side ledges there are keep all but the rim of a leaning head on the screen (#1038)', () => {
  // A 540 high window at 100%: the world is as wide as the window
  const { platforms, L } = load(122, 540, 100);
  assert.equal(platforms.length, 2);
  const lean = L.torso + L.neck + L.head;   // From the hip to the head's center, bent level
  assert.ok(platforms[0].x1 - lean >= -L.head, 'a head at ' + (platforms[0].x1 - lean));
  assert.equal(load(121, 540, 100).platforms.length, 0);
});

test('no head goes past a side wall on an ultrawide screen turned upright, at 200% (#1038)', () => {
  const c = matrix().find(d => d.name === '8f ledges items all 200% upright normal ffa steady');
  assert.ok(c, 'the soak matrix has no such case');
  // A suplex on a side ledge, 16 s in
  assert.deepEqual(soak(c, { seed: 3, seconds: 18, only: ['off-screen'] }).slice(0, 5).map(f => describe(c, 3, f)), []);
});
