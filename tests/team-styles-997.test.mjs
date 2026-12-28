// Signature styles in teams (issue #997): the styles were dealt by fighter number in turn, as the teams
// were, so with as many styles as teams each team had a single style. Now each team gets as even a
// share of every style as the numbers allow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const v = value => ({ value });
const only = styles => Object.fromEntries(STYLES.map(s => ['style' + s, v(styles.includes(s))]));
// Every setting comes at once, as Wallpaper Engine hands them over at the start: the mode starts a new round
const load = (mode, count, styles, seed = 1) => loadMain({ search: '?seed=' + seed, random: null, look: false,
  properties: { fightercount: v(count), gamemode: v(mode), ...only(styles), signaturestyles: v(true) } });
const mains = game => Array.from(game.fighters, f => f.main);
// How often each style is among the fighters, which differs by at most 1 where it is dealt evenly
const tally = (fighters, styles) => styles.map(s => fighters.filter(f => f.main === s).length);
const even = counts => Math.max(...counts) - Math.min(...counts) <= 1;

test('two styles and six fighters in two teams: each team has both', () => {
  for (const styles of [['magic', 'taekwondo'], ['super', 'boxing'], ['judo', 'ninjutsu']]) {
    const { game } = load('teams', 6, styles);
    for (const team of [0, 1]) assert.equal(new Set(game.fighters.filter(f => f.team === team).map(f => f.main)).size, 2, styles + ': ' + mains(game));
  }
});

test('the styles are as even as they can be in every team and over all, for every mode, count and number of styles, round after round', () => {
  for (const [mode, teams] of [['teams', 2], ['teams3', 3], ['teams4', 4]]) for (let count = 2; count <= 16; count++) for (let k = 1; k <= STYLES.length; k++) {
    const styles = STYLES.slice(0, k), { game } = load(mode, count, styles, k), was = mains(game);
    for (let round = 1; round <= teams; round++, game.newRound(true)) {
      const at = [mode, count + ' fighters', k + ' styles', 'round ' + round].join(', ');
      // One style on is nobody's main style
      if (k === 1) assert.deepEqual(was, Array(count).fill(null), at);
      else {
        assert.ok(even(tally(game.fighters, styles)), at + ': ' + was);
        for (let t = 0; t < teams; t++) {
          const team = tally(game.fighters.filter(f => f.team === t), styles);
          assert.ok(even(team), at + ', team ' + t + ': ' + team);
        }
      }
      assert.deepEqual(mains(game), was, at + ': a fighter keeps its style');
      // Dealt by style, the fighters stand in the order they were dealt in, not in that of their numbers
      const row = [...game.fighters].sort((a, b) => a.x - b.x).map(f => f.team);
      if (teams > 2) for (let i = 1; i < count; i++) assert.notEqual(row[i], row[i - 1], at + ', side by side: ' + row);
    }
  }
});

test('who plays with whom, and in which color, changes from round to round (#1015)', () => {
  for (const [mode, teams] of [['teams', 2], ['teams3', 3], ['teams4', 4]]) for (let count = teams + 1; count <= 16; count++) {
    const { game } = load(mode, count, STYLES), was = mains(game), at = mode + ', ' + count + ' fighters', rounds = 100;
    const together = was.map(() => Array(count).fill(0)), colors = was.map(() => new Set());
    for (let round = 0; round < rounds; round++, game.newRound(true)) for (const f of game.fighters) {
      colors[f.id].add(f.team);
      for (const o of game.fighters) if (o.team === f.team) together[f.id][o.id]++;
    }
    for (let a = 0; a < count; a++) {
      assert.equal(colors[a].size, teams, at + ': the colors of #' + (a + 1));
      // Two fighters of one style may always be apart, to keep the styles even
      for (let b = 0; b < a; b++) if (was[a] !== was[b]) assert.ok(together[a][b] > 0 && together[a][b] < rounds, at + ': #' + (b + 1) + ' and #' + (a + 1) + ' together in ' + together[a][b] + ' rounds of ' + rounds);
    }
  }
});

test('without main styles, one style on included, even teams stay as they are (#1015)', () => {
  for (const mode of ['teams', 'teams3', 'teams4']) {
    const { game } = load(mode, 12, ['judo']), teams = game.fighters.map(f => f.team).join();
    for (let round = 0; round < 5; round++, game.newRound(true)) assert.equal(game.fighters.map(f => f.team).join(), teams, mode);
  }
});

test('a style turned off in mid-fight moves nobody to another team, and the next round is even again', () => {
  const w = load('teams', 8, ['judo', 'magic', 'sumo', 'boxing']), { game } = w, teams = game.fighters.map(f => f.team);
  w.window.wallpaperPropertyListener.applyUserProperties({ stylejudo: v(false) });
  assert.deepEqual(game.fighters.map(f => f.team), teams);
  game.newRound(true);
  for (const t of [0, 1]) assert.ok(even(tally(game.fighters.filter(f => f.team === t), ['magic', 'sumo', 'boxing'])), mains(game).join());
});

test('the seed fixes who has which style and team, and free-for-all deals the styles by number in turn', () => {
  for (const seed of [1, 2, 3]) {
    const deal = mode => { const { game } = load(mode, 9, STYLES.slice(0, 4), seed); return Array.from(game.fighters, f => f.main + f.team); };
    assert.deepEqual(deal('teams3'), deal('teams3'));
    const ffa = mains(load('ffa', 9, STYLES.slice(0, 4), seed).game);
    assert.equal(new Set(ffa.slice(0, 4)).size, 4);
    ffa.forEach((s, i) => assert.equal(s, ffa[i % 4]));
    assert.deepEqual(mains(load('teams3', 9, STYLES.slice(0, 4), seed).game), ffa, 'teams change nobody\'s style');
  }
});
