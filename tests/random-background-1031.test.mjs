// The Random background (issue #1031): another drawn scene every third round, by the round's number
// and the seed, which fades in over the round's first half second. Whatever is drawn by the backdrop
// (the weather, the inks, the head fills, the crowd, the floor) goes by the scene that shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const v = x => ({ value: x });
const DT = 1 / 60;
const SCENES = ['dojo', 'rooftop', 'comic', 'daynight', 'arena'];
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

function load({ theme = 'random', props = {}, seed = 3, width = 1280, height = 720 } = {}) {
  const screen = logCanvas(), made = [], on = {};
  // Each stroke and fill is logged with the clip it was made under: its rule, its boxes and how many
  // lines are in it besides
  const log = screen.getContext();
  let boxes = [], lines = 0;
  log.clipped = null;
  const calls = {
    beginPath() { boxes = []; lines = 0; log.beginPath(); },
    rect(...a) { boxes.push(a); },
    moveTo(x, y) { lines++; log.moveTo(x, y); },
    clip(rule) { log.clipped = { rule, boxes: boxes.slice(), lines }; },
  };
  screen.getContext = () => new Proxy(log, { get: (_, k) => calls[k] ?? log[k] });
  let next = null, t = 0;
  const { game, window } = loadMain({
    search: '?count=4&mode=ffa&seed=' + seed, width, height, canvas: screen, random: null,
    document: { createElement: () => { const c = logCanvas(); made.push(c); return c; } },
    window: { addEventListener: (k, f) => { on[k] = [...(on[k] ?? []), f]; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: f => { next = f; } },
    expose: 'window.__in = { scene, sceneOf, shownTheme, lineInk, dojoPanes, repaint, shownScenes, headFillAt: (x, y) => headFillAt(shownScenes(), x, y), fx, get S() { return S; } };',
    properties: { backgroundtheme: v(theme), reducemotion: v(false), ...props },
  });
  const inner = window.__in;
  return {
    game, window, screen, made, on, inner, scene: inner.scene,
    set: p => window.wallpaperPropertyListener.applyUserProperties(p),
    pause: () => window.wallpaperPropertyListener.setPaused(true),
    draw: () => { screen.log.length = 0; game.render(); return screen.log.slice(); },
    frame: (ms = 1000 / 60) => { t += ms; screen.log.length = 0; next(t); return screen.log.slice(); },
    // Puts the wallpaper in the middle of a fade: share of it done, from old to theme
    fade: (old, to, share) => Object.assign(inner.scene, { old, theme: to, t: share / 2 }),
    held: () => made.filter(c => c.width > 0),
  };
}
// The whole-screen copies drawn (the crowd's groups are not as high), each with its alpha
const backdrops = (w, log) => log.filter(e => e.k === 'drawImage' && e.a.length === 5 && e.a[4] === w.window.innerHeight).map(e => ({ img: e.a[0], alpha: e.globalAlpha }));

// ---------- Which scene ----------
test('every scene stays three rounds, none follows itself, and each comes up in every 15 rounds (#1031)', () => {
  const orders = new Set();
  for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const { inner: { sceneOf } } = load({ seed });
    const shown = Array.from({ length: 300 }, (_, i) => sceneOf(3 * i + 1));
    shown.forEach((s, i) => {
      assert.deepEqual([sceneOf(3 * i + 2), sceneOf(3 * i + 3)], [s, s], 'rounds from ' + (3 * i + 1));
      assert.notEqual(s, shown[i + 1], 'seed ' + seed + ': the scene of round ' + (3 * i + 1) + ' follows itself');
    });
    const laps = Array.from({ length: 60 }, (_, i) => shown.slice(5 * i, 5 * i + 5));
    for (const lap of laps) assert.deepEqual([...lap].sort(), [...SCENES].sort());
    assert.ok(new Set(laps.map(String)).size > 20, 'the same order comes back again and again');
    orders.add(String(laps[0]));
  }
  assert.ok(orders.size > 4, 'the seed hardly changes the order');
});

test('a seed always gives the same scenes (#1031)', () => {
  // One of whose laps would have begun with the scene before it
  const { inner: { sceneOf } } = load({ seed: 4 });
  assert.equal(Array.from({ length: 15 }, (_, i) => sceneOf(3 * i + 1)).join(' '),
    'daynight dojo comic arena rooftop arena rooftop dojo daynight comic daynight rooftop dojo comic arena');
});

test('the scene changes as a round begins, and only then (#1031)', () => {
  const w = load();
  for (let round = 1; round <= 12; round++) {
    if (round > 1) w.game.newRound();
    for (let i = 0; i < 40; i++) w.game.update(DT);
    assert.equal(w.inner.shownTheme(), w.inner.sceneOf(round), 'round ' + round);
  }
});

test('a seeded fight with Random is the one Plain has (#1031)', () => {
  const run = theme => {
    const w = load({ theme }), out = [];
    for (let round = 0; round < 7; round++) {
      for (let i = 0; i < 90; i++) w.frame();
      out.push(w.game.fighters.map(f => [f.x, f.z, f.alt, f.hp, f.state]));
      w.game.newRound();
    }
    return JSON.stringify([out, w.game.stats]);
  };
  assert.equal(run('random'), run('plain'));
});

// ---------- The fade ----------
test('the new scene fades in over the first half second of its round, and then one cache is held (#1031)', () => {
  const w = load();
  // The first round's scene is there from the first frame: there is none to fade from
  const [{ img: first, alpha }, ...more] = backdrops(w, w.frame());
  assert.deepEqual([alpha, more.length], [1, 0]);
  const from = w.inner.sceneOf(1), to = w.inner.sceneOf(4);
  assert.ok(from !== 'arena' && to !== 'arena', 'the arena is always drawn first: take another seed');
  const builds = w.game.bg.builds;
  for (let i = 0; i < 3; i++) w.game.newRound();
  const start = backdrops(w, w.draw());
  assert.deepEqual(start.map(d => d.alpha), [1, 0]);
  assert.equal(start[0].img, first, 'the old scene was painted again');
  let last = 0;
  for (let i = 1; i < 30; i++) {
    w.game.update(DT);
    const drawn = backdrops(w, w.draw());
    assert.deepEqual(drawn.map(d => d.img), start.map(d => d.img), 'step ' + i);
    assert.equal(drawn[0].alpha, 1);
    assert.ok(near(drawn[1].alpha, i / 30), 'step ' + i + ': ' + drawn[1].alpha);
    last = drawn[1].alpha;
  }
  assert.ok(last > 0.95);
  for (let i = 0; i < 2; i++) w.game.update(DT);
  assert.deepEqual(backdrops(w, w.draw()), [{ img: start[1].img, alpha: 1 }]);
  assert.equal(w.game.bg.builds, builds + 1, 'a scene was painted more than once');
  assert.deepEqual([first.width, first.height], [0, 0], 'the old scene is still held');
  assert.equal(w.game.bg.canvas, start[1].img);
});

test('what is drawn after the backdrop is not faded with it (#1031)', () => {
  const w = load();
  w.fade('dojo', 'comic', 0.4);
  const log = w.draw(), after = log.slice(log.findLastIndex(e => e.k === 'drawImage' && e.a[4] === 720) + 1);
  assert.equal(after[0].globalAlpha, 0.035, 'the floor band');
});

test('the arena fades with its crowd as one picture, in and out (#1031)', () => {
  for (const [old, to, share, cover] of [['dojo', 'arena', 0.25, 0.75], ['arena', 'dojo', 0.25, 0.25]]) {
    const w = load();
    w.fade(old, to, share);
    const drawn = w.draw().filter(e => e.k === 'drawImage' && e.a.length === 5);
    // The arena, its six groups, all opaque, and the other scene over them
    assert.equal(drawn.length, 8);
    assert.deepEqual(drawn.map(e => e.globalAlpha), [1, 1, 1, 1, 1, 1, 1, cover], old + ' to ' + to);
    assert.equal(drawn[7].a[4], 720);
    assert.equal(w.held().length, 8);
    w.scene.t = 1;
    w.draw();
    assert.equal(w.held().length, to === 'arena' ? 7 : 1, 'after ' + old + ' to ' + to);
  }
});

test('a redraw in the middle of a paused fade is the same picture (#1031)', () => {
  const w = load({ props: { weather: v('rain') } });
  w.frame();
  for (let i = 0; i < 3; i++) w.game.newRound();
  for (let i = 0; i < 12; i++) w.frame();
  w.pause();
  const again = () => { w.set({ showscore: v(false) }); return w.frame().filter(e => e.k === 'drawImage' || e.clipped).map(e => [e.k, e.a, e.m, e.globalAlpha]); };
  const first = again();
  assert.equal(backdrops(w, w.draw()).length, 2, 'no fade');
  assert.deepEqual(again(), first);
});

test('a resize in the middle of a fade leaves no old size behind (#1031)', () => {
  const w = load();
  w.fade('rooftop', 'comic', 0.5);
  w.draw();
  w.window.innerWidth = 1600; w.window.innerHeight = 900;
  for (const f of w.on.resize) f();
  assert.equal(backdrops(w, w.draw()).length, 2);
  assert.deepEqual(w.held().map(c => [c.width, c.height]), [[1600, 900], [1600, 900]]);
});

test('leaving Random in the middle of a fade lets both scenes go (#1031)', () => {
  for (const theme of ['plain', 'dojo']) {
    const w = load();
    w.fade('arena', 'comic', 0.5);
    w.draw();
    w.set({ backgroundtheme: v(theme) });
    assert.equal(backdrops(w, w.draw()).length, theme === 'plain' ? 0 : 1);
    assert.equal(w.held().length, theme === 'plain' ? 0 : 1, theme);
  }
});

test('a graphics reset in the middle of a fade paints both scenes again (#1031, #822)', () => {
  const w = load();
  w.fade('dojo', 'comic', 0.5);
  w.draw();
  const builds = w.game.bg.builds;
  w.inner.repaint();   // What each cache's contextrestored calls: tests/graphics-reset-822.test.mjs
  w.draw();
  assert.equal(w.game.bg.builds, builds + 2);
});

// ---------- Who reads the scene ----------
test('the shares of what shows add up to 1, in a fade and out of one (#1031)', () => {
  const w = load();
  for (const share of [0, 0.3, 0.8, 1]) {
    w.fade('dojo', 'arena', share);
    const shares = Object.fromEntries(Array.from(w.inner.shownScenes(), s => [s.theme, s.share]));
    assert.ok(near(shares.arena, share), 'the arena at ' + share + ' is ' + shares.arena);
    assert.ok(near((shares.dojo ?? 0) + shares.arena, 1));
  }
});

test('the scene that covers more of the screen is the one the inks go by (#1031)', () => {
  const w = load({ props: { linecolor: v('0 0 0') } }), ink = theme => { w.set({ backgroundtheme: v(theme) }); const c = w.inner.lineInk(); w.set({ backgroundtheme: v('random') }); return c; };
  const dojo = ink('dojo'), arena = ink('arena');
  assert.notEqual(dojo, arena);
  for (const [share, theme, want] of [[0, 'dojo', dojo], [0.49, 'dojo', dojo], [0.5, 'arena', arena], [1, 'arena', arena]]) {
    w.fade('dojo', 'arena', share);
    assert.equal(w.inner.shownTheme(), theme, 'at ' + share);
    assert.equal(w.inner.lineInk(), want, 'at ' + share);
  }
});

test('a head is filled with the two backdrops behind it, mixed as they show (#1031)', () => {
  const w = load();
  w.game.bg.now = () => new Date(2026, 0, 1, 12, 0);
  const at = (old, to, share, x = 300, y = 100) => { w.fade(old, to, share); w.draw(); return w.inner.headFillAt(x, y); };
  assert.equal(at('dojo', 'comic', 1), '#16141d');
  assert.equal(at('dojo', 'comic', 0), '#1a1510');
  assert.equal(at('dojo', 'comic', 0.5), '#181517');
  // Drawn in the other order, mixed the same
  assert.equal(at('arena', 'dojo', 0.25), at('dojo', 'arena', 0.75));
  // Day and night at the head's own place
  const sky = at('dojo', 'daynight', 1), low = at('dojo', 'daynight', 1, 300, 300);
  assert.notEqual(sky, low);
  assert.notEqual(at('dojo', 'daynight', 0.5), at('dojo', 'daynight', 0.5, 300, 300));
});

test('rain stays behind the Dojo\'s windows and fades over the rest of the screen (#1031)', () => {
  const w = load({ props: { weather: v('rain') } });
  const rain = () => w.draw().filter(e => e.k === 'stroke' && /^rgba\(170,190,225/.test(e.strokeStyle)).map(e => ({ alpha: e.globalAlpha, clip: e.clipped }));
  const panes = () => JSON.parse(JSON.stringify(w.inner.dojoPanes().map(p => [p.x, p.y, p.w, p.h].map(n => n / w.inner.S))));
  for (const [old, to, alpha] of [['dojo', 'comic', 0.25], ['comic', 'dojo', 0.75]]) {
    w.fade(old, to, 0.25);
    const [inside, outside, ...more] = rain();
    assert.equal(more.length, 0);
    assert.equal(inside.alpha, 1);
    assert.deepEqual(inside.clip.boxes, panes());
    assert.deepEqual([inside.clip.lines, outside.clip.lines], [0, 0], 'the rain drawn before is in the clip');
    assert.ok(near(outside.alpha, alpha), old + ' to ' + to + ': ' + outside.alpha);
    assert.equal(outside.clip.rule, 'evenodd');
    // The panes cut out of a box over the whole screen
    assert.deepEqual(outside.clip.boxes.slice(0, -1), panes());
    const W = 1280 / w.inner.S, H = 720 / w.inner.S;
    assert.deepEqual(outside.clip.boxes.at(-1), [-W, -H, 3 * W, 3 * H]);
  }
  w.fade('rooftop', 'comic', 0.25);
  assert.deepEqual(rain(), [{ alpha: 1, clip: null }]);
  w.fade('comic', 'dojo', 1);
  assert.equal(rain().length, 1);
});

test('a click below the fight cracks the floor a scene paints, and Comic paints none (#1031)', () => {
  for (const theme of SCENES) {
    const w = load({ props: { clickblast: v(true) } });
    w.fade('', theme, 1);
    w.draw();
    for (const f of w.on.pointerdown) f({ clientX: 300, clientY: 715, button: 0, timeStamp: 9000 });
    const cracks = w.inner.fx.filter(o => o.type === 'crack');
    assert.equal(cracks.map(o => o.kind).join(), theme === 'comic' ? 'wall' : 'ground', theme);
  }
});
