// A stalled round times out after 150 real seconds at any Speed, as the owner chose in #472
// ("the banner and round time-out count real time"). Only the banner was changed then: the
// time-out ran on game time, so at 25% a stalled round waited 600 s and at 300% only 50 s
// (issue #533).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const FRAME = 1000 / 60;

// Holds every standing fighter in a long flinch, so nobody attacks and the round stalls
function hold(game) {
  for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 });
}

// Real seconds, through the real frame loop at 60 Hz, until a stalled round of two gives way
// to a new one, at the given Speed (in %)
function timeout(speed) {
  let next = null;
  const { game, window } = loadMain({ search: '?count=2', look: false, globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } } });
  window.wallpaperPropertyListener.applyUserProperties({ gamespeed: { value: speed } });
  assert.equal(game.cfg.speed, speed / 100);
  let t = FRAME;
  hold(game); next(t);
  const first = game.fighters[0], start = t;
  for (let i = 0; i < 60 * 700 && game.fighters[0] === first; i++) { hold(game); next(t += FRAME); }
  assert.notEqual(game.fighters[0], first, 'no new round within 700 s');
  return (t - start) / 1000;
}

for (const speed of [25, 100, 300]) {
  test(`a stalled round times out after 150 real seconds at ${speed}% speed (#533)`, () => {
    const s = timeout(speed);
    assert.ok(Math.abs(s - 150) < 0.1, `the round timed out after ${s.toFixed(2)} s`);
  });
}
