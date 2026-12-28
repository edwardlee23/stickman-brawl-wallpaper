// A browser that loses its GPU process empties every canvas and fires contextrestored on each (issue
// #822): the backdrop, painted once into a canvas of its own, is painted again, and a paused
// wallpaper, whose screen is empty too, draws once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

// A canvas that keeps its listeners, and fires an event as a browser does
function fakeCanvas() {
  const on = {}, c = logCanvas();
  c.addEventListener = (k, f) => { (on[k] ??= []).push(f); };
  c.fire = k => { for (const f of on[k] ?? []) f({ type: k }); };
  return c;
}
function load(theme) {
  const screen = fakeCanvas(), made = [];
  let next = null, t = 0;
  const { game, window } = loadMain({
    canvas: screen, document: { createElement: () => { const c = fakeCanvas(); made.push(c); return c; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: f => { next = f; } },
    properties: { backgroundtheme: { value: theme } },
  });
  // Draws the next frame, and returns what it drew on the screen
  const frame = () => { t += 16; screen.log.length = 0; next(t); return screen.log.slice(); };
  frame();
  return { game, made, screen, frame, pause: () => window.wallpaperPropertyListener.setPaused(true) };
}

for (const theme of ['dojo', 'rooftop', 'comic', 'daynight', 'arena']) {
  for (const which of ['screen', 'cached']) {
    test(`${theme}: contextrestored on the ${which} canvas paints the backdrop again, once (#822)`, () => {
      const w = load(theme), cache = w.made[0];
      w.frame();
      assert.equal(w.game.bg.builds, 1);
      cache.log.length = 0;
      (which === 'screen' ? w.screen : cache).fire('contextrestored');
      assert.ok(w.frame().some(e => e.k === 'drawImage' && e.a[0] === cache), 'the backdrop was not drawn');
      assert.ok(cache.log.some(e => e.k === 'fillRect'), 'the emptied backdrop was not painted again');
      w.frame();
      assert.equal(w.game.bg.builds, 2);
    });
  }
}

test('a paused wallpaper draws once after contextrestored on either canvas (#822)', () => {
  for (const [theme, which] of [['plain', 'screen'], ['dojo', 'screen'], ['dojo', 'cached']]) {
    const w = load(theme), tag = theme + ', ' + which;
    w.pause();
    w.frame();
    assert.equal(w.frame().length, 0, tag + ': a paused frame drew with nothing to show');
    (which === 'screen' ? w.screen : w.made[0]).fire('contextrestored');
    const drawn = w.frame();
    assert.ok(drawn.some(e => e.k === 'fillRect') && drawn.some(e => e.k === 'stroke'), tag + ': the screen stayed blank');
    assert.equal(w.frame().length, 0, tag + ': drawn more than once');
  }
});
