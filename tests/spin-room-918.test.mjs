// A spinning strike turns the body round in one step as it starts. Beside a side wall the turned
// body leaned past the wall, so the body was moved in from it by up to 29 in that step (issue
// #918): it winds up moving in now. Runs the modules in a sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, MAX = 8;
const { game: G } = loadMain({ random: 0.5, look: false });
const SPINS = G.MOVES.filter((m) => m.spin);

// The farthest the hip of a moves in a step past its speed, from the wind-up to the end of the strike
// of m, d from the side wall and facing it (1) or away (-1), and how far its head was past the wall
function strike(m, side, d, to) {
  const { game } = loadMain({ random: 0.5, look: false });
  const [a, b] = game.fighters, x = side < 0 ? d : game.worldW - d;
  Object.assign(b, { x: game.worldW / 2, z: 10, state: 'hit', st: 0, dur: 99 });
  Object.assign(a, { x, z: 70, alt: 0, va: 0, vx: 0, vz: 0, facing: side * to, cool: 99, retarget: 99, target: b, state: 'idle' });
  for (let i = 0; i < 30; i++) { Object.assign(a, { x, vx: 0, vz: 0, facing: side * to, cool: 99, state: 'idle' }); game.update(DT); }
  a.startMove(m);
  let worst = 0, out = 0, spun = false, was = a.W.hip.x;
  while (a.move === m && a.st < m.wind + m.act) {
    game.update(DT);
    worst = Math.max(worst, Math.abs(a.W.hip.x - was - a.vx * DT));
    out = Math.max(out, -a.W.head.x, a.W.head.x - game.worldW);
    spun ||= a.spin; was = a.W.hip.x;
  }
  assert.ok(spun, m.id + ' never spun');
  return { worst, out };
}

test('there are spinning strikes', () => assert.ok(SPINS.length >= 3, SPINS.map((m) => m.id).join()));
for (const m of SPINS) test('a ' + m.id + ' wound up beside a side wall is not moved off it at once (#918)', () => {
  for (const side of [-1, 1]) for (const to of [1, -1]) for (const d of [2, 10, 25, 40, 200]) {
    const { worst, out } = strike(m, side, d, to), at = d + ' from the ' + (side < 0 ? 'left' : 'right') + ' wall, facing ' + (to > 0 ? 'it' : 'away');
    assert.ok(worst <= MAX, at + ': moved ' + worst.toFixed(1) + ' past its speed in one step');
    assert.ok(out <= 0.01, at + ': the head ' + out.toFixed(1) + ' past the wall');
  }
});
