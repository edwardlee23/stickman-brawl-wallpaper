// A strike met with another ends the same way whichever of the two stands first in the list of
// fighters (issue #965). The one struck at was warned inside the attacker's own update, so one later
// in the list was updated in that same step still: its strike was a step ahead and landed first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// The strike id thrown by the fighter at place first of the list at the other one, who meets it:
// 0.7 is in the meeting band, past the other reactions. The fight's own step starts the strike
function exchange(id, first) {
  const { game } = loadMain({ random: 0.7, look: false });
  const a = game.fighters[first], b = game.fighters[1 - first], m = game.MOVE_BY[id];
  for (const f of [a, b]) Object.assign(f, { state: 'idle', z: 60, alt: 0, vx: 0, cool: 99, retarget: 99 });
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 400 + m.range[1] - 6, facing: -1, target: a });
  game.update(DT);
  a.nextMove = m; a.cool = 0;
  let met = null;
  for (let step = 1; step <= 40; step++) {
    game.update(DT);
    if (!met && b.state === 'attack') met = { id: b.move.id, a: a.st, b: b.st };
    if (a.hp < 100 || b.hp < 100 || game.stats.clashes) return { met, step, hp: [a.hp, b.hp], clashes: game.stats.clashes };
  }
  return { met, step: null };
}

test('a met strike ends the same way with the two swapped in the list (#965)', () => {
  for (const id of ['jab', 'cross', 'sidekick', 'roundhouse', 'lowkick', 'elbow', 'knee']) {
    const one = exchange(id, 0), two = exchange(id, 1);
    assert.ok(one.met, id + ' was not met');
    assert.equal(one.met.a, one.met.b, id + ': the two strikes are not level');
    assert.ok(one.step, id + ': nothing came of it');
    assert.deepEqual(one, two, id);
  }
});

test('a strike warns an enemy up to 15 past its range, and once', () => {
  for (const [past, warned] of [[14, true], [16, false]]) {
    const { game } = loadMain({ random: 0.1, look: false });   // Under 0.25: whoever is warned blocks
    const [a, b] = game.fighters, m = game.MOVE_BY.roundhouse;
    for (const f of [a, b]) Object.assign(f, { state: 'idle', z: 60, alt: 0, vx: 0, cool: 99, retarget: 99 });
    Object.assign(a, { x: 400, facing: 1, target: b });
    Object.assign(b, { x: 400 + m.range[1] + past, facing: -1, target: a });
    a.startMove(m); a.warnStrike();
    assert.equal(b.state, warned ? 'block' : 'idle', past + ' past the range');
    b.setState('idle'); a.warnStrike();
    assert.equal(b.state, 'idle', 'warned again');
  }
});

test('a strike cut short in the step it starts in warns nobody (#965)', () => {
  const { game } = loadMain({ random: 0.1, look: false });   // Under 0.25: whoever is warned blocks
  const [a, b] = game.fighters;
  for (const cut of [true, false]) {
    for (const f of [a, b]) Object.assign(f, { state: 'idle', z: 60, alt: 0, vx: 0, cool: 99, retarget: 99 });
    Object.assign(a, { x: 400, facing: 1, target: b });
    Object.assign(b, { x: 440, facing: -1, target: a });
    a.startMove(game.MOVE_BY.jab);
    if (cut) { a.clearMove(); a.setState('hit'); a.dur = 0.5; }
    game.update(DT);
    assert.equal(b.state, cut ? 'idle' : 'block');
  }
});
