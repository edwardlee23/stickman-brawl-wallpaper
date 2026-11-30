// Runs main.js in a sandbox with a stubbed canvas and window, then checks that an
// over-the-shoulder throw made on the floor under a side ledge (issue #528) never brings the
// victim's hip down through the ledge's top: the arc stays under the ledge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load() {
  // Seeded, so the damage and lying time a throw rolls are the same every run
  const { game } = loadMain({ search: '?count=4&mode=ffa', seed: 528, properties: { platforms: { value: true } } });
  // Everyone else stays out of the way, flinching on the floor at the far right
  for (const [i, f] of game.fighters.entries()) {
    Object.assign(f, { x: 900 - i * 5, z: 60, alt: 0, va: 0, vx: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 999 });
  }
  return { game, a: game.fighters[0], e: game.fighters[1] };
}

// Thrower a on the floor at x facing dir, victim 20 in front of it; throws with move id and
// steps the victim for 1.3 s. Returns the hip positions of every step.
function throwFromFloor(game, a, e, x, dir, id) {
  Object.assign(a, { x, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: dir, state: 'attack', hp: 1000, rot: 0 });
  Object.assign(e, { x: x + dir * 20, z: 60, alt: 0, va: 0, vx: 0, vz: 0, facing: -dir, state: 'idle', hp: 1000, rot: 0 });
  a.pose = { ...e.pose }; a.W = a.joints(); e.W = e.joints();
  a.move = game.MOVES.find(m => m.id === id);
  a.applyGrab(e);
  assert.equal(e.state, 'thrown');
  const hips = [];
  for (let t = 0; t < 1.3; t += 1 / 120) {
    const th = e.th;
    e.update(1 / 120);
    if (th) hips.push({ x: th.hx, y: th.hy });
  }
  return hips;
}

for (const id of ['seoinage', 'suplex']) {
  test(`a ${id} made on the floor under a side ledge never brings the hip down through a ledge top`, () => {
    const { game, a, e } = load();
    const floor = game.groundY(60);
    // The side ledges: the two lowest platforms, one at each end of the screen
    const sides = game.platforms.filter(p => p.y === Math.max(...game.platforms.map(q => q.y)));
    assert.equal(sides.length, 2);
    for (const s of sides) {
      for (const dir of [1, -1]) {
        for (let x = s.x0; x <= s.x1; x += 5) {
          const hips = throwFromFloor(game, a, e, x, dir, id), at = `thrower at x ${x.toFixed(0)} facing ${dir}`;
          for (let i = 1; i < hips.length; i++) {
            const h0 = hips[i - 1], h = hips[i];
            for (const p of game.platforms) {
              assert.ok(!(h.x >= p.x0 && h.x <= p.x1 && h0.y <= p.y && h.y > p.y),
                `${at}: hip comes down through the top ${p.y.toFixed(1)} of ${p.x0.toFixed(0)}-${p.x1.toFixed(0)} at x ${h.x.toFixed(1)}`);
            }
          }
          assert.equal(e.state, 'down', at);
          assert.equal(e.alt, 0, `${at}: lands on the floor`);
          assert.ok(Math.abs(hips.at(-1).y - (floor - 5)) < 1e-6, `${at}: the hip ends just above the floor`);
        }
      }
    }
  });
}
