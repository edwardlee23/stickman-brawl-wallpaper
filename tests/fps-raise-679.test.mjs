// Raising the FPS limit takes effect on the next refresh (issue #679): the time the next frame was
// due was set from the old limit, so going from 10 to 60 fps held the fight for up to 100 ms, and
// from 1 to 60 fps for up to a second, then ran the steps it had missed in a burst.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load() {
  let draws = 0;
  const stub = new Proxy(function () {}, { get: () => stub, set: () => true, apply: () => stub });
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'fillRect'
      ? (x, y, w, h) => { if (x === 0 && y === 0 && w === 1280 && h === 720) draws++; }
      : stub,
    set: () => true,
  });
  let next = null;
  const { window } = loadMain({
    search: '?count=2', ctx,
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Math, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
    random: null,
  });
  return { game: window.__stickmanBrawl, we: window.wallpaperPropertyListener, frame: now => next(now), draws: () => draws };
}
const hold = game => { for (const f of game.fighters) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 }); };

for (const from of [10, 1]) {
  test(`raising the FPS limit from ${from} to 60 steps and draws on the next refresh (issue #679)`, () => {
    const { game, we, frame, draws } = load();
    we.applyGeneralProperties({ fps: from });
    const hz = 144;
    let i = 0;
    // Run until a frame is drawn, then 5 refreshes on (35 ms, a third of a 10 fps interval)
    for (let d = draws(); i < hz * 3; ) { hold(game); frame(++i * 1000 / hz); if (i > hz && draws() > d) break; d = draws(); }
    for (let k = 0; k < 5; k++) { hold(game); frame(++i * 1000 / hz); }
    we.applyGeneralProperties({ fps: 60 });
    // The next refresh draws and steps, spending the 41.7 ms since the last frame drawn and no more
    const f = game.fighters[0], t0 = f.time, d0 = draws();
    hold(game); frame(++i * 1000 / hz);
    assert.equal(draws() - d0, 1, 'the next refresh after the change drew nothing');
    const steps = Math.round((f.time - t0) * 60);
    assert.ok(steps >= 2 && steps <= 3, `the next refresh after the change ran ${steps} steps`);
    // And the new limit holds from there: about 60 frames in the next second
    const d1 = draws();
    for (let k = 0; k < hz; k++) { hold(game); frame(++i * 1000 / hz); }
    assert.ok(Math.abs(draws() - d1 - 60) <= 1, `drew ${draws() - d1} frames in the second after the change`);
  });
}

for (const from of [30, 60]) {
  test(`${from === 30 ? 'sending the same FPS limit again' : 'lowering the FPS limit from 60 to 30'} keeps the rate even`, () => {
    const { game, we, frame, draws } = load();
    we.applyGeneralProperties({ fps: from });
    let i = 0;
    for (; i < 144; i++) { hold(game); frame((i + 1) * 1000 / 144); }
    we.applyGeneralProperties({ fps: 30 });
    const d0 = draws();
    for (let k = 0; k < 144; k++) { hold(game); frame((++i) * 1000 / 144); }
    assert.ok(Math.abs(draws() - d0 - 30) <= 1, `drew ${draws() - d0} frames a second`);
  });
}
