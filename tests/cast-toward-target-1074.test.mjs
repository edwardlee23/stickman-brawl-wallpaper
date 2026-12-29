// Two rules of the casts that no test held (issue #1074): a caster keeps turning to its target until it
// fires, so a target that walks past it is not fired away from, and a beam cracks the ground once, not in
// every step it burns there. Only the caster is stepped: the target stands where the test puts it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// a, at alt in the middle of the window, casts the move at b on its side (1 right, -1 left)
function casting(id, side, alt = 0) {
  const { game } = loadMain({ look: false });
  const [a, b] = game.fighters, x = game.worldW / 2;
  const still = { z: 40, va: 0, vx: 0, vz: 0, state: 'idle', cool: 99, retarget: 99, evade: 0 };
  const stand = (s) => { b.x = x + s * 200; b.W = b.joints(); };
  Object.assign(a, still, { x, alt, facing: side, target: b });
  Object.assign(b, still, { alt: 0, facing: -side, target: a });
  a.W = a.joints();
  stand(side);
  a.startMove(game.MOVE_BY[id], true);
  const step = () => { a.update(DT); a.W = a.joints(); };
  return { game, a, stand, step };
}

// The steps of each move before which the target walks past: early, and close before it fires (a beam
// after 45 steps, a fireball after 24, ice after 12), or between the shots of a blast
for (const [id, crossings] of [['beam', [1, 20, 43]], ['blast', [1, 15, 30]], ['fireball', [1, 22]], ['ice', [1, 10]]]) {
  test(id + ' goes toward a target that has walked past its caster (#1074)', () => {
    for (const side of [1, -1]) {
      for (const crossing of crossings) {
        const { game, a, stand, step } = casting(id, side);
        for (let i = 0; i < crossing; i++) step();
        stand(-side);
        const before = game.shots.length, ways = [];
        while (a.move) {
          step();
          if (a.md?.ph === 'fire' && a.md.E) ways.push(Math.sign(a.md.E.x - a.md.O.x));
        }
        ways.push(...game.shots.slice(before).map((s) => Math.sign(s.vx)));
        const when = 'the target crossed at step ' + crossing + ' from side ' + side;
        assert.ok(ways.length, when + ': nothing was fired after it');
        assert.ok(ways.every((w) => w === -side), when + ': fired away from it');
      }
    }
  });
}

test('a beam that burns on the ground cracks it once (#1074)', () => {
  const { game, a, step } = casting('beam', 1, 150);
  let burning = 0;
  while (a.move) {
    step();
    if (a.md?.ph === 'fire' && a.md.ground) burning++;
  }
  assert.ok(burning > 10, 'the beam was on the ground for ' + burning + ' steps');
  assert.equal(game.fx.filter((o) => o.type === 'crack').length, 1);
});
