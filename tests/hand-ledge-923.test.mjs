// Capoeira's kicks out of a cartwheel, a handstand or a crouch put a hand on the floor, up to 39 from
// the hip, and only the hip was held on a ledge: near its end the hand stood on air (issue
// #923). The body moves in as it winds up now. Runs the modules in a sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const { game: G } = loadMain({ random: 0.99, look: false, properties: { platforms: { value: true } } });
const [a, b] = G.fighters, L = G.platforms[0];

// Strikes with m, starting d from the end side of the ledge and facing it (1) or away from it (-1): how far
// a hand on its top was past that end, and the farthest the hip moved in a step past its speed
function strike(m, side, d, to) {
  const x = side > 0 ? L.x1 - d : L.x0 + d, away = { x: 100, z: 0, alt: 0, va: 0, vx: 0, cool: 99, state: 'idle' };
  a.clearMove(); a.ease = a.drawn = null;
  const put = () => Object.assign(a, { x, z: 60, alt: G.groundY(60) - L.y, va: 0, vx: 0, vz: 0, facing: side * to, cool: 99, retarget: 99, target: null, state: 'idle' });
  for (let i = 0; i < 20; i++) { Object.assign(b, away); put(); G.update(DT); }
  put(); a.startMove(m, true);
  let past = 0, planted = 0, worst = 0, was = a.W.hip.x;
  while (a.move === m) {
    Object.assign(b, away); G.update(DT);
    if (a.move !== m) break;
    if (a.st < m.wind + m.act) worst = Math.max(worst, Math.abs(a.W.hip.x - was - a.vx * DT));
    was = a.W.hip.x;
    if (a.st < m.wind) continue;
    for (const k of ['hF', 'hB']) if (a.W[k].y > L.y - 3) { planted++; past = Math.max(past, a.W[k].x - L.x1, L.x0 - a.W[k].x); }
  }
  return { past, planted, worst };
}

for (const id of ['rasteira', 'meialua', 'aubatido', 'bananeira']) test('the hand a ' + id + ' puts down is on the ledge, not past its end (#923)', () => {
  for (const side of [-1, 1]) for (const to of [1, -1]) for (const d of [0, 10, 20, 45]) {
    const { past, planted, worst } = strike(G.MOVE_BY[id], side, d, to), at = d + ' from the ' + (side < 0 ? 'left' : 'right') + ' end, facing ' + (to > 0 ? 'out' : 'in');
    assert.ok(planted, at + ': no hand came down');
    assert.ok(past <= 3, at + ': a hand ' + past.toFixed(1) + ' past the end');
    assert.ok(worst <= 10, at + ': the hip moved ' + worst.toFixed(1) + ' past its speed in one step');
  }
});
