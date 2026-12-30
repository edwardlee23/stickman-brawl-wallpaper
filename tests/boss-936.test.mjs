// Boss (issue #936): one fighter against all the others. The others never hurt each other, the
// boss is strong enough to win about half of its rounds, whoever wins is the next boss, and the
// other round rules and the teams stay as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value });
function boss(count, { seed = 1, props = {}, mode = 'ffa', random } = {}) {
  const { game, window } = loadMain({ search: '?count=' + count + '&mode=' + mode, seed, random, look: false, properties: { roundrules: v('boss'), ...props } });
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

// The numbers the share of rounds it wins was measured with
test('a boss has 70 health against one other, and each one more adds up to 150 health and its strength once over', () => {
  for (const [count, hp, might] of [[2, 70, 1], [3, 220, 2], [6, 564, 4.29], [16, 1521, 10.68]]) {
    const b = bossOf(boss(count));
    assert.ok(Math.abs(b.hp - hp) < 1 && Math.abs(b.might - might) < 0.01, count + ' fighters: ' + b.hp + ', ' + b.might);
  }
});

test('nothing one of the others does takes health from another of them', () => {
  const hits = { boss: 0, rest: 0 };
  const fights = [{}, { platforms: v(true), items: v(true) }, { props: v(true), figurescale: v(200) }, { styleboxing: v(false) }];
  // A minute of each, and on in turn until enough hits are seen, 16 minutes at most
  for (let seed = 1; seed <= 4 || (seed <= 16 && !(hits.boss > 100 && hits.rest > 50)); seed++) {
    const props = fights[(seed - 1) % 4], game = boss(8, { seed, props });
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

test('each round the boss wins in a row leaves it weaker, and the next boss starts at full strength (#949)', () => {
  const game = boss(6), { id, hp, might } = bossOf(game);
  const win = () => { for (const f of game.fighters) if (!f.boss) knockOut(f); next(game); return bossOf(game); };
  let last = { hp, might };
  for (let r = 0; r < 4; r++) {
    const b = win();
    assert.equal(b.id, id);
    assert.ok(b.hp < last.hp && b.maxHp === b.hp && b.might < last.might && b.might > 1, 'round ' + (r + 2) + ': ' + b.hp + ', ' + b.might);
    last = { hp: b.hp, might: b.might };
  }
  // A draw is no win: as strong as before it
  for (const f of game.fighters) knockOut(f);
  next(game);
  assert.deepEqual([bossOf(game).id, bossOf(game).hp], [id, last.hp]);
  const by = game.fighters.find(f => !f.boss);
  bossOf(game).loseHp(1, by); knockOut(bossOf(game)); next(game);
  assert.deepEqual([bossOf(game).id, bossOf(game).hp, bossOf(game).might], [by.id, hp, might]);
  // The boss a lower count leaves out takes its wins with it
  const more = boss(8), c = bossOf(more), full = boss(3), last8 = more.fighters.at(-1);
  if (c !== last8) { c.loseHp(1, last8); knockOut(c); next(more); }
  for (const f of more.fighters) if (!f.boss) knockOut(f);
  next(more);
  more.set({ fightercount: v(3) });
  assert.equal(bossOf(more).hp, bossOf(full).hp);
});

test('rounds under another rule or in teams end the wins in a row, a round cut short does not (#1118)', () => {
  for (const [away, back] of [[{ roundrules: v('normal') }, { roundrules: v('boss') }], [{ gamemode: v('teams') }, { gamemode: v('ffa') }]]) {
    const game = boss(6), { hp, might } = bossOf(game);
    for (const f of game.fighters) if (!f.boss) knockOut(f);
    next(game);
    const worn = bossOf(game).hp;
    assert.ok(worn < hp);
    game.set({ figurescale: v(150) });
    assert.equal(bossOf(game).hp, worn, 'cut short');
    game.set(away);
    assert.equal(bossOf(game), undefined);
    game.set(back);
    assert.deepEqual([bossOf(game).hp, bossOf(game).might], [hp, might], Object.keys(away)[0]);
  }
});

test('with only martial arts on, no boss reigns for long (#949)', () => {
  for (const count of [3, 6]) {
    const game = boss(count, { seed: 3, props: { stylesuper: v(false), stylemagic: v(false), styleninjutsu: v(false) } });
    let list = null, last = -1, run = 0, longest = 0, rounds = 0;
    for (let i = 0; i < 60 * 60 * 10; i++) {
      game.update(1 / 60);
      if (list === game.fighters) continue;
      list = game.fighters;
      const { id } = bossOf(game);
      run = id === last ? run + 1 : 0; longest = Math.max(longest, run); last = id; rounds++;
    }
    assert.ok(rounds >= 8, rounds + ' rounds');
    assert.ok(longest <= 5, count + ' fighters: one boss won ' + longest + ' of ' + rounds + ' rounds in a row');
  }
});

test('one that waits its turn steps to a ring round the boss and stays in it, until fewer than two attack', () => {
  for (const d of [40, 80, 130, 260]) for (const side of [-1, 1]) {
    const game = boss(4, { random: 0.9 }), b = bossOf(game), [f, g, h] = game.fighters.filter(o => o !== b);
    // With no jump, which comes at random. The boss stands in the middle and two others hold an attack each, far off in depth
    const hold = () => {
      Object.assign(b, { x: 640, z: 50, alt: 0, vx: 0, cool: 99, retarget: 99, hp: 1000 });
      for (const o of [g, h]) {
        Object.assign(o, { x: o === g ? 60 : 1200, target: b, retarget: 99 });
        if (o.state !== 'attack') o.startMove(game.MOVES[0], true);
        o.st = 0;
      }
      f.cool = 0;
    };
    Object.assign(f, { x: 640 + side * d, z: 50, alt: 0, vx: 0, target: b, retarget: 99, evade: 0 });
    f.setState('idle');
    for (let i = 0; i < 180; i++) {
      hold(); assert.ok(f.waitsTurn(b)); game.update(1 / 60);
      assert.notEqual(f.state, 'attack', d + ' off: struck out of turn, ' + f.move?.id);
    }
    const off = Math.abs(f.x - 640);
    assert.ok(off > 85 && off < 140, 'from ' + d + ' it came to ' + off.toFixed(1));
    g.clearMove(); g.setState('idle');
    assert.ok(!f.waitsTurn(b), 'one attacks, and it still waits');
    b.startMove(game.MOVES[0], true);
    assert.ok(!f.waitsTurn(b), 'the boss is not one of those it waits for');
    assert.ok(!f.waitsTurn(g), 'it waits for no turn at another than the boss');
  }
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
  for (const seed of [7, 8, 9, 10]) {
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
  // A boss's first round is its strongest: it wins about four of five with 8 (97 of 120). So on until it has won
  // one and lost one: 36 rounds are all its own once in two thousand
  const most = 36;
  for (const count of [2, 4, 8]) {
    let wins = 0, rounds = 0;
    while (rounds < most && (!wins || wins === rounds)) {
      const seed = ++rounds;
      const game = boss(count, { seed: seed * 104 }), b = bossOf(game);
      for (let i = 0; i < 60 * 300 && !game.roundOver; i++) game.update(1 / 60);
      assert.ok(game.roundOver, count + ' fighters, seed ' + seed + ': no end in five minutes');
      if (b.alive) wins++;
    }
    assert.ok(wins > 0 && wins < rounds, count + ' fighters: ' + wins + ' of ' + rounds);
  }
});
