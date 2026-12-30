// A fighter thrown to death is out once nobody with health is left to fight, not when it lands
// (issue #784): a throw takes the health at once and the knockout waits for the landing, so a
// thrower knocked out in between left the falling fighter to win the round with no health.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load(count, mode, rules) {
  const { game, window } = loadMain({ search: '?count=' + count + '&mode=' + mode, look: false,
    expose: 'window.__in = { get winner() { return roundWinner; } };',
    properties: { roundrules: { value: rules } } });
  return { game, inner: window.__in };
}
const GRABS = load(2, 'ffa', 'normal').game.MOVES.filter(m => m.grab && !m.holds).map(m => m.id);   // A clinch throws nobody (#1117)
const inBout = game => game.fighters.filter(f => f.alive && f.state !== 'wait');
const steps = (game, n) => { for (let i = 0; i < n; i++) game.update(1 / 60); };

// Throws b to death with the grab id by a; everyone else in the bout is held still, far away
function throwToDeath(game, a, b, id) {
  for (const f of inBout(game)) Object.assign(f, { x: 60, z: 50, alt: 0, vx: 0, vz: 0, va: 0, state: 'hit', st: 0, dur: 999 });
  Object.assign(a, { x: 600, facing: 1, state: 'idle', hp: 3 });
  Object.assign(b, { x: 618, facing: -1, hp: 3 });
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(game.MOVE_BY[id], true);
  a.applyGrab(b);
  steps(game, 3);
  assert.ok(b.hp <= 0 && b.alive, id + ': the thrown fighter is not falling without health');
  assert.ok(a.alive && !game.roundOver, id + ': the round ended before the landing with the thrower standing');
}
// A fatal hit on a, credited to b, as a shot b threw earlier lands it
function shotDown(game, a, b) {
  a.takeHit({ facing: -1, owner: b }, game.MOVE_BY.jab, 'body', a.bodyPoint(), { dmg: 50, unblockable: true });
  assert.ok(!a.alive, 'the hit did not knock the thrower out');
  game.update(1 / 60);
}

for (const [mode, rules] of [['ffa', 'normal'], ['ffa', 'king'], ['ffa', 'survival'], ['teams', 'normal'], ['ffa', 'tournament']]) {
  test(`${mode}, ${rules}: a fighter falling without health does not win when its thrower goes down (#784)`, () => {
    for (const id of GRABS) {
      const { game } = load(2, mode, rules);
      const [a, b] = game.fighters, list = game.fighters, bracket = game.tournament;
      throwToDeath(game, a, b, id);
      shotDown(game, a, b);
      assert.ok(game.roundOver, id + ': the round goes on');
      for (let i = 0; i < 600 && game.fighters === list; i++) {
        assert.equal(game.winnerText, 'DRAW', id);
        assert.deepEqual([...game.score.wins], [0, 0], id + ': a point for a draw');
        if (bracket) assert.equal(bracket.champion, null, id);
        game.update(1 / 60);
      }
      assert.notEqual(game.fighters, list, id + ': no new round');
      assert.ok(!b.alive, id + ': the thrown fighter was never knocked out');
      if (bracket) assert.equal(game.tournament, bracket, id + ': the match is not fought again');
    }
  });
}

test('somebody with health left still wins, not the one falling (#784)', () => {
  for (const id of GRABS) {
    for (const [count, mode, text] of [[3, 'ffa', '#3 WINS!'], [4, 'teams', 'BLUE WINS!']]) {
      const { game, inner } = load(count, mode, 'normal');
      const [a, b, c, d] = game.fighters, left = mode === 'ffa' ? c : d;
      if (mode === 'teams') { c.W = c.joints(); c.hp = 0; c.ko(0, 0); }
      throwToDeath(game, a, b, id);
      shotDown(game, a, b);
      steps(game, 200);
      assert.equal(game.winnerText, text, id);
      assert.equal(inner.winner, left, id + ': the falling fighter is the winner');
      assert.equal(game.score.wins[mode === 'ffa' ? 2 : 1], 1, id);
    }
  }
});

test('Ladder: a thrower down before its victim lands is a double knockout (#784)', () => {
  for (const id of GRABS) {
    for (const waiting of [1, 2]) {
      const { game } = load(2 + waiting, 'ffa', 'ladder');
      const [a, b] = inBout(game), rest = game.fighters.filter(f => f.state === 'wait');
      throwToDeath(game, a, b, id);
      assert.ok(rest.every(f => f.state === 'wait'), id + ': the next stepped in before the landing');
      shotDown(game, a, b);
      if (waiting === 1) {
        assert.equal(game.roundOver && game.winnerText, 'DRAW', id + ': one left waiting has nobody to fight');
        assert.equal(rest[0].state, 'wait', id);
      } else {
        assert.ok(!game.roundOver, id + ': the round ended with two waiting');
        assert.ok(rest.every(f => f.state !== 'wait'), id + ': the next two did not both step in');
      }
    }
  }
});
