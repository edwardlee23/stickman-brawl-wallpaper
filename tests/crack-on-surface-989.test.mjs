// Every point of a ground crack, and the oval under it, lies on its surface: within a ledge's ends
// and drawn thickness, or on the floor and not over its back edge (issue #989).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, THICK = 6.5;   // A ledge is drawn as a top 2.5 high over an underside 4 high
const INSET = 3;                  // and its underside ends 3 in from the top's ends

// The game with Floating platforms on, a canvas that keeps its calls, each with the fill it is made
// in, and crack() at hand
function load(properties = {}) {
  const log = [], listeners = {}, st = {};
  const ctx = new Proxy({}, {
    get: (_, k) => (...a) => { log.push({ k, a, fill: st.fillStyle, alpha: st.globalAlpha }); return { addColorStop() {} }; },
    set: (_, k, v) => { st[k] = v; return true; },
  });
  const { game, window } = loadMain({
    ctx, expose: 'window.__in = { crack, fx_crack, carryLedge, drawPlatforms, lineInk };',
    properties: { platforms: { value: true }, ...properties },
    window: { addEventListener: (k, f) => { (listeners[k] ??= []).push(f); } },
  });
  game.update(DT);
  game.fx.length = 0;
  const { crack, fx_crack, carryLedge, drawPlatforms, lineInk } = window.__in;
  const cracks = () => Array.from(game.fx).filter(o => o.type === 'crack');
  // Many cracks at x, y: the lines are random, so one alone may happen to fit
  const make = (x, y, size, kind = 'ground') => { game.fx.length = 0; for (let i = 0; i < 40; i++) crack(x, y, kind, size); return cracks(); };
  // What draw() draws, from an odd fill that it must not leave
  const calls = draw => { log.length = 0; Object.assign(st, { fillStyle: 'odd', globalAlpha: 0.99 }); draw(); return log.slice(); };
  // The oval of crack o as drawn, u of the way through its time: its box, and the fill and opacity it is drawn in
  const oval = (o, u = 0) => {
    const drawn = calls(() => fx_crack(o, u)), i = drawn.findIndex(e => e.k === 'ellipse');
    assert.deepEqual(drawn.slice(i - 1, i + 2).map(e => e.k), ['beginPath', 'ellipse', 'fill'], 'no oval of its own');
    const [x, y, rx, ry, ...turn] = drawn[i].a;
    assert.deepEqual(turn, [0, 0, Math.PI * 2], 'not a whole oval, lying flat');
    return { x0: x - rx, x1: x + rx, y0: y - ry, y1: y + ry, fill: drawn[i + 1].fill, alpha: drawn[i + 1].alpha };
  };
  return { game, listeners, make, cracks, oval, carryLedge, lineInk, ledges: () => calls(drawPlatforms) };
}
const points = o => Array.from(o.lines).flatMap(l => Array.from(l));
const E = 1e-6;
// Every point of crack o, and its oval, inside ledge p as it is drawn
function onLedge(w, o, p) {
  const v = w.oval(o), pts = [...points(o), [v.x0, v.y0], [v.x1, v.y1]];
  for (const [x, y] of pts) {
    assert.ok(x >= p.x0 + INSET - E && x <= p.x1 - INSET + E, 'a point at x ' + x + ', the ledge from ' + p.x0 + ' to ' + p.x1);
    assert.ok(y >= p.y - E && y <= p.y + THICK + E, 'a point at y ' + y + ', the ledge at ' + p.y);
  }
}
const xs = cs => cs.flatMap(points).map(([x]) => x);
const ys = cs => cs.flatMap(points).map(([, y]) => y);

test('a crack at a ledge\'s end stops there, and spreads the other way (#989)', () => {
  const w = load(), p = w.game.platforms[0];
  for (const [x, far] of [[p.x0 + 10, 1], [p.x1 - 10, -1], [p.x0, 1], [p.x1, -1]]) {
    const cs = w.make(x, p.y, 112);
    assert.equal(cs.length, 40);
    for (const o of cs) onLedge(w, o, p);
    const reach = Math.max(...xs(cs).map(q => (q - x) * far));
    assert.ok(reach > 60, 'it reaches only ' + reach + ' along the ledge');
  }
});

test('a crack in a ledge\'s middle stays in its thickness, as wide as on the floor (#989)', () => {
  const w = load(), p = w.game.platforms[0], x = (p.x0 + p.x1) / 2;
  const cs = w.make(x, p.y, 35), deep = Math.max(...ys(cs)) - p.y;
  for (const o of cs) onLedge(w, o, p);
  assert.ok(deep > THICK / 3 && deep <= THICK, 'it goes ' + deep + ' deep');
  const wide = o => o.lines.flat().map(q => q[0] - o.x), mine = cs.flatMap(o => Array.from(wide(o)));
  const v = w.oval(cs[0]);
  assert.ok(Math.abs(v.x0 - (x - 35 * 0.35)) < E && Math.abs(v.x1 - (x + 35 * 0.35)) < E, 'the oval is narrower');
  assert.ok(Math.max(...mine) > 35 && Math.min(...mine) < -35, 'the lines are short');
});

test('a small crack in a ledge is squashed as on the floor, not stretched to the thickness (#989)', () => {
  const w = load(), p = w.game.platforms[0];
  const cs = w.make((p.x0 + p.x1) / 2, p.y, 4);
  assert.ok(Math.max(...ys(cs)) - p.y <= 4 * 0.45 * 4 * 0.3 + E);
});

test('a crack at the back of the floor does not rise over its edge, and one in front is whole (#989)', () => {
  const w = load(), top = w.game.groundY(0);
  for (const z of [0, 5]) {
    const cs = w.make(480, top + z, 112);
    for (const o of cs) assert.ok(w.oval(o).y0 >= top - E, 'the oval rises over the edge');
    assert.ok(Math.min(...ys(cs)) >= top - E, 'a line rises over the edge');
    assert.ok(Math.max(...ys(cs)) > top + z + 15, 'the lines do not come forward');
  }
  const y = w.game.groundY(80), cs = w.make(480, y, 60), v = w.oval(cs[0]);
  assert.ok(Math.min(...ys(cs)) < y - 8 && Math.max(...ys(cs)) > y + 8, 'it is not spread both ways');
  for (const [k, at] of Object.entries({ x0: 480 - 21, x1: 480 + 21, y0: y - 4.8, y1: y + 4.8 })) assert.ok(Math.abs(v[k] - at) < E, k + ' of the oval');
});

test('the oval under a crack is a faint black, whatever was drawn before, and fades with it (#1022)', () => {
  const w = load(), [o] = w.make(480, w.game.groundY(80), 60);
  for (const [u, alpha] of [[0, 0.35], [0.5, 0.35], [0.85, 0.175]]) {
    const v = w.oval(o, u);
    assert.equal(v.fill, '#000000');
    assert.ok(Math.abs(v.alpha - alpha) < E, 'at ' + u + ' of its time its opacity is ' + v.alpha);
  }
});

test('a ground crack where there is no surface is not made (#989)', () => {
  const w = load(), p = w.game.platforms[0];
  assert.equal(w.make(p.x0 - 5, p.y, 30).length, 0, 'past the end');
  assert.equal(w.make((p.x0 + p.x1) / 2, p.y - 20, 30).length, 0, 'over the top');
  // Half a unit over the floor's back edge counts as on it, as on a ledge's top
  const top = w.game.groundY(0);
  assert.equal(w.make(480, top - 0.45, 30).length, 40);
  assert.equal(w.make(480, top - 0.6, 30).length, 0);
});

test('a line of a crack is 4 pieces of 0.2 to 0.45 of its size, squashed to 0.3 on the floor and not on a wall (#989)', () => {
  const w = load();
  for (const [kind, y, flat] of [['ground', w.game.groundY(80), 0.3], ['wall', 200, 1]]) {
    const long = [];
    for (const o of w.make(480, y, 60, kind)) for (const l of o.lines) {
      assert.equal(l.length, 5);
      for (let i = 1; i < 5; i++) long.push(Math.hypot(l[i][0] - l[i - 1][0], (l[i][1] - l[i - 1][1]) / flat) / 60);
    }
    const lo = Math.min(...long), hi = Math.max(...long);
    assert.ok(lo > 0.2 - E && lo < 0.21, kind + ': the shortest is ' + lo);
    assert.ok(hi < 0.45 + E && hi > 0.44, kind + ': the longest is ' + hi);
  }
});

test('a ledge is drawn as a bright top over a dim underside 3 in from its ends (#989)', () => {
  const w = load(), rects = w.ledges().filter(e => e.k === 'fillRect');
  assert.equal(rects.length, 2 * w.game.platforms.length);
  w.game.platforms.forEach((p, i) => {
    const wide = p.x1 - p.x0, [top, under] = rects.slice(2 * i);
    assert.deepEqual([top.a, top.alpha, top.fill], [[p.x0, p.y, wide, 2.5], 0.85, w.lineInk(0.85)]);
    assert.deepEqual([under.a, under.alpha, under.fill], [[p.x0 + INSET, p.y + 2.5, wide - 2 * INSET, 4], 0.15, w.lineInk(0.15)]);
  });
});

test('a crack goes with a ledge that moves, and stays in it (#989)', () => {
  const w = load(), p = w.game.platforms[0], [o] = w.make(p.x1 - 10, p.y, 80);
  const was = points(o).map(q => Array.from(q));
  w.carryLedge(p, 7, -3);
  points(o).forEach(([x, y], i) => assert.ok(Math.abs(x - was[i][0] - 7) < E && Math.abs(y - was[i][1] + 3) < E, 'a point stayed behind'));
  onLedge(w, o, p);
});

test('a click just above the floor\'s back edge, which counts as on it, cracks the floor at the edge (#989)', () => {
  const w = load({ clickblast: { value: true }, backgroundtheme: { value: 'dojo' } });
  const top = w.game.groundY(0), S = 720 / 540;
  for (const f of w.listeners.pointerdown) f({ clientX: 480 * S, clientY: (top - 5) * S, button: 0, timeStamp: 1000 });
  const [o] = w.cracks();
  assert.equal(o.kind, 'ground');
  assert.equal(o.size, 60);
  assert.ok(Math.abs(o.y - top) < E, 'the crack is at ' + o.y);
  for (const [, y] of points(o)) assert.ok(y >= top - E);
});
