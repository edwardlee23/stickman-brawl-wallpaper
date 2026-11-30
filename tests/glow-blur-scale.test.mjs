// A glow's blur (canvas shadowBlur, which is in device pixels and does not follow the
// transform) is scaled with the world, so it stays the same relative to the figure at any
// devicePixelRatio, screen size or figure size (issue #545).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 120;

// A 2D context that logs each shadowBlur set above 0, divided by the scale of the transform
// set last: the blur in world units
function recorder(blurs) {
  let scale = 1;
  const self = new Proxy(function () {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'measureText' ? () => ({ width: 40 })
      : k === 'setTransform' ? a => { scale = a; return self; } : () => self),
    set: (_, k, v) => { if (k === 'shadowBlur' && v > 0) blurs.push(v / scale); return true; },
  });
  return self;
}

// The wallpaper at a screen size, dpr and figure size, with every glow on screen: aura,
// shield, a firing beam, a bolt, a fireball, a shuriken and the music glow; returns the
// blurs of one frame in world units; zoom draws it under the slow-motion finish's zoom
function blurs({ width = 1280, height = 720, dpr = 1, size = 100, zoom = false } = {}) {
  const out = [];
  const { game, window } = loadMain({
    width, height, dpr, search: '?count=2', random: mulberry32(1), stiff: true,
    expose: 'window.__peek = code => eval(code);',
    canvas: { getContext: () => recorder(out), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    properties: { figurescale: { value: size }, reducemotion: { value: false } },
  });
  for (let i = 0; i < 4; i++) game.update(DT);
  game.fx.length = 0; game.shots.length = 0;
  const [f, g] = game.fighters;
  Object.assign(f, { aura: 1, move: { type: 'shield' }, md: { ph: 'up' } });
  Object.assign(g, { move: { type: 'beam' }, md: { ph: 'fire', w: 6, O: { x: 300, y: 300 }, E: { x: 600, y: 300 } } });
  game.fx.push({ type: 'bolt', t: 0, dur: 0.25, col: '#fff3a0', pts: [[400, 100], [410, 200], [395, 300]] });
  for (const kind of ['fire', 'star']) game.shots.push({ kind, x: 400, y: 300, vx: 300, vy: 0, z: 0, col: '#ff8a3d', life: 1, age: 0, owner: f });
  Object.assign(game.cfg, { audio: true, audioStrength: 1 });
  Object.assign(game.music, { beat: 1, t: 0 });
  if (zoom) assert.ok(window.__peek('slowmoT = 0.4; slowmoZoom().z') > 1.05, 'no zoom');
  out.length = 0;
  game.render();
  return out;
}
const round = a => a.map(v => +v.toFixed(6));

test('every glow is drawn, and at 1280 x 720, dpr 1, size 100% its blur is as before (#545)', () => {
  const b = blurs();
  // The music glow on both skeletons, aura, shield, beam, bolt, fireball, shuriken
  assert.ok(b.length >= 8, b.length + ' glows');
  // Blurs in device pixels were 10, 12, 12, 25, 18, 14 and 6 at a world scale of 4/3
  for (const v of b) assert.ok([10, 12, 25, 18, 14, 6].some(px => Math.abs(v - px * 0.75) < 1e-9), 'a blur of ' + v + ' world units');
});

test('a glow keeps its blur relative to the figure at dpr 1 and 2 (#545)', () => {
  assert.deepEqual(round(blurs({ dpr: 2 })), round(blurs({ dpr: 1 })));
});

test('a glow keeps its blur relative to the figure at 4K and at figure size 200% (#545)', () => {
  const base = round(blurs());
  assert.deepEqual(round(blurs({ width: 3840, height: 2160 })), base, '3840 x 2160');
  assert.deepEqual(round(blurs({ size: 200 })), base, 'size 200%');
});

test('a glow keeps its blur relative to the figure under the slow-motion zoom (#545)', () => {
  assert.deepEqual(round(blurs({ zoom: true })), round(blurs()));
});
