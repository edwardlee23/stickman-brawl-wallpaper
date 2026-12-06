// Weather (issue #625, part 3 of 3): the Weather setting (off, rain, snow or random, off by
// default) draws rain or snow over the backdrop, with small effects on the fight: rain dims a
// fireball (it does less damage and burns paler) and snow slows a slide (a fighter reeling from a
// hit stops sooner). Random picks rain or snow for each round from the round's own random
// sequence. The last tests are the issue's acceptance run: five minutes of fight at 2, 8 and 16
// fighters with nobody stuck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe } from './soak.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__w = { get weather() { return weather; }, get weatherT() { return weatherT; }, updateShots, shots, reelSlide,' +
  ' RAIN_FIRE, SNOW_SLIDE, get worldW() { return worldW; } };';

function load({ weather = 'rain', count = 2, seed = 1, search, random, extra = {}, ctx } = {}) {
  const { game, window } = loadMain({
    search: search || '?count=' + count + '&mode=ffa', seed, random, expose: EXPOSE, look: false, ctx,
    properties: { weather: { value: weather }, ...extra },
  });
  return { game, W: window.__w, we: window.wallpaperPropertyListener };
}
const run = (game, secs) => { for (let t = 0; t < secs; t += DT) game.update(DT); };

test('Weather is off by default: no rain, no snow', () => {
  const { game, window } = loadMain({ search: '?count=4&mode=ffa', expose: EXPOSE });
  assert.equal(game.cfg.weather, 'off');
  assert.equal(window.__w.weather, '');
  run(game, 1);
  assert.equal(window.__w.weatherT, 0, 'the weather clock ran with Weather off');
});

test('Rain and Snow set the weather of this round and the next', () => {
  for (const w of ['rain', 'snow']) {
    const { game, W } = load({ weather: w });
    assert.equal(W.weather, w);
    game.newRound();
    assert.equal(W.weather, w);
  }
});

test('Random picks rain or snow for each round, the same for a seed', () => {
  const seq = (seed) => {
    const { game, W } = load({ weather: 'random', search: '?count=2&mode=ffa&seed=' + seed, random: null });
    const out = [];
    for (let i = 0; i < 12; i++) { game.newRound(); out.push(W.weather); }
    return out;
  };
  const a = seq(7);
  assert.deepEqual(seq(7), a, 'a seed gave other weather');
  assert.ok(a.includes('rain') && a.includes('snow'), 'twelve rounds were all ' + a[0]);
  assert.ok(a.every(w => w === 'rain' || w === 'snow'));
});

test('Weather turned off mid-round clears at once; sent again unchanged, Random keeps its pick', () => {
  const { W, we } = load({ weather: 'random' });
  const w = W.weather;
  for (let i = 0; i < 5; i++) { we.applyUserProperties({ weather: { value: 'random' } }); assert.equal(W.weather, w); }
  we.applyUserProperties({ weather: { value: 'off' } });
  assert.equal(W.weather, '');
  we.applyUserProperties({ weather: { value: 'snow' } });
  assert.equal(W.weather, 'snow');
});

// A fireball flown into a fighter standing in its path; returns the damage it did
function fireballDamage(weather) {
  const { game, W } = load({ weather });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 200, z: 50, alt: 0, state: 'hit', st: 0, dur: 999, facing: 1 });
  Object.assign(e, { x: 400, z: 50, alt: 0, state: 'idle', vx: 0, vz: 0, hp: 100, maxHp: 100, cool: 999, facing: -1 });
  e.W = e.joints();
  const s = { x: 330, y: e.W.sh.y + 6, vx: 500, vy: 0, z: 50, owner: a, m: game.MOVES[0], dmg: 10, life: 3, col: '#ff7a1a', kind: 'fire' };
  W.shots.push(s);
  for (let i = 0; i < 30 && W.shots.includes(s); i++) W.updateShots(DT);
  assert.ok(!W.shots.includes(s), 'the fireball flew on');
  return 100 - e.hp;
}

test('rain dims a fireball: it does less damage than in clear weather or snow', () => {
  const dry = fireballDamage('off'), snow = fireballDamage('snow'), wet = fireballDamage('rain');
  assert.ok(dry > 0, 'the fireball did no damage');
  assert.equal(snow, dry);
  assert.ok(Math.abs(wet - dry * W0().RAIN_FIRE) < 1e-6, 'in rain ' + wet + ', dry ' + dry);
  assert.ok(wet < dry);
});
const W0 = () => load({ weather: 'off' }).W;

// A fighter reeling from a hit at 300 a second; returns how far it slides
function slide(weather) {
  const { game } = load({ weather });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 100, z: 20, alt: 0, state: 'hit', st: 0, dur: 999, vx: 0, hp: 1e6 });
  Object.assign(e, { x: 400, z: 80, alt: 0, state: 'hit', st: 0, dur: 999, vx: 300, vz: 0, hp: 1e6 });
  run(game, 1.2);
  return e.x - 400;
}

test('snow slows a slide: a fighter knocked back stops sooner, as the AI expects', () => {
  const dry = slide('off'), rain = slide('rain'), snow = slide('snow');
  assert.ok(Math.abs(dry - 300 * 300 / 1040) < 3, 'dry slide ' + dry.toFixed(1));
  assert.equal(rain, dry);
  assert.ok(snow < dry * 0.85, 'snow slide ' + snow.toFixed(1) + ', dry ' + dry.toFixed(1));
  // The AI's reckoning of a slide (reelSlide) reads the same friction
  const { W } = load({ weather: 'snow' });
  assert.ok(Math.abs(W.reelSlide(300, 2) - snow) < 3, 'reelSlide ' + W.reelSlide(300, 2).toFixed(1) + ', slid ' + snow.toFixed(1));
  assert.ok(Math.abs(W0().reelSlide(300, 2) - 300 * 300 / 1040) < 1e-9);
});

// The strokes and fills a render makes, with the style each used
function drawn(props) {
  const calls = [];
  const state = { lines: 0 };
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'lineTo' ? () => state.lines++ : k === 'arc' ? () => state.lines++
      : k === 'fill' || k === 'fillRect' ? () => calls.push(['fill', state.fillStyle, state.lines])
      : k === 'stroke' || k === 'strokeRect' ? () => calls.push(['stroke', state.strokeStyle, state.lines])
      : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k in state ? state[k] : () => ({ addColorStop() {} }),
    set: (_, k, v) => { state[k] = v; return true; },
  });
  const offscreen = () => ({ getContext: () => ctx, style: {}, width: 0, height: 0 });
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', ctx, document: { createElement: offscreen }, expose: EXPOSE, properties: props });
  return { calls, state, game, W: window.__w };
}

// The luma (0 to 1) of a '#rrggbb' or 'rgb(a)(r, g, b, ...)' color
const luma = c => {
  const v = c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).slice(0, 3).map(Number);
  return (0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2]) / 255;
};

test('rain and snow are drawn over the backdrop, light on a dark one and dark on a light one', () => {
  const lightBg = { backgroundcolor: { value: '0.94 0.92 0.86' }, linecolor: { value: '0.1 0.1 0.12' } };
  for (const w of ['rain', 'snow']) {
    for (const [name, extra, light] of [['dark', {}, false], ['light', lightBg, true], ['daynight', { backgroundtheme: { value: 'daynight' } }, false]]) {
      const off = drawn({ weather: { value: 'off' }, ...extra }), on = drawn({ weather: { value: w }, ...extra });
      off.game.render(); on.game.render();
      assert.ok(on.state.lines - off.state.lines > 60, w + ' on ' + name + ': only ' + (on.state.lines - off.state.lines) + ' more lines drawn');
      const before = new Set(off.calls.map(c => c[1])), inks = [...new Set(on.calls.map(c => c[1]))].filter(c => typeof c === 'string' && !before.has(c));
      assert.ok(inks.length, w + ' on ' + name + ': drawn in no color of its own');
      for (const c of inks) assert.ok(light ? luma(c) < 0.5 : luma(c) > 0.5, w + ' on ' + name + ' drawn in ' + c);
    }
  }
});

test('the rain and snow move with game time only, so a paused redraw draws the same picture', () => {
  const a = drawn({ weather: { value: 'snow' } });
  a.game.render(); const n = a.state.lines;
  const T0 = a.W.weatherT;
  a.game.render();
  assert.equal(a.W.weatherT, T0, 'a render moved the snow');
  assert.equal(a.state.lines, 2 * n);
});

// The issue's acceptance: five minutes of simulated fights at 2, 8 and 16 fighters, with random
// weather (rain and snow by turns), props, Floating platforms and Items on, and nobody stuck
for (const count of [2, 8, 16]) {
  test('acceptance: five minutes at ' + count + ' fighters in rain and snow with nobody stuck (#625)', () => {
    const c = matrix().find(d => d.count === count && d.weather === 'random' && d.props && d.platforms && d.items && d.styles === 'all' &&
      d.scale === 100 && d.size === 'landscape' && d.rules === 'normal' && d.mode === 'ffa' && !d.change);
    assert.ok(c, 'no soak case with random weather at ' + count + ' fighters');
    const fails = soak(c, { seed: 1, seconds: 300, only: ['stuck', 'weather'] });
    assert.deepEqual(fails.slice(0, 10).map(f => describe(c, 1, f)), []);
  });
}
