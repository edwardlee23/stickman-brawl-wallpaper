// Runs main.js in a sandbox with floating platforms on and checks that a reap or a takedown of
// a fighter in mid-air (a grabber on a ledge reaching a victim jumping beside it) ends its fall
// on the surface under it, with the ring and the floor crack of the landing on that surface,
// instead of ending on its timer in the air and dropping the rest of the way lying (issue #585).
// Math.random is stubbed, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

for (const id of ['osotogari', 'doubleleg']) {
  for (const va of [0, 500]) {
    test(`#585: a ${id} of a victim at alt 80 with va ${va} ends its fall on the surface, with its ring and crack there`, () => {
      const { game } = loadMain({ random: 0.5, properties: { platforms: { value: true } } });
      const [a, e] = game.fighters;
      // Everyone else stays out of the way, flinching far off
      for (const f of game.fighters.slice(2)) Object.assign(f, { x: 1200, state: 'hit', st: 0, dur: 999, hp: 1000 });
      Object.assign(a, { x: 400, z: 50, alt: 80, va: 0, vx: 0, vz: 0, facing: 1, state: 'attack', st: 0, hp: 1000, cool: 99, rot: 0 });
      Object.assign(e, { x: 422, z: 50, alt: 80, va, vx: 0, vz: 0, facing: -1, state: 'air', st: 0, hp: 1000, cool: 99, rot: 0 });
      a.W = a.joints(); e.W = e.joints();
      a.move = game.MOVES.find(m => m.id === id);
      assert.ok(a.move && a.move.grab, 'no grab ' + id);
      const before = new Set(Array.from(game.fx));
      a.applyGrab(e);
      assert.equal(e.state, 'fall');
      let landed = false;
      for (let i = 0; i < 240 && !landed; i++) {
        const was = e.state;
        e.update(DT);
        if (was === 'fall' && e.state !== 'fall') {
          landed = true;
          assert.equal(e.state, 'down');
          const gap = e.alt - e.surfaceAlt();
          assert.ok(gap <= 0.5, `the fall ended ${gap.toFixed(1)} above the surface`);
        }
      }
      assert.ok(landed, 'the fall never ended');
      const fy = game.groundY(e.z) - e.surfaceAlt();
      const marks = Array.from(game.fx).filter(o => !before.has(o) && (o.type === 'crack' || (o.type === 'ring' && o.flat)));
      assert.ok(marks.some(o => o.type === 'crack') && marks.some(o => o.type === 'ring'), 'no ring and crack on landing');
      for (const o of marks) assert.ok(Math.abs(o.y - fy) <= 1, `a ${o.type} at y ${o.y.toFixed(1)}, the surface at ${fy.toFixed(1)}`);
    });
  }
}
