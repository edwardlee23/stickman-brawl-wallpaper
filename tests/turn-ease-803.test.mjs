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
