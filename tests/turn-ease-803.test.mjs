// Runs the modules in a sandbox and checks that a wall run's changes of phase, and a spinning move
// that ends beside a side wall, turn the body over a few steps instead of in one: the climb laid
// it sideways at once, the leap stood it up again and pushed its leaning head in from the wall,
// and the end of a back kick or a shoulder throw did the same, moving the hip up to 36 in one
// step with no hit to explain it (issue #803). Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// The farthest the hip may move in one step past what the body's speed carries it (#630, #803)
const MAX = 20;
const HEAD = 20;   // And its head, at a wall run's changes of phase

// Places a at x facing facing, its target b at tx, starts move id and steps until 20 steps after
// it ends. Returns the largest hip move past the speed in any step with when it came, how far the
// head's centre or shoulders were past a side wall, how far a joint sank below the floor, the
// phases seen, how far the head moved in the same way, and how far the body was left from its own
// joints at the end
function run(id, x, facing, tx) {
  const { game } = loadMain({ random: 0.5 });
  game.update(DT);
  const [a, b] = game.fighters;
  Object.assign(a, { x, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: tx, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -facing, hp: 1000, cool: 99, retarget: 99, target: a });
  game.update(DT);
  a.x = x; a.facing = facing;
  a.startMove(game.MOVES.concat(game.SUPER).find((m) => m.id === id));
  const seen = new Set();
  let prev = { W: a.W, vx: a.vx, va: a.va }, worst = 0, head = 0, when = '', out = 0, sunk = 0, after = 0;
  for (let i = 0; i < 400 && after < 20; i++) {
    a.cool = b.cool = 99;
    game.update(DT);
    assert.ok(!a.rag, 'the fighter was knocked out');
    const at = a.move ? (a.md && a.md.ph) || a.move.id : a.state;
    seen.add(at);
    const d = Math.hypot(a.W.hip.x - prev.W.hip.x, a.W.hip.y - prev.W.hip.y) - Math.hypot(a.vx, a.va, prev.vx, prev.va) * DT;
    if (d > worst) { worst = d; when = at + ' at step ' + i; }
    head = Math.max(head, Math.hypot(a.W.head.x - prev.W.head.x, a.W.head.y - prev.W.head.y) - Math.hypot(a.vx, a.va, prev.vx, prev.va) * DT);
    for (const k of ['head', 'sh']) out = Math.max(out, -a.W[k].x, a.W[k].x - game.worldW);
    for (const k in a.W) sunk = Math.max(sunk, a.W[k].y - game.groundY(a.z));
    if (!a.move) after++;
    prev = { W: a.W, vx: a.vx, va: a.va };
  }
  assert.ok(after >= 20, id + ' never ended');
  const J = a.joints();
  return { worst, head, when, out, sunk, seen, left: Math.hypot(a.W.hip.x - J.hip.x, a.W.hip.y - J.hip.y, a.W.head.x - J.head.x) };
}

const W0 = loadMain({ random: 0.5 }).game.worldW;

for (const side of [-1, 1]) {
  const at = (d) => (side < 0 ? d : W0 - d);
  const name = side < 0 ? 'left' : 'right';
  test('#803: a wall run at the ' + name + ' wall turns into its climb and its leap over a few steps', () => {
    for (const far of [250, 400, 640]) {
      const r = run('wallrun', at(150), side, at(far));
      for (const ph of ['run', 'climb', 'leap']) assert.ok(r.seen.has(ph), 'no ' + ph + ' with the target ' + far + ' out');
      assert.ok(r.worst <= MAX, 'target ' + far + ' out: the hip moved ' + r.worst.toFixed(1) + ' past its speed in one step (' + r.when + ')');
      // The head swings round with the turn, a quarter of a turn in five steps: it moved 90 in one
      assert.ok(r.head <= HEAD, 'target ' + far + ' out: the head moved ' + r.head.toFixed(1) + ' past its speed in one step');
      assert.ok(r.out <= 0.01, 'target ' + far + ' out: the head or shoulders were ' + r.out.toFixed(1) + ' past the wall');
      assert.ok(r.sunk <= 0.01, 'target ' + far + ' out: a joint was ' + r.sunk.toFixed(1) + ' below the floor');
      assert.ok(r.left < 0.01, 'the body never came back to its own joints');
    }
  });
  // Beside the wall and facing it or away from it, and clear of it, with a target struck and one missed
  for (const id of ['backkick', 'seoinage']) {
    test('#803: a ' + id + ' that ends beside the ' + name + ' wall is moved in from it over a few steps', () => {
      for (const d of [2, 8, 16, 30, 300]) for (const f of [side, -side]) for (const gap of [40, 400]) {
        const x = at(d), tx = Math.max(10, Math.min(W0 - 10, x + f * gap));
        const r = run(id, x, f, tx), tag = d + ' from the wall, facing ' + (f === side ? 'it' : 'away') + ', target ' + gap + ' away';
        assert.ok(r.worst <= MAX, tag + ': the hip moved ' + r.worst.toFixed(1) + ' past its speed in one step (' + r.when + ')');
        assert.ok(r.out <= 0.01, tag + ': the head or shoulders were ' + r.out.toFixed(1) + ' past the wall');
        assert.ok(r.left < 0.01, tag + ': the body never came back to its own joints');
      }
    });
  }
}

// ---------- The easing itself ----------
const EXPOSE = 'window.__t = { turned, startTurn, TURN_EASE };';
// A fighter standing at x, alt above the floor, with nothing moving it, and the easing's functions
function stand(x, alt = 0) {
  const { game, window } = loadMain({ random: 0.5, expose: EXPOSE });
  game.update(DT);
  const f = game.fighters[0];
  Object.assign(f, { x, z: 50, alt, va: 0, vx: 0, vz: 0, facing: 1, rot: 0, spin: false, spun: false, turn: null, state: alt ? 'air' : 'idle' });
  f.W = f.joints();
  return { game, f, ...window.__t };
}
const near = (a, b, what) => { for (const k in b) assert.ok(Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y) < 1e-6, what + ': ' + k + ' at ' + a[k].x.toFixed(2) + ', ' + a[k].y.toFixed(2) + ', not ' + b[k].x.toFixed(2) + ', ' + b[k].y.toFixed(2)); };
const map = (J, fn) => Object.fromEntries(Object.entries(J).map(([k, p]) => [k, fn(p)]));

test('#803: a turn takes 0.08 s, starting where the last step left the hip and its speed carries it', () => {
  const { f, turned, startTurn, TURN_EASE } = stand(600, 200);
  assert.equal(TURN_EASE, 0.08);
  Object.assign(f, { vx: 60, va: 120 });
  startTurn(f, DT, 0);
  const J = f.joints();
  near(turned(f, J, f.pose), map(J, (p) => ({ x: p.x + 1, y: p.y - 2 })), 'at the start');
  f.turn.t = 0.04;
  near(turned(f, J, f.pose), map(J, (p) => ({ x: p.x + 0.5, y: p.y - 1 })), 'halfway');
  f.update(0.03);
  assert.ok(f.turn, 'the turn ended after 0.07 s');
  f.update(0.011);
  assert.equal(f.turn, null, 'the turn went on past 0.08 s');
});

test('#803: a turn eases the angle about the hip, and a change of facing through edge on', () => {
  const { f, turned, startTurn } = stand(600, 200);
  const J = f.joints(), H = J.hip;
  for (const [t, a] of [[0, Math.PI / 2], [0.04, Math.PI / 4]]) {
    startTurn(f, DT, Math.PI / 2); turned(f, J, f.pose); f.turn.t = t;
    const c = Math.cos(a), s = Math.sin(a);
    near(turned(f, J, f.pose), map(J, (p) => ({ x: H.x + (p.x - H.x) * c - (p.y - H.y) * s, y: H.y + (p.x - H.x) * s + (p.y - H.y) * c })), 'at ' + t);
  }
  startTurn(f, DT, 0, -1);
  near(turned(f, J, f.pose), map(J, (p) => ({ x: 2 * H.x - p.x, y: p.y })), 'facing back');
  f.turn.t = 0.04;
  near(turned(f, J, f.pose), map(J, (p) => ({ x: H.x, y: p.y })), 'edge on');
});

test('#803: a turning body is lifted onto the floor, by no more than it needs, and kept inside the wall', () => {
  const { game, f, turned, startTurn } = stand(600);
  startTurn(f, DT, 0);
  near(turned(f, f.joints(), f.pose), f.joints(), 'standing on the floor');
  // Upside down with its hip where it stood, the head would be under the floor
  startTurn(f, DT, Math.PI, 1, { ...f.pose, aF: 0, eF: 0, aB: 0, eB: 0 });
  const S = turned(f, f.joints(), f.pose), fy = game.groundY(f.z);
  assert.ok(Math.abs(S.head.y - (fy - game.L.head)) < 1e-6, 'the head is ' + (fy - S.head.y).toFixed(2) + ' over the floor, its radius ' + game.L.head);
  // Upside down with its arms past the head, a hand is the lowest
  startTurn(f, DT, Math.PI, 1, { ...f.pose, aF: Math.PI, eF: 0, aB: 0, eB: 0 });
  const A = turned(f, f.joints(), f.pose);
  assert.ok(Math.abs(A.hF.y - (fy - 1.5)) < 1e-6 && A.hF.y > A.head.y, 'the hand is ' + (fy - A.hF.y).toFixed(2) + ' over the floor');
  f.x = 5; f.W = f.joints();
  startTurn(f, DT, -Math.PI / 2);
  assert.ok(Math.abs(turned(f, f.joints(), f.pose).head.x) < 1e-6, 'the head is not at the wall');
});

test('#803: at a wall only the end of a spin starts a turn, and none starts over one still running or without joints', () => {
  const at = (o) => {
    const { f } = stand(1);
    // Leaning back past the wall, the head has to be moved in
    f.pose.t = -0.9;
    Object.assign(f, { vx: 50 }, o);
    f.headInWalls();
    return f;
  };
  const f = at({ spun: true });
  assert.ok(f.turn, 'no turn at the end of a spin');
  assert.deepEqual([f.turn.x, f.turn.y, f.turn.angle, f.turn.fac], [f.W.hip.x, f.W.hip.y, 0, -1]);
  assert.equal(at({}).turn, null, 'a turn with no spin');
  assert.equal(at({ spun: true, spin: true, facing: -1 }).turn, null, 'a turn in the middle of a spin');
  assert.equal(at({ spun: true, W: null }).turn, null, 'a turn of a body not placed yet');
  const running = { t: 0.01 };
  assert.equal(at({ spun: true, turn: running }).turn, running, 'the running turn was started over');
});

test('#803: the first step of the climb and of the leap keeps the shape of the step before, at either wall', () => {
  for (const side of [-1, 1]) {
    const { game } = loadMain({ random: 0.5 });
    game.update(DT);
    const [a, b] = game.fighters, at = (d) => (side < 0 ? d : W0 - d);
    Object.assign(a, { x: at(150), z: 50, facing: side, hp: 1000, cool: 99, retarget: 99, target: b });
    Object.assign(b, { x: at(400), z: 50, facing: -side, hp: 1000, cool: 99, retarget: 99, target: a });
    a.startMove(game.SUPER.find((m) => m.id === 'wallrun'));
    const seen = [];
    let ph = 'run', prev = a.W;
    for (let i = 0; i < 200 && a.move; i++) {
      b.cool = 99;
      game.update(DT);
      if (a.md && a.md.ph !== ph) {
        ph = a.md.ph; seen.push(ph);
        for (const k in prev) {
          const d = Math.hypot(a.W[k].x - a.W.hip.x - prev[k].x + prev.hip.x, a.W[k].y - a.W.hip.y - prev[k].y + prev.hip.y);
          // A running leg swings up to 9 in a step; turned at once, a foot would be 30 or more away
          assert.ok(d < 12, ph + ': ' + k + ' moved ' + d.toFixed(1) + ' about the hip in its first step');
        }
      }
      prev = a.W;
    }
    assert.deepEqual(seen, ['climb', 'leap']);
  }
});
