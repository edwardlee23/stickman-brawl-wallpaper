// Lines of fighter.js that #691 found no behavior depending on are kept where a fight does
// depend on them, and these tests show how: a fighter thawing in mid-air goes straight to 'air',
// and one that lands while flinching gets its air dash and double jump back at once, which
// matters when it slides off its ledge and falls in 'air' again without passing through idle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
// Two fighters, the second held out of the way in a long flinch
function load(properties) {
  const { game } = loadMain({ search: '?count=2&mode=ffa', seed: 3, look: false, properties });
  const [a, e] = game.fighters;
  Object.assign(e, { x: 1, z: 60, alt: 0, va: 0, vx: 0, state: 'hit', st: 0, dur: 999, cool: 99 });
  return { game, a };
}

test('a fighter thawing in mid-air is in the air at once, with no step spent idle (#691)', () => {
  const { game, a } = load();
  Object.assign(a, { x: 300, z: 60, alt: 150, va: 0, vx: 50, state: 'frozen', st: 0, dur: 0.2, cool: 99 });
  const states = [];
  for (let i = 0; i < 30 && a.alt > 0; i++) { game.update(DT); states.push(a.state); }
  const thaw = states.indexOf('frozen') < 0 ? -1 : states.lastIndexOf('frozen') + 1;
  assert.ok(thaw > 0 && thaw < states.length, 'it never thawed: ' + states.join(' '));
  assert.equal(states[thaw], 'air', 'thawed in the air into ' + states[thaw]);
});

test('a flinching fighter that lands on a ledge and slides off it falls with its air dash back (#691)', () => {
  const { game, a } = load({ platforms: { value: true } });
  const L = game.platforms.find(l => !l.side && game.groundY(60) - l.y > 50);
  assert.ok(L, 'no ledge to land on');
  const alt = game.groundY(60) - L.y;
  // Dashed and double jumped, it comes down flinching onto the ledge near its end, knocked toward it
  Object.assign(a, { x: L.x1 - 30, z: 60, alt: alt + 4, va: -60, vx: 260, facing: -1, state: 'hit', st: 0, dur: 0.25, cool: 99, dashed: true, dj: true });
  a.W = a.joints();
  let landed = false, air = null;
  for (let i = 0; i < 60 && !air; i++) {
    game.update(DT);
    if (a.state === 'hit' && Math.abs(a.alt - alt) < 0.5) landed = true;
    if (a.state === 'air') air = { dashed: a.dashed, dj: a.dj, alt: a.alt };
  }
  assert.ok(landed, 'it never landed on the ledge');
  assert.ok(air && air.alt > 0 && air.alt < alt, 'it did not fall off the ledge in the air: ' + JSON.stringify(air));
  assert.deepEqual([air.dashed, air.dj], [false, false], 'the air dash and double jump still spent');
});
