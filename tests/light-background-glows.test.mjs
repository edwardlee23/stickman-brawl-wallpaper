// On a light Background color, the glows (fireballs, ice shards, beams, lightning, shields and
// aura) still stand out from it, and on a dark one they still add light (issue #532).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const DT = 1 / 120;
const BOOMERANG = '#d9a066';
const ELEMENT = { fire: '#ff8a3d', ice: '#9fe8ff', bolt: '#fff3a0', star: '#d8dde6' };

// '#rgb', '#rrggbb', 'rgb()', 'rgba()' or 'hsl()' as [r, g, b, a] with r, g, b in 0 to 255
function parse(c) {
  const v = read(c);
  if (v.length !== 4 || !v.every(Number.isFinite)) throw new Error('not a finite color: ' + c);   // A NaN passes every check for too little (issue #764)
  return v;
}
function read(c) {
  let m;
  if ((m = /^#([0-9a-f]{6})$/i.exec(c))) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map(h => parseInt(h + h, 16)).concat(1);
  if ((m = /^rgba?\(([^)]*)\)$/.exec(c))) { const v = m[1].split(',').map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; }
  if ((m = /^hsl\(([\d.]+),([\d.]+)%,([\d.]+)%\)$/.exec(c))) {
    const h = +m[1], s = m[2] / 100, l = m[3] / 100, k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255, 1];
  }
  throw new Error('cannot read the color ' + c);
}
// The color a draw of color c at alpha a under the composite op leaves on the background B
function blend(op, B, c, a) {
  return B.map((b, i) => {
    if (op === 'lighter') return Math.min(255, b + a * c[i]);
    if (op === 'source-over') return b * (1 - a) + a * c[i];
    if (op === 'multiply') return b * (1 - a) + a * b * c[i] / 255;
    throw new Error('no model for the composite ' + op);
  });
}

// A 2D context that keeps the state a draw uses (composite, alpha, fill and stroke, with
// save and restore) and logs, for each fill and stroke drawn after a composite was set,
// [op, alpha, colors]; a gradient's colors are its stops that are not see-through
function recorder(draws, sets) {
  let st = { op: 'source-over', alpha: 1, fill: '#000', stroke: '#000', set: false };
  const stack = [];
  const colors = s => (typeof s === 'string' ? [s] : s.stops.filter(c => parse(c)[3] > 0));
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() || st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => { const g = { stops: [], addColorStop: (o, c) => g.stops.push(c) }; return g; };
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'getTransform') return () => ({ e: 0, f: 0 });
      if (k === 'fill' || k === 'stroke' || k === 'fillRect' || k === 'strokeRect') {
        return () => { if (st.set) draws.push([st.op, st.alpha, colors(k.startsWith('fill') ? st.fill : st.stroke)]); };
      }
      return () => {};
    },
    set: (_, k, v) => {
      if (k === 'globalCompositeOperation') { st.op = v; st.set = true; sets.push(v); }
      else if (k === 'globalAlpha') st.alpha = v;
      else if (k === 'fillStyle') st.fill = v;
      else if (k === 'strokeStyle') st.stroke = v;
      return true;
    },
  });
  return ctx;
}

// The wallpaper on the background color given (a Wallpaper Engine color; null keeps the
// default '#111318'), the fighters one color, with a way to draw a frame and log what its glows draw
function load(bg) {
  const draws = [], sets = [];
  const { game } = loadMain({
    search: '?count=2', random: mulberry32(1), stiff: true,
    canvas: { getContext: () => recorder(draws, sets), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    properties: { ...(bg && { backgroundcolor: { value: bg } }), linecolor: { value: '0.1 0.1 0.12' }, colorful: { value: false } },
  });
  for (let i = 0; i < 4; i++) game.update(DT);
  game.fx.length = 0; game.shots.length = 0;
  const [f, g] = game.fighters;
  g.invis = true;
  return {
    game, f,
    draw() { draws.length = 0; sets.length = 0; game.render(); return { draws: draws.slice(), sets: sets.slice() }; },
  };
}
const LIGHT = '0.94 0.92 0.86', BG = [240, 235, 219];   // The README's light background
const LIGHTS = { [LIGHT]: BG, '0.8 0.8 0.8': [204, 204, 204], '1 1 1': [255, 255, 255] };   // A light gray and white too (#992)

// Each effect on its own: a function that sets it up on the wallpaper w
const EFFECTS = {
  fireball: w => w.game.shots.push({ kind: 'fire', x: 400, y: 300, vx: 300, vy: 0, z: 0, col: ELEMENT.fire, life: 1, age: 0, owner: w.f }),
  'ice shard': w => w.game.shots.push({ kind: 'ice', x: 400, y: 300, vx: 300, vy: 0, z: 0, col: ELEMENT.ice, life: 1, age: 0, owner: w.f }),
  star: w => w.game.shots.push({ kind: 'star', x: 400, y: 300, vx: 300, vy: 0, z: 0, col: ELEMENT.star, life: 1, age: 0, owner: w.f }),
  boomerang: w => w.game.shots.push({ kind: 'boomerang', x: 400, y: 300, vx: 300, vy: 0, z: 0, col: BOOMERANG, life: 1, age: 0.3, owner: w.f }),
  'energy blast shot': w => w.game.shots.push({ x: 400, y: 300, vx: 300, vy: 0, z: 0, col: w.game.cfg.line, life: 1, age: 0, owner: w.f }),
  bolt: w => w.game.fx.push({ type: 'bolt', t: 0, dur: 0.25, col: ELEMENT.bolt, pts: [[400, 100], [410, 200], [395, 300]] }),
  shield: w => Object.assign(w.f, { move: { type: 'shield' }, md: { ph: 'up' } }),
  'beam charge': w => Object.assign(w.f, { move: { type: 'beam' }, md: { ph: 'charge' }, st: 0.75 }),
  'beam firing': w => Object.assign(w.f, { move: { type: 'beam' }, md: { ph: 'fire', w: 6, O: { x: 300, y: 300 }, E: { x: 900, y: 300 } } }),
  'fireball charge': w => Object.assign(w.f, { move: { type: 'fireball' }, md: { ph: 'charge' }, st: 0.4 }),
  flame: w => w.game.fx.push({ type: 'flame', t: 0, dur: 1, x: 400, y: 300 }),
  aura: w => Object.assign(w.f, { aura: 1 }),
};
const contrast = (B, [op, a, cs]) => Math.max(...cs.map(c => { const C = parse(c), out = blend(op, B, C, a * C[3]); return Math.max(...out.map((v, i) => Math.abs(v - B[i]))); }));

test('on a light background each glow stands out from it by at least 60 levels (#532)', () => {
  const faint = [];
  for (const [light, B] of Object.entries(LIGHTS)) for (const [name, setUp] of Object.entries(EFFECTS)) {
    const w = load(light);
    setUp(w);
    const { draws } = w.draw();
    assert.ok(draws.length > 0, name + ': nothing drawn');
    const best = Math.max(...draws.map(d => contrast(B, d)));
    if (best < 60) faint.push(name + ' on ' + light + ' (' + best.toFixed(1) + ')');
  }
  assert.deepEqual(faint, [], 'these differ from the background by less than 60 levels');
});

test('on a light background every strong layer of a shot, a bolt and a beam stands out, its core too (#532)', () => {
  for (const name of ['fireball', 'energy blast shot', 'bolt', 'beam firing', 'beam charge']) {
    const w = load(LIGHT);
    EFFECTS[name](w);
    const { draws } = w.draw();
    for (const d of draws) if (d[1] > 0.5) assert.ok(contrast(BG, d) >= 60, name + ': a draw at alpha ' + d[1] + ' leaves ' + contrast(BG, d).toFixed(1) + ' levels: ' + JSON.stringify(d));
  }
});

test('on a dark background the glows still add light, with their white cores (#532)', () => {
  for (const bg of [null, '0.07 0.07 0.1']) {
    for (const [name, setUp] of Object.entries(EFFECTS)) {
      const w = load(bg);
      setUp(w);
      const { sets } = w.draw();
      assert.ok(sets.length > 0 && sets.every(op => op === 'lighter'), name + ' on ' + bg + ' draws under ' + sets);
    }
  }
  for (const name of ['energy blast shot', 'bolt', 'beam firing']) {
    const w = load('0.07 0.07 0.1');
    EFFECTS[name](w);
    const { draws } = w.draw();
    assert.ok(draws.some(d => d[2].includes('#ffffff')), name + ' lost its white core');
  }
});

// The contrast (WCAG) of two colors, [r, g, b] in 0 to 255
const lum = c => c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [p, q] = [lum(a), lum(b)].sort((m, n) => n - m); return (p + 0.05) / (q + 0.05); };
test('the body of a shuriken, of an ice shard and of a boomerang in flight stands 3:1 against any Background color (#992, #1021)', () => {
  const faint = [], steps = [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1];
  for (const name of ['star', 'ice shard', 'boomerang']) {
    const w = load();
    EFFECTS[name](w);
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const B = [r, g, b].map(v => Math.round(v * 255));
      w.game.cfg.bg = 'rgb(' + B + ')';
      const { draws } = w.draw();
      assert.equal(draws.length, 1, name + ': the body is one draw');
      const [op, a, [c]] = draws[0], C = parse(c), is = ratio(blend(op, B, C, a * C[3]), B);
      if (is < 3) faint.push(name + ' on ' + B + ' (' + is.toFixed(2) + ')');
    }
  }
  assert.deepEqual(faint, []);
});

// A bolt u of the way through its 0.25 s: its wide stroke and its core over it, [op, alpha, [color]] each
function boltAt(w, u) {
  w.game.fx.length = 0;
  EFFECTS.bolt(w);
  w.game.fx[0].t = u * 0.25;
  const { draws } = w.draw();
  assert.equal(draws.length, 2, 'a bolt is two strokes');
  return draws;
}
test('the core of a fresh bolt stands 3:1 against any Background color (#1040)', () => {
  const w = load(), faint = [], check = B => {
    w.game.cfg.bg = 'rgb(' + B + ')';
    // As it leaves the screen 0.02 s old, the core laid over the wide stroke
    const out = boltAt(w, 0.08).reduce((on, [op, a, [c]]) => { const C = parse(c); return blend(op, on, C, a * C[3]); }, B), is = ratio(out, B);
    if (is < 3) faint.push(B + ' (' + is.toFixed(2) + ')');
  };
  for (let v = 0; v <= 255; v += 3) check([v, v, v]);
  const steps = [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1].map(v => Math.round(v * 255));
  for (const r of steps) for (const g of steps) for (const b of steps) check([r, g, b]);
  assert.deepEqual(faint, []);
});

test('on the dark default and on a drawn scene a bolt adds light, white at its core, as it did (#1040)', () => {
  for (const [bg, theme] of [[null, 'plain'], [null, 'dojo'], ['1 1 1', 'dojo'], ['1 1 1', 'rooftop']]) {
    const w = load(bg);
    w.game.cfg.bgTheme = theme;
    assert.deepEqual(boltAt(w, 0), [['lighter', 0.5, [ELEMENT.bolt]], ['lighter', 1, ['#ffffff']]], bg + ' over ' + theme);
  }
});

test('on a light background a bolt is one darker yellow, its halo too, painted over it (#1040)', () => {
  const canvas = logCanvas(), { game } = loadMain({ canvas, properties: { backgroundcolor: { value: LIGHT } } });
  for (const f of game.fighters) f.invis = true;
  EFFECTS.bolt({ game });
  canvas.log.length = 0; game.render();
  const strokes = canvas.log.filter(o => o.k === 'stroke' && o.shadowBlur > 0), [r, g, b] = parse(strokes[0].strokeStyle);
  assert.deepEqual(strokes.map(e => [e.lineWidth, e.globalAlpha, e.lineJoin, e.globalCompositeOperation]), [[7, 0.5, 'round', 'source-over'], [2.5, 1, 'round', 'source-over']]);
  assert.equal(new Set(strokes.flatMap(e => [e.strokeStyle, e.shadowColor])).size, 1);
  assert.ok(r > g && g > b && r < 200, 'not a darker yellow: ' + strokes[0].strokeStyle);
});

test('on the dark default and on a drawn scene a shuriken, an ice shard and a boomerang in flight keep their color and add light (#992, #1021)', () => {
  for (const [name, col] of [['star', ELEMENT.star], ['ice shard', ELEMENT.ice], ['boomerang', BOOMERANG]]) for (const theme of ['plain', 'dojo']) {
    const w = load();
    w.game.cfg.bgTheme = theme;
    EFFECTS[name](w);
    const last = w.draw().draws.at(-1);
    assert.deepEqual([last[0], last[2]], ['lighter', [col]], name + ' over ' + theme);
  }
});

test('a shuriken is drawn at 0.95 with a halo of 6, an ice shard at 0.9 with one of 14, the halo in the body\'s own color (#992)', () => {
  for (const light of [false, true]) for (const [kind, col, alpha, blur] of [['star', ELEMENT.star, 0.95, 6], ['ice', ELEMENT.ice, 0.9, 14]]) {
    const canvas = logCanvas(), { game } = loadMain({ canvas, properties: light ? { backgroundcolor: { value: LIGHT } } : {} });
    for (const f of game.fighters) f.invis = true;
    game.shots.push({ kind, x: 400, y: 300, vx: 300, vy: 0, z: 0, col, life: 1, age: 0, owner: game.fighters[0] });
    canvas.log.length = 0; game.render();
    const [e, ...more] = canvas.log.filter(o => o.k === 'fill' && o.shadowBlur > 0);
    assert.equal(more.length, 0);
    // At 1280 x 720 and figure size 100% a blur is as many device pixels as it is given
    assert.deepEqual([e.globalAlpha, Math.round(e.shadowBlur * 1e6) / 1e6, e.shadowColor], [alpha, blur, e.fillStyle], kind);
    assert.equal(e.fillStyle === col, !light, kind);
  }
});

test('a boomerang in flight is one round-capped line, 3 wide, with a halo of 14 in its own color (#1021)', () => {
  for (const light of [false, true]) {
    const canvas = logCanvas(), { game } = loadMain({ canvas, properties: light ? { backgroundcolor: { value: LIGHT } } : {} });
    for (const f of game.fighters) f.invis = true;
    game.shots.push({ kind: 'boomerang', x: 400, y: 300, vx: 300, vy: 0, z: 0, col: BOOMERANG, life: 1, age: 0.3, owner: game.fighters[0] });
    canvas.log.length = 0; game.render();
    const [e, ...more] = canvas.log.filter(o => o.shadowBlur > 0);
    assert.equal(more.length, 0);
    assert.deepEqual([e.k, e.globalAlpha, e.lineWidth, e.lineCap, Math.round(e.shadowBlur * 1e6) / 1e6, e.shadowColor], ['stroke', 1, 3, 'round', 14, e.strokeStyle]);
    // Two arms 8 long, 1 rad to each side of its turn, 20 rad a second
    const tip = a => [400 + Math.cos(a) * 8, 300 + Math.sin(a) * 8];
    assert.deepEqual(e.path, [[tip(0.3 * 20 - 1), [400, 300], tip(0.3 * 20 + 1)]]);
    if (light) assert.notEqual(e.strokeStyle, BOOMERANG);
    else assert.deepEqual([e.strokeStyle, e.globalCompositeOperation], [BOOMERANG, 'lighter']);
  }
});
