// With Magic alone in a very narrow world the walls leave less distance than the shortest spell
// needs, so nobody ever attacked and every round timed out (#1039). The martial arts stand in
// there, as they do with every style off; where a spell has the room, only spells are cast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const only = (...on) => Object.fromEntries(STYLES.map(s => ['style' + s, { value: on.includes(s) }]));

for (const [count, platforms] of [[2, false], [6, true]]) {
  test('with Magic alone in a world too narrow for a spell, rounds are decided: ' + count + ' fighters (#1039)', () => {
    const { game } = loadMain({ seed: 1, search: '?count=' + count + '&mode=ffa', width: 505, height: 1439, look: false,
      properties: { figurescale: { value: 200 }, platforms: { value: platforms }, ...only('magic') } });
    for (let i = 0; i < 60 * 120; i++) game.update(1 / 60);
    assert.ok(game.stats.rounds > 0, 'no round decided in 120 s');
  });
}

// The styles of the moves picked in a world as wide as the window, by a fighter at one wall for one at the other
function picks(width, ...on) {
  const { game } = loadMain({ seed: 1, search: '?count=2&mode=ffa', width, height: 540, look: false, properties: only(...on) });
  const [a, e] = game.fighters, styles = new Set();
  Object.assign(a, { x: 14, z: 60, alt: 0 }); Object.assign(e, { x: width - 14, z: 60, alt: 0 });
  for (let i = 0; i < 300; i++) styles.add(game.pickMove(a, e).style);
  return [...styles].sort();
}

test('the martial arts stand in only where no move of the styles on has room (#1039)', () => {
  const arts = STYLES.slice(0, 7).sort();
  // The shortest spell, the stone spikes, starts at 60, and the walls keep a fighter 14 away on either side
  assert.deepEqual(picks(87, 'magic'), arts);
  assert.deepEqual(picks(88, 'magic'), ['magic']);
  // The clones start at 40, the specials in the target's face; the shield is no attack
  assert.deepEqual(picks(100, 'ninjutsu'), ['ninjutsu']);
  assert.deepEqual(picks(100, 'super'), ['super']);
  assert.deepEqual(picks(100, 'magic', 'judo').filter(s => s !== 'magic'), ['judo']);
  assert.deepEqual(picks(960), arts);
});
