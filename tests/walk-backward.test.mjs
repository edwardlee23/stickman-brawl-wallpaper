// Pins the backward walk (#542): walkPose's stride phase already runs backward when sp < 0, so
// the knee that bends is the one of the leg swinging, as walking forward, and the foot on the
// floor moves no faster backing off than it does walking forward.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const { game } = loadMain();
const { walkPose, fk, GUARD } = game;

// Mean world speed of the foot on the floor over four whole strides walking at sp px/s, the phase
// advanced as Fighter.update advances it (walk += dt * sp * 0.11) and the body moving at sp
function plantedSpeed(sp) {
  const dt = 1 / 240;
  let phase = 0, X = 0, prev = null, sum = 0, n = 0;
  const steps = Math.round(4 * 2 * Math.PI / (Math.abs(sp) * 0.11 * dt));
  for (let i = 0; i < steps; i++) {
    const J = fk(walkPose({ ...GUARD }, phase, sp));
    const k = J.fF.y >= J.fB.y ? 'fF' : 'fB', x = X + J[k].x;
    if (prev && prev.k === k) { sum += Math.abs(x - prev.x) / dt; n++; }
    prev = { k, x };
    phase += dt * sp * 0.11; X += sp * dt;
  }
  return sum / n;
}

test('walking backward, the planted foot moves as it does walking forward, within 5% (#542)', () => {
  for (const sp of [60, 110, 120]) {
    const fwd = plantedSpeed(sp), back = plantedSpeed(-sp);
    assert.ok(Math.abs(back - fwd) <= 0.05 * fwd, 'sp ' + sp + ': forward ' + fwd.toFixed(1) + ' px/s, backward ' + back.toFixed(1) + ' px/s');
  }
});

test('walking backward bends the knee of the leg swinging, as walking forward does (#542)', () => {
  // The stride is the forward one played backward: at each phase the same knee bends
  for (const phase of [0, 1, 2, Math.PI, 4, 5]) {
    const f = walkPose({ ...GUARD }, phase, 120), b = walkPose({ ...GUARD }, phase, -120);
    assert.ok(Math.abs(f.kF - b.kF) < 1e-9 && Math.abs(f.kB - b.kB) < 1e-9, 'phase ' + phase + ': knees ' + b.kF.toFixed(2) + ', ' + b.kB.toFixed(2) + ' backward, ' + f.kF.toFixed(2) + ', ' + f.kB.toFixed(2) + ' forward');
  }
});
