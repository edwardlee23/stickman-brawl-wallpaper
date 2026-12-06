// On a light Background color the plain effects (rings, sparks, the hit flash and the heart's
// outline) are drawn dark enough to see, and on the dark default as they were (issue #671)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 120;

// '#rgb', '#rrggbb', 'rgb()', 'rgba()' or 'hsl()' as [r, g, b] in 0 to 255
function parse(c) {
  let m;
  if ((m = /^#([0-9a-f]{6})$/i.exec(c))) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map(h => parseInt(h + h, 16));
  if ((m = /^rgba?\(([^)]*)\)$/.exec(c))) return m[1].split(',').slice(0, 3).map(Number);
  if ((m = /^hsl\(([\d.]+),([\d.]+)%,([\d.]+)%\)$/.exec(c))) {
    const h = +m[1], s = m[2] / 100, l = m[3] / 100, k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  throw new Error('cannot read the color ' + c);
}
// WCAG relative luminance and contrast ratio
const lum = c => { const [r, g, b] = parse(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// A 2D context that logs the color of every stroke
function recorder(strokes) {
  let st = { stroke: '#000' };
  const stack = [];
  return new Proxy({}, {
    get: (_, k) => {
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() || st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'stroke' || k === 'strokeRect') return () => strokes.push(st.stroke);
      return () => {};
    },
    set: (_, k, v) => { if (k === 'strokeStyle') st.stroke = v; return true; },
  });
}

// The wallpaper on the background color given (null keeps the default), with its fighters
// hidden and no effects, and the effect makers the fight uses
function load(bg) {
  const strokes = [];
  const { game, window } = loadMain({
    search: '?count=2', random: mulberry32(1), stiff: true,
    canvas: { getContext: () => recorder(strokes), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    properties: { ...(bg && { backgroundcolor: { value: bg } }), linecolor: { value: '0.1 0.1 0.1' }, colorful: { value: false } },
    expose: 'window.__fx = { impact, clash, quake, spawnSparks, addFx, sparks };',
  });
  for (let i = 0; i < 4; i++) game.update(DT);
  game.fx.length = 0; game.shots.length = 0; window.__fx.sparks.length = 0;
  for (const f of game.fighters) f.invis = true;
  return {
    game, fx: window.__fx,
    // The colors stroked in a frame, less those of a frame with nothing added
    draw() {
      strokes.length = 0; game.render();
      return strokes.slice();
    },
  };
}
const LIGHT = '0.96 0.94 0.88', LIGHT_BG = 'rgb(245,240,224)';   // The issue's light background

// Each effect on its own: a function that sets it up on the wallpaper w
const EFFECTS = {
  impact: w => w.fx.impact(300, 300),
  'big impact': w => w.fx.impact(300, 300, true),
  clash: w => w.fx.clash(w.game.fighters[0], w.game.fighters[1], { x: 300, y: 300 }, { x: 310, y: 300 }),
  quake: w => w.fx.quake(300, 400, 80),
  'teleport ring': w => w.fx.addFx({ type: 'ring', x: 300, y: 300, r0: 2, r1: 40, dur: 0.2, w: 2 }),
  'white sparks': w => w.fx.spawnSparks(300, 300, '#ffffff', 10),
  'dust sparks': w => w.fx.spawnSparks(300, 300, 'rgba(200,200,200,0.6)', 5, true),
  'hit flash': w => Object.assign(w.game.fighters[0], { invis: false, flash: 0.12 }),
  heart: w => w.game.items.push({ kind: 'heart', x: 300, z: 0, alt: 0, rest: true, t: 0, vx: 0, va: 0 }),
};

test('on a light background every ring, spark, hit flash and heart outline has contrast above 3:1 (#671)', () => {
  const faint = [];
  for (const [name, setUp] of Object.entries(EFFECTS)) {
    const w = load(LIGHT);
    const before = new Set(w.draw());
    setUp(w);
    const drawn = w.draw().filter(c => !before.has(c));
    assert.ok(drawn.length > 0, name + ': nothing new drawn');
    for (const c of new Set(drawn)) if (contrast(c, LIGHT_BG) <= 3) faint.push(name + ': ' + c + ' (' + contrast(c, LIGHT_BG).toFixed(2) + ':1)');
  }
  assert.deepEqual(faint, [], 'these are too faint on the light background');
});

test('on the dark default the rings, sparks and hit flash keep their colors (#671)', () => {
  const want = { impact: ['#ffffff', '#ffe28a'], clash: ['#ffffff'], 'hit flash': ['#ffffff'], heart: ['#ffffff'] };
  for (const [name, cols] of Object.entries(want)) {
    const w = load(null);
    EFFECTS[name](w);
    const drawn = w.draw();
    for (const c of cols) assert.ok(drawn.includes(c), name + ' on the dark default no longer strokes ' + c);
  }
});
