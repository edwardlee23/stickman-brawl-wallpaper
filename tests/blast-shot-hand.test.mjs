// An energy blast's shots leave from the hand that fires them, where it is drawn: the first
// fires as the arm is still easing out of the guard, and a shot that left from where the arm
// would end up started ahead of the hand (#626, review of #656). Math.random is seeded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

test('every shot of an energy blast leaves from the drawn hand that fires it', () => {
  const { game } = loadMain({ seed: 7 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 300, z: 50, alt: 0, facing: 1, state: 'idle', cool: 99, target: e });
  Object.assign(e, { x: 600, z: 50, alt: 0, facing: -1, state: 'idle', cool: 99, target: a });
  a.W = a.joints(); e.W = e.joints();
  const off = [];
  let fired = [];
  const push = game.shots.push;
  game.shots.push = function (...ss) {
    for (const s of ss) if (s.owner === a) fired.push({ x: s.x, y: s.y });
    return push.apply(this, ss);
  };
  a.startMove(game.SUPER.find(m => m.id === 'blast'));
  // Each shot is measured against the hands drawn in the step it left (a moves on by at most its
  // speed in a step, under 2)
  for (let i = 0; i < 90 && (a.state === 'attack' || !off.length); i++) {
    fired = [];
    game.update(1 / 60); e.cool = 99;
    for (const s of fired) off.push(Math.min(...['hF', 'hB'].map(k => Math.hypot(s.x - a.W[k].x, s.y - a.W[k].y))));
  }
  assert.ok(off.length >= 4, 'only ' + off.length + ' shots fired');
  for (const [k, d] of off.entries()) assert.ok(d < 2, 'shot ' + k + ' left ' + d.toFixed(1) + ' from the hand');
});
