// loadMain's look: false (#637) leaves out the drawn pose, the spring offset and lag of livelier
// motion (f.V), to make the tests that check only the fight faster. That holds only while
// nothing in the fight reads the drawn pose: a seeded fight must run step for step the same
// with it on and off, or every test using look: false checks a different fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// What the fight is, after each step: every fighter's state, place, health and game joints,
// and the shots and items in flight. With frames, the fight is stepped by the real frame loop,
// which draws each frame, as tests driving requestAnimationFrame do; else by game.update
function trace(search, seed, look, properties, frames) {
  let next = null, t = 0;
  const globals = frames ? { performance: { now: () => t }, requestAnimationFrame: cb => { next = cb; } } : {};
  const { game } = loadMain({ search, seed, look, properties, globals });
  const out = [];
  for (let i = 0; i < 40 * 60; i++) {
    if (frames) next(t += 1000 / 60); else game.update(1 / 60);
    out.push(JSON.stringify([
      game.fighters.map(f => [f.state, f.x, f.z, f.alt, f.hp, f.W]),
      game.shots.map(s => [s.x, s.y]), game.items.map(it => [it.kind, it.x, it.y]),
    ]));
  }
  out.push(JSON.stringify(game.stats));
  return { out, game };
}

// The fight must have a knockout within its 40 s: each case takes the first of its seeds whose fight
// has one. A ladder fight has one in about one seed in eight, and any change to the AI's picks moves
// it to another seed (#622, #668)
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
for (const [search, first, properties, frames] of [
  ['?count=6&mode=ffa', 1, { platforms: { value: true }, items: { value: true } }, false],
  ['?count=8&mode=teams', 5, { platforms: { value: true }, items: { value: true }, roundrules: { value: 'king' } }, false],
  ['?count=8&mode=ffa', 1, { platforms: { value: true }, items: { value: true }, roundrules: { value: 'ladder' } }, true],
]) {
  test(`a seeded fight (${search}, the first seed from ${first} with a knockout${frames ? ', drawn frame by frame' : ''}) runs the same with look: false (#637)`, () => {
    let seed, off;
    for (seed of [first, ...SEEDS.filter(s => s !== first)]) {
      off = trace(search, seed, false, properties, frames);
      if (off.game.stats.ko > 0) break;
    }
    const on = trace(search, seed, true, properties, frames);
    assert.ok(on.game.fighters.some(f => f.V), 'the drawn pose is never made with look on');
    assert.ok(off.game.fighters.every(f => !f.V || f.rag), 'look: false still makes the drawn pose');
    assert.ok(on.game.stats.ko > 0, 'no knockout in the fight, so it checks little');
    const i = on.out.findIndex((s, k) => s !== off.out[k]);
    assert.equal(i, -1, 'the fights part at step ' + i);
  });
}
