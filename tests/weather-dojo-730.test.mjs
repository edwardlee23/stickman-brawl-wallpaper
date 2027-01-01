// Weather in the Dojo (issue #730): the dojo is a room, so its rain and snow fall only behind its
// paper windows, clipped to the panes bgPaint paints; the weather's effect on the fight is the
// same on every background, and the other backgrounds draw it over the whole backdrop as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const PANE = '#29231a';   // The fill bgPaint gives a dojo window
const DT = 1 / 60;

// A 2D context that keeps its transform and clip, and records each window pane painted and each
// stroke or fill with the clip it was drawn under, in device pixels
function recorder(log) {
  let m = [1, 0, 0, 1, 0, 0], path = [], clip = null;
  const stack = [];
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const box = (x, y, w, h) => { const [x0, y0] = pt(x, y), [x1, y1] = pt(x + w, y + h); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
  const state = { fillStyle: '#000', strokeStyle: '#000' };
  const api = {
    setTransform(a, b, c, d, e, f) { m = [a, b, c, d, e, f]; },
    translate(x, y) { m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y]; },
    scale(sx, sy) { m = [m[0] * sx, m[1] * sx, m[2] * sy, m[3] * sy, m[4], m[5]]; },
    save() { stack.push({ m, clip, ...state }); },
    restore() { const s = stack.pop(); if (s) { m = s.m; clip = s.clip; state.fillStyle = s.fillStyle; state.strokeStyle = s.strokeStyle; } },
    beginPath() { path = []; },
    rect(x, y, w, h) { path.push(box(x, y, w, h)); },
    moveTo(x, y) { path.push({ p: pt(x, y) }); }, lineTo(x, y) { path.push({ p: pt(x, y) }); },
    arc(x, y) { path.push({ p: pt(x, y) }); },
    clip() { clip = path.filter(r => 'w' in r); },
    fillRect(x, y, w, h) { if (state.fillStyle === PANE) log.panes.push(box(x, y, w, h)); },
    getTransform: () => ({ e: m[4], f: m[5] }),
    drawImage() { if (!clip) log.image = m; },   // Not the copies clipped to the heads (#1133)
    fill() { log.draws.push({ style: state.fillStyle, clip, n: path.length }); },
    stroke() { log.draws.push({ style: state.strokeStyle, clip, n: path.length }); },
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 }),
  };
  return new Proxy(api, {
    get: (t, k) => k in t ? t[k] : k in state ? state[k] : () => ({ addColorStop() {} }),
    set: (_, k, v) => { state[k] = v; return true; },
  });
}

// One render with the given background and weather; the panes painted and the weather's draws
function render(theme, weather, opts = {}) {
  const log = { panes: [], draws: [] };
  // The backdrop's cache has a context of its own, as in a browser
  const ctx = recorder(log), cache = recorder(log);
  const offscreen = () => ({ getContext: () => cache, style: {}, width: 0, height: 0 });
  const { game } = loadMain({ search: '?count=2&mode=ffa', ctx, document: { createElement: offscreen }, ...opts,
    properties: { backgroundtheme: { value: theme }, weather: { value: weather } } });
  for (let i = 0; i < 30; i++) game.update(DT);
  log.panes.length = 0; log.draws.length = 0;
  game.render();
  const ink = /^rgba\((60,80,110|170,190,225|105,120,148|235,240,248),/;
  return { log, weather: log.draws.filter(d => ink.test(d.style)) };
}

const close = (a, b) => Math.abs(a - b) < 1e-6;

for (const w of ['rain', 'snow']) {
  for (const [width, height] of [[1280, 720], [1920, 1080], [720, 1280]]) {
    test(`${w} in the Dojo falls only behind its windows at ${width} x ${height} (#730)`, () => {
      const { log, weather } = render('dojo', w, { width, height });
      assert.ok(log.panes.length >= 3, 'the dojo painted ' + log.panes.length + ' windows');
      assert.equal(weather.length, 1, 'the ' + w + ' was drawn ' + weather.length + ' times');
      const { clip, n } = weather[0];
      assert.ok(n > 60, 'only ' + n + ' points of ' + w);
      assert.ok(clip && clip.length, 'the ' + w + ' was drawn with no clip, over the wall and the floor');
      // The clip is the windows, each pane as painted: nothing of the wall or the floor
      assert.equal(clip.length, log.panes.length);
      clip.forEach((r, i) => {
        const p = log.panes[i];
        assert.ok(close(r.x, p.x) && close(r.y, p.y) && close(r.w, p.w) && close(r.h, p.h),
          'clip ' + JSON.stringify(r) + ' is not the pane ' + JSON.stringify(p));
      });
    });
  }
}

test('in a screen shake the Dojo\'s rain stays clipped to the windows where they are drawn (#730)', () => {
  // A shake moves the backdrop and the world together, so the clip moves with the panes
  const log = { panes: [], draws: [] };
  // The backdrop's cache has a context of its own, as in a browser; what is copied onto one is not log.image
  const ctx = recorder(log), cache = recorder({ ...log });
  const offscreen = () => ({ getContext: () => cache, style: {}, width: 0, height: 0 });
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', ctx, document: { createElement: offscreen },
    expose: 'window.__v = { setShake };',
    properties: { backgroundtheme: { value: 'dojo' }, weather: { value: 'rain' }, reducemotion: { value: false } } });
  for (let i = 0; i < 30; i++) game.update(DT);
  window.__v.setShake(6);
  log.panes.length = 0; log.draws.length = 0;
  game.render();
  const rain = log.draws.filter(d => /^rgba\(170,190,225,/.test(d.style));
  assert.equal(rain.length, 1);
  const { clip } = rain[0], m = log.image;
  assert.ok(clip && clip.length === log.panes.length, 'the rain was not clipped to the windows');
  assert.ok(m[4] || m[5], 'the backdrop did not shake');
  clip.forEach((r, i) => {
    const p = log.panes[i], x = m[0] * p.x + m[4], y = m[3] * p.y + m[5];
    assert.ok(close(r.x, x) && close(r.y, y) && close(r.w, m[0] * p.w) && close(r.h, m[3] * p.h),
      'clip ' + JSON.stringify(r) + ' is not the shaken pane ' + JSON.stringify({ x, y }));
  });
});

for (const theme of ['plain', 'rooftop', 'comic', 'daynight', 'arena']) {
  test(`rain on the ${theme} background is drawn over the whole backdrop, as before (#730)`, () => {
    const { weather } = render(theme, 'rain');
    assert.equal(weather.length, 1);
    assert.equal(weather[0].clip, null, 'the rain on ' + theme + ' was clipped');
  });
}

test('the weather changes the fight the same in the Dojo (#730)', () => {
  const EXPOSE = 'window.__w = { get weather() { return weather; }, updateShots, shots, reelSlide };';
  const fire = (theme, weather) => {
    const { game, window } = loadMain({ search: '?count=2&mode=ffa', expose: EXPOSE, look: false,
      properties: { backgroundtheme: { value: theme }, weather: { value: weather } } });
    const W = window.__w, [a, e] = game.fighters;
    Object.assign(a, { x: 200, z: 50, alt: 0, state: 'hit', st: 0, dur: 999, facing: 1 });
    Object.assign(e, { x: 400, z: 50, alt: 0, state: 'idle', vx: 0, vz: 0, hp: 100, maxHp: 100, cool: 999, facing: -1 });
    e.W = e.joints();
    const s = { x: 330, y: e.W.sh.y + 6, vx: 500, vy: 0, z: 50, owner: a, m: game.MOVES[0], dmg: 10, life: 3, col: '#ff7a1a', kind: 'fire' };
    W.shots.push(s);
    for (let i = 0; i < 30 && W.shots.includes(s); i++) W.updateShots(DT);
    return { weather: W.weather, dmg: 100 - e.hp, slide: W.reelSlide(300, 2) };
  };
  for (const w of ['rain', 'snow']) {
    const dojo = fire('dojo', w), plain = fire('plain', w);
    assert.equal(dojo.weather, w);
    assert.deepEqual(dojo, plain);
  }
  assert.ok(fire('dojo', 'rain').dmg < fire('dojo', 'off').dmg, 'rain did not dim a fireball in the Dojo');
});
