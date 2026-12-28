// Runs the modules in a sandbox and checks how a body that lands on its side out of a handstand is eased
// (issue #984). Under a low ceiling a blow that launches it lands it in the next step, still upside down by its
// pose: its torso was swung the long way round, 250 degrees in 0.15 s, with its legs through the ledge,
// which held its hip up and dropped it, and its head 45 with it, in the last step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const angle = (J, from, to) => Math.atan2(J[to].y - J[from].y, J[to].x - J[from].x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A fighter upside down in the move id on a ledge at 200% on an ultrawide screen, with no headroom over it
function upsideDown(id, facing, st) {
  const { game } = loadMain({ random: 0.5, width: 3440, height: 1440, properties: { platforms: { value: true }, figurescale: { value: 200 } } });
  game.update(DT);
  const [a, e] = game.fighters, p = game.platforms.reduce((m, q) => (q.y < m.y ? q : m));
  Object.assign(e, { x: game.worldW - 60, z: 50, hp: 1000 });
  Object.assign(a, { x: (p.x0 + p.x1) / 2, z: 50, alt: game.groundY(50) - p.y, facing, vx: 0, va: 0, hp: 1000, target: e, drawn: null, ease: null, face: null });
  const step = () => { for (const f of [a, e]) Object.assign(f, { cool: 99, retarget: 99 }); game.update(DT); };
  a.setState('idle'); step();
  a.startMove(game.MOVES.find((m) => m.id === id));
  while (a.st < st) step();
  assert.equal(a.state, 'attack', 'the move ended');
  assert.ok(a.W.head.y > a.W.hip.y + 30, 'it is not upside down');
  return { a, p, step };
}

for (const id of ['bananeira', 'aubatido']) for (const facing of [-1, 1]) for (const side of [-1, 1]) {
  test('#984: launched out of ' + id + ' facing ' + facing + ' toward ' + side + ' under a low ceiling, it lies down the short way round', () => {
    const { a, p, step } = upsideDown(id, facing, 0.34);
    a.launch(side * 300, 120);
    let turned = 0, legs = 0, most = 0, steps = 0;
    const from = angle(a.W, 'hip', 'sh'), leg = angle(a.W, 'hip', 'kF');
    do {
      const W = a.W, V = a.V;
      step(); steps++;
      assert.equal(a.state, 'down');
      turned += wrap(angle(a.W, 'hip', 'sh') - angle(W, 'hip', 'sh'));
      legs += wrap(angle(a.W, 'hip', 'kF') - angle(W, 'hip', 'kF'));
      if (steps > 1) for (const k of ['hip', 'head', 'sh']) most = Math.max(most, Math.hypot(a.V[k].x - V[k].x, a.V[k].y - V[k].y));
    } while (a.ease);
    assert.ok(steps > 5, 'it was not eased');
    assert.ok(Math.abs(a.W.hip.y - p.y) < 6, 'it does not lie on the ledge');
    assert.ok(Math.abs(turned - wrap(angle(a.W, 'hip', 'sh') - from)) < 1e-6, 'the torso turned ' + (turned * 180 / Math.PI).toFixed(0) + ' degrees');
    // The legs go round with it, and stay within a bend of the hips: neither swings a whole turn
    assert.ok(Math.abs(legs) < 1.25 * Math.PI && Math.abs(legs - turned) < Math.PI, 'a leg turned ' + (legs * 180 / Math.PI).toFixed(0) + ' degrees and the torso ' + (turned * 180 / Math.PI).toFixed(0));
    assert.ok(most < 30, 'a drawn joint moved ' + most.toFixed(1) + ' in one step');
  });
}
