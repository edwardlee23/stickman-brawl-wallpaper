// Boss (issue #936): one fighter against all the others. The others never hurt each other, the
// boss is strong enough to win about half of its rounds, whoever wins is the next boss, and the
// other round rules and the teams stay as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value });
function boss(count, { seed = 1, props = {}, mode = 'ffa' } = {}) {
  const { game, window } = loadMain({ search: '?count=' + count + '&mode=' + mode, seed, look: false, properties: { roundrules: v('boss'), ...props } });
  return Object.assign(game, { set: p => window.wallpaperPropertyListener.applyUserProperties(p) });
}
const bossOf = game => game.fighters.find(f => f.boss);
const knockOut = f => { f.hp = 0; f.state = 'ko'; };
// Judges the round, and lets the next one start
const next = game => { game.checkRound(0); assert.ok(game.roundOver); game.checkRound(0, 5); assert.ok(!game.roundOver); };

test('one fighter is the boss, stronger the more it faces, and everyone goes for it', () => {
  let hp = 0, might = 0;
  for (const count of [2, 3, 4, 8, 16]) {
    const game = boss(count), b = bossOf(game), rest = game.fighters.filter(f => f !== b);
    assert.equal(game.fighters.filter(f => f.boss).length, 1);
    assert.ok(b.hp === b.maxHp && b.hp > hp, count + ' fighters: ' + b.hp);
    assert.ok(b.might > might, count + ' fighters: ' + b.might);
    ({ hp, might } = b);
    for (const f of rest) {
      assert.equal(f.maxHp, 100); assert.equal(f.might, 1);
      assert.equal(game.pickTarget(f), b);
    }
    assert.ok(rest.includes(game.pickTarget(b)));
  }
});

test('nothing one of the others does takes health from another of them', () => {
  const hits = { boss: 0, rest: 0 };
  for (const [seed, props] of [[1, {}], [2, { platforms: v(true), items: v(true) }], [3, { props: v(true), figurescale: v(200) }], [4, { styleboxing: v(false) }]]) {
    const game = boss(8, { seed, props });
    let watched = null;
    for (let i = 0; i < 60 * 60; i++) {
      if (watched !== game.fighters) {
        watched = game.fighters;
        for (const f of watched) {
          const lose = f.loseHp;
          f.loseHp = function (n, by) {
            assert.ok(this.boss || by.boss, 'seed ' + seed + ', step ' + i + ': #' + (by.id + 1) + ' hurt #' + (this.id + 1));
            hits[this.boss ? 'boss' : 'rest']++;
            lose.call(this, n, by);
          };
        }
      }
      game.update(1 / 60);
    }
  }
  assert.ok(hits.boss > 100 && hits.rest > 50, JSON.stringify(hits));
});

test('whoever knocks the boss out wins the round and is the next boss; a boss that wins stays', () => {
  const game = boss(6);
  for (let r = 0; r < 4; r++) {
    const b = bossOf(game), rest = game.fighters.filter(f => f !== b), by = rest[r % rest.length];
    b.loseHp(1, rest[(r + 1) % rest.length]); b.loseHp(1, by); knockOut(b);
    const won = game.score.wins[by.id];
    if (r === 2) knockOut(by);   // Standing or not, it is the one who did it
    game.checkRound(0);
    assert.equal(game.winnerText, '#' + (by.id + 1) + ' WINS!');
    assert.equal(game.score.wins[by.id], won + 1);
    game.checkRound(0, 5);
    assert.equal(bossOf(game).id, by.id);
    for (const f of game.fighters) if (!f.boss) knockOut(f);   // The boss alone is left
    game.checkRound(0);
    assert.equal(game.winnerText, '#' + (by.id + 1) + ' WINS!');
    game.checkRound(0, 5);
    assert.equal(bossOf(game).id, by.id);
  }
});

test('a draw, a time-out and a settings change keep the boss, and a count without it picks another', () => {
  const game = boss(16), b = bossOf(game), by = game.fighters.findLast(f => f !== b);
  b.loseHp(1, by); knockOut(b); next(game);
  const { id } = bossOf(game);
  assert.equal(id, by.id);
  for (const f of game.fighters) knockOut(f);
  game.checkRound(0); assert.equal(game.winnerText, 'DRAW'); game.checkRound(0, 5);
  assert.equal(bossOf(game).id, id);
  game.checkRound(151);
  assert.equal(bossOf(game).id, id);
  game.set({ figurescale: v(150) });
  assert.equal(bossOf(game).id, id);
  game.set({ fightercount: v(4) });
  assert.equal(game.fighters.filter(f => f.boss).length, 1);
});

test('the round goes on while the boss and one other stand, and with the boss still falling', () => {
  const game = boss(4), b = bossOf(game), [c, d, e] = game.fighters.filter(f => f !== b);
  knockOut(c); knockOut(d); game.checkRound(0);
  assert.ok(!game.roundOver);
  b.hp = 0; game.checkRound(0);
  assert.ok(!game.roundOver, 'a throw has taken its health, but it is not down yet');
  b.hurtBy = e; b.state = 'ko'; game.checkRound(0);
  assert.equal(game.winnerText, '#' + (e.id + 1) + ' WINS!');
});

test('in teams nobody is the boss, and another rule makes everyone an enemy again', () => {
  for (const mode of ['teams', 'teams4']) {
    const game = boss(8, { mode });
    assert.equal(bossOf(game), undefined);
    for (const f of game.fighters) { assert.equal(f.maxHp, 100); assert.equal(f.might, 1); }
    assert.equal(new Set(game.fighters.map(f => f.team)).size, mode === 'teams' ? 2 : 4);
  }
  const game = boss(6);
  game.set({ roundrules: v('normal') });
  assert.equal(bossOf(game), undefined);
  for (const f of game.fighters) assert.ok(game.pickTarget(f));
  for (const f of game.fighters.slice(2)) knockOut(f);
  game.checkRound(0);
  assert.ok(!game.roundOver);
});

test('the boss takes most hits on its feet without a flinch, and the others go in a few at a time', () => {
  let hits = 0, held = 0, all = 0, steps = 0;
  for (const seed of [1, 2, 3]) {
    const game = boss(12, { seed });
    for (let i = 0; i < 60 * 40; i++) {
      const b = bossOf(game), on = b.state === 'idle' || b.state === 'attack', hp = b.hp, starts = b.starts;
      game.update(1 / 60);
      if (bossOf(game) !== b) continue;
      if (on && b.hp < hp && b.hp > 0) { hits++; if (b.starts === starts) held++; }
      all += game.fighters.filter(f => !f.boss && f.state === 'attack').length; steps++;
    }
  }
  assert.ok(hits > 60, hits + ' hits on its feet');
  assert.ok(held / hits > 0.6, held + ' of ' + hits + ' held');
  assert.ok(all / steps < 3, 'attacking at once, on average: ' + (all / steps).toFixed(1));
});

test('the boss wins a fair share of its rounds, against one and against many', () => {
  for (const [count, rounds] of [[2, 12], [4, 8], [8, 6]]) {
    let wins = 0;
    for (let seed = 1; seed <= rounds; seed++) {
      const game = boss(count, { seed: seed * 101 }), b = bossOf(game);
      for (let i = 0; i < 60 * 300 && !game.roundOver; i++) game.update(1 / 60);
      assert.ok(game.roundOver, count + ' fighters, seed ' + seed + ': no end in five minutes');
      if (b.alive) wins++;
    }
    assert.ok(wins > 0 && wins < rounds, count + ' fighters: ' + wins + ' of ' + rounds);
  }
});
