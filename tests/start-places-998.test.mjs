// Start places (issue #998): the fighters were placed by their number, and one at the edge, with an
// enemy on one side only, won more rounds. In free-for-all and in three and four teams the places are
// drawn anew each round, from the round's own random numbers. Red vs Blue keeps its sides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const COUNTS = Array.from({ length: 15 }, (_, i) => i + 2);
const v = value => ({ value });
const load = (mode, count, props = {}, seed = 998) => loadMain({ search: '?seed=' + seed, random: null, look: false,
  properties: { fightercount: v(count), gamemode: v(mode), ...props } }).game;
const row = game => [...game.fighters].sort((a, b) => a.x - b.x);
const line = game => row(game).map(f => f.id).join();
// How often each fighter had each place, from left to right, over 100 rounds a place; each(row) looks at every round
function places(game, each = () => {}) {
  const n = game.fighters.length, at = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < 100 * n; i++, game.newRound(true)) { const r = row(game); r.forEach((f, k) => at[f.id][k]++); each(r); }
  return at;
}
// 100 each on average; 5 standard deviations off, 10 each at most, would be no chance
const fair = (at, what) => at.forEach((ks, id) => ks.forEach((k, place) => assert.ok(k > 50 && k < 150, what + ': #' + (id + 1) + ' in place ' + (place + 1) + ' ' + k + ' times of ' + 100 * at.length)));

test('in free-for-all every fighter starts in every place about equally often, evenly spread and facing the middle', () => {
  for (const n of COUNTS) {
    const game = load('ffa', n), gap = (game.worldW - 80) / n;
    fair(places(game, r => r.forEach((f, i) => {
      assert.ok(Math.abs(f.x - (40 + gap * (i + 0.5))) <= 10, n + ' fighters, place ' + (i + 1) + ': ' + f.x);
      assert.equal(f.facing, f.x < game.worldW / 2 ? 1 : -1);
    })), n + ' fighters');
  }
});

for (const [mode, teams] of [['teams3', 3], ['teams4', 4]]) {
  test(mode + ': every fighter starts in every place about equally often, and neighbors are enemies', () => {
    for (const n of COUNTS) {
      const what = mode + ', ' + n + ' fighters', larger = Array(n).fill(0), sides = Math.min(teams, n);
      fair(places(load(mode, n), r => {
        for (let i = 1; i < n; i++) assert.notEqual(r[i].team, r[i - 1].team, what + ': ' + r.map(f => f.team));
        for (const f of r) {
          if (n % sides === 0) assert.equal(f.team, f.id % sides, what + ': even teams stay as they are');
          else if (r.filter(o => o.team === f.team).length > n / sides) larger[f.id]++;
        }
      }), what);
      // An uneven team is not always the same fighters under another color
      if (n % sides) for (const k of larger) assert.ok(Math.abs(k / (100 * n) - Math.ceil(n / sides) * (n % sides) / n) < 0.12, what + ': in a larger team ' + larger);
    }
  });
}

test('that holds with a main style each too, whose order does not decide who is in the larger team', () => {
  for (const [mode, n] of [['teams3', 4], ['teams4', 6], ['teams3', 7]]) fair(places(load(mode, n, { signaturestyles: v(true) })), mode + ', ' + n + ' fighters');
});

test('Red vs Blue keeps every fighter in its place, but for the turns of an uneven count', () => {
  for (const n of COUNTS) {
    const game = load('teams', n), seen = new Set();
    for (let i = 0; i < 8; i++, game.newRound(true)) seen.add(line(game));
    assert.equal(seen.size, n % 2 ? 2 : 1, n + ' fighters');
  }
});

test('a seed gives the same places again, and another seed others', () => {
  const rounds = seed => ['ffa', 'teams4'].map(mode => { const game = load(mode, 8, {}, seed); return Array.from({ length: 5 }, () => { game.newRound(true); return line(game); }).join(' '); });
  assert.deepEqual(rounds(1), rounds(1));
  rounds(1).forEach((r, i) => assert.notEqual(r, rounds(2)[i]));
});

test('Ladder and Tournament still start two in the middle, face to face, with the rest at the sides', () => {
  for (const rules of ['ladder', 'tournament']) for (const n of [2, 3, 8, 16]) {
    const game = load('ffa', n, { roundrules: v(rules) }), W = game.worldW;
    for (let i = 0; i < 5; i++, game.newRound(true)) {
      const [a, b] = row(game).filter(f => f.state !== 'wait');
      assert.deepEqual([a.x, a.facing, b.x, b.facing], [W * 0.4, 1, W * 0.6, -1], rules);
      for (const f of game.fighters) if (f.state === 'wait') assert.ok(f.x < a.x ? f.facing === 1 : f.x > b.x && f.facing === -1, rules + ': #' + (f.id + 1) + ' waits at ' + f.x);
    }
  }
});
