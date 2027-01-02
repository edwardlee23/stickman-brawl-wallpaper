// The last two of a round that began with more press each other (issue #1168): their waits run four times as
// fast, they rush in from afar, and they pick moves that reach from where they stand, after a moment in which
// neither starts a move. Duels, and the rules tuned or played as one, stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext, lcg } from './load-main.mjs';

const DT = 1 / 60, PACE = 4, FACE_OFF = 2;
const v = value => ({ value });
// state.fixed: what Math.random gives while it is set
function load({ count = 3, mode = 'ffa', rules = 'normal', props = {} } = {}) {
  const rnd = lcg(5), state = { fixed: null };
  const w = loadMain({ search: '', ctx: stubContext(), random: () => state.fixed ?? rnd(), look: false,
    properties: { gamemode: v(mode), fightercount: v(count), roundrules: v(rules), ...props },
    expose: 'window.__in = { get lastTwo() { return lastTwo; } };' });
  return { game: w.game, state, last: () => w.window.__in.lastTwo };
}
// Takes fighters out of the fight, and has the round judged
function out(game, ...fs) {
  for (const f of fs) { f.W ??= f.joints(); f.hp = 0; f.ko(0, 0); }
  game.checkRound(0);
}
// The last two of three, or a duel from the start, d apart on the floor: a ready to strike with move id
// queued, b standing where it is. Neither is held by the moment they face each other
function pair(d, { id = 'cross', count = 3, ...o } = {}) {
  const w = load({ count, ...o }), { game } = w, [a, b, c] = game.fighters;
  if (c) out(game, c);
  const m = id && [...game.MOVES, ...game.SUPER].find(x => x.id === id);
  Object.assign(a, { state: 'idle', x: 400, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, cool: 0, retarget: 99, target: b, nextMove: m, dash: 0, evade: 0 });
  Object.assign(b, { state: 'hit', x: 400 + d, z: 50, alt: 0, vx: 0, vz: 0, facing: -1, st: 0, dur: 99, cool: 99, retarget: 99, target: a });
  for (const f of [a, b]) f.W = f.joints();
  w.state.fixed = 0.5;   // No jump, dash or standoff at random
  return { ...w, a, b, m };
}
const near = (x, y, what) => assert.ok(Math.abs(x - y) < 1e-9, what + ': ' + x + ', not ' + y);

test('two left of more press each other, until the next round', () => {
  const { game, last } = load({ count: 4 }), [a, b, c, d] = game.fighters;
  game.checkRound(0);
  assert.equal(last(), false, 'with four');
  out(game, d);
  assert.equal(last(), false, 'with three');
  out(game, c);
  assert.equal(last(), true, 'with two');
  out(game, b);
  assert.ok(game.roundOver && a.alive);
  game.newRound(true);
  assert.equal(last(), false, 'in the next round');
});

test('a side each left in teams press each other too, two teammates do not', () => {
  const { game, last } = load({ count: 4, mode: 'teams', rules: 'king' });   // Plays as Normal in teams
  const red = game.fighters.filter(f => f.team === 0), blue = game.fighters.filter(f => f.team === 1);
  out(game, red[0]);
  assert.equal(last(), false, 'two against one');
  out(game, blue[0]);
  assert.equal(last(), true);
  const two = load({ count: 4, mode: 'teams' });
  out(two.game, ...two.game.fighters.filter(f => f.team === 0));
  assert.ok(two.game.roundOver);
  assert.equal(two.last(), false, 'the winners');
});

test('only under rules that play a round of more down to two', () => {
  for (const [rules, want] of [['normal', true], ['survival', true], ['king', false], ['boss', false], ['ladder', false], ['tournament', false]]) {
    const { game, last } = load({ rules });
    if (rules === 'ladder' || rules === 'tournament') game.checkRound(0);
    else out(game, game.fighters.find(f => !f.king && !f.boss));
    assert.equal(last(), want, rules);
  }
  const duel = load({ count: 2 });
  duel.game.checkRound(0);
  assert.equal(duel.last(), false, 'a duel from the start');
});

test('first neither starts a move for a moment, and that only once', () => {
  const { game } = load(), [a, b, c] = game.fighters;
  a.cool = 0.1; b.cool = 3;
  out(game, c);
  assert.equal(a.cool, FACE_OFF);
  assert.equal(b.cool, 3, 'a longer wait was cut short');
  a.cool = 0;
  game.checkRound(0);
  assert.equal(a.cool, 0);
});

test('their waits run PRESS_PACE times as fast: between moves, in a standoff, on the floor', () => {
  for (const [count, pace] of [[3, PACE], [2, 1]]) {
    const { a } = pair(40, { count });
    Object.assign(a, { cool: 1, standoff: 1, standoffD: 100 });
    a.update(DT);
    near(a.cool, 1 - DT * pace, count + ' fighters, wait');
    near(a.standoff, 1 - DT * pace, count + ' fighters, standoff');
    a.setState('down'); a.downDur = 1;
    let n = 0;
    while (a.state === 'down' && n < 120) { a.update(DT); n++; }
    assert.ok(Math.abs(n * DT - 1 / pace) < 1.5 * DT, count + ' fighters, on the floor for ' + n * DT);
  }
});

test('from afar they rush in as soon as they are ready, and only then', () => {
  const rushes = (o, set = {}) => { const { a, b, m } = pair(120, o); Object.assign(a, set.a); Object.assign(b, set.b); if (set.b) b.W = b.joints(); a.update(DT); return a.rushing === true && a.dash > 0 && !!m; };
  assert.equal(rushes({}), true);
  assert.equal(rushes({ count: 2 }), false, 'in a duel');
  assert.equal(rushes({}, { a: { cool: 1 } }), false, 'before its wait is over');
  assert.equal(rushes({}, { a: { standoff: 1, standoffD: 100 } }), false, 'in a standoff, closing in');
  assert.equal(rushes({}, { b: { invis: true } }), false, 'at one that cannot be hit');
  assert.equal(rushes({}, { b: { alt: 200 } }), false, 'at one over its reach');
  // The last steps it walks: a rush is for more than 15 to go
  const reach = pair(0).m.range[1];
  for (const [gap, want] of [[14, false], [17, true]]) {
    const { a } = pair(reach + gap);
    a.update(DT);
    assert.equal(a.dash > 0, want, gap + ' to go');
  }
});

test('they do not leap about on the floor, but still after one in the air', () => {
  const leaps = (count, alt) => {
    const { a, b, state } = pair(60, { count });
    a.cool = 1; b.alt = alt; b.state = alt ? 'launched' : 'hit'; b.W = b.joints();
    state.fixed = 0.001;
    a.update(DT);
    return a.state === 'air';
  };
  assert.equal(leaps(2, 0), true, 'a duel');
  assert.equal(leaps(3, 0), false);
  assert.equal(leaps(3, 150), true);
});

test('they pick a move that reaches from where they stand', () => {
  const far = (count, d) => {
    const { a, state } = pair(d, { id: null, count });
    let n = 0;
    for (let i = 0; i < 40; i++) {
      Object.assign(a, { x: 400, vx: 0, dash: 0, standoff: 0, cool: 9, nextMove: null, state: 'idle' });
      state.fixed = (i + 0.5) / 40;
      a.update(DT);
      if (d < a.nextMove.range[0] || d > a.nextMove.range[1]) n++;
    }
    return n;
  };
  for (const d of [30, 180]) {
    assert.equal(far(3, d), 0, d + ' apart');
    assert.ok(far(2, d) > 5, 'a duel picks by weight alone, ' + d + ' apart');
  }
});
