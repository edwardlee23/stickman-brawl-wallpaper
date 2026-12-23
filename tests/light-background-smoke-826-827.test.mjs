// On a light or medium Background color the smoke puff stands out about as it does on the default one
// (issue #826). On the dark default it is drawn as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { contrast, over, parse } from './color-math.mjs';

const v = value => ({ value });
const gray = x => { const c = Math.round(x * 255); return [c, c, c]; };
const DEFAULT = [17, 19, 24];
// The backdrops of contrast-745-746-748.test.mjs, and the light ones of the issues
const BACKDROPS = {
  ...Object.fromEntries([0.1, 0.2, 0.3, 0.4, 0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.55, 0.6, 0.7, 0.8, 0.9].map(x => ['gray ' + x, gray(x)])),
  'sky blue': [51, 128, 230], 'steel blue': [70, 130, 180], blue: [40, 80, 200], green: [34, 139, 34], 'dark green': [20, 100, 40],
  teal: [0, 128, 128], olive: [128, 128, 0], light: [241, 235, 219], silver: [192, 192, 200], cream: [245, 240, 225], white: [255, 255, 255],
};
// The wallpaper on the background bg, or on a painted theme, with its fills logged as { fill, alpha, op }
function load(bg, theme = 'plain') {
  const fills = [];
  let st = { fill: '#000', alpha: 1, op: 'source-over' };
  const stack = [], KEYS = { fillStyle: 'fill', globalAlpha: 'alpha', globalCompositeOperation: 'op' };
  const gradient = () => { const g = { stops: [], addColorStop: (at, c) => g.stops.push([at, c]) }; return g; };
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() ?? st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return gradient;
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'fill') return () => fills.push({ ...st });
      return () => {};
    },
    set: (_, k, x) => { if (k in KEYS) st[KEYS[k]] = x; return true; },
  });
  const { game } = loadMain({ ctx, properties: {
    ...(bg && { backgroundcolor: v(bg.map(x => x / 255).join(' ')) }), backgroundtheme: v(theme), colorful: v(false),
  } });
  game.update(1 / 60);
  game.fx.length = 0;
  for (const f of game.fighters) f.invis = true;
  return { game, draw() { fills.length = 0; game.render(); return fills.slice(); } };
}

// ---------- #826 ----------
const SMOKE = 'rgba(190,190,200,0.55)';
function smoke(bg, theme) {
  const w = load(bg, theme), n = w.draw().length;
  w.game.fx.push({ type: 'puff', x: 300, y: 300, t: 0, dur: 0.5, balls: [{ dx: 0, dy: 0, r: 10 }] });
  const drawn = w.draw();
  assert.equal(drawn.length, n + 1, 'one ball of smoke is one fill');
  return drawn.at(-1).fill;
}
const alphaOf = c => Number(/([\d.]+)\)$/.exec(c)[1]);

test('on every backdrop from dark to light the smoke stands out about as on the default one (#826)', () => {
  const stands = (c, bg) => contrast(over(c, alphaOf(c), bg), bg), want = stands(SMOKE, DEFAULT), faint = [];
  for (const [name, bg] of Object.entries(BACKDROPS)) {
    const c = smoke(bg), r = stands(c, bg);
    assert.equal(alphaOf(c), 0.55, name + ': the smoke is as thick as it was');
    // A see-through smoke has less room on a medium backdrop, where black and white both stand about 4.5:1
    if (r < want * 0.65) faint.push(name + ': ' + c + ', ' + r.toFixed(2) + ':1 of ' + want.toFixed(2));
  }
  assert.deepEqual(faint, []);
});

test('on the default background and on every painted theme the smoke keeps its color (#826)', () => {
  assert.equal(smoke(null), SMOKE);
  for (const theme of ['dojo', 'rooftop', 'comic', 'daynight']) assert.equal(smoke([245, 240, 225], theme), SMOKE, theme);
});
