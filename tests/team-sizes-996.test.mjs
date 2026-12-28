// Teams of unequal size (issue #996): when the fighters do not divide by the teams, the larger teams
// are others each round, so none is larger more often. Sides, colors, health, the score and what
// belongs to a fighter's number hold through a change of team.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const COUNTS = Array.from({ length: 15 }, (_, i) => i + 2);
const MODES = [['teams', 2], ['teams3', 3], ['teams4', 4]];
const v = value => ({ value });

const load = (mode, count, props = {}) => loadMain({ search: '?count=' + count + '&mode=' + mode, look: false, properties: props }).game;
const teamsOf = game => Array.from(game.fighters, f => f.team);
const sizes = (game, sides) => Array.from({ length: sides }, (_, t) => game.fighters.filter(f => f.team === t).length);
const leftToRight = game => [...game.fighters].sort((a, b) => a.x - b.x);
// Knocks out every fighter of the other teams, and lets the round be judged
function win(game, team) {
  for (const f of game.fighters) f.W ||= f.joints();
  for (const f of game.fighters) if (f.team !== team) { f.hp = 0; f.ko(0, 0); }
  game.checkRound(0);
}

test('each team is a larger one equally often, and even teams stay as they are, for every mode and count', () => {
  for (const [mode, teams] of MODES) for (const n of COUNTS) {
    // With fewer fighters than teams, the first teams have one each, as the score lists them
    const game = load(mode, n), sides = Math.min(teams, n), at = mode + ', ' + n + ' fighters', first = teamsOf(game);
    const larger = Array(sides).fill(0), seen = new Set();
    for (let round = 0; round < 2 * sides; round++, game.newRound(true)) {
      const size = sizes(game, sides);
      assert.equal(size.reduce((a, b) => a + b), n, at);
      assert.ok(Math.max(...size) - Math.min(...size) <= 1, at + ': ' + size);
      if (n % sides) { size.forEach((s, t) => { if (s > n / sides) larger[t]++; }); seen.add(size.join()); }
      else assert.deepEqual(teamsOf(game), first, at + ', round ' + (round + 1));
    }
    assert.deepEqual(larger, Array(sides).fill(2 * (n % sides)), at);
    if (n % sides) assert.equal(seen.size, sides, at + ': the larger teams change every round');
  }
});

test('Red and Blue start on their own sides and face each other, whichever is larger', () => {
  for (const n of COUNTS) {
    const game = load('teams', n), W = game.worldW, spread = [];
    for (let round = 0; round < 2; round++, game.newRound(true)) {
      const row = leftToRight(game), at = n + ' fighters, round ' + (round + 1) + ': ' + row.map(f => f.team);
      for (const f of row) assert.equal(f.facing, f.team ? -1 : 1, at);
      // Pairs of Red on the left and Blue on the right; the one without an opponent is at the end of its own color
      const alone = n % 2 ? (row[0].team ? row.shift() : row.pop()) : null;
      if (alone) assert.equal(alone.team, sizes(game, 2)[1] > n / 2 ? 1 : 0, at);
      row.forEach((f, i) => assert.equal(f.team, i % 2, at));
      spread.push(leftToRight(game).map(f => f.x));
    }
    // A round with Blue larger is the mirror image of one with Red larger, so neither has the better places
    if (n % 2) spread[1].reverse().forEach((x, i) => assert.ok(Math.abs(W - x - spread[0][i]) < 1e-6, n + ' fighters: ' + spread));
    else assert.deepEqual(spread[1], spread[0]);
  }
});

test('in three and four teams the neighbors at the start are enemies in every round', () => {
  for (const [mode, teams] of MODES.slice(1)) for (const n of COUNTS) {
    const game = load(mode, n);
    for (let round = 0; round < teams; round++, game.newRound(true)) {
      const row = leftToRight(game).map(f => f.team);
      for (let i = 1; i < n; i++) assert.notEqual(row[i], row[i - 1], mode + ', round ' + (round + 1) + ': ' + row);
    }
  }
});

test('a fighter that changes team changes color with it, and only as a round starts', () => {
  const game = load('teams', 5), colors = {};
  let changed = 0;
  for (let round = 0; round < 4; round++) {
    const teams = teamsOf(game);
    for (const f of game.fighters) assert.equal(game.colorOf(f, true), colors[f.team] ??= game.colorOf(f, true));
    for (let i = 0; i < 120; i++) { game.update(1 / 60); assert.deepEqual(teamsOf(game), teams); }
    win(game, round % 2);
    assert.deepEqual(teamsOf(game), teams, 'under the banner');
    game.newRound(true);
    changed += teamsOf(game).filter((t, i) => t !== teams[i]).length;
  }
  assert.equal(new Set(Object.values(colors)).size, 2);
  assert.ok(changed > 0);
});

// The color is the winner a viewer sees, so the wounds may not pass to the team it beat (issue #1016)
test('Survival leaves the wounds with the color that won, whoever is in it next', () => {
  let changed = 0, lost = 0;
  for (const signature of [false, true]) for (const [mode, teams] of MODES) for (const n of COUNTS) {
    const game = load(mode, n, { roundrules: v('survival'), signaturestyles: v(signature) }), sides = Math.min(teams, n);
    for (let round = 0; round < 8 * sides; round++) {
      // Now a larger team wins, now a smaller one
      const won = (round + Math.floor(round / sides)) % sides, before = game.fighters, at = [mode, n + ' fighters', signature ? 'styles' : 'no styles', 'round ' + (round + 1)].join(', ');
      const team = before.filter(f => f.team === won);
      for (const f of before) f.hp = 40 + f.id;
      // One of the winners is below 15%, which is restored, and one is knocked out
      if (team.length > 2) { team[0].hp = 14; team[1].W = team[1].joints(); team[1].hp = 0; team[1].ko(0, 0); }
      win(game, won);
      game.newRound(true);
      for (const f of game.fighters) f.hp = Math.round(f.hp * 1e6) / 1e6;   // A share of the health carried over may be a rounding off
      const kept = team.filter(f => f.alive && f.hp >= 15), next = game.fighters.filter(f => f.team === won);
      const wounded = game.fighters.filter(f => f.hp < 100), stays = f => before[f.id].team === won;
      assert.ok(wounded.every(f => f.team === won), at + ': wounded in another color');
      // A smaller team has no room for one of the healths; a larger one's extra fighter is at full health
      assert.equal(wounded.length, Math.min(kept.length, next.length), at);
      const hps = wounded.map(f => f.hp);
      assert.equal(new Set(hps).size, hps.length, at + ': one health twice');
      for (const hp of hps) assert.ok(kept.some(f => f.hp === hp), at + ': ' + hp);
      for (const f of kept) if (game.fighters[f.id].team === won) assert.equal(game.fighters[f.id].hp, f.hp, at + ': #' + (f.id + 1) + ' keeps its own');
      // Those new to the color take over the wounds of those who left before a mate who was restored does
      if (wounded.some(f => stays(f) && !kept.includes(before[f.id]))) { lost++; assert.ok(next.every(f => stays(f) || f.hp < 100), at); }
      if (kept.some(f => game.fighters[f.id].team !== won)) changed++;
    }
  }
  assert.ok(changed > 0 && lost > 0, 'both kinds of change were seen: ' + changed + ', ' + lost);
});

test('the score counts for the color that won, and names, head gear and main styles stay with the number', () => {
  const game = load('teams3', 7, { fighternames: v('Ann, Bob, Cy, Di, Ed, Flo, Gus'), headgear: v(true), signaturestyles: v(true) });
  const own = () => Array.from(game.fighters, f => [game.nameOf(f), game.gearOf(f), f.main].join());
  const was = own(), teams = new Set();
  for (let round = 0; round < 3; round++) {
    teams.add(teamsOf(game).join());
    assert.deepEqual(own(), was);
    win(game, 1);
    assert.equal(game.winnerText, 'BLUE WINS!');
    game.newRound(true);
  }
  assert.equal(teams.size, 3);
  assert.deepEqual([...game.score.wins], [0, 3, 0]);
});
