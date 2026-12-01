// Issue #587: sparks, smoke puffs and crack lines rolled Math.random, so changing how many a hit
// spawns re-rolled every seeded fight, though the comment on fxRand says a cosmetic effect never
// shifts the fight. They now take their randomness from fxRand, as dust and debris do
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// The fight a seed gives: each fighter's hp and position after 20 s at 1/60 s, with main.js's
// source changed by patch (none for the fight as it is)
function fight(patch) {
  const { game } = loadMain({ search: '?count=6&mode=ffa', seed: 7, patch });
  for (let i = 0; i < 1200; i++) game.update(1 / 60);
  // Through JSON, as arrays made in main.js's sandbox are not deep-equal to this file's
  return JSON.parse(JSON.stringify(game.fighters.map(f => [f.hp, Math.round(f.x), Math.round(f.z)])));
}

// A change to main.js that must be found where it was, so a renamed line fails the test loudly
const swap = (from, to) => src => {
  if (!src.includes(from)) throw new Error('main.js no longer has ' + from);
  return src.replace(from, () => to);
};

const base = fight();

test('one more spark per small hit leaves a seed\'s fight as it was (#587)', () => {
  assert.deepEqual(fight(swap("'#ffe28a', big ? 18 : 10,", "'#ffe28a', big ? 18 : 11,")), base);
});

test('one more ball in a smoke puff leaves a seed\'s fight as it was (#587)', () => {
  assert.deepEqual(fight(swap('for (let i = 0; i < 7; i++) balls.push', 'for (let i = 0; i < 8; i++) balls.push')), base);
});

test('one more line in a crack leaves a seed\'s fight as it was (#587)', () => {
  assert.deepEqual(fight(swap("const n = kind === 'ground' ? 7 : 8;", "const n = kind === 'ground' ? 8 : 9;")), base);
});

test('one more spark at an energy beam\'s end leaves a seed\'s fight as it was (#587)', () => {
  assert.deepEqual(fight(swap("spawnSparks(md.E.x, md.E.y, '#ffffff', 2,", "spawnSparks(md.E.x, md.E.y, '#ffffff', 3,")), base);
});

test('the fight checked above has hits in it', () => {
  assert.ok(base.filter(f => f[0] < 100).length >= 3, 'too few fighters hurt: ' + JSON.stringify(base));
});
