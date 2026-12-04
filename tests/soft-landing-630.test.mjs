// Runs main.js in a sandbox and checks that a tumbling body that lands softly, lying, settles
// onto the floor over a few steps instead of snapping flat in one: the landing set the lying
// pose, turned the body to its side and slid it 44 along the floor at once, so the hip dropped
// by the tumbling pose's height above the lying one and moved up to a body length in one step.
// The soak test found it (#629, issue #630). Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe } from './soak.mjs';

const DT = 1 / 60;
// The farthest the hip may move in one step past what the body's speed carries it (#630)
const MAX = 20;

// Launches fighter b softly from the floor with spin rotV, facing facing, and steps the fight
// until 40 steps after it lands; returns the largest hip move past its speed in any step, the
// side it came to lie on (fallSign), and its hip once settled
function land(facing, rotV, x = 400) {
  const { game } = loadMain({ random: 0.5 });
  game.update(DT);
  const [a, b] = game.fighters;
  Object.assign(a, { x: 1150, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing, hp: 1000, cool: 99, retarget: 99, target: a });
  b.launch(-facing * 60, 260);
  b.rotV = rotV;
  game.update(DT);
  let prev = { W: b.W, vx: b.vx, va: b.va, state: b.state }, worst = 0, after = -1, sign = 0, outside = 0, lean = 0;
  for (let i = 0; i < 400 && after < 40; i++) {
    game.update(DT);
    const carry = Math.hypot(b.vx, b.va, prev.vx, prev.va) * DT;
    const d = Math.hypot(b.W.hip.x - prev.W.hip.x, b.W.hip.y - prev.W.hip.y) - carry;
    worst = Math.max(worst, d);
    // How far a joint of the lying body is past a side wall: inWalls() keeps them 4 inside
    if (b.state === 'down') for (const k in b.W) outside = Math.max(outside, -b.W[k].x, b.W[k].x - game.worldW);
    if (after >= 0) after++;
    else if (b.state === 'down') {
      after = 0; sign = b.fallSign;
      // How far the tumbling body leaned past a side wall the step before it landed (#632), as
      // inWalls() keeps a lying body: 4 in, and the head its radius
      for (const k in prev.W) {
        const m = k === 'head' ? game.L.head : 4;
        lean = Math.max(lean, m - prev.W[k].x, prev.W[k].x - (game.worldW - m));
      }
    }
    assert.ok(after < 0 || b.state === 'down' || b.state === 'getup', 'the landed body is ' + b.state);
    prev = { W: b.W, vx: b.vx, va: b.va, state: b.state };
  }
  assert.ok(after >= 0, 'the body never landed lying (' + b.state + ')');
  return { worst, sign, hip: b.W.hip, floor: game.groundY(b.z), outside, lean };
}

for (const facing of [1, -1]) {
  test('#630: a soft landing facing ' + (facing > 0 ? 'right' : 'left') + ' settles the body over a few steps, on either side', () => {
    const sides = new Set();
    for (const rotV of [4, 7, 10, 13, -4, -7, -10, -13]) {
      const r = land(facing, rotV);
      sides.add(r.sign);
      assert.ok(r.worst <= MAX, 'spin ' + rotV + ': the hip moved ' + r.worst.toFixed(1) + ' past its speed in one step');
      // Settled lying on the floor, not left hanging above it
      assert.ok(r.floor - r.hip.y < 15, 'spin ' + rotV + ': the settled hip is ' + (r.floor - r.hip.y).toFixed(1) + ' above the floor');
    }
    assert.deepEqual([...sides].sort(), [-1, 1], 'the landings did not cover lying on both sides');
  });
}

// A body tumbling at a side wall can lean past it (#632); lying, it is inside it at once, so its
// hip moves in by no more than the lean on top of the settling
test('#630: a soft landing at a side wall settles inside the wall, the hip moving in no farther than the tumble leaned past it', () => {
  let leaned = 0;
  for (const rotV of [4, 7, 10, 13, -4, -7, -10, -13]) {
    for (const [facing, x] of [[1, 20], [-1, 1260]]) {
      const r = land(facing, rotV, x), tag = 'spin ' + rotV + ' at x ' + x;
      leaned = Math.max(leaned, r.lean);
      assert.ok(r.worst <= MAX + r.lean, tag + ': the hip moved ' + r.worst.toFixed(1) + ' past its speed in one step, leaning ' + r.lean.toFixed(1) + ' past the wall');
      assert.ok(r.outside <= 0, tag + ': a joint of the lying body was ' + r.outside.toFixed(1) + ' past a side wall');
    }
  }
  assert.ok(leaned > 0, 'no landing leaned past a wall');
});

// A body landing lying with its head at the very end of a ledge (a hair past it, in floats) settles
// with its head kept over the ledge, as its hip is: the soak test found it 3 past the end (#630)
test('#630: a soft landing with the head at a ledge end settles with the head over the ledge', () => {
  const c = matrix().find((d) => d.name === '8f ledges items all 100% landscape normal ffa resize');
  assert.ok(c, 'no such case in the matrix');
  // The resize comes at a fixed share of the run, so the run is the soak test's full 120 s
  const fails = soak(c, { seed: 2, seconds: 120, only: ['lying-past-ledge'] });
  assert.deepEqual(fails.slice(0, 5).map((f) => describe(c, 2, f)), []);
});
