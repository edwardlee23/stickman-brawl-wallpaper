// Two gaps in what a frame shows. With an FPS limit on, a resize or a new Figure size clears the
// canvas, and it stayed blank until the next frame the limit allows (#821). A round that timed out
// started the next one inside a step, and the knockout replay recorded its fighters before
// anything had posed them, so a replay from there opened with nobody in the picture (#823).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Runs frames of 1/60 s; count(k, a) is handed each call on the canvas and its arguments
function load(search, count, properties, expose) {
  let next = null, t = 0;
  const L = {};
  const ctx = new Proxy({}, { get: (_, k) => (...a) => { count(k, a); return { addColorStop() {} }; }, set: () => true });
  const { game, window } = loadMain({
    search, ctx, random: null, properties, expose, window: { addEventListener: (k, f) => { L[k] = f; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
  });
  return { game, window, L, frame: () => next(t += 1000 / 60) };
}

const CHANGES = {
  'a resize': ({ window, L }) => { window.innerWidth = 1000; L.resize(); },
  'a new Figure size': ({ window }) => window.wallpaperPropertyListener.applyUserProperties({ figurescale: { value: 120 } }),
};
for (const fps of [10, 30]) for (const [name, change] of Object.entries(CHANGES)) {
  test('#821: ' + name + ' under a limit of ' + fps + ' draws on the next refresh, once, and runs no step', () => {
    let draws = 0, heads = 0, r = 0;
    const w = load('?count=4&seed=3', (k, a) => {
      if (k === 'fillRect' && a[0] === 0 && a[1] === 0 && a[2] === w.window.innerWidth) draws++;
      if (k === 'arc' && Math.abs(a[2] - r) < 1e-9) heads++;
    });
    r = w.game.L.head;
    w.window.wallpaperPropertyListener.applyGeneralProperties({ fps });
    const every = 60 / fps;
    for (let i = 0; i < 60; i++) w.frame();
    // Up to a frame that was just drawn: the limit allows the next one `every` refreshes on
    for (const d = draws; draws === d;) w.frame();
    change(w);
    const d = draws, times = () => w.game.fighters.map(f => f.time), before = times();
    heads = 0;
    w.frame();
    assert.equal(draws - d, 1, 'the cleared canvas stayed blank');
    assert.ok(heads >= 4, heads + ' heads drawn');   // A shadow clone's counts too
    assert.deepEqual(times(), before, 'the fight moved');
    // The limit holds on: nothing more is drawn before the frame it was due to draw
    for (let i = 2; i < every; i++) w.frame();
    assert.equal(draws - d, 1, 'drew again before the limit allows');
    assert.deepEqual(times(), before, 'the fight moved before the limit allows');
    w.frame();
    assert.equal(draws - d, 2, 'the frame the limit allows was not drawn');
    assert.notDeepEqual(times(), before, 'the fight did not go on');
  });
}

for (const steps of [0, 30, 90, 130]) {
  test('#823: a replay of a knockout ' + steps + ' steps after a time-out shows every fighter from its first frame', () => {
    let heads = 0, r = 0;
    const { game, frame } = load('?count=2&seed=3', (k, a) => { if (k === 'arc' && Math.abs(a[2] - r) < 1e-9) heads++; },
      { knockoutreplay: { value: true } }, 'window.__stickmanBrawl.__in = { setRoundTime, replay };');
    r = game.L.head;
    const { setRoundTime, replay } = game.__in;
    // Both stand still, so nothing but the test ends the round
    const step = () => {
      for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 });
      heads = 0;
      frame();
      return heads;
    };
    for (let i = 0; i < 60; i++) step();
    const first = game.fighters[0];
    setRoundTime(151);
    for (let i = 0; i < 5 && game.fighters[0] === first; i++) step();
    assert.notEqual(game.fighters[0], first, 'the round did not time out');
    for (let i = 0; i < steps; i++) step();
    const f = game.fighters[1];
    f.hp = 0; f.ko(0, -40);
    for (let i = 0; i < 200 && replay.phase !== 'play'; i++) step();
    assert.equal(replay.phase, 'play', 'no replay');
    const drawn = Array.from({ length: 8 }, step);   // A knockout's effects may add circles of a head's size
    assert.ok(drawn.every(n => n >= 2), 'heads drawn in the first frames: ' + drawn.join(' '));
  });
}
