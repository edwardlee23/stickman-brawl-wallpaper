// A hidden page (a browser tab in the background) holds the fight as Wallpaper Engine's
// setPaused does: no step runs and nothing is drawn until it shows again (issue #621).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load(state = 'visible') {
  const doc = { visibilityState: state, listeners: {} };
  doc.addEventListener = (k, f) => { (doc.listeners[k] ??= []).push(f); };
  let next = null, draws = 0;
  const ctx = new Proxy({}, { get: (_, k) => (k === 'fillRect' ? () => { draws++; } : () => ({ addColorStop() {} })), set: () => true });
  const { game, window, context } = loadMain({
    search: '?count=2&seed=5', random: null, ctx, document: doc,
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
  });
  let t = 0;
  return {
    game, doc, we: window.wallpaperPropertyListener,
    frames: n => { for (let i = 0; i < n; i++) { t += 1000 / 60; next(t); } },
    draws: () => draws,
    // loadMain hands main.js a copy of doc, its document
    show: s => { context.document.visibilityState = s; for (const f of doc.listeners.visibilitychange ?? []) f(); },
  };
}
const clocks = game => game.fighters.map(f => f.time);

test('a page that is hidden holds the fight and draws nothing, and runs on when shown (#621)', () => {
  const w = load();
  const start = clocks(w.game);
  w.frames(30);
  const before = clocks(w.game);
  assert.ok(before.every((t, i) => t > start[i]), 'the fight did not run while visible');
  w.show('hidden');
  const drawn = w.draws();
  w.frames(60);
  assert.deepEqual(clocks(w.game), before, 'the fight ran on while the page was hidden');
  assert.equal(w.draws(), drawn, 'frames were drawn while the page was hidden');
  w.show('visible');
  w.frames(10);
  assert.ok(clocks(w.game).every((t, i) => t > before[i]), 'the fight did not run on when shown again');
});

test('a page opened hidden starts held (#621)', () => {
  const w = load('hidden');
  const before = clocks(w.game);
  w.frames(30);
  assert.deepEqual(clocks(w.game), before, 'the fight ran while the page was hidden');
  w.show('visible');
  w.frames(30);
  assert.ok(clocks(w.game).every((t, i) => t > before[i]), 'the fight did not start when shown');
});

test('showing the page does not undo Wallpaper Engine\'s pause (#621)', () => {
  const w = load();
  w.frames(10);
  w.we.setPaused(true);
  w.show('hidden');
  w.show('visible');
  const before = clocks(w.game);
  w.frames(30);
  assert.deepEqual(clocks(w.game), before, 'the fight ran while Wallpaper Engine had it paused');
  w.we.setPaused(false);
  w.frames(10);
  assert.ok(clocks(w.game).every((t, i) => t > before[i]), 'the fight did not run on when Wallpaper Engine resumed it');
});
