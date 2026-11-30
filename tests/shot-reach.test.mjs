// A shot lives long enough to cross the world: at Figure size 50% on a 1920 x 1080 screen the
// world is 1920 wide, and a fireball or blast that burst after a fixed 3 s fell short of a far
// target its range of 9999 picked it for (#537).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// Casts move id (from table) at a target d px away, held in a flinch, and returns the hits the
// move's shots landed on it in 5 s. Math.random is 0.5: no spread, no jump, no dash
function hits(table, id, d) {
  const { game } = loadMain({ width: 1920, height: 1080, random: 0.5, properties: { figurescale: { value: 50 } } });
  const [a, b] = game.fighters, m = game[table].find(x => x.id === id);
  const x0 = 60;
  assert.ok(x0 + d < game.worldW - 40, 'the world is ' + game.worldW + ' wide');
  Object.assign(a, { x: x0, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', cool: 99, retarget: 99, hp: 1000, target: b });
  const hold = () => Object.assign(b, { x: x0 + d, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'hit', st: 0, dur: 99, cool: 99, retarget: 99, hp: 1000, target: a });
  hold();
  for (const f of game.fighters) f.W = f.joints();
  let n = 0;
  const takeHit = b.takeHit.bind(b);
  b.takeHit = (src, mv, ...rest) => { if (mv === m) n++; return takeHit(src, mv, ...rest); };
  a.startMove(m);
  for (let t = 0; t < 5; t += DT) { game.update(DT); hold(); }
  return n;
}

test('at Figure size 50% a fireball reaches a target 1500 px away (#537)', () => {
  assert.ok(hits('MAGIC', 'fireball', 1500) > 0, 'the fireball burst short of the target');
});

test('at Figure size 50% a blast reaches a target 1700 px away (#537)', () => {
  assert.ok(hits('SUPER', 'blast', 1700) > 0, 'the blast burst short of the target');
});

test('control: a fireball 1000 px away hits', () => {
  assert.ok(hits('MAGIC', 'fireball', 1000) > 0);
});
