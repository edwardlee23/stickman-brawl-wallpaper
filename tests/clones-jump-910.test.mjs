// A shadow clone does not jump when its target is put somewhere else at once (issue #910): a landing
// from a tumble moves a body by 50 or more in one step, and the clones went most of that way with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// Each clone's place at each step of the rush; the target moved by d in the step when the rush is at
function rush(d, when) {
  const { game } = loadMain({ random: 0.5, search: '?count=2&mode=ffa' });
  game.update(DT);
  const [a, b] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: b });
  Object.assign(b, { x: 540, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  a.startMove(game.NINJA.find(m => m.id === 'clones'));
  const at = [];
  for (let i = 0; i < 200 && a.md?.ph !== 'strike'; i++) {
    if (a.md.ph === 'rush' && at.length === when) b.x += d;
    game.update(DT);
    if (a.md?.ph === 'rush') at.push(a.md.clones.map(c => c.x));
  }
  return { at, target: b.x, fac: a.facing };   // One that is passed has them on its other side
}

for (const d of [60, -60]) test('clones follow a target moved by ' + d + ' at once at a pace of their own, and end round it (#910)', () => {
  const plain = rush(0, 0).at, { at, target, fac } = rush(d, 12);
  assert.ok(at.length > 15, at.length + ' steps of rush');
  for (let i = 1; i < at.length; i++) for (const k of [0, 1]) {
    const more = Math.abs((at[i][k] - at[i - 1][k]) - (plain[i][k] - plain[i - 1][k]));
    assert.ok(more < 18, 'clone ' + k + ' moved ' + more.toFixed(0) + ' farther in step ' + i);
  }
  const [behind, over] = at.at(-1);
  assert.ok(Math.abs(behind - target - 26 * fac) < 1 && Math.abs(over - target + 6 * fac) < 1, 'ended at ' + at.at(-1) + ', the target at ' + target);
});
