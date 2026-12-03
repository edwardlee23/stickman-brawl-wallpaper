// loadMain's look: false (#637) leaves out the drawn pose, the spring offset and lag of livelier
// motion (f.V), to make the tests that check only the fight faster. That holds only while
// nothing in the fight reads the drawn pose: a seeded fight must run step for step the same
// with it on and off, or every test using look: false checks a different fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// What the fight is, after each step: every fighter's state, place, health and game joints,
// and the shots and items in flight
function trace(search, seed, look, properties) {
  const { game } = loadMain({ search, seed, look, properties });
  const out = [];
  for (let i = 0; i < 40 * 60; i++) {
    game.update(1 / 60);
    out.push(JSON.stringify([
      game.fighters.map(f => [f.state, f.x, f.z, f.alt, f.hp, f.W]),
      game.shots.map(s => [s.x, s.y]), game.items.map(it => [it.kind, it.x, it.y]),
    ]));
  }
  out.push(JSON.stringify(game.stats));
  return { out, game };
}

for (const [search, seed, properties] of [
  ['?count=6&mode=ffa', 1, { platforms: { value: true }, items: { value: true } }],
  ['?count=8&mode=teams', 2, { platforms: { value: true }, items: { value: true }, roundrules: { value: 'king' } }],
]) {
  test(`a seeded fight (${search}, seed ${seed}) runs the same with look: false (#637)`, () => {
    const on = trace(search, seed, true, properties), off = trace(search, seed, false, properties);
    assert.ok(on.game.fighters.some(f => f.V), 'the drawn pose is never made with look on');
    assert.ok(off.game.fighters.every(f => !f.V || f.rag), 'look: false still makes the drawn pose');
    assert.ok(on.game.stats.ko > 0, 'no knockout in the fight, so it checks little');
    const i = on.out.findIndex((s, k) => s !== off.out[k]);
    assert.equal(i, -1, 'the fights part at step ' + i);
  });
}
