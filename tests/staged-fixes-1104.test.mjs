// Staged fights for fixes that could be taken out with every other test still passing (issue #1104): a body
// lying on a drifting side ledge (#790, #804), getting up on one as the window narrows (#384) or wider than the
// world, a body hit in the air (#850, #535), a turning strike beside a wall (#918) and a fighter let go of at a
// wall (#1087).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// A fighter that only does what the test has it do
const HELD = { vx: 0, vz: 0, va: 0, hp: 1000, cool: 99, retarget: 99 };

// ---------- Lying on a side ledge ----------
// A portrait screen: a side ledge is shorter than a lying body there, and is laid out nearer the wall than one
// lying with its head to that wall needs. One side ledge (side -1 left, 1 right) is out from there toward the
// middle and on its way back, and the first fighter comes down on it at u of its length, knocked down on its feet
// ('fall') or tumbling, turned by the angle how
function onLedge(side, out, u, facing, how) {
  const { game, window } = loadMain({ width: 720, height: 1280, look: false, expose: 'window.__in = { setDrift };',
    properties: { platforms: { value: true }, movingplatforms: { value: true } } });
  const p = [...game.platforms].sort((p, q) => side * (q.x0 - p.x0))[0];
  for (const q of game.platforms) q.drift = null;
  p.ox = -side * out; p.x0 = p.bx0 + p.ox; p.x1 = p.bx1 + p.ox;
  const drift = () => window.__in.setDrift(p, 'x', 1, side);
  drift();
  const [a, e] = game.fighters, z = 14, alt = game.groundY(z) - p.y;
  Object.assign(a, HELD, { x: p.x0 + 2 + (p.x1 - p.x0 - 4) * u, z, facing, st: 0, target: e });
  if (how === 'fall') { Object.assign(a, { alt, rot: 0, state: 'idle' }); a.knockDown(1, 0.35); }
  else Object.assign(a, { alt: alt + 2, va: -220, rot: how, rotV: 0, state: 'launched' });
  Object.assign(e, HELD, { x: game.worldW / 2, z: 0, alt: 0, state: 'hit', st: 0, dur: 99, target: a });
  return { game, a, p, drift };
}
// Which way a body lies: 1 with its head to the right of its hip, -1 to the left. The turn from one to the other
// is eased over a few steps, so no single step of it shows a jump
const way = f => Math.sign(f.W.head.x - f.W.hip.x);

for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
  test('a body on the ' + name + ' ledge starts to rise the way it lay, however far out the ledge was (#790)', () => {
    const bad = [];
    let near = 0;
    for (let out = 1; out <= 24; out++) for (const facing of [-1, 1]) for (const how of ['fall', 2.75, 3.55]) {
      const { game, a, p } = onLedge(side, out, 0.5, facing, how);
      let lay = 0, rose = 0;
      for (let i = 0; i < 240 && !rose; i++) {
        game.update(DT);
        if (a.state === 'down' && a.st > 0.1) lay = way(a);
        if (a.state === 'getup' && a.st > 0.06) { rose = way(a); if (Math.abs(p.ox) < 1.7) near++; }
      }
      const at = out + ' out, facing ' + facing + ', ' + how;
      assert.ok(lay && rose, at + ': it never lay down and rose');
      if (lay !== rose) bad.push(at);
    }
    assert.ok(near > 10, 'the ledge was back by the wall under only ' + near + ' of them');
    assert.deepEqual(bad, []);
  });
}

test('a body lying with its head to the wall on a stopped ledge lies on as the ledge drifts again (#804)', () => {
  const bad = [];
  let towards = 0;
  for (const side of [-1, 1]) for (const out of [4, 12, 20]) for (const u of [0, 0.3, 0.7, 1]) for (const facing of [-1, 1]) {
    const { game, a, p, drift } = onLedge(side, out, u, facing, 'fall');
    p.drift = null;
    for (let i = 0; i < 120 && !(a.state === 'down' && a.st > 0.1); i++) game.update(DT);
    const at = 'side ' + side + ', ' + out + ' out, at ' + u + ', facing ' + facing, lay = way(a);
    assert.equal(a.state, 'down', at + ': it never lay down');
    if (lay === side) towards++;
    drift();
    for (let i = 0; i < 15 && a.state === 'down'; i++) {
      game.update(DT);
      if (way(a) !== lay) { bad.push(at); break; }
    }
  }
  assert.ok(towards > 0, 'no body lay with its head to the wall');
  assert.deepEqual(bad, []);
});

test('a body getting up on a side ledge as the window narrows turns round and stays on the ledge (#384)', () => {
  for (const facing of [1, -1]) {
    const on = {}, { game, window } = loadMain({ width: 760, height: 1280, look: false,
      window: { addEventListener: (type, fn) => { on[type] = fn; } }, properties: { platforms: { value: true } } });
    game.update(DT);
    const [a, e] = game.fighters, p = game.platforms[1], z = 14, name = 'facing ' + facing;
    Object.assign(e, HELD, { x: 40, z: 0, target: a });
    Object.assign(a, HELD, { x: p.x0, z, alt: game.groundY(z) - p.y, facing, state: 'getup', st: 0, rot: facing * Math.PI / 2, fallSign: facing });
    a.act(DT); a.inWalls(); a.W = a.joints();   // act() gives it the pose it gets up from
    assert.ok(a.W.head.x > p.x1, name + ': its head is not to the wall');
    window.innerWidth = 700; on.resize();
    const q = game.platforms[1], onTop = () => Math.abs(game.groundY(a.z) - a.alt - q.y) < 0.5;
    assert.ok(a.x >= q.x0 && a.x <= q.x1 && onTop(), name + ': x ' + a.x + ' is off the ledge, ' + q.x0 + ' to ' + q.x1);
    assert.ok(a.W.head.x < a.x, name + ': it did not turn round');
    for (const [k, j] of Object.entries(a.W)) assert.ok(j.x > 3.9 && j.x < game.worldW - 3.9, name + ': ' + k + ' in the wall');
    for (let i = 0; i < 40 && a.state === 'getup'; i++) { game.update(DT); assert.ok(onTop(), name + ': it fell off'); }
  }
});

test('a body on the floor of a world narrower than itself does not turn round and back at every step', () => {
  for (const facing of [1, -1]) {
    const { game } = loadMain({ width: 200, height: 1280, look: false }), [a, e] = game.fighters;
    Object.assign(e, HELD, { x: game.worldW / 2, z: 0, target: a });
    Object.assign(a, HELD, { x: game.worldW / 2, z: 60, alt: 0, facing, state: 'idle', target: e });
    a.knockDown(1, 0.35);
    let lay = 0;
    for (let i = 0; i < 60; i++) {
      game.update(DT);
      if (a.state === 'down') lay++;
      assert.equal(a.facing, facing, a.state + ' at step ' + i);
    }
    assert.ok(lay > 10, 'it lay for only ' + lay + ' steps');
  }
});

// ---------- Hit in the air ----------
// Two fighters in the open, facing each other, held off from acting
function pair() {
  const { game } = loadMain({ random: () => 0.5, look: false });
  const [a, e] = game.fighters, x = game.worldW / 2;
  Object.assign(a, HELD, { x: x - 30, z: 60, alt: 0, facing: 1, state: 'idle', target: e });
  Object.assign(e, HELD, { x: x + 30, z: 60, alt: 0, facing: -1, state: 'idle', target: a });
  for (const f of [a, e]) f.W = f.joints();
  return { game, a, e };
}
const jab = ({ game, a, e }, o) => e.takeHit(a, game.MOVE_BY.jab, 'body', { x: e.x, y: 200 }, o);

test('a body flinching in the air keeps its hip where it was as it is launched or frozen (#850)', () => {
  for (const o of [{ launch: { vx: 300, va: 300 } }, { freeze: 1 }]) {
    const w = pair(), { game, e } = w;
    e.setState('hit'); e.dur = 0.3; e.alt = 80; e.pose = { ...game.MOVE_BY.knee.A }; e.W = e.joints();
    const was = e.W.hip;
    jab(w, o);
    const now = e.joints().hip, d = Math.hypot(now.x - was.x, now.y - was.y);
    assert.equal(e.state, o.freeze ? 'frozen' : 'launched');
    assert.ok(d < 3, e.state + ': its hip jumped by ' + d.toFixed(1));
  }
});

test('a hit that holds a tumbling body up takes the speed it flew with (#535)', () => {
  const w = pair(), { e } = w;
  e.alt = 60; e.launch(-500, 100); e.W = e.joints();
  jab(w, { hold: true });
  assert.deepEqual([e.state, e.vx, e.va], ['launched', 20, 100]);
});

// ---------- Beside a side wall ----------
test('a turning strike beside a wall is posed and turned as one in the open is, step for step (#918)', () => {
  const steps = (id, facing, x) => {
    const { game, a, e } = pair(), m = game.MOVE_BY[id], seen = [];
    a.x = x(game.worldW); a.facing = facing; e.x = a.x + facing * 300; a.W = a.joints();
    a.startMove(m, true);
    for (let t = 0; t < m.wind + m.act; t += DT) {
      game.update(DT);
      if (a.state === 'attack') seen.push([a.spin, ...Object.values(a.pose).map(n => +n.toFixed(6))]);
    }
    return seen;
  };
  for (const id of ['backkick', 'armada', 'meialua']) for (const [facing, wall] of [[1, () => 14], [-1, w => w - 14]]) {
    const open = steps(id, facing, w => w / 2);
    assert.ok(open.some(([spin]) => spin) && open.some(([spin]) => !spin), id + ' never turned');
    assert.deepEqual(steps(id, facing, wall), open, id + ', facing ' + facing);
  }
});

test('a fighter pressed with its hip at a wall and let go with no movement drops, at a large figure size too (#1087)', () => {
  for (const scale of [100, 150, 200]) for (const right of [false, true]) for (const frames of [1, 3, 6]) {
    const on = {};
    let next, now = 1000;
    const { game, window } = loadMain({ search: '?count=2&mode=ffa', look: false, expose: 'window.__in = { get S() { return S; } };',
      window: { addEventListener: (type, fn) => { (on[type] ??= []).push(fn); } },
      globals: { performance: { now: () => now }, requestAnimationFrame: cb => { next = cb; } },
      properties: { dragthrow: { value: true }, figurescale: { value: scale } } });
    const frame = () => next(now += 1000 / 60), [a, b] = game.fighters, mid = game.worldW / 2;
    Object.assign(a, HELD, { x: right ? game.worldW - 12 : 12, z: 60, alt: 0, facing: 1 });
    Object.assign(b, HELD, { x: mid, z: 60, alt: 0, facing: 1 });
    frame(); frame();
    const { x, y } = a.W.hip, { S } = window.__in, name = [scale + '%', right ? 'right' : 'left', frames].join(' ');
    const point = (type, buttons) => { for (const fn of on[type]) fn({ clientX: x * S, clientY: y * S, button: 0, buttons, pointerId: 1, timeStamp: now }); };
    point('pointerdown', 1);
    assert.equal(a.state, 'grabbed', name);
    for (let i = 0; i < frames; i++) frame();
    point('pointerup', 0);
    assert.equal(a.state, 'air', name);
  }
});
