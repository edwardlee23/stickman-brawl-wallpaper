// What follows a body is drawn on the way between two steps, as the body is (issue #879): the
// slow-motion finish's zoom and the shadow of a knocked-out body stood still for some frames and
// then jumped, and the head gear of a fighter turning round went over in hops of a third.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, what + ': ' + a + ', expected ' + b);

// Three fighters; drawn(u) is what the frame u of the way through the last step is drawn from, and
// replayed(u) the same of the replay: the shadows' x and height, the zoom's center, each one's face
function load() {
  let ellipses = [];
  const { game, window } = loadMain({
    seed: 1, search: '?count=3&mode=ffa',
    properties: { knockoutreplay: { value: true }, slowmofinish: { value: true }, reducemotion: { value: false }, platforms: { value: false } },
    ctx: new Proxy({}, { get: (o, k) => o[k] ?? (k === 'ellipse' ? (...e) => ellipses.push(e) : k === 'measureText' ? () => ({ width: 10 }) : /Gradient/.test(k) ? () => ({ addColorStop() {} }) : () => {}) }),
    expose: `const drawLive = drawFighter;
      drawFighter = f => { window.__faces.push(f.viewFacing()); drawLive(f); };
      window.__in = { replay, recordReplay, renderReplay, takeBefore, renderBetween, setSlowmoT, setSlowmoOn, slowmoZoom, get S() { return S; } };
      const drawAll = drawScene;
      drawScene = () => { window.__zoom = slowmoZoom(); drawAll(); };`,
  });
  const I = window.__in, [a, b, c] = game.fighters;
  Object.assign(a, { x: 300, z: 60, alt: 0, facing: 1, cool: 99, state: 'hit', st: 0, dur: 99 });
  Object.assign(b, { x: 560, z: 60, alt: 0, facing: -1, cool: 99, state: 'hit', st: 0, dur: 99 });
  Object.assign(c, { x: 60, z: 60, alt: 0, cool: 99, state: 'hit', st: 0, dur: 99 });
  const step = () => { I.takeBefore(); game.update(DT); for (const f of game.fighters) f.V1 = f.V; I.recordReplay(); };
  const look = draw => {
    ellipses = []; window.__faces = [];
    draw();
    // A shadow is 14 by 2.5 at its widest
    return { shadows: ellipses.filter(e => Math.abs(e[3] / e[2] - 2.5 / 14) < 1e-9).map(e => ({ x: e[0], y: e[1], r: e[2] })), faces: window.__faces, zoom: window.__zoom };
  };
  return { game, I, a, b, step, drawn: u => look(() => I.renderBetween(u)), replayed: u => look(() => { I.replay.pos = I.replay.buf.length - 2 + u; I.renderReplay(); }) };
}

test("a knocked-out body's shadow is drawn on the way between steps, under its hip (#879)", () => {
  const w = load();
  w.step(); w.b.hp = 0; w.b.ko(260, -400);
  for (let i = 0; i < 12; i++) w.step();
  // Drawn first, as the knocked-out ones are
  const from = w.drawn(0).shadows[0], to = w.drawn(1).shadows[0];
  assert.ok(Math.abs(to.x - from.x) > 1 && Math.abs(to.r - from.r) > 0.01, 'the body did not fly');
  for (const u of [0.25, 0.5]) {
    const s = w.drawn(u).shadows[0];
    near(s.x, from.x + (to.x - from.x) * u, 'the shadow');
    near(s.x, w.b.Vd.hip.x, "the shadow's place under the hip");
    assert.ok(s.r > Math.min(from.r, to.r) && s.r < Math.max(from.r, to.r), 'its size ' + s.r + ' is not between ' + from.r + ' and ' + to.r);
  }
});

test('the slow-motion finish zooms about the body as it is drawn (#879)', () => {
  const w = load();
  w.step(); w.b.hp = 0; w.b.ko(260, -400);
  for (let i = 0; i < 12; i++) w.step();
  w.I.setSlowmoOn(w.b); w.I.setSlowmoT(0.4);
  const from = w.drawn(0).zoom, to = w.drawn(1).zoom, half = w.drawn(0.5).zoom;
  assert.ok(Math.abs(to.cx - from.cx) > 1 && Math.abs(to.cy - from.cy) > 0.5, 'the body did not fly');
  near(half.cx, (from.cx + to.cx) / 2, "the zoom's x");
  near(half.cy, (from.cy + to.cy) / 2, "the zoom's y");
  near(half.cx, w.b.Vd.hip.x * w.I.S, 'the zoom on the hip');
});

test('a fighter turning round is drawn on the way between steps, live and in the replay (#879)', () => {
  const w = load();
  w.step(); w.step();
  w.a.facing = -1;
  let was = w.a.face, n = 0;
  do { was = w.a.face; w.step(); assert.ok(++n < 60, 'it did not turn'); } while (w.a.face === was || Math.abs(w.a.face) === 1);
  assert.ok(Math.abs(w.a.face - was) > 0.1, 'it did not turn');
  const face = w.a.face;
  for (const how of ['drawn', 'replayed']) for (const u of [0.25, 0.5]) {
    assert.ok(w[how](u).faces.some(f => Math.abs(f - (was + (face - was) * u)) < 1e-9), how + ' at ' + u + ': ' + w[how](u).faces);
  }
  assert.equal(w.a.face, face, 'drawing changed the fight');
});
