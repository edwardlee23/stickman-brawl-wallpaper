// A slam that turned to its way down and landed in the same step was stopped on its ledge with the
// speed of the fall still on it: the ease took the stop for a jump and drew the body from 21.7
// under the ledge's top, up to its shins in it (issue #938). Runs the modules in a sandbox,
// Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// Steps a slam of a fighter begun up above the top of the left side ledge until it has risen from its
// landing; returns, for each step, its phase, how far its lower drawn foot is under the top, and its hip
function slam(figurescale, up) {
  const { game: G } = loadMain({ random: 0.5, properties: { platforms: { value: true }, figurescale: { value: figurescale } } });
  const [a, b] = G.fighters, p = G.platforms[0], x = (p.x0 + p.x1) / 2, z = 60, steps = [];
  const away = () => Object.assign(b, { x: G.worldW - 40, z: 0, alt: 0, va: 0, vx: 0, cool: 99, retarget: 99, state: 'idle' });
  const alt = G.groundY(z) - p.y + up;
  for (let i = 0; i < 20; i++) { away(); Object.assign(a, { x, z, alt, va: 0, vx: 0, vz: 0, facing: 1, cool: 99, retarget: 99, target: null, state: up ? 'air' : 'idle' }); G.update(DT); }
  Object.assign(a, { alt, va: 0 });
  a.startMove(G.SUPER.find((m) => m.type === 'slam'), true);
  for (let i = 0; i < 120 && a.state === 'attack'; i++) {
    away(); G.update(DT);
    if (a.state === 'attack') steps.push({ ph: a.md.ph, sunk: Math.max(a.V.fF.y, a.V.fB.y) - p.y, hip: a.W.hip.y, aloft: a.aloft() });
  }
  assert.ok(steps.some((s) => s.ph === 'rec'), 'the slam never landed');
  return steps;
}

// In the air it turns down 0.12 s after it began; at 200% the ledge is at the jump's ceiling, so one
// begun standing there is stopped on it as well
for (const [at, scale, up] of [['begun in the air just above a ledge', 100, 15], ['begun standing on a ledge at the ceiling', 200, 0]]) test('a slam ' + at + ' lands on it, not in it (#938)', () => {
  const steps = slam(scale, up);
  assert.ok(!steps.find((s) => s.ph === 'down').aloft, 'it did not land in the step it turned down');
  const sunk = Math.max(...steps.map((s) => s.sunk));
  assert.ok(sunk <= 2, 'a foot was drawn ' + sunk.toFixed(1) + ' under the top of the ledge');
});

test('a slam that turns down high over a ledge falls at its full speed at once (#938)', () => {
  const steps = slam(100, 150), i = steps.findIndex((s) => s.ph === 'down');
  assert.ok(steps[i].aloft, 'it landed in the step it turned down');
  const fell = steps[i].hip - steps[i - 1].hip;
  assert.ok(fell > 15, 'the hip fell only ' + fell.toFixed(1) + ' in the step it turned down');
});
