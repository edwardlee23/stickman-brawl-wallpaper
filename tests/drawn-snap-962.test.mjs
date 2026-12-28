// Runs the modules in a sandbox and checks that the drawn body goes on from where it is when something
// cuts a turn, a spin or a tumble short (issue #962): a wall, a hit, a knockout, ice and a throw each
// took the facing the game has in place of the one the body was drawn with, so it was mirrored, or swung
// to the wrong side and back, in one step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { INVARIANTS } from './soak.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__t = { makeRag, ragView, copyJoints };';
// Two fighters who start nothing by themselves, a at x facing right, and the enemy e far off
function scene(x = 600, expose = '') {
  const { game, window } = loadMain({ random: 0.5, expose: EXPOSE + expose });
  game.update(DT);
  const [a, e] = game.fighters;
  Object.assign(a, { x, z: 50, facing: 1, vx: 0, hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: 1200, z: 50, facing: -1, vx: 0, hp: 1000, cool: 99, retarget: 99, target: a });
  const step = () => { a.cool = e.cool = 99; game.update(DT); };
  for (let i = 0; i < 20; i++) step();
  return { game, a, e, step, move: (id) => game.MOVES.find((m) => m.id === id), t: window.__t };
}
// The farthest a drawn joint of a moves in one of the next n steps, past its body's speed
function worst({ a, step, t }, n = 12, keys = Object.keys(a.V)) {
  let most = 0;
  for (let i = 0; i < n; i++) {
    const was = t.copyJoints(a.V), v = Math.hypot(a.vx, a.va);
    step();
    let by = Math.max(v, Math.hypot(a.vx, a.va)) * DT;
    if (a.rag) for (const o of Object.values(a.rag.pts)) by = Math.max(by, 2 * Math.hypot(o.x - o.px, o.y - o.py));
    for (const k of keys) most = Math.max(most, Math.hypot(a.V[k].x - was[k].x, a.V[k].y - was[k].y) - by);
  }
  return most;
}
// Steps s until its fighter a is in move m past the time st
function into(s, m, st) {
  s.a.startMove(m);
  while (s.a.st < st) s.step();
  assert.equal(s.a.move, m, 'the move ended');
}
const smooth = (s, most, n, keys) => { const d = worst(s, n, keys); assert.ok(d <= most, 'a drawn joint moved ' + d.toFixed(1) + ' past its speed in one step'); };

for (const side of [-1, 1]) {
  test('#962: a body that tumbles into the ' + (side < 0 ? 'left' : 'right') + ' wall is drawn on the side it fell', () => {
    const s = scene(), { game, a } = s;
    Object.assign(a, { x: side < 0 ? 60 : game.worldW - 60, facing: side, face: null, drawn: null });
    a.retake();
    a.launch(side * 560, 260); a.rotV = -8;
    // The step that hits the wall included: the head was drawn 30 or so to the wrong side, and back
    let was = null, most = 0;
    for (let i = 0; i < 30 && a.state === 'launched'; i++) { was = a.V.head.x; s.step(); most = Math.max(most, Math.abs(a.V.head.x - was)); }
    assert.equal(a.state, 'splat');
    assert.ok(most < 560 * DT + 6, 'the head was drawn ' + most.toFixed(1) + ' on in one step');
    assert.ok(a.ease && a.ease.over, 'the splat is not eased from the tumble');
    smooth(s, 25, 12, ['hip', 'head', 'sh']);
  });
}

test('#962: a fighter hit in the middle of a spinning kick is drawn flinching from where it was', () => {
  const s = scene(), { a, e, move } = s;
  into(s, move('armada'), 0.2);
  assert.ok(a.spin);
  a.takeHit(e, move('jab'), 'body', a.bodyPoint(), { hold: true });
  assert.equal(a.state, 'hit');
  const side = Math.sign(a.V.head.x - a.V.hip.x);
  s.step();
  assert.ok(a.ease, 'the flinch is not eased');
  assert.equal(Math.sign(a.V.head.x - a.V.hip.x), side, 'the head swung to the other side');
  smooth(s, 30);
});

test('#962: a fighter knocked out in the middle of a drawn turn is drawn turning on into its ragdoll', () => {
  const s = scene(), { a, move } = s;
  into(s, move('meialua'), 0.1);
  const { face } = a;
  assert.ok(Math.abs(face) < 0.9 || face !== a.facing, 'no turn is under way');
  a.ko(300, -300);
  assert.equal(a.viewFacing(), face, 'the knockout turned it at once');
  // The fight has the ragdoll where its own joints were
  for (const k in a.W) assert.ok(Math.hypot(a.rag.pts[k].x - a.W[k].x, a.rag.pts[k].y - a.W[k].y) < 1e-9, k);
  smooth(s, 25, 6);
  for (const k in a.rag.pts) assert.ok(Math.hypot(a.V[k].x - a.rag.pts[k].x, a.V[k].y - a.rag.pts[k].y) < 1e-6, k + ' is not drawn on its ragdoll after 0.1 s');
});

test('#962: a body that lies down and is knocked out in the middle of a drawn turn is not mirrored either', () => {
  const s = scene(), { a } = s;
  Object.assign(a, { state: 'down', st: 1, downDur: 9, rot: Math.PI / 2, fallSign: 1, drawn: null, ease: null });
  s.step();
  a.face = -a.drawFacing(); s.step();
  const was = s.t.copyJoints(a.V);
  assert.ok(Math.abs(was.head.x - a.W.head.x) > 50, 'it is not drawn turned the other way');
  a.koPending = true;
  s.step();
  assert.ok(a.rag);
  assert.equal(a.koPending, false);
  assert.equal(a.W, a.rag.pts);
  // Up a little and to no side
  for (const o of Object.values(a.rag.pts)) assert.equal(o.x, o.px);
  assert.ok(Math.abs(a.rag.pts.head.py - a.rag.pts.head.y - 40 / 120) < 1e-9);
  for (const k in was) assert.ok(Math.hypot(a.V[k].x - was[k].x, a.V[k].y - was[k].y) < 36, k + ' was mirrored');
  smooth(s, 36);
});

test('#962: a body knocked out lying on a ledge has its ragdoll on the top, and is drawn onto it from where it lay', () => {
  const { game } = loadMain({ random: 0.5, properties: { platforms: { value: true } } });
  game.update(DT);
  const a = game.fighters[0], p = game.platforms.reduce((m, q) => (q.x1 - q.x0 > m.x1 - m.x0 ? q : m));
  Object.assign(a, { x: (p.x0 + p.x1) / 2, z: 50, alt: game.groundY(50) - p.y, vx: 0, va: 0, state: 'down', st: 1, downDur: 9, rot: Math.PI / 2, fallSign: 1, ease: null, drawn: null });
  // As a body lies: a hand rests up to 7 under the top
  Object.assign(a.pose, { t: 0, aF: 0.25, eF: 0.2, aB: -0.25, eB: 0.2, lF: 0.08, kF: -0.05, lB: -0.08, kB: -0.05 });
  a.retake();
  const { V } = a, low = Object.keys(V).filter((k) => a.W[k].y > p.y);
  assert.ok(low.length, 'no joint is under the top');
  a.ko(0, 0);
  for (const k in V) assert.ok(a.rag.pts[k].y <= p.y, k + ' starts ' + (a.rag.pts[k].y - p.y).toFixed(1) + ' under the top');
  assert.equal(a.V, V, 'the knockout moved the drawn body');
});

test('#962: ice holds a fighter at the end of a spin as it was drawn, and turns it at the pace of a turn', () => {
  const s = scene(), { a, e, move } = s;
  into(s, move('meialua'), move('meialua').wind + move('meialua').act);
  while (!a.spin) s.step();
  const { face } = a;
  a.takeHit(e, move('jab'), 'body', a.bodyPoint(), { freeze: 1 });
  assert.equal(a.state, 'frozen');
  assert.notEqual(a.drawFacing(), face);
  smooth(s, 25);
  assert.equal(a.viewFacing(), a.drawFacing(), 'the ice never let it turn');
});

test('#962: an ease begun in the middle of a drawn turn starts from the facing the body is drawn with', () => {
  const s = scene(), { a, e } = s;
  e.x = 200; a.facing = -1; s.step();
  const { face } = a;
  assert.ok(face > 0.5 && face < 0.8, 'drawn at ' + face);
  // Hit as it turns, and turned back by it, 30 on
  a.facing = 1; a.setState('hit'); a.dur = 0.3; a.x += 30;
  s.step();
  assert.ok(a.ease && a.ease.fac < 0, 'no ease turns the game\'s body');
  assert.ok(Math.abs(a.viewFacing() - face) < 1e-9, 'drawn facing ' + face.toFixed(2) + ', then ' + a.viewFacing().toFixed(2));
  smooth(s, 25, 6);
});

test('#962: an ease that turns a tilted body over keeps what its drawn turn had left, the other way round', () => {
  const s = scene(), { a } = s;
  Object.assign(a, { state: 'air', st: 1, alt: 200, rot: 0.6, ease: null, drawn: null });
  a.retake();
  a.face = 0.6;   // Partway round, seen from the front as much as from the side
  const was = s.t.copyJoints(a.viewJoints());
  a.facing = -1; a.setState('splat'); a.splatSide = 1; a.rot = 0;
  a.retake();
  assert.ok(a.ease && a.ease.over, 'the tilt is not turned over');
  assert.ok(Math.abs(a.viewFacing() + 0.6) < 1e-9, 'drawn at ' + a.viewFacing());
  // From its hip, which an ease keeps where the fight had it
  for (const k of ['head', 'sh']) {
    const x = a.V[k].x - a.V.hip.x - was[k].x + was.hip.x, y = a.V[k].y - a.V.hip.y - was[k].y + was.hip.y;
    assert.ok(Math.hypot(x, y) < 3, k + ' moved by ' + x.toFixed(1) + ', ' + y.toFixed(1));
  }
});

test('#962: a turn drawn between two steps does not move where a knockout is drawn from', () => {
  let next = null, now = 0;
  const { game } = loadMain({ random: 0.5, globals: { performance: { now: () => now }, requestAnimationFrame: (cb) => { next = cb; } } });
  const frame = (ms) => next(now += ms);
  for (let i = 0; i < 30; i++) frame(1000 / 60);
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, vx: 0, cool: 99, retarget: 99, target: e });
  a.launch(500, 300);
  frame(1000 / 60); frame(1000 / 120);
  assert.notEqual(a.V, a.V1, 'the frame is not between two steps');
  const at = a.V1;
  let from = null;
  const stepped = a.update;
  a.update = function (dt) { from = this.V; stepped.call(this, dt); };
  frame(1000 / 60);
  assert.equal(from, at);
});

test('#962: a ragdoll with a drawn body is drawn onto its points over 0.1 s, evenly', () => {
  const { a, t } = scene(600, 'window.__t.drawFrom = drawFrom;');
  const r = t.makeRag(a.W, 0, 0), V = t.copyJoints(r.pts);
  for (const k in V) { V[k].x += 60; V[k].y -= 6; }
  t.drawFrom(r, V);
  for (const [age, left] of [[0, 1], [0.025, 0.75], [0.05, 0.5], [0.1, 0], [3, 0]]) {
    r.age = age;
    const D = t.ragView(r);
    for (const k in V) assert.ok(Math.abs(D[k].x - r.pts[k].x - 60 * left) < 1e-9 && Math.abs(D[k].y - r.pts[k].y + 6 * left) < 1e-9, k + ' at ' + age);
  }
});

test('#962: the soak sees the drawn body jump, in the open, in an ease and as it is knocked out', () => {
  const rule = INVARIANTS.find((r) => r.id === 'drawn-snap');
  const at = (x) => Object.fromEntries(['hip', 'head', 'sh'].map((k) => [k, { x, y: 300, px: x, py: 300 }]));
  const check = (d, f = {}, p = {}, v = {}) => {
    const was = { state: 'idle', move: null, x: 100, vx: 0, va: 0, J: at(100), V: at(100), ...p };
    const now = { id: 0, state: 'idle', move: null, vx: 0, va: 0, W: at(100), V: at(100 + d), ...f };
    return rule.check({ fighters: [now], prev: new Map([[now, was]]), still: false, fresh: [], displaced: new Map(), ...v }).length > 0;
  };
  assert.deepEqual([check(39), check(41)], [false, true]);
  assert.deepEqual([check(44, { ease: {} }), check(46, { ease: {} })], [false, true]);
  assert.equal(check(41, { vx: 120 }), false, 'its speed carries it');
  const rag = { pts: at(100), age: 0.02 };
  assert.deepEqual([check(39, { state: 'ko', rag }), check(41, { state: 'ko', rag }), check(41, { state: 'ko', rag }, { flown: true })], [false, true, false]);
  assert.equal(check(99, { invis: true }), false);
  assert.equal(check(99, {}, { invis: true }), false);
  assert.equal(check(99, {}, {}, { still: true }), false);
});
