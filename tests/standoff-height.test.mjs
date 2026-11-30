// A standoff (spacing) only starts with the target at a height the queued strike can reach:
// the strike needs the two altitudes within 35 px, so a target on a ledge overhead, or below
// an attacker on a ledge, is not danced at for a standoff it cannot end with a hit (#536).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
// Platforms on. b is held in 'hit'; a has a cross queued and a cooldown, as a standoff needs.
// Math.random gives 0.004 (under the standoff roll) for the one frame stepped
function pair(place) {
  const rnd = lcg(5), state = { fixed: null };
  const { game } = loadMain({ random: () => state.fixed ?? rnd(), properties: { platforms: { value: true } } });
  const [a, b] = game.fighters;
  const p = game.platforms[0], z = 40, top = game.groundY(z) - p.y;
  assert.ok(p && top > 35, 'the left ledge is there, above the strike\'s reach');
  const cross = game.MOVES.find(m => m.id === 'cross');
  Object.assign(a, { state: 'idle', z, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, cool: 0.5, retarget: 99, target: b, nextMove: cross, dash: 0, evade: 0, standoff: 0 });
  Object.assign(b, { state: 'hit', z, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, st: 0, dur: 99, cool: 99, retarget: 99, target: a });
  place(a, b, p, top);
  for (const f of game.fighters) f.W = f.joints();
  state.fixed = 0.004;
  a.update(DT);
  return { game, a };
}

test('no standoff starts at a target on a ledge overhead (#536)', () => {
  const { game, a } = pair((a, b, p, top) => { b.x = p.x0 + 30; b.alt = top; a.x = b.x - 60; });
  assert.equal(game.stats.standoffs, 0, 'a standoff started at a target ' + a.target.alt.toFixed(1) + ' px overhead');
  assert.ok(!(a.standoff > 0));
});

test('no standoff starts on a ledge at a target on the floor below (#536)', () => {
  const { game } = pair((a, b, p, top) => { a.x = p.x1 - 20; a.alt = top; b.x = a.x + 60; });
  assert.equal(game.stats.standoffs, 0);
});

test('control: the same pair on the floor starts a standoff', () => {
  const { game, a } = pair((a, b, p) => { b.x = p.x1 + 300; a.x = b.x - 60; });
  assert.equal(game.stats.standoffs, 1);
  assert.ok(a.standoff > 0);
});
