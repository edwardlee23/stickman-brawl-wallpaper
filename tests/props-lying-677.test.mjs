// Props laid out or slid by a resize next to a body lying down or knocked out do not break at
// once: a body that reaches into a prop breaks it, so no prop is put where one already does (#677).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__m = { props, stats };';

function load(seed, props) {
  const listeners = {};
  const l = loadMain({
    search: '?count=16&mode=ffa', width: 1280, height: 720, seed, expose: EXPOSE, look: false,
    properties: { props: { value: props } },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  const resize = (w, h) => { l.window.innerWidth = w; l.window.innerHeight = h; listeners.resize(); };
  return { ...l, M: l.window.__m, resize };
}
// Every fighter lies across the floor, spread over its width and depth; every fourth is knocked out
function layDown(game) {
  game.fighters.forEach((f, i) => {
    Object.assign(f, { x: game.worldW * (0.1 + 0.054 * i), z: 20 + (i % 4) * 27, alt: 0, va: 0, vx: 0, vz: 0, hp: 1e6, cool: 999,
      state: 'down', st: 0, downDur: 999, rot: (i % 2 ? 1 : -1) * Math.PI / 2, fallSign: i % 2 ? 1 : -1, facing: i % 3 ? 1 : -1 });
    f.W = f.joints();
  });
  game.fighters.forEach((f, i) => { if (i % 4 === 3) { f.hp = 0; f.ko(0, 0); } });
  for (let k = 0; k < 90; k++) game.update(DT);   // The ragdolls come to rest
  for (const f of game.fighters) if (f.state === 'down') f.st = 0;
}

test('Props turned on beside bodies lying and knocked out breaks none in the first step (#677)', () => {
  let laid = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { game, window, M } = load(seed, false);
    game.update(DT);
    layDown(game);
    window.wallpaperPropertyListener.applyUserProperties({ props: { value: true } });
    const n = M.props.length, broke = M.stats.props || 0;
    laid += n;
    game.update(DT);
    assert.equal((M.stats.props || 0) - broke, 0, 'seed ' + seed + ': a prop broke in the first step');
    assert.equal(M.props.length, n, 'seed ' + seed + ': a prop went in the first step');
  }
  assert.ok(laid >= 30, 'only ' + laid + ' props were laid out');
});

test('a resize beside bodies lying and knocked out breaks no prop in the first step (#677)', () => {
  let had = 0, kept = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { game, M, resize } = load(seed, true);
    game.update(DT);
    layDown(game);
    had += M.props.length;
    for (const w of [896, 1280, 1100]) {
      resize(w, 720);
      const broke = M.stats.props || 0;
      game.update(DT);
      assert.equal((M.stats.props || 0) - broke, 0, 'seed ' + seed + ', width ' + w + ': a prop broke in the first step');
    }
    kept += M.props.length;
  }
  // A prop with no spot clear of the bodies goes, unbroken; most find one
  assert.ok(had >= 10 && kept >= had * 0.6, kept + ' of ' + had + ' props were left');
});
