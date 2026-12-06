// The wallpaper as ES modules (issue #620): main.js and what it imports, the stand-in settings
// listener index.html puts in place before them, and the server a plain browser needs for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, modules } from './load-main.mjs';
import { serve } from '../scripts/serve.mjs';

const html = readFileSync(new URL('../wallpaper/index.html', import.meta.url), 'utf8');
const standIn = html.match(/<script>([\s\S]*?)<\/script\s*>/i)[1];

test('the modules run each after the ones it imports, main.js last', () => {
  const at = new Map(modules.map((m, i) => [m.name, i]));
  assert.equal(modules.at(-1).name, 'main.js');
  for (const m of modules) {
    for (const [, name] of m.text.matchAll(/^import\s+(?:\{[^}]*\}\s+from\s+)?'\.\/([\w-]+\.js)';$/gm)) {
      assert.ok(at.has(name), m.name + ' imports ' + name + ', which is not loaded');
    }
  }
  // Every import line is one the loader takes out; anything else would reach the sandbox
  for (const m of modules) assert.doesNotMatch(m.body, /^\s*(import|export)\b/m, m.name);
});

test('settings Wallpaper Engine hands over before main.js runs are applied once it has (#620)', () => {
  const { game, window } = loadMain({
    prelude: standIn + "window.wallpaperPropertyListener.applyUserProperties({ fightercount: { value: 5 }, showhealth: { value: false } });" +
      'window.wallpaperPropertyListener.applyGeneralProperties({ fps: 30 }); window.__standIn = window.wallpaperPropertyListener;',
  });
  assert.equal(game.fighters.length, 5);
  assert.equal(game.cfg.showHP, false);
  assert.equal(game.cfg.fps, 30);
  // The same object, so a listener Wallpaper Engine held on to still reaches the wallpaper
  assert.equal(window.wallpaperPropertyListener, window.__standIn);
  window.__standIn.applyUserProperties({ fightercount: { value: 3 } });
  assert.equal(game.fighters.length, 3);
});

test('settings that come after main.js has run go straight to it', () => {
  const { game, window } = loadMain({ prelude: standIn });
  assert.equal(game.fighters.length, 2);
  window.wallpaperPropertyListener.applyUserProperties({ fightercount: { value: 4 } });
  assert.equal(game.fighters.length, 4);
});

test('scripts/serve.mjs serves the wallpaper folder, and only it', async () => {
  const s = await serve({ transform: (name, text) => name === 'main.js' ? '// served\n' + text : text });
  try {
    const get = async p => { const r = await fetch(s.url + p); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; };
    const index = await get('');
    assert.equal(index.status, 200);
    assert.match(index.type, /^text\/html/);
    assert.match(index.text, /<script type="module" src="main\.js"><\/script>/);
    const main = await get('main.js');
    assert.match(main.type, /^text\/javascript/);
    assert.ok(main.text.startsWith('// served\n'), 'transform');
    const util = await get('util.js');
    assert.equal(util.text, readFileSync(new URL('../wallpaper/util.js', import.meta.url), 'utf8'));
    assert.equal((await get('project.json')).status, 200);
    assert.equal((await get('..%2Fpackage.json')).status, 404);
    assert.equal((await get('nothing.js')).status, 404);
  } finally {
    await s.close();
  }
});
