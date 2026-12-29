// Pins for what is drawn around the fight (issue #764): colors on strong Background colors and
// after one replaces another, save() and restore() in pairs, the scenery's size and the Dojo's
// wall trim, a broken prop's planks, and a browser that refuses an AudioContext.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse, lum, contrast, over, lab, de2000 } from './color-math.mjs';

const v = value => ({ value });
const DT = 1 / 120;
function load(search, props = {}, opts = {}) {
  const canvas = logCanvas(), layers = [];
  const document = { createElement: () => { const c = logCanvas(); layers.push(c); return c; } };
  const { game, window } = loadMain({
    search, canvas, document, ...opts, properties: props,
    expose: 'window.__in = { colorOf, tint, inkOn, breakProp, fx, drawReplayTag, repaint, get S() { return S; }, get floorTop() { return floorTop; } };',
  });
  return { game, window, canvas, log: canvas.log, layers, inner: window.__in, set: p => window.wallpaperPropertyListener.applyUserProperties(p) };
}

// ---------- Colors ----------
test('the color math refuses a color that is not finite', () => {
  for (const c of ['rgba(0,0,NaN,1)', 'rgb(1,2)', 'rgba(1,undefined,3,1)', 'hsl(1.2.3,80%,50%)']) assert.throws(() => over(c, 1, [0, 0, 0]), c);
  for (const f of [lum, lab]) assert.throws(() => f([0, NaN, 0]));
  assert.throws(() => contrast([0, 0, 0], [0, 0, NaN]));
  assert.throws(() => de2000([50, 0, 0], [50, NaN, 0]));
  assert.throws(() => over('#ffffff', NaN, [0, 0, 0]));
  assert.deepEqual(over('#ffffff', 1, [0, 0, 0]), [255, 255, 255]);
});

// Strong colors: each channel at none, half or full. A gray's channels are alike, so on one a
// channel taken for another cannot be seen
const LEVELS = [0, 0.5, 1];
const STRONG = LEVELS.flatMap(r => LEVELS.flatMap(g => LEVELS.map(b => [r, g, b].join(' '))));
const rgbOf = s => s.split(' ').map(x => Math.round(x * 255));
const SIDES = [['teams', 2, {}], ['teams4', 4, {}], ['ffa', 6, {}], ['ffa', 2, { colorful: v(false) }], ['ffa', 2, { colorful: v(false), linecolor: v('0.8 0.2 0.1') }]];
test('on every strong background each fighter color stands 3:1 or more', () => {
  const faint = [];
  for (const [mode, n, props] of SIDES) {
    const w = load('?count=' + n + '&mode=' + mode, props);
    for (const bg of STRONG) {
      w.set({ backgroundcolor: v(bg) });
      for (const f of w.game.fighters) {
        const c = w.inner.colorOf(f), B = rgbOf(bg), r = contrast(over(c, 0.85, B), B);   // As faint as a name tag
        if (!(r >= 3)) faint.push(bg + ' ' + mode + ' ' + JSON.stringify(props) + ': ' + c + ', ' + r.toFixed(2) + ':1');
      }
    }
  }
  assert.deepEqual(faint, []);
});

// Unique colors are darkened by the luminance of the backdrop, so two backdrops as light as each
// other keep the levels as far apart, whatever their hue
test('the lightness levels are as far apart on a yellow background as on a gray as light', () => {
  const w = load('?count=2&mode=ffa');
  const share = bg => {
    w.set({ backgroundcolor: v(bg) });
    const [top, low] = [0, 1].map(shade => lab(parse(w.inner.tint(200, shade, false)))[0]);
    return low / top;
  };
  const yellow = '1 0.87 0.3', gray = '0.875 0.875 0.875';
  assert.ok(Math.abs(lum(rgbOf(yellow)) - lum(rgbOf(gray))) < 0.01, 'the two are not as light');
  assert.ok(Math.abs(share(yellow) - share(gray)) < 0.03, share(yellow) + ' and ' + share(gray));
});

test('a line too faint for 3:1 in any color takes black or white, whichever clearly stands out more', () => {
  const w = load('?count=2&mode=ffa');
  let none = 0;
  const alpha = 0.45;   // The bracket's faint lines, the faintest that ask
  for (const bg of STRONG) {
    const B = rgbOf(bg), css = 'rgb(' + B + ')', at = c => contrast(over(c, alpha, B), B);
    const [worst, best] = [at('#000000'), at('#ffffff')].sort((p, q) => p - q);
    if (best >= 3.1 || best < worst * 1.25) continue;
    none++;
    assert.ok(at(w.inner.inkOn(css, css, alpha)) > best - 0.01, bg + ': ' + w.inner.inkOn(css, css, alpha) + ', best ' + best.toFixed(2));
  }
  assert.ok(none >= 4, 'only ' + none + ' backgrounds');
});

test('a background color changed for another draws the colors a fresh start on it draws', () => {
  const change = ['1 1 1', '0.945 0.922 0.859', '0.5 0.7 0.9', '0.5 0.5 0.5', '0 1 0', '0.067 0.075 0.094', '0.2 0.2 0.5'];
  for (const [mode, n, props] of SIDES) {
    const w = load('?count=' + n + '&mode=' + mode, props), seen = new Set();
    const colors = o => { o.game.render(); return Array.from(o.game.fighters, f => o.inner.colorOf(f)); };
    for (const bg of change) {
      w.set({ backgroundcolor: v(bg) });
      const got = colors(w);
      assert.deepEqual(got, colors(load('?count=' + n + '&mode=' + mode, { ...props, backgroundcolor: v(bg) })), mode + ' ' + JSON.stringify(props) + ' on ' + bg);
      seen.add(got.join());
    }
    assert.ok(seen.size >= 4, 'the backgrounds give only ' + seen.size + ' sets of colors');
  }
});

// ---------- save() and restore() ----------
const THEMES = ['plain', 'dojo', 'rooftop', 'comic', 'daynight', 'arena'];
for (const theme of THEMES) {
  test('after render() every save() has its restore() on ' + theme + ', in every weather', () => {
    for (const weather of ['off', 'rain', 'snow']) {
      const w = load('?count=6&mode=ffa', {
        backgroundtheme: v(theme), weather: v(weather), items: v(true), props: v(true), headgear: v(true), showscore: v(true),
        platforms: v(true), reducemotion: v(false), fighternames: v('ann,小明'),
      });
      const kinds = new Set();
      const check = at => {
        w.log.length = 0; w.game.render();
        for (const c of [w.canvas, ...w.layers]) assert.deepEqual([c.depth(), c.extra()], [0, 0], weather + ', ' + at + ': save() calls left open, restore() calls with none');
        for (const o of w.inner.fx) kinds.add(o.type);
        if (w.game.shots.length) kinds.add('shot');
      };
      for (let i = 0; i < 600; i++) { w.game.update(DT); if (i % 6 === 0) check('step ' + i); }
      w.inner.breakProp(w.game.props[0], 1);
      check('a broken prop');
      for (const f of w.game.fighters.slice(1)) if (f.alive) { f.hp = 0; f.ko(0, 0); }
      w.game.checkRound(0); check('the win text');
      w.game.checkRound(4.1); check('the win text fading');
      w.inner.drawReplayTag();
      assert.equal(w.canvas.depth(), 0, 'the REPLAY tag');
      assert.ok(kinds.size >= 4, 'only ' + [...kinds] + ' were drawn');
    }
  });
}

// ---------- Scenery ----------
// What a theme painted into its cache, at night, so Day and night shows its stars and windows
function backdrop(theme, width, height) {
  const w = load('?count=2', {}, { width, height });
  w.game.bg.now = () => new Date(2026, 0, 1, 23, 0);
  w.set({ backgroundtheme: v(theme) });
  for (const c of w.layers) c.log.length = 0;
  w.inner.repaint();
  w.game.render();
  const log = w.layers.map(c => c.log).find(l => l.length);
  assert.ok(log, theme + ' painted nothing');
  return { log, floorY: w.inner.floorTop * w.inner.S };
}
const SHAPES = [[1280, 720], [1720, 720], [960, 720], [720, 720]];

test('the scenery keeps its size on a wider or a narrower screen of the same height', () => {
  const sizes = {
    rooftop: l => l.filter(e => e.k === 'fillRect' && e.fillStyle === '#0a0c14').map(e => [e.a[2], e.a[3]]),
    daynight: l => l.filter(e => e.k === 'fillRect' && e.fillStyle === '#0a0c14').map(e => [e.a[2], e.a[3]]),
    comic: l => l.filter(e => e.k === 'arc').map(e => e.a[1]).filter((y, i, a) => y !== a[i - 1]),
  };
  for (const [theme, of] of Object.entries(sizes)) {
    const want = of(backdrop(theme, ...SHAPES[0]).log);
    for (const [width, height] of SHAPES.slice(1)) {
      const got = of(backdrop(theme, width, height).log), n = Math.min(got.length, want.length);
      assert.ok(n >= 5, theme + ' at ' + width + 'x' + height + ': ' + n + ' shapes');
      assert.deepEqual(got.slice(0, n), want.slice(0, n), theme + ' at ' + width + 'x' + height);
    }
  }
});

test('the Dojo has one dark trim, 6 px high at 720p, along the foot of its wall', () => {
  for (const [width, height] of [...SHAPES, [1920, 1080], [1080, 1920]]) {
    const { log, floorY } = backdrop('dojo', width, height), u = height / 720, at = width + 'x' + height;
    // The strips across the whole width that end at the floor, but for the wall itself
    const strips = log.filter(e => e.k === 'fillRect' && e.a[0] === 0 && e.a[2] === width && e.a[1] > 0 && Math.abs(e.a[1] + e.a[3] - floorY) < 1e-6);
    assert.equal(strips.length, 1, at + ': ' + strips.length + ' strips');
    assert.ok(Math.abs(strips[0].a[3] - 6 * u) < 1e-6, at + ': ' + strips[0].a[3] + ' high');
    assert.equal(strips[0].fillStyle, '#120e0a', at);
    // A shadow line: darker than the wall above it, but close to it, like all of the scenery
    const wall = parse('#1a1510'), trim = parse(strips[0].fillStyle);
    assert.ok(lum(trim) < lum(wall) && contrast(trim, wall) < 1.2);
  }
});

// ---------- A broken prop ----------
test('a broken prop\'s planks fly up, fall and come to rest on the floor', () => {
  const w = load('?count=2&mode=ffa', { props: v(true) });
  for (const f of w.game.fighters) f.invis = true;
  const p = w.game.props[0], floor = w.game.groundY(p.z), S = w.inner.S;
  w.inner.fx.length = 0;
  w.inner.breakProp(p, 1);
  const o = w.inner.fx.find(e => e.type === 'planks');
  assert.ok(o && o.bits.length >= 5, 'no planks');
  w.game.props.length = 0; w.inner.fx.length = 0; w.inner.fx.push(o);
  // The middle of each plank as drawn t seconds after the break, in world units
  const at = t => {
    o.t = t; w.log.length = 0; w.game.render();
    const drawn = w.log.filter(e => e.k === 'strokeRect' && e.a[3] === 3);
    assert.equal(drawn.length, o.bits.length, drawn.length + ' planks drawn at ' + t + ' s');
    return drawn.map(e => e.m[5] / S);
  };
  const start = at(0), up = at(0.05), rest = at(1.5);
  up.forEach((y, i) => assert.ok(y < start[i], 'plank ' + i + ' does not fly up'));
  rest.forEach((y, i) => assert.ok(Math.abs(y - floor) < 3, 'plank ' + i + ' rests at ' + y.toFixed(1) + ', the floor is at ' + floor.toFixed(1)));
});

// ---------- Sound ----------
test('the fight goes on without sound in a browser that refuses an AudioContext', () => {
  let asked = 0;
  class Refused { constructor() { asked++; throw new Error('no audio device'); } }
  const w = load('?count=4&mode=ffa', { soundeffects: v(true) }, { window: { AudioContext: Refused } });
  assert.equal(w.game.sfx('hit', 100), false);
  assert.ok(asked > 0, 'no AudioContext was asked for');
  const t = w.game.fighters[0].time;
  for (let i = 0; i < 600; i++) w.game.update(DT);
  assert.ok(w.game.fighters[0].time > t, 'the fight stands still');
  assert.ok(asked > 1, 'the fight made no sound');
});
