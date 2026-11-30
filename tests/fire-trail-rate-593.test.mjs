// Issue #593: the fireball's spark trail rolled its chance once per substep, so a shorter step
// (a high refresh rate, 25% speed, the slow-motion finish) drew it 2.5 to 4 times as dense. The
// chance is now per unit of time, so a second of flight leaves about as many sparks at any step
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const HEAD = 'function spawnSparks(x, y, col, n, up, speed = 1) {';

// Sparks spawned by 20 fire shots that each fly for one game second in steps of dt, far from
// every fighter's depth so none of them hits
function trailSparks(dt) {
  const { window } = loadMain({
    seed: 593,
    patch: src => {
      if (!src.includes(HEAD)) throw new Error('main.js no longer has ' + HEAD);
      return src.replace(HEAD, () => HEAD + ' window.__sparks = (window.__sparks || 0) + n;');
    },
    expose: 'window.__in = { updateShots };',
  });
  const game = window.__stickmanBrawl, owner = game.fighters[0];
  window.__sparks = 0;
  for (let k = 0; k < 20; k++) {
    game.shots.length = 0;
    game.shots.push({ x: 100, y: 120, vx: 300, vy: 0, z: 9999, owner, m: null, life: 3, col: '#f80', kind: 'fire', dmg: 10 });
    const steps = Math.round(1 / dt);
    for (let i = 0; i < steps; i++) window.__in.updateShots(dt);
    assert.equal(game.shots.length, 1, 'the shot ended before its second of flight');
  }
  return window.__sparks;
}

test('a fireball leaves about as many trail sparks a second at any step (#593)', () => {
  const at60 = trailSparks(1 / 60);
  assert.ok(at60 > 500, 'too few sparks at 1/60 s: ' + at60);
  for (const dt of [1 / 144, 1 / 240]) {
    const n = trailSparks(dt);
    assert.ok(Math.abs(n - at60) <= at60 * 0.2, 'sparks at 1/' + Math.round(1 / dt) + ' s: ' + n + ', at 1/60 s: ' + at60);
  }
});
