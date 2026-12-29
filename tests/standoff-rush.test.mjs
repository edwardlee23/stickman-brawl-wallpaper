// Pins the rush that ends a standoff (#494): it stops on the near side of the target, in the
// middle of the queued move's reach, closes the depth gap the circling left, and strikes at
// once. Also pins the rush rules #506 lists: its speed, its length from the gap, and no rush
// out of a dodge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext, lcg } from './load-main.mjs';

const DT = 1 / 60;
// The pair from spacing.test.mjs: b held still in 'hit', a with a cross queued. Math.random gives
// state.fixed while that is set
function pair(d) {
  const rnd = lcg(5), state = { fixed: null };
  const { game } = loadMain({ search: '?count=2&mode=ffa', ctx: stubContext(), random: () => state.fixed ?? rnd() });
  const [a, b] = game.fighters;
  const jab = game.MOVES.find(m => m.id === 'cross');
  Object.assign(a, { state: 'idle', x: 400, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, cool: 0.5, retarget: 99, target: b, nextMove: jab, dash: 0, evade: 0 });
  Object.assign(b, { state: 'hit', x: 400 + d, z: 50, alt: 0, vx: 0, vz: 0, facing: -1, st: 0, dur: 99, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  return { game, a, b, jab, state };
}
const step = a => { a.update(DT); a.W = a.joints(); };

// A standoff about to end, a held at its standoff distance and dz off the target's depth
function rushFrom(dz) {
  const { game, a, b, jab, state } = pair(0);
  state.fixed = 0.5;   // No new standoff, no jump, no dash
  const hold = jab.range[1] + 50;
  Object.assign(a, { x: b.x - hold, z: b.z + dz, standoff: DT / 2, standoffD: hold, circle: dz >= 0 ? 1 : -1, vz: dz >= 0 ? 40 : -40 });
  a.W = a.joints();
  return { game, a, b, jab };
}

test('the rush after a standoff ends on the near side of the target and strikes within 0.3 s, whatever the depth gap (#494)', () => {
  for (const dz of [18, -18, 20.7, 18.4, 13.7, 9, 0]) {
    const { a, b } = rushFrom(dz);
    step(a);
    assert.ok(a.dash > 0, 'dz ' + dz + ': no rush');
    let frames = 0;
    while (a.state !== 'attack' && frames < 18) {
      step(a); frames++;
      assert.ok(a.x < b.x, 'dz ' + dz + ': ran past the target to ' + (a.x - b.x).toFixed(1) + ' px beyond it');
    }
    assert.equal(a.state, 'attack', 'dz ' + dz + ': no strike within 0.3 s');
    assert.ok(a.x < b.x, 'dz ' + dz + ': struck from the far side');
    assert.ok(Math.abs(a.z - b.z) < 9, 'dz ' + dz + ': struck ' + (a.z - b.z).toFixed(1) + ' off in depth');
  }
});

// The dash's depth speed outlived it: slowed by only 300 a second, a strike begun early in a rush slid up
// to 37 on past its target's depth, where a strike reaches 16
test('a strike begun at any moment of a rush comes to rest at the depth of a target that stands still (#1089)', () => {
  const { game, a, b } = pair(200);
  let strikes = 0;
  for (const id of ['cross', 'backkick']) for (let off = -21; off <= 21; off += 3) for (const gap of [15, 60, 120]) for (let k = 0; k < 14; k++) {
    const m = game.MOVE_BY[id], dist = (m.range[0] + m.range[1]) / 2 + gap, at = id + ', ' + off + ' off, ' + gap + ' to go, ' + k + ' steps in';
    Object.assign(a, { state: 'idle', st: 0, x: b.x - dist, z: b.z - off, vx: 0, vz: 0, dash: 0, evade: 0, standoff: 0, cool: 99, hp: 100 });
    a.rush(m, dist);
    a.cool = 99;   // Not on its own: the test says when it strikes
    for (let i = 0; i < k; i++) step(a);
    if (!(a.dash > 0) || a.state !== 'idle') continue;
    const left = b.z - a.z;
    a.startMove(m); strikes++;
    while (a.state === 'attack' && a.st < m.wind + m.act) step(a);   // To the end of the time it hits in
    const end = b.z - a.z;
    assert.ok(Math.abs(end) <= 16, at + ': the strike is ' + end.toFixed(1) + ' off');
    assert.ok(end * Math.sign(left) > -3, at + ': it slid ' + (-end * Math.sign(left)).toFixed(1) + ' past');
    assert.ok(Math.abs(end) <= Math.abs(left) + 0.01, at + ': it ended farther off than it began');
  }
  assert.ok(strikes > 400, 'only ' + strikes + ' strikes begun in a rush');
});

test('a plain dash is not slowed for its target\'s depth, only a rush is, and a move stops either (#1089)', () => {
  const { a, b, jab } = pair(100);
  for (const [rushing, vz] of [[false, 40], [true, Math.sqrt(600)]]) {
    Object.assign(a, { state: 'idle', z: b.z - 1, vx: 520, vz: 40, dash: 0.1, rushing });
    a.startMove(jab);
    assert.equal(a.vx, 0);
    assert.ok(Math.abs(a.vz - vz) < 1e-9, 'rushing ' + rushing + ': ' + a.vz);
  }
  // Its target may be out by then, with nobody else to go for
  Object.assign(a, { state: 'idle', vz: 40, dash: 0.1, rushing: true, target: null });
  a.startMove(jab);
  assert.equal(a.vz, 40);
});

test('the rush runs at RUSH_SPEED for gap / RUSH_SPEED, at most 0.22 s (#494, #506)', () => {
  const { a, jab } = pair(200);
  const mid = (jab.range[0] + jab.range[1]) / 2;
  for (const gap of [10, 40, 80]) {
    Object.assign(a, { vx: 0, dash: 0, evade: 0, cool: 0.5 });
    a.rush(jab, mid + gap);
    assert.equal(a.vx, 520, 'rush speed');
    assert.ok(Math.abs(a.dash - gap / 520) < 1e-9, 'gap ' + gap + ': dash ' + a.dash);
    assert.equal(a.cool, 0);
  }
  Object.assign(a, { vx: 0, dash: 0 });
  a.rush(jab, mid + 500);
  assert.equal(a.dash, 0.22, 'a long gap still dashes at most 0.22 s');
  Object.assign(a, { vx: 0, dash: 0, cool: 0.5 });
  a.rush(jab, mid - 5);
  assert.equal(a.dash, 0, 'already in the middle of reach: no rush');
  assert.equal(a.cool, 0);
});

test('a standoff that ends during a dodge does not turn the dodge into a rush (#506)', () => {
  const { a, jab } = pair(200);
  Object.assign(a, { evade: 0.2, vx: -150, dash: 0, cool: 0.5 });
  a.rush(jab, jab.range[1] + 50);
  assert.equal(a.vx, -150);
  assert.equal(a.dash, 0);
  assert.equal(a.cool, 0);
});
