// Whoever goes for a fighter getting up lets it act first (#1066): with the wait between its moves long
// over, it struck in the very step the other stood, again and again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// The first of three, at the last step of its getup, with the others standing beside it
function rising(roll = 0.99) {
  const { game } = loadMain({ search: '?count=3&mode=ffa', random: () => roll, look: false });
  const [up, a, b] = game.fighters;
  const stand = { z: 50, alt: 0, va: 0, vx: 0, vz: 0, hp: 100, retarget: 99 };
  Object.assign(up, { ...stand, x: 400, facing: 1, target: a, fallSign: 1 });
  Object.assign(a, { ...stand, x: 440, facing: -1, target: up, cool: -5, nextMove: game.MOVE_BY.jab });
  Object.assign(b, { ...stand, x: 900, facing: -1, target: a, cool: -5 });
  up.setState('getup'); up.st = 0.44;
  a.setState('idle'); b.setState('idle');
  for (const f of game.fighters) f.W = f.joints();
  return { game, up, a, b };
}

test('a fighter waiting over one that gets up does not strike in its first half second up (#1066)', () => {
  const { game, up, a } = rising();
  game.update(DT);
  assert.equal(up.state, 'idle', 'the getup did not end');
  up.cool = 99;
  let steps = 0;
  while (a.state !== 'attack' && steps < 120) { game.update(DT); steps++; }
  assert.ok(steps * DT > 0.4 && steps * DT < 0.6, 'it struck ' + (steps * DT).toFixed(2) + ' s after');
});

test('the wait is for those who go for the one getting up, and shortens no longer one (#1066)', () => {
  const { up, a, b } = rising();
  up.update(DT);
  assert.equal(a.cool, 0.5);
  assert.equal(b.cool, -5, 'one after another target waits as well');
  up.setState('getup'); up.st = 0.44; a.cool = 0.8;
  up.update(DT);
  assert.equal(a.cool, 0.8);
});

// Everyone goes for it, so all the others would stop at once, each time it got up: the boss won 58 to 70%
// of its rounds and the king 42%, not the half and the third their health is tuned for
test('nobody waits for a boss or a king getting up, who wait for the others as anyone does (#1088)', () => {
  for (const role of ['boss', 'king']) {
    const { up, a } = rising();
    up[role] = true;
    up.update(DT);
    assert.equal(up.state, 'idle', role + ': the getup did not end');
    assert.equal(a.cool, -5, 'the one going for the ' + role + ' waits');
    const other = rising();
    other.a[role] = true;
    other.up.update(DT);
    assert.equal(other.a.cool, 0.5, 'the ' + role + ' does not wait');
  }
});

test('the one getting up waits 0.2 to 0.6 s before it strikes', () => {
  for (const [roll, wait] of [[0, 0.2], [1, 0.6]]) {
    const { up } = rising(roll);
    up.update(DT);
    assert.ok(Math.abs(up.cool - wait) < 1e-9, 'it waits ' + up.cool);
  }
});
