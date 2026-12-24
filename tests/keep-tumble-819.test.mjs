// Runs the modules in a sandbox and checks that a click blast on a body tumbling, lying, getting up or
// climbing, and each throw at a tumbling one, turn it on from how it was drawn: they stood it
// upright, or turned it over, in one step (issue #819)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, DEG = 180 / Math.PI;
// The most the torso may turn in one step: half a turn eased over 0.08 s (38 degrees) on top of a
// throw's own turning. A launched body keeps its turn, so it has only its tumble's own (13 rad/s, 12 degrees)
const TURN = 45;
// And the most the head, about 60 from the hip, may move past what the body's speed carries it
const HEAD = 40;

function setup() {
  const listeners = {};
  const { game, window } = loadMain({ random: 0.5, window: { addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } } });
  window.wallpaperPropertyListener.applyUserProperties({ clickblast: { value: true } });
  game.update(DT);
  const [a, b] = game.fighters;
  Object.assign(a, { x: 500, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 900, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, hp: 1000, cool: 99, retarget: 99, target: a });
  const step = () => { b.cool = a.cool = 99; game.update(DT); };
  // At 1280 x 720 the world is drawn at 720 / 540; off is where the click lands from the body's middle
  const click = (off) => {
    const c = a.bodyPoint(), S = 720 / 540;
    for (const fn of listeners.pointerdown) fn({ clientX: (c.x + off) * S, clientY: (c.y + 10) * S, button: 0, timeStamp: 0 });
  };
  step();
  return { game, a, b, step, click };
}
const tilt = (W) => Math.atan2(W.sh.y - W.hip.y, W.sh.x - W.hip.x);
const apart = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q))) * DEG;

// Cuts a's motion short with cut(), then follows how it is drawn for n steps. In step 0, the cut itself,
// it is only lifted off the floor, which its head sinks into a little as it lies
function follow({ a, step }, cut, tag, n = 40) {
  let W = a.W;
  cut();
  for (let i = 0; i < n; i++) {
    const h = a.th && { x: a.th.hx, y: a.th.hy }, v = Math.hypot(a.vx, a.va);
    if (i) step();
    if (a.state === 'splat') break;   // Against a wall it is set upright, whatever threw it there
    const by = !i ? 0 : h && a.th ? Math.hypot(a.th.hx - h.x, a.th.hy - h.y) : Math.max(v, Math.hypot(a.vx, a.va)) * DT;
    const turn = apart(tilt(a.W), tilt(W)), head = Math.hypot(a.W.head.x - W.head.x, a.W.head.y - W.head.y) - by;
    assert.ok(turn <= (i ? a.state === 'launched' ? 14 : TURN : 1), tag + ': the torso turned ' + turn.toFixed(0) + ' degrees in step ' + i);
    assert.ok(head <= (i ? HEAD : 10), tag + ': the head moved ' + head.toFixed(0) + ' past its speed in step ' + i);
    if (!i) for (const k in W) assert.ok(Math.hypot(a.W[k].x - W[k].x, a.W[k].y - W[k].y) <= 10, tag + ': its ' + k + ' moved at once');
    W = a.W;
  }
}

function lying(s) {
  s.a.launch(-200, 200);
  for (let i = 0; i < 200 && s.a.state !== 'down'; i++) s.step();
  for (let i = 0; i < 12; i++) s.step();
  assert.equal(s.a.state, 'down');
}
const CLICKED = {
  tumbling: (s) => { s.a.launch(-200, 500); for (let i = 0; i < 15; i++) s.step(); assert.equal(s.a.state, 'launched'); },
  lying,
  'getting up': (s) => {
    lying(s);
    for (let i = 0; i < 200 && s.a.state !== 'getup'; i++) s.step();
    for (let i = 0; i < 4; i++) s.step();
    assert.equal(s.a.state, 'getup');
  },
  climbing: (s) => {
    Object.assign(s.a, { x: 150, facing: -1 });
    s.a.startMove(s.game.SUPER.find((m) => m.id === 'wallrun'));
    for (let i = 0; i < 200 && !(s.a.md && s.a.md.ph === 'climb'); i++) s.step();
    for (let i = 0; i < 8; i++) s.step();
    assert.equal(s.a.md.ph, 'climb');
  },
};
for (const how of Object.keys(CLICKED)) {
  test('#819: a click blast on a fighter ' + how + ' sets it tumbling from how it was drawn', () => {
    for (const off of [-30, 30]) {
      const s = setup();
      CLICKED[how](s);
      follow(s, () => { s.click(off); assert.equal(s.a.state, 'launched'); }, how + ', clicked ' + off + ' off');
    }
  });
}

test('#819: a lying fighter clicked flies up about its hip, from no lower than it lay', () => {
  const s = setup();
  const { a, game } = s;
  lying(s);
  const hip = a.W.hip.x;
  s.click(30);
  assert.ok(a.alt >= 2, 'its altitude is ' + a.alt.toFixed(1));
  assert.ok(Math.abs(a.x - hip) < 0.01, 'it tumbles about ' + a.x.toFixed(1) + ', and its hip was at ' + hip.toFixed(1));
  assert.ok(game.groundY(a.z) - a.alt - 14 <= a.W.hip.y + 0.01, 'its hip goes down');
});

test('#819: a fighter clicked as it gets up, its hip high, tumbles from that height', () => {
  const s = setup(), { a, game } = s;
  CLICKED['getting up'](s);
  for (let i = 0; i < 12; i++) s.step();
  const y = a.W.hip.y;
  assert.ok(y < game.groundY(a.z) - 20, 'its hip is low');
  s.click(30);
  assert.ok(Math.abs(game.groundY(a.z) - a.alt - 14 - y) < 0.01, 'the hip it tumbles about is off by ' + (game.groundY(a.z) - a.alt - 14 - y).toFixed(1));
});

test('#819: a tumbling fighter clicked flies off at the blast\'s speed from its first step', () => {
  const s = setup(), { a } = s;
  CLICKED.tumbling(s);
  s.click(-30);
  const { x } = a.W.hip;
  for (let i = 0; i < 20 && !a.st; i++) s.step();
  assert.ok(Math.abs(a.W.hip.x - x - a.vx * DT) < 1, 'its hip moved ' + (a.W.hip.x - x).toFixed(1) + ', and its speed carries it ' + (a.vx * DT).toFixed(1));
});

test('#819: an upright fighter clicked is launched as before, with no turn to ease, and so is one not drawn yet', () => {
  const s = setup(), { a } = s, x = a.x;
  s.click(30);
  assert.deepEqual([a.state, a.ease, a.rot, a.x, a.alt], ['launched', null, 0, x, 2]);
  const u = setup();
  Object.assign(u.a, { rot: 1.5, W: null });
  u.click(30);
  assert.deepEqual([u.a.state, u.a.ease, u.a.rot], ['launched', null, 0]);
});

for (const id of ['seoinage', 'suplex', 'osotogari', 'doubleleg', 'uwatenage']) {
  test('#819: ' + id + ' at a tumbling body turns it on from how it was drawn, and it ends lying', () => {
    for (const rot of [1.5, 3, -1.5, -3, 9]) for (const facing of [1, -1]) {
      const s = setup(), { a, b, game } = s, tag = id + ' at rot ' + rot + ', facing ' + facing;
      a.launch(1, 300);
      Object.assign(a, { x: 500, alt: 60, rot, rotV: 0, vx: 0, va: 0, facing, ease: null, drawn: null });   // Put so, not turned so
      Object.assign(b, { x: 530, facing: -1 });
      s.step();
      follow(s, () => { b.move = game.MOVES.find((m) => m.id === id); b.applyGrab(a); b.move = null; assert.notEqual(a.state, 'idle'); }, tag);
      for (let i = 0; i < 200 && a.state !== 'down'; i++) s.step();
      assert.equal(a.state, 'down', tag);
      assert.ok(Math.abs(Math.abs(a.rot) - Math.PI / 2) < 1e-9, tag + ': it lies at rot ' + a.rot);
      for (let i = 0; i < 10; i++) s.step();
      assert.equal(a.ease, null, tag + ': the turn never ended');
    }
  });
}
