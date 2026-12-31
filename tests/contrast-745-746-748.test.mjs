// Colors chosen with the contrast they get. On any Plain Background color, the medium ones too, the
// fighters, their health bars and their name tags stand 3:1 or more, and glows and the weather can
// be seen (issue #745); text over a black outline has a fill that stands 3:1 on black with any Line
// color (issue #746); the bracket's lines read on a light background (issue #748), and
// the king's crown on any plain one (issue #852).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, TITLES } from './load-main.mjs';
import { parse, lum, contrast, over, closest } from './color-math.mjs';

const BLACK = [0, 0, 0];
const KEYS = { fillStyle: 'fill', strokeStyle: 'stroke', globalAlpha: 'alpha', lineWidth: 'width', globalCompositeOperation: 'op' };
// A 2D context that logs each fill and stroke with its color, alpha, line width and compositing
// mode, and each title lettered
function recorder(ops) {
  let st = { fill: '#000', stroke: '#000', alpha: 1, width: 1, op: 'source-over' };
  const stack = [];
  const add = (k, col, text) => ops.push({ k, col, alpha: st.alpha, width: st.width, op: st.op, text });
  return new Proxy({}, {
    get: (_, k) => {
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() || st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'getTransform') return () => ({ e: 0, f: 0 });
      if (k === '__title') return (text, x, y, col) => add('title', col, text);
      if (k === 'fillRect' || k === 'fillText' || k === 'fill') return text => add(k, st.fill, text);
      if (k === 'stroke' || k === 'strokeRect') return () => add(k, st.stroke);
      return () => {};
    },
    set: (_, k, v) => { if (k in KEYS) st[KEYS[k]] = v; return true; },
  });
}
const NAMES = Array.from({ length: 16 }, (_, i) => 'N' + (i + 1));
const v = value => ({ value });
// The wallpaper with n fighters in mode on the background color bg ([r, g, b]; null keeps the
// default), a few steps in, with health bars, names and the score shown
function load(n, mode, bg, props = {}) {
  const ops = [];
  const { game, window } = loadMain({
    search: '?count=' + n + '&mode=' + mode, stiff: true,
    canvas: { getContext: () => recorder(ops), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    properties: {
      ...(bg && { backgroundcolor: v(bg.map(x => x / 255).join(' ')) }), backgroundtheme: v('plain'), colorful: v(true),
      showhealth: v(true), fighternames: v(NAMES.join(',')), showscore: v(true), ...props,
    },
    expose: 'window.__c = { colorOf, score, cfg, tourneyWin: w => { roundWinner = w; roundOver = true; roundTimer = 4; }, get tourney() { return tourney; } };' + TITLES,
  });
  for (let i = 0; i < 4; i++) game.update(1 / 120);
  for (const f of game.fighters) Object.assign(f, { flash: 0, alpha: 1, trail: [], smear: [], aura: 0 });
  return { game, c: window.__c, draw() { ops.length = 0; game.render(); return ops.slice(); } };
}
const gray = x => { const c = Math.round(x * 255); return [c, c, c]; };
const BACKDROPS = {
  ...Object.fromEntries([0.1, 0.2, 0.3, 0.4, 0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.55, 0.6, 0.7, 0.8, 0.9].map(x => ['gray ' + x, gray(x)])),
  'sky blue': [51, 128, 230], 'steel blue': [70, 130, 180], blue: [40, 80, 200], green: [34, 139, 34], 'dark green': [20, 100, 40],
  teal: [0, 128, 128], olive: [128, 128, 0], '#7f7f7f': [127, 127, 127], '#808080': [128, 128, 128],
};
const LIGHT = [241, 235, 219];   // The light background of #724 and #748
const COUNTS = Array.from({ length: 15 }, (_, i) => i + 2);

// ---------- #745 ----------
test('on every backdrop from dark to light each body, health bar fill and name tag stands 3:1 or more (#745)', () => {
  const faint = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    for (const [mode, n, props] of [['ffa', 6, {}], ['ffa', 16, {}], ['teams', 4, {}], ['teams4', 4, {}],
      ['ffa', 2, { colorful: v(false) }], ['ffa', 2, { colorful: v(false), linecolor: v('0.1 0.1 0.12') }], ['ffa', 2, { colorful: v(false), linecolor: v('0.9 0.7 0.1') }]]) {
      const w = load(n, mode, bg, props), ops = w.draw();
      const cols = new Set(w.game.fighters.map(f => w.c.colorOf(f)));
      const bodies = ops.filter(o => o.k === 'stroke' && o.width === 3.2 && cols.has(o.col));
      const bars = ops.filter(o => o.k === 'fillRect' && o.alpha === 0.9);
      const tags = ops.filter(o => o.k === 'fillText' && NAMES.includes(o.text) && cols.has(o.col));
      assert.ok(bodies.length >= n && bars.length === n && tags.length === n, name + ' ' + mode + ' ' + n + ': ' + [bodies, bars, tags].map(a => a.length));
      for (const o of [...bodies, ...bars, ...tags]) {
        const r = contrast(over(o.col, o.alpha, bg), bg);
        if (r < 3) faint.push(name + ' ' + mode + ' ' + n + ' ' + JSON.stringify(props) + ': ' + o.k + ' ' + o.col + ' at ' + o.alpha + ', ' + r.toFixed(2) + ':1');
      }
    }
  }
  assert.deepEqual([...new Set(faint)], []);
});

test('the three lightness levels stay apart on every backdrop, as far as 3:1 leaves room (#745)', () => {
  const close = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    // Between these luminances the colors that stand 3:1 are all near black or near white: under
    // a third of the way from the one to the other, too little for 16 colors 9 apart
    const lb = lum(bg), need = lb < 0.06 || lb > 0.42 ? 9 : 3.4;
    for (const n of COUNTS) {
      const w = load(n, 'ffa', bg);
      w.draw();
      const cols = w.game.fighters.map(f => w.c.colorOf(f)), c = closest(cols);
      if (c.d < need) close.push(name + ', ' + n + ' fighters: ' + cols[c.i] + ' and ' + cols[c.j] + ' differ by ' + c.d.toFixed(2));
    }
    const t = load(2, 'teams', bg);
    t.draw();
    const [a, b] = t.game.fighters.map(f => t.c.colorOf(f));
    if (closest([a, b]).d < 10) close.push(name + ': red ' + a + ' and blue ' + b + ' differ by ' + closest([a, b]).d.toFixed(2));
  }
  assert.deepEqual(close, []);
});

// The colors of 6 fighters before #745, on the dark default and on #724's light background
test('the dark default and the light background of #724 draw the colors they drew (#745)', () => {
  const want = {
    dark: ['hsl(30,80%,81.8%)', 'hsl(90,80%,34%)', 'hsl(150,80%,44%)', 'hsl(210,80%,85.6%)', 'hsl(270,80%,68%)', 'hsl(330,80%,76.3%)', '#ff6b6b', '#4dabf7'],
    light: ['hsl(30,80%,38.1%)', 'hsl(90,80%,14.3%)', 'hsl(150,80%,21.9%)', 'hsl(210,80%,46.6%)', 'hsl(270,80%,32.5%)', 'hsl(330,80%,38.4%)', 'rgba(194,81,81,1)', 'rgba(54,121,175,1)'],
  };
  for (const [name, bg] of [['dark', null], ['light', LIGHT]]) {
    const w = load(6, 'ffa', bg), t = load(2, 'teams', bg);
    w.draw(); t.draw();
    assert.deepEqual([...w.game.fighters.map(f => w.c.colorOf(f)), ...t.game.fighters.map(f => t.c.colorOf(f))], want[name], name);
  }
});

// What a draw of color c at alpha a leaves over the backdrop B under a compositing mode
const blend = (op, B, c, a) => B.map((b, i) => (op === 'lighter' ? Math.min(255, b + a * c[i]) : op === 'multiply' ? b * (1 - a) + a * b * c[i] / 255 : b * (1 - a) + a * c[i]));
const far = (p, q) => Math.max(...p.map((x, i) => Math.abs(x - q[i])));

// Left out: black on a dark backdrop, which neither light nor ink shows much (a fighter's own color is
// never that dark there)
test('on every backdrop a shot of each kind stands out from it by 50 levels or more (#745)', () => {
  const faint = [];
  for (const [name, bg] of Object.entries({ ...BACKDROPS, light: LIGHT })) {
    for (const [kind, col] of [['fire', '#ff8a3d'], ['ice', '#9fe8ff'], ['star', '#d8dde6'], ['blast', null], ['blast in black', '#000000']]) {
      if (kind === 'blast in black' && lum(bg) < 0.08) continue;
      const w = load(2, 'ffa', bg);
      w.draw();
      const f = w.game.fighters[0], c = col || w.c.colorOf(f);
      for (const g of w.game.fighters) g.invis = true;
      const key = o => JSON.stringify([o.k, o.op, o.col, o.alpha]), before = new Set(w.draw().map(key));
      w.game.shots.push({ kind: kind.startsWith('blast') ? undefined : kind, x: 400, y: 200, vx: 300, vy: 0, z: 0, col: c, life: 1, age: 0, owner: f });
      const drawn = w.draw().filter(o => o.k === 'fill' && !before.has(key(o)));
      assert.ok(drawn.length > 0 && before.size > 0, name + ' ' + kind + ': no shot drawn');
      const best = Math.max(...drawn.map(o => far(blend(o.op, bg, parse(o.col), o.alpha), bg)));
      if (best < 50) faint.push(name + ' ' + kind + ' (' + best.toFixed(0) + ')');
    }
  }
  assert.deepEqual(faint, []);
});

test('on every backdrop the rain and the snow are drawn in the one of their two inks that stands out more (#745)', () => {
  const inks = { rain: ['rgba(170,190,225,0.45)', 'rgba(60,80,110,0.5)'], snow: ['rgba(235,240,248,0.8)', 'rgba(105,120,148,0.7)'] };
  const alphaOf = c => Number(c.match(/[\d.]+/g)[3]);
  for (const [name, bg] of Object.entries({ ...BACKDROPS, light: LIGHT })) {
    for (const [kind, two] of Object.entries(inks)) {
      const drawn = load(2, 'ffa', bg, { weather: v(kind) }).draw().filter(o => two.includes(o.col));
      assert.equal(drawn.length, 1, name + ' ' + kind + ': drawn ' + drawn.length + ' times');
      const by = two.map(c => contrast(over(c, alphaOf(c), bg), bg));
      assert.equal(drawn[0].col, two[by[0] >= by[1] ? 0 : 1], name + ' ' + kind + ': ' + by.map(x => x.toFixed(2)));
    }
  }
});

// ---------- #852 ----------
// The colors a king's crown is drawn in: its gold fill and the outline stroked right after it
const crown = (bg, props = {}) => {
  const ops = load(3, 'ffa', bg, { roundrules: v('king'), ...props }).draw(), i = ops.findIndex(o => o.k === 'fill' && o.col === '#ffd43b');
  assert.ok(i >= 0 && ops[i + 1].k === 'stroke', 'no crown drawn');
  return ops[i + 1].col;
};
test("on every backdrop the outline of the king's crown stands 3:1 or more (#852)", () => {
  const faint = [];
  for (const [name, bg] of Object.entries({ ...BACKDROPS, light: LIGHT, silver: [192, 192, 200], gold: [200, 160, 60] })) {
    const col = crown(bg), r = contrast(parse(col), bg);
    if (r < 3) faint.push(name + ': ' + col + ', ' + r.toFixed(2) + ':1');
  }
  assert.deepEqual(faint, []);
});

test('the crown keeps its outline color on the default, white and drawn backgrounds (#852)', () => {
  assert.equal(crown(null), '#b8860b');
  assert.equal(crown([255, 255, 255]), '#b8860b');
  assert.equal(crown([178, 178, 178], { backgroundtheme: v('dojo') }), '#b8860b');
});

// ---------- #746 ----------
test('with a black Line color every text over a black outline has a fill of 3:1 or more (#746)', () => {
  const dim = [];
  const scene = (name, w, texts) => {
    for (const f of w.game.fighters) f.invis = true;   // No name tags
    const ops = w.draw().filter(o => o.k === 'title' || o.k === 'fillText');
    for (const t of texts) assert.ok(ops.some(o => t.test(o.text)), name + ': no ' + t + ' among ' + ops.map(o => o.text));
    for (const o of ops) {
      const r = contrast(parse(o.col), BLACK);
      if (r < 3) dim.push(name + ': ' + JSON.stringify(o.text) + ' filled ' + o.col + ', ' + r.toFixed(2) + ':1');
    }
  };
  for (const line of ['0 0 0', '0 0 0.5', '0.2 0.05 0.05']) {
    for (const bg of [[255, 255, 255], null]) {
      for (const colorful of [true, false]) {
        const props = { linecolor: v(line), colorful: v(colorful) }, at = 'Line color ' + line + (colorful ? ', Unique colors' : '') + (bg ? ' on white' : ' on dark');
        const win = load(2, 'ffa', bg, props);
        win.c.score.wins.fill(1);
        win.c.tourneyWin(win.game.fighters[0]);
        scene(at + ', win', win, [/WINS!/, /×1/]);
        const draw = load(2, 'teams', bg, props);
        draw.c.tourneyWin(null);
        scene(at + ', draw', draw, [/^DRAW$/, /^ : $/, /RED/]);
        const cup = load(8, 'ffa', bg, { ...props, roundrules: v('tournament') });
        cup.c.score.wins.fill(1);
        scene(at + ', bracket', cup, [/^N\d$/]);
        // Names whose fighters are not on the stage are filled in the Line color itself
        cup.game.fighters.length = 0;
        scene(at + ', bracket with no fighters', cup, [/^#\d$/, /^#\d ×1$/]);
      }
    }
  }
  assert.deepEqual(dim, []);
});

test('a Line color that stands 3:1 on black is drawn as it is over the outline (#746)', () => {
  for (const [line, want] of [['1 1 1', 'rgb(255,255,255)'], ['1 0 0', 'rgb(255,0,0)'], ['0.36 0.36 0.36', 'rgb(92,92,92)']]) {
    const w = load(2, 'ffa', [255, 255, 255], { linecolor: v(line), colorful: v(false) });
    w.draw();
    w.c.tourneyWin(null);
    assert.equal(w.c.colorOf(w.game.fighters[0], true), want);
    assert.equal(w.draw().find(o => o.text === 'DRAW').col, want);
  }
});

// ---------- #748 ----------
test("on a light background the bracket's lines stand 3:1 or more, on the dark default they keep the Line color (#748)", () => {
  // The bracket's strokes: what a frame draws more with Show score than without
  const lines = bg => {
    const w = load(8, 'ffa', bg, { roundrules: v('tournament') });
    for (const f of w.game.fighters) f.invis = true;
    const on = w.draw().filter(o => o.k === 'stroke');
    w.c.cfg.showScore = false;
    assert.equal(w.draw().filter(o => o.k === 'stroke').length, 0, 'something else is stroked');
    return on;
  };
  const light = lines(LIGHT);
  assert.ok(light.length >= 8, light.length + ' strokes');
  for (const o of light) {
    const r = contrast(over(o.col, o.alpha, LIGHT), LIGHT);
    assert.ok(r >= 3, o.col + ' at ' + o.alpha + ': ' + r.toFixed(2) + ':1');
  }
  assert.deepEqual([...new Set(lines(null).map(o => o.col))], ['#ececec']);
});
