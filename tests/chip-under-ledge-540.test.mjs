// A wall-splat chip that starts below a ledge top goes up past it and comes down onto it, so it
// lands on the top, not at its own start height under the ledge; one that crosses the top height
// outside the ledge falls on to the floor (issue #540).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load() {
  const { game, window } = loadMain({
    expose: 'window.__in = { chipLand, DEBRIS_G };',
    properties: { platforms: { value: true } },
  });
  game.update(1 / 60);
  return { game, fn: window.__in };
}

// The later time a chip from y with vy is at height h
const at = (G, y, vy, h) => (-vy + Math.sqrt(vy * vy + 4 * G * (h - y))) / (2 * G);

test('a chip from below a ledge top lands on the top when it comes down over the ledge (#540)', () => {
  const { game, fn } = load();
  const p = game.platforms[0];
  assert.ok(p.x0 > 50 && p.x0 < 150, 'the left ledge starts at x ' + p.x0);
  const G = fn.DEBRIS_G, fy = game.groundY(30), vx = 220, vy = -260;
  for (const below of [10, 20]) {
    const y = p.y + below;
    const tl = fn.chipLand(0, y, vx, vy, fy);
    const t = at(G, y, vy, p.y), x = vx * t;
    assert.ok(x >= p.x0 && x <= p.x1, 'the chip comes down at x ' + x.toFixed(1) + ', off the ledge');
    assert.ok(Math.abs(tl - t) < 1e-9, 'a chip from ' + below + ' below the top stops at t ' + tl.toFixed(3) + ', not ' + t.toFixed(3));
    assert.ok(Math.abs(y + vy * tl + G * tl * tl - p.y) < 1e-6, 'the chip stops off the top');
  }
});

test('a chip from below a ledge top that comes down past its end falls to the floor (#540)', () => {
  const { game, fn } = load();
  const p = game.platforms[0];
  const G = fn.DEBRIS_G, fy = game.groundY(30), vx = 220, vy = -260, y = p.y + 30;
  const x = vx * at(G, y, vy, p.y);
  assert.ok(x < p.x0, 'the chip comes down at x ' + x.toFixed(1) + ', over the ledge');
  const tl = fn.chipLand(0, y, vx, vy, fy);
  assert.ok(Math.abs(tl - at(G, y, vy, fy)) < 1e-9, 'the chip stops at t ' + tl.toFixed(3) + ', not on the floor');
});
