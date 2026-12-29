// Runs the modules in a sandbox and checks that a fighter whose last opponent is knocked out while it
// moves toward its ledge's end stops there (issue #1082). A dodge stopped at a ledge's end only while its
// fighter had a target: with none left, the rest of the back-step carried it off the end, on a ledge
// that drifts or one that stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// The first fighter on the middle ledge, 6 in from its end on side, moving to that end at speed with evade
// seconds of a dodge left, as the other is knocked out. Returns each step of the next second it is off
// the ledge in, and how near the end it came
function lastOne(side, speed, evade, moving) {
  const { game } = loadMain({ random: 0.5, look: false, properties: { platforms: { value: true }, movingplatforms: { value: moving } } });
  game.update(DT);
  const [f, e] = game.fighters, p = game.platforms[2], z = 50;
  Object.assign(e, { x: 100, z: 0 });
  e.ko(0, 0);
  Object.assign(f, { x: side < 0 ? p.x0 + 6 : p.x1 - 6, z, alt: game.groundY(z) - p.y, va: 0, vx: side * speed, vz: 0, facing: -side, state: 'idle', st: 0, evade, dash: 0, retarget: 99, target: e });
  const off = [];
  let near = Infinity;
  for (let i = 0; i < 60; i++) {
    game.update(DT);
    near = Math.min(near, side < 0 ? f.x - p.x0 : p.x1 - f.x);
    if (f.state !== 'idle' || f.x < p.x0 || f.x > p.x1) off.push(`step ${i}: ${f.state} at x ${f.x.toFixed(1)}`);
  }
  assert.equal(f.target, null, 'it found somebody to fight');
  return { off, near };
}

for (const [what, speed, evade] of [['a dodge', 200, 0.3], ['a walk', 110, 0]]) {
  test(`${what} toward a ledge's end stops there once nobody is left to fight (#1082)`, () => {
    for (const side of [-1, 1]) for (const moving of [false, true]) {
      const r = lastOne(side, speed, evade, moving), at = `side ${side}, ${moving ? 'drifting' : 'still'}`;
      assert.deepEqual(r.off, [], at + ': left the ledge');
      assert.ok(r.near < 0.01, at + ': came no nearer the end than ' + r.near.toFixed(1));
    }
  });
}
