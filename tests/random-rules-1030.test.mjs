// Round rules: Random (issue #1030) draws a rule from the round's own numbers and holds it for a stretch
// of decided rounds, a Tournament until its champion. Nothing of one rule may be left for the next, and
// a fixed rule plays as it did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const RULES = ['normal', 'king', 'boss', 'ladder', 'survival', 'tournament'];
const LENGTH = { normal: 2, king: 2, boss: 2, ladder: 2, survival: 3 };
const v = value => ({ value });

// The game with Random on, from a seed of the fight's own generator
function load(seed, { mode = 'ffa', count = 4, rules = 'random' } = {}) {
  const { game, window } = loadMain({ search: '?mode=' + mode + '&count=' + count + '&seed=' + seed, random: null, look: false,
    expose: 'window.__in = { get rule() { return rule; }, get left() { return roundsLeft; }, get time() { return roundTime; }, blow() { setRoundTime(0); }, explode };', properties: { roundrules: v(rules) } });
  return { game, M: window.__in, set: p => window.wallpaperPropertyListener.applyUserProperties(p) };
}
const standing = game => game.fighters.filter(f => f.alive && f.state !== 'wait');
const knockOut = f => { f.hp = 0; f.state = 'ko'; };
// Ends the round: the side of the fighter win picks of those in the bout wins it, or nobody does
function end(game, win = bout => bout[0]) {
  const w = win(standing(game));
  for (const f of game.fighters) if (f !== w && !(w && game.cfg.mode !== 'ffa' && f.team === w.team)) knockOut(f);
  game.checkRound(0);
  assert.ok(game.roundOver, 'the round goes on');
  game.checkRound(5);
}
const draw = game => end(game, () => null);
const timeOut = game => { const was = game.fighters; game.checkRound(151); assert.notEqual(game.fighters, was, 'no new round'); };
// The rule of each of the next n rounds, in stretches: [rule, rounds, champion of its bracket]
function stretches(w, n, finish = end) {
  const list = [];
  let bracket = null;
  for (let i = 0; i < n; i++) {
    const { rule } = w.M;
    const { tournament } = w.game;
    // A bracket ends its stretch, so one after another would be two stretches of one rule
    if (list.at(-1)?.[0] !== rule || tournament !== bracket) list.push([rule, 0]);
    bracket = tournament;
    list.at(-1)[1]++;
    finish(w.game);
  }
  return list;
}
// A game at the first round of a stretch of the rule, which is not the first of the session
function at(rule, opts) {
  for (let seed = 1; seed < 40; seed++) {
    const w = load(seed, opts);
    let last = w.M.rule;
    for (let i = 0; i < 12; i++) {
      end(w.game);
      if (w.M.rule === rule && last !== rule) return w;
      last = w.M.rule;
    }
  }
  throw new Error('no stretch of ' + rule);
}

test('Random draws every rule, none twice running, each for its stretch of rounds', () => {
  const firsts = new Set(), drawn = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const list = stretches(load(seed), 20);
    firsts.add(list[0][0]);
    for (const [i, [rule, rounds]] of list.entries()) {
      drawn.add(rule);
      if (i) assert.notEqual(rule, list[i - 1][0], 'seed ' + seed);
      // Four fighters meet in three matches. The run may stop within the last stretch
      const want = LENGTH[rule] ?? 3;
      if (i < list.length - 1) assert.equal(rounds, want, 'seed ' + seed + ': ' + rule);
      else assert.ok(rounds <= want);
    }
  }
  assert.deepEqual([...drawn].sort(), [...RULES].sort());
  // The round behind the settings of a start was never played, so its rule, Normal, may come first too
  assert.deepEqual([...firsts].sort(), [...RULES].sort());
});

test('Random draws the same rules from the same seed', () => {
  assert.deepEqual(stretches(load(7), 20), stretches(load(7), 20));
  assert.notDeepEqual(stretches(load(7), 20), stretches(load(8), 20));
});

test('a fixed rule played before Random was chosen is not the first it draws', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const w = load(seed, { rules: 'king' });
    end(w.game);
    w.game.update(1 / 60);
    w.set({ roundrules: v('random') });
    assert.notEqual(w.M.rule, 'king');
  }
});

test('Random chosen again draws again, and does not go on with the stretch it was turned off in', () => {
  for (const rule of ['king', 'survival']) {
    const w = at(rule);
    w.set({ roundrules: v('ladder') });
    w.game.update(1 / 60);
    w.set({ roundrules: v('random') });
    assert.notEqual(w.M.rule, 'ladder');
  }
});

test('a time-out plays its round again, and a draw counts as a round', () => {
  for (const rule of Object.keys(LENGTH)) {
    const w = at(rule);
    for (let i = 0; i < LENGTH[rule]; i++) {
      assert.equal(w.M.rule, rule, 'round ' + (i + 1));
      timeOut(w.game);
      assert.equal(w.M.rule, rule, 'after a time-out in round ' + (i + 1));
      draw(w.game);
    }
    assert.notEqual(w.M.rule, rule);
  }
});

test('a tournament goes on to its champion, across a time-out and a draw', () => {
  const { game, M } = at('tournament'), cup = game.tournament;
  assert.ok(cup.rounds.flat().every(m => m.w === null), 'a new bracket');
  for (let i = 0; i < 3; i++) {
    timeOut(game); draw(game);
    assert.equal(M.rule, 'tournament'); assert.equal(game.tournament, cup); assert.equal(cup.champion, null);
    end(game);
  }
  assert.notEqual(cup.champion, null);
  assert.notEqual(M.rule, 'tournament');
  assert.equal(game.tournament, null);
});

test('every round is that of its own rule: no boss, king, queue, bracket or wound of the one before is left', () => {
  const pairs = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const { game, M } = load(seed);
    let last = null;
    for (let i = 0; i < 14; i++) {
      const { rule } = M, all = game.fighters, why = 'seed ' + seed + ': ' + rule + ' after ' + last;
      const boss = all.filter(f => f.boss), king = all.filter(f => f.king), duel = rule === 'ladder' || rule === 'tournament';
      assert.equal(boss.length, rule === 'boss' ? 1 : 0, why);
      assert.equal(king.length, rule === 'king' ? 1 : 0, why);
      assert.equal(all.filter(f => f.state === 'wait').length, duel ? 2 : 0, why);
      assert.equal(!!game.tournament, rule === 'tournament', why);
      if (rule !== last) for (const f of all) assert.equal(f.hp, f.maxHp, why + ': a wound');
      // Whom they go after, and whom a bomb hurts: all but its thrower's side in a Boss round, anyone in the others
      const [lead] = [...boss, ...king], [by, other] = standing(game).filter(f => f !== lead);
      if (lead) assert.equal(game.pickTarget(by), lead, why);
      if (duel) assert.equal(game.pickTarget(by), other, why);
      if (last && last !== rule) pairs.add(last + ' ' + rule);
      if (i % 3 === 0 && other) {
        for (const f of all) { f.x = 400; f.z = 50; f.W = f.joints(); }
        M.explode({ kind: 'bomb', x: 390, z: 50, alt: 0, by });
        assert.equal(other.hp < other.maxHp, rule !== 'boss', why + ': a bomb');
      }
      last = rule;
      // Two left standing: over in a Boss round, where they are on one side, and in no other
      if (rule !== 'boss') {
        for (const f of standing(game).slice(2)) knockOut(f);
        game.checkRound(0);
        assert.ok(!game.roundOver, why + ': over with two left');
      }
      const w = standing(game)[0];
      w.hp = 0.4 * w.maxHp;
      end(game, () => w);
      if (rule === 'survival' && M.rule === rule) assert.equal(game.fighters[w.id].hp, 40, why + ': the wound is kept within the stretch');
    }
  }
  assert.ok(pairs.size >= 25, 'only ' + pairs.size + ' changes of rule seen');
});

test('a Boss stretch starts with a boss other than the last winner, at full strength', () => {
  let seen = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { game, M } = load(seed, { count: 3 });
    let last = null, was = null, hp = null;
    for (let i = 0; i < 30; i++) {
      const boss = game.fighters.find(f => f.boss);
      if (boss && was !== 'boss') {
        hp ??= boss.hp;
        assert.equal(boss.hp, hp, 'worn by the wins of the stretch before');
        if (last !== null) { seen++; assert.notEqual(boss.id, last); }
      }
      was = M.rule;
      end(game, bout => boss ?? bout[0]);
      if (boss) { last = boss.id; if (M.rule === 'boss') assert.equal(game.fighters.find(f => f.boss).id, last, 'a boss that wins stays'); }
    }
  }
  assert.ok(seen > 10, seen + ' later Boss stretches');
});

test('in teams Random takes turns between Normal and Survival', () => {
  for (const mode of ['teams', 'teams4']) {
    const list = stretches(load(3, { mode, count: 8 }), 11).slice(0, -1);
    assert.ok(list.length >= 4);
    for (const [i, [rule, rounds]] of list.entries()) {
      assert.equal(rounds, LENGTH[rule]);
      if (i) assert.deepEqual([rule, list[i - 1][0]].sort(), ['normal', 'survival']);
    }
  }
});

test('a settings change keeps the stretch where its rule fits, and draws again where it does not', () => {
  for (const rule of RULES) {
    const w = at(rule);
    w.set({ fightercount: v(5) });
    assert.equal(w.M.rule, rule);
    w.set({ roundrules: v('random') });
    assert.equal(w.M.rule, rule);
    w.set({ gamemode: v('teams') });
    if (rule === 'normal' || rule === 'survival') assert.equal(w.M.rule, rule);
    else assert.ok(['normal', 'survival'].includes(w.M.rule));
    w.set({ gamemode: v('ffa'), roundrules: v('ladder') });
    assert.equal(w.M.rule, 'ladder');
  }
});

test('a decided round counts also when a settings change cuts its banner short', () => {
  const w = at('king');
  for (const f of w.game.fighters.slice(1)) knockOut(f);
  w.game.checkRound(0);
  w.set({ fightercount: v(5) });
  assert.equal(w.M.rule, 'king');
  end(w.game);
  assert.notEqual(w.M.rule, 'king');
});

test('a settings change just as a blow lands, or in the replay of the last one, draws no rule played already (#1064)', () => {
  // A blow sets the round's time-out back to 0, and the last one of a round leaves it there
  for (let seed = 1; seed <= 40; seed++) {
    const w = load(seed);
    while (w.M.left !== 1) end(w.game);
    const { rule } = w.M;
    w.game.update(1 / 60);
    w.M.blow();
    for (const f of w.game.fighters.slice()) if (f !== standing(w.game)[0]) knockOut(f);
    w.game.checkRound(0);
    assert.ok(w.game.roundOver && w.M.time === 0);
    w.set({ fightercount: v(5) });
    assert.notEqual(w.M.rule, rule, 'seed ' + seed);
    const k = load(seed, { rules: 'king' });
    k.game.update(1 / 60);
    k.M.blow();
    k.set({ roundrules: v('random') });
    assert.notEqual(k.M.rule, 'king', 'seed ' + seed + ': after a blow in mid-round');
  }
});
