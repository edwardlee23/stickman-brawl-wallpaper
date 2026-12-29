// What is drawn in the Line color or in a fixed color of its own can be seen on every backdrop: the
// ledges, the floor, shadows and other faint parts (issue #780), the lightning's warning ring, the
// staff and the boomerang (issue #781), a line too faint for 3:1 (issue #782), and a dark Line
// color on the drawn Backgrounds (issue #783), and a mid-tone one in the bracket (issue #807). With the default colors nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse, contrast, over } from './color-math.mjs';

const v = value => ({ value });
const LINE = '#ececec', WOOD = '#a0703f', BOOMERANG = '#d9a066', BOLT = '#fff3a0';
const DARK = [17, 19, 24];
const gray = x => Array(3).fill(Math.round(x * 255));
// The backdrops of contrast-745-746-748.test.mjs, and those the issues name
const BACKDROPS = {
  ...Object.fromEntries([0.1, 0.2, 0.3, 0.4, 0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.55, 0.6, 0.7, 0.8, 0.9].map(x => ['gray ' + x, gray(x)])),
  'sky blue': [51, 128, 230], 'steel blue': [70, 130, 180], blue: [40, 80, 200], green: [34, 139, 34], 'dark green': [20, 100, 40],
  teal: [0, 128, 128], olive: [128, 128, 0], '#7f7f7f': [127, 127, 127], '#808080': [128, 128, 128],
  cream: [241, 235, 219], white: [255, 255, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], brown: [150, 100, 60], tan: [190, 150, 110], purple: [195, 0, 240],
};
// Two fighters standing still on the background color bg ([r, g, b]; null keeps the default)
function load(bg, props = {}, search = '?count=2&mode=ffa') {
  const canvas = logCanvas(), document = { createElement: () => logCanvas() };
  const { game, window } = loadMain({
    search, canvas, document, stiff: true, globals: { performance: { now: () => 0 } },
    properties: { ...(bg && { backgroundcolor: v(bg.map(x => x / 255).join(' ')) }), platforms: v(true), reducemotion: v(false), ...props },
    expose: 'window.__in = { inkOn, colorOf, crack, dust, debris, addFx, bg, get worldW() { return worldW; } };',
  });
  for (let i = 0; i < 4; i++) game.update(1 / 120);
  for (const f of game.fighters) Object.assign(f, { flash: 0, alpha: 1, trail: [], smear: [], aura: 0 });
  game.fx.length = 0;
  return { game, inner: window.__in, draw() { canvas.log.length = 0; game.render(); return canvas.log.slice(); } };
}
const near = (a, b) => Math.abs(a - b) < 1e-9;
const at = (e, bg) => contrast(over(e.k === 'stroke' ? e.strokeStyle : e.fillStyle, e.globalAlpha, bg), bg);
const isTop = (e, w) => e.k === 'fillRect' && near(e.globalAlpha, 0.85) && w.game.platforms.some(p => e.a[0] === p.x0 && e.a[1] === p.y);

// ---------- #780 ----------
// Each faint part: what sets it up, and how its drawing calls are told from the others
const FAINT = {
  "the floor's fill": [null, (e, w) => e.k === 'fillRect' && near(e.globalAlpha, 0.035)],
  "the floor's edge": [null, (e, w) => e.k === 'fillRect' && near(e.globalAlpha, 0.12) && near(e.a[2], w.inner.worldW + 40)],
  "a ledge's underside": [null, e => e.k === 'fillRect' && near(e.globalAlpha, 0.15)],
  "a health bar's track": [null, e => e.k === 'fillRect' && near(e.globalAlpha, 0.25) && e.a[2] === 26],
  'a body shadow': [null, e => e.k === 'fill' && near(e.globalAlpha, 0.12)],
  crack: [w => w.inner.crack(300, 300, 'wall', 20), e => e.k === 'stroke' && near(e.globalAlpha, 0.55) && e.lineWidth === 0.9],
  dust: [w => w.inner.dust(300, 300, 4), e => e.k === 'fill' && near(e.globalAlpha, 0.22)],
  debris: [w => w.inner.debris(300, 300, 4, 0, 300), e => e.k === 'fillRect' && near(e.globalAlpha, 0.8)],
  'speed lines': [w => w.inner.addFx({ type: 'focus', x: 300, y: 300, dur: 0.3 }), e => e.k === 'fill' && near(e.globalAlpha, 0.35)],
  "an item's shadow": [w => { hide(w); w.game.items.push({ kind: 'heart', x: 300, z: 0, alt: 0, rest: true, t: 0, va: 0 }); }, e => e.k === 'fill' && near(e.globalAlpha, 0.12)],
  "a prop's shadow": [w => { hide(w); w.game.props.push({ kind: 'crate', x: 300, z: 20, s: null, w: 26, h: 24, hp: 2 }); }, e => e.k === 'fill' && near(e.globalAlpha, 0.12)],
};
// Hides the fighters, and with them their shadows
function hide(w) { for (const f of w.game.fighters) f.invis = true; }
function faintParts(bg, props) {
  const out = [], w = load(bg, props);
  for (const [name, [setUp, is]] of Object.entries(FAINT)) {
    for (const list of [w.game.fx, w.game.items, w.game.props]) list.length = 0;
    for (const f of w.game.fighters) f.invis = false;
    if (setUp) setUp(w);
    const drawn = w.draw().filter(e => is(e, w));
    assert.ok(drawn.length > 0, name + ': not drawn');
    for (const e of drawn) out.push([name, e]);
  }
  return out;
}

test("on every backdrop a ledge's top stands 3:1 or more (#780)", () => {
  const dim = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    const w = load(bg), tops = w.draw().filter(e => isTop(e, w));
    assert.equal(tops.length, w.game.platforms.length, name);
    assert.ok(tops.length > 0, name + ': no ledge');
    for (const e of tops) if (!(at(e, bg) >= 3)) dim.push(name + ': ' + e.fillStyle + ', ' + at(e, bg).toFixed(2) + ':1');
  }
  assert.deepEqual([...new Set(dim)], []);
});

// Where the Line color itself stands 3:1 it is kept; else a part this faint is black or white
test('on every backdrop the faint parts take the light or the dark side that shows (#780)', () => {
  const dim = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    const kept = contrast(over(LINE, 0.85, bg), bg) >= 3.1;
    for (const [part, e] of faintParts(bg)) {
      const best = Math.max(...['#000000', '#ffffff'].map(c => contrast(over(c, e.globalAlpha, bg), bg)));
      const want = kept ? contrast(over(LINE, e.globalAlpha, bg), bg) : Math.min(3, best);
      if (!(at(e, bg) >= want - 0.01)) dim.push(name + ', ' + part + ': ' + at(e, bg).toFixed(2) + ':1, not ' + want.toFixed(2));
    }
  }
  assert.deepEqual([...new Set(dim)], []);
});

test('on the dark default and the drawn Backgrounds the default Line color is drawn as it is (#780, #783)', () => {
  for (const theme of ['plain', 'dojo', 'rooftop', 'comic', 'daynight', 'arena']) {
    const props = { backgroundtheme: v(theme), colorful: v(false) }, w = load(null, props);
    for (const e of w.draw().filter(e => isTop(e, w))) assert.equal(e.fillStyle, LINE, theme);
    for (const f of w.game.fighters) assert.equal(w.inner.colorOf(f), LINE, theme);
    for (const [part, e] of faintParts(null, props)) assert.equal(e.k === 'stroke' ? e.strokeStyle : e.fillStyle, LINE, theme + ', ' + part);
  }
});

// ---------- #781 ----------
const item = kind => ({ kind, x: 300, z: 0, alt: 0, rest: true, t: 0, va: 0 });
// What each draws, set up on w with no fighter in the way but the one holding it
const FIXED = {
  'the ring': [BOLT, w => { hide(w); w.inner.addFx({ type: 'mark', x: 300, y: 400, z: 0, dur: 0.6, col: BOLT }).t = Math.PI / 60; }, e => e.lineWidth === 1.5 && near(e.globalAlpha, 0.7)],
  'a staff lying': [WOOD, w => { hide(w); w.game.items.push(item('staff')); }, e => e.lineWidth === 2.5],
  'a boomerang lying': [BOOMERANG, w => { hide(w); w.game.items.push(item('boomerang')); }, e => e.lineWidth === 3],
  'a boomerang in flight': [BOOMERANG, w => { hide(w); w.game.shots.push({ kind: 'boomerang', x: 300, y: 300, vx: 300, vy: 0, z: 0, col: BOOMERANG, life: 1, age: 0.3, owner: w.game.fighters[0] }); }, e => e.lineWidth === 3],
  'a staff held': [WOOD, w => { w.game.fighters[0].held = { kind: 'staff', n: 3 }; }, e => e.lineWidth === 2.5],
  'a boomerang held': [BOOMERANG, w => { w.game.fighters[0].held = { kind: 'boomerang' }; }, e => e.lineWidth === 2.5],
};
function fixed(name, bg, props) {
  const [, setUp, is] = FIXED[name], w = load(bg, props);
  setUp(w);
  const drawn = w.draw().filter(e => e.k === 'stroke' && is(e));
  assert.equal(drawn.length, 1, name + ': ' + drawn.length + ' strokes');
  return drawn[0];
}
test("on every backdrop the lightning's ring, the staff and the boomerang stand 3:1 or more (#781, #1021)", () => {
  const dim = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    for (const part of Object.keys(FIXED)) {
      const e = fixed(part, bg), r = at(e, bg);
      if (!(r >= 3)) dim.push(name + ', ' + part + ': ' + e.strokeStyle + ', ' + r.toFixed(2) + ':1');
    }
  }
  assert.deepEqual(dim, []);
});
test('on the dark default and a drawn Background they keep their own colors (#781)', () => {
  for (const theme of ['plain', 'dojo']) {
    for (const part of Object.keys(FIXED)) assert.equal(fixed(part, null, { backgroundtheme: v(theme) }).strokeStyle, FIXED[part][0], theme + ', ' + part);
  }
});

// ---------- #782 ----------
test('where neither black nor white reaches 3:1 a line takes the one that stands out more (#782)', () => {
  const { inner } = load(null), wrong = [];
  let none = 0;
  for (const alpha of [0.45, 0.6]) {
    for (let r = 0; r < 18; r++) for (let g = 0; g < 18; g++) for (let b = 0; b < 18; b++) {
      const bg = [r * 15, g * 15, b * 15], of = c => contrast(over(c, alpha, bg), bg);
      const best = Math.max(of('#000000'), of('#ffffff'));
      if (best >= 3.1) continue;
      const got = inner.inkOn(LINE, 'rgb(' + bg + ')', alpha);
      none++;
      if (of(got) < best - 1e-6) wrong.push(alpha + ' on ' + bg + ': ' + got);
    }
  }
  assert.ok(none > 100, 'only ' + none + ' backgrounds');
  assert.equal(wrong.length, 0, wrong.length + ' of ' + none + ', as ' + wrong[0]);
});

// ---------- #783 ----------
// Each drawn Background's dark tone, and the sky Day and night has at each hour, at its lightest
const TONES = { dojo: ['#1a1510'], rooftop: ['#0b1020', '#121830'], comic: ['#16141d'], daynight: ['#0c0d12', '#0a0c14', '#121830', '#4a3040', '#2e4458', '#4c2a26'], arena: ['#0b0f1e', '#121830', '#0c0d12', '#2c3654'] };
test('on each drawn Background a dark Line color gives bodies and ledges 3:1 or more (#783)', () => {
  const dim = [];
  for (const [theme, tones] of Object.entries(TONES)) {
    for (const line of ['0 0 0', '0.1 0.1 0.12', '0 0 0.5']) {
      const w = load(null, { backgroundtheme: v(theme), colorful: v(false), linecolor: v(line) }), log = w.draw();
      const col = w.inner.colorOf(w.game.fighters[0]);
      const tops = log.filter(e => isTop(e, w)), bodies = log.filter(e => e.k === 'stroke' && e.lineWidth === 3.2 && e.strokeStyle === col);
      assert.ok(tops.length > 0 && bodies.length > 0, theme);
      for (const e of [...tops, ...bodies]) for (const tone of tones) {
        const r = at(e, parse(tone));
        if (!(r >= 3)) dim.push(theme + ', Line color ' + line + ' on ' + tone + ': ' + e.k + ', ' + r.toFixed(2) + ':1');
      }
    }
  }
  assert.deepEqual([...new Set(dim)], []);
});
test('on a drawn Background a black Line color keeps the faint parts light (#783)', () => {
  for (const theme of Object.keys(TONES)) {
    for (const [part, e] of faintParts(null, { backgroundtheme: v(theme), linecolor: v('0 0 0') })) {
      const c = parse(e.k === 'stroke' ? e.strokeStyle : e.fillStyle);
      assert.ok(Math.min(...c) > 100, theme + ', ' + part + ': ' + c);
    }
  }
});
test("on a drawn Background a black Line color gives the bracket's lines 3:1 or more (#783)", () => {
  for (const [theme, tones] of Object.entries(TONES)) {
    const w = load(null, { backgroundtheme: v(theme), linecolor: v('0 0 0'), roundrules: v('tournament'), showscore: v(true) }, '?count=8&mode=ffa');
    hide(w);
    const lines = w.draw().filter(e => e.k === 'stroke' && near(e.globalAlpha, 0.45));
    assert.ok(lines.length > 0, theme + ': no bracket');
    for (const e of lines) for (const tone of tones) assert.ok(at(e, parse(tone)) >= 3, theme + ': ' + e.strokeStyle + ' on ' + tone);
  }
});

// ---------- #807 ----------
test("on each drawn Background a mid-tone Line color gives the bracket's lines 3:1 or more, and the default is kept (#807)", () => {
  const dim = [], dark = { backgroundcolor: v(parse(TONES.dojo[0]).map(x => x / 255).join(' ')) };
  for (const [theme, tones] of [...Object.entries(TONES), ['plain', TONES.dojo]]) {
    for (const line of [null, '0.4 0.4 0.4', '0.5 0.5 0.5', '0.6 0.6 0.6', '0.8 0.2 0.2', '0.2 0.4 0.9']) {
      const w = load(null, { backgroundtheme: v(theme), ...(line && { linecolor: v(line) }), ...(theme === 'plain' && dark), roundrules: v('tournament'), showscore: v(true) }, '?count=8&mode=ffa');
      hide(w);
      const lines = w.draw().filter(e => e.k === 'stroke' && near(e.globalAlpha, 0.45));
      assert.ok(lines.length > 0, theme + ': no bracket');
      for (const e of lines) for (const tone of tones) {
        if (!line) assert.equal(e.strokeStyle, LINE, theme);
        const r = at(e, parse(tone));
        if (!(r >= 3)) dim.push(theme + ', Line color ' + line + ' on ' + tone + ': ' + r.toFixed(2) + ':1');
      }
    }
  }
  assert.deepEqual([...new Set(dim)], []);
});
