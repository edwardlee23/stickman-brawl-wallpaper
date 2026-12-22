// Fighter colors (issues #724, #727). On a light Background color the fighters, their health
// bars and their name tags are drawn dark enough to stand 3:1 against it, still apart from each
// other, while the score keeps its light fill inside the black outline (#724). Unique colors
// alternate three lightness levels as well as spreading hues, so with up to 16 fighters no two
// look alike, and each stands 4:1 on the dark default (#727).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { parse, contrast, over, closest } from './color-math.mjs';

// A 2D context that logs each fill and stroke with its color, alpha and line width
function recorder(ops) {
  let st = { fill: '#000', stroke: '#000', alpha: 1, width: 1 };
  const stack = [];
  const keys = { fillStyle: 'fill', strokeStyle: 'stroke', globalAlpha: 'alpha', lineWidth: 'width' };
  return new Proxy({}, {
    get: (_, k) => {
      if (k in keys) return st[keys[k]];
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() || st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'fillRect' || k === 'fillText') return (a, ...r) => ops.push({ op: k, col: st.fill, alpha: st.alpha, text: a, args: r });
      if (k === 'stroke' || k === 'strokeRect') return () => ops.push({ op: k, col: st.stroke, alpha: st.alpha, width: st.width });
      return () => {};
    },
    set: (_, k, v) => { if (k in keys) st[keys[k]] = v; return true; },
  });
}

const NAMES = Array.from({ length: 16 }, (_, i) => 'N' + (i + 1));
// The wallpaper with n fighters in mode, on the background color bg (null keeps the default),
// a few steps in, with health bars and names shown
function load(n, mode, bg, colorful = true) {
  const ops = [];
  const { game, window } = loadMain({
    search: '?count=' + n + '&mode=' + mode, stiff: true,
    canvas: { getContext: () => recorder(ops), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    properties: {
      ...(bg && { backgroundcolor: { value: bg } }), backgroundtheme: { value: 'plain' }, colorful: { value: colorful },
      showhealth: { value: true }, fighternames: { value: NAMES.join(',') }, showscore: { value: true },
    },
    expose: 'window.__c = { colorOf, drawScore, score, cfg };',
  });
  for (let i = 0; i < 4; i++) game.update(1 / 120);
  for (const f of game.fighters) Object.assign(f, { flash: 0, alpha: 1, trail: [], smear: [], aura: 0 });
  return {
    game, c: window.__c,
    draw() { ops.length = 0; game.render(); return ops.slice(); },
  };
}
const LIGHT = '0.945 0.922 0.859', LIGHT_BG = [241, 235, 219];   // The issue's light background
const DARK_BG = [0x11, 0x13, 0x18];                                // The default backdrop, #111318
const COUNTS = Array.from({ length: 15 }, (_, i) => i + 2);

test('on a light background every body, health bar fill and name tag stands 3:1 or more (#724)', () => {
  const faint = [];
  for (const [mode, counts] of [['ffa', COUNTS], ['teams', [2, 8, 16]]]) {
    for (const n of counts) {
      const w = load(n, mode, LIGHT);
      const ops = w.draw();
      const cols = new Set(w.game.fighters.map(f => w.c.colorOf(f)));
      const check = (what, o) => {
        const r = contrast(over(o.col, o.alpha, LIGHT_BG), LIGHT_BG);
        if (r < 3) faint.push(mode + ' ' + n + ' ' + what + ' ' + o.col + ' at ' + o.alpha + ': ' + r.toFixed(2) + ':1');
      };
      // The bodies: strokes 3.2 wide in a fighter's color
      const bodies = ops.filter(o => o.op === 'stroke' && o.width === 3.2 && cols.has(o.col));
      assert.ok(bodies.length >= n, mode + ' ' + n + ': ' + bodies.length + ' bodies drawn');
      for (const o of bodies) check('body', o);
      // The health bars' fills and the name tags
      const bars = ops.filter(o => o.op === 'fillRect' && o.alpha === 0.9);
      const tags = ops.filter(o => o.op === 'fillText' && NAMES.includes(o.text));
      assert.equal(bars.length, n, mode + ' ' + n + ': health bars');
      assert.equal(tags.length, n, mode + ' ' + n + ': name tags');
      for (const o of bars) check('health bar', o);
      for (const o of tags) check('name tag', o);
    }
  }
  assert.deepEqual(faint, [], 'too faint on the light background');
});

test('on a light background a frozen fighter and the outline of its ice stand 3:1 or more (#748)', () => {
  for (const mode of ['ffa', 'teams']) {
    const w = load(2, mode, LIGHT);
    w.game.fighters[1].invis = true;
    w.game.fighters[0].state = 'frozen';
    const ops = w.draw();
    const body = ops.filter(o => o.op === 'stroke' && o.width === 3.2), block = ops.filter(o => o.op === 'strokeRect');
    assert.ok(body.length > 0 && block.length === 1, mode + ': ' + body.length + ' body strokes, ' + block.length + ' blocks');
    for (const o of [...body, ...block]) {
      const r = contrast(over(o.col, o.alpha, LIGHT_BG), LIGHT_BG);
      assert.ok(r >= 3, mode + ' ' + o.op + ' ' + o.col + ' at ' + o.alpha + ': ' + r.toFixed(2) + ':1');
    }
  }
  // On the dark default both keep the ice's own color
  const d = load(2, 'ffa', null);
  d.game.fighters[1].invis = true;
  d.game.fighters[0].state = 'frozen';
  const ops = d.draw().filter(o => o.width === 3.2 && o.op === 'stroke' || o.op === 'strokeRect');
  assert.deepEqual([...new Set(ops.map(o => o.col))], ['#9fe8ff']);
});

test('on a light background the darkened fighters stay apart from each other (#724)', () => {
  for (const n of COUNTS) {
    const w = load(n, 'ffa', LIGHT);
    w.draw();
    const cols = w.game.fighters.map(f => w.c.colorOf(f));
    const c = closest(cols);
    assert.ok(c.d >= 9, n + ' fighters: #' + (c.i + 1) + ' ' + cols[c.i] + ' and #' + (c.j + 1) + ' ' + cols[c.j] + ' differ by ' + c.d.toFixed(2));
  }
  const w = load(2, 'teams', LIGHT);
  w.draw();
  const [a, b] = w.game.fighters.map(f => w.c.colorOf(f));
  assert.ok(closest([a, b]).d >= 20, 'red ' + a + ' and blue ' + b);
});

test('on a light background the score keeps a fill readable inside its black outline (#724)', () => {
  for (const mode of ['ffa', 'teams']) {
    const w = load(6, mode, LIGHT);
    w.draw();
    w.c.score.wins.fill(1);
    const ops = w.draw().filter(o => o.op === 'fillText' && /×|\d/.test(String(o.text)) && o.alpha === 0.85 && !NAMES.includes(o.text));
    assert.ok(ops.length > 0, mode + ': no score drawn');
    for (const o of ops) {
      if (o.text === ' : ') continue;
      const r = contrast(parse(o.col), [0, 0, 0]);
      assert.ok(r >= 4.5, mode + ': score ' + JSON.stringify(o.text) + ' filled ' + o.col + ', ' + r.toFixed(2) + ':1 on its black outline');
    }
    // The text color of a fighter is the one it has on the dark default
    const d = load(6, mode, null);
    d.draw();
    assert.deepEqual([...w.game.fighters.map(f => w.c.colorOf(f, true))], [...d.game.fighters.map(f => d.c.colorOf(f))]);
  }
});

test('on the dark default the team colors and the line color are drawn as before (#724)', () => {
  const t = load(2, 'teams', null);
  t.draw();
  assert.deepEqual([...t.game.fighters.map(f => t.c.colorOf(f))], ['#ff6b6b', '#4dabf7']);
  const p = load(2, 'ffa', null, false);
  p.draw();
  assert.deepEqual([...p.game.fighters.map(f => p.c.colorOf(f))], [p.c.cfg.line, p.c.cfg.line]);
});

test('with 2 to 16 fighters no two unique colors look alike, and each stands 4:1 on the dark default (#727)', () => {
  for (const n of COUNTS) {
    const w = load(n, 'ffa', null);
    w.draw();
    const cols = w.game.fighters.map(f => w.c.colorOf(f));
    assert.equal(new Set(cols).size, n);
    const c = closest(cols);
    assert.ok(c.d >= 9.6, n + ' fighters: #' + (c.i + 1) + ' ' + cols[c.i] + ' and #' + (c.j + 1) + ' ' + cols[c.j] + ' differ by ' + c.d.toFixed(2));
    for (const col of cols) assert.ok(contrast(parse(col), DARK_BG) >= 4, n + ' fighters: ' + col + ' on the dark default');
  }
});
