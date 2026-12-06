// The slow-motion finish does not come back after a knockout replay (issue #678). At 200-300%
// Speed the replay's tail of steps ends before the 1.2 s of slow motion does; the slow motion's
// clock stood still through the replay, so the rest of it, zoom included, played after the replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source } from './load-main.mjs';

const SIM_ANCHOR = 'acc += sim;';
const counted = source.replace(SIM_ANCHOR, 'window.__sim += sim; ' + SIM_ANCHOR);

function load(search) {
  let most = 0;
  const stub = new Proxy(function () {}, { get: () => stub, set: () => true, apply: () => stub });
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'setTransform' ? (a) => { if (a !== 1) most = Math.max(most, a); }
      : k === 'measureText' ? t => ({ width: String(t).length * 8 }) : stub,
    set: () => true,
  });
  let next = null;
  const { window } = loadMain({
    search, ctx, patch: () => counted,
    window: { __sim: 0 },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Math, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
    random: null,
  });
  return {
    game: window.__stickmanBrawl, we: window.wallpaperPropertyListener,
    frame: now => { most = 0; next(now); }, sim: () => window.__sim, scale: () => most,
  };
}
const hold = game => { for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 }); };

for (const speed of [2, 3]) {
  test(`at ${speed * 100}% Speed the view and game time are back to normal right after a knockout replay (issue #678)`, () => {
    const w = load(`?count=2&seed=7&reducemotion=0&speed=${speed}`);
    w.we.applyUserProperties({ slowmofinish: { value: true }, knockoutreplay: { value: true } });
    assert.equal(w.game.cfg.speed, speed);
    let t = 0;
    const tick = () => { hold(w.game); w.frame(t += 1000 / 60); };
    for (let i = 0; i < 180; i++) tick();   // 3 s of fight, recorded
    const base = w.scale();
    assert.ok(base > 0, 'nothing was drawn');
    const f = w.game.fighters[1];
    f.hp = 0; f.ko(0, -40);
    let n = 0;
    while (w.game.replay.phase !== 'play' && n++ < 600) tick();
    assert.equal(w.game.replay.phase, 'play', 'the replay did not start');
    while (w.game.replay.phase === 'play' && n++ < 1200) tick();
    assert.equal(w.game.replay.phase, null, 'the replay did not end');
    for (let i = 0; i < 10; i++) {
      const s0 = w.sim();
      tick();
      const rate = (w.sim() - s0) * 60;
      assert.ok(Math.abs(w.scale() - base) < 1e-9, `frame ${i} after the replay drawn at scale ${w.scale().toFixed(3)}, base ${base.toFixed(3)}`);
      assert.ok(Math.abs(rate - speed) < 1e-6, `frame ${i} after the replay ran game time at ${rate.toFixed(3)}, Speed ${speed}`);
    }
  });
}
