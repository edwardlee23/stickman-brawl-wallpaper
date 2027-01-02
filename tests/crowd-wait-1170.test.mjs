// In a big crowd three or more stood on one spot for about half of the time (issue #1170), most of them on the way
// to targets elsewhere. Now one fighter at a time goes in to a target in a crowd: the others hold off where they
// have room, still start the specials that reach from there, and pick another target, or go in, after a while.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value }), DT = 1 / 60;
const crowd = (count, props = {}, random = 0.9) => loadMain({ random, look: false, properties: { fightercount: v(count), gamemode: v('ffa'), ...props } }).game;
// Puts f at x in the middle of the floor's depth, standing, with target t
function put(f, x, t, more = {}) {
  f.setState('idle');
  Object.assign(f, { x, z: 50, alt: 0, vx: 0, vz: 0, va: 0, evade: 0, dash: 0, standoff: 0, cool: 9, retarget: 9, waited: 0, target: t, hp: 1000, ...more });
}
// Seven or more fighters: me at 400 going for t at 400 + d, by at t + 20, and the rest far off at the right wall
function scene({ count = 7, d = 110, props, random } = {}) {
  const game = crowd(count, props, random), [me, t, by, ...rest] = game.fighters;
  const place = () => {
    put(t, 400 + d, by); put(by, 400 + d + 20, t);
    for (const o of rest) put(o, 940, t);
  };
  put(me, 400, t); place();
  return { game, me, t, by, rest, place };
}

// Both of the issue's numbers from the same fights. The share is that of 4 minutes each, whose first rounds are
// the fullest: over 10 minutes it was 44% before and is 28% now
test('with 16 fighters, three or more are on one spot for less than a third of the time, and nobody holds off for good', () => {
  let knots = 0, n = 0, waits = 0, longest = 0;
  for (const seed of [21, 22]) {
    const { game } = loadMain({ search: '?seed=' + seed + '&count=16&mode=ffa', random: null, look: false });
    const held = new Map();   // By fighter: its target, and for how long it has held off from it without a move
    for (let i = 0; i < 60 * 60 * 4; i++) {
      game.update(DT);
      if (game.roundOver) { held.clear(); continue; }
      const up = game.fighters.filter(f => f.alive && f.state !== 'down');
      n++;
      if (up.some(f => up.filter(o => Math.abs(o.x - f.x) <= 30 && Math.abs(o.alt - f.alt) <= 60).length >= 3)) knots++;
      for (const f of game.fighters) {
        const h = held.get(f);
        if (f.state !== 'idle' || h?.target !== f.target) held.set(f, { target: f.target, t: 0 });
        else if (f.target?.alive && f.waitsTurn(f.target)) { waits++; longest = Math.max(longest, h.t += DT); }
      }
    }
  }
  assert.ok(knots / n < 1 / 3, (100 * knots / n).toFixed(1) + '% of the time');
  assert.ok(waits > 1000, 'fighters held off in ' + waits + ' steps');
  assert.ok(longest < 3, 'one held off for ' + longest.toFixed(1) + ' s');
});

test('in a crowd one waits while another stands at its target and nearer, and only then', () => {
  const { me, t, by, rest } = scene({ count: 8 });
  assert.ok(me.waitsTurn(t));
  const is = (waits, what) => assert.equal(me.waitsTurn(t), waits, what);
  by.target = rest[0]; is(true, 'whomever the other one fights');
  for (const [x, waits] of [[t.x + 49, true], [t.x + 51, false], [t.x - 49, true], [t.x - 51, false]]) { by.x = x; is(waits, 'the other at ' + (x - t.x)); }
  me.x = t.x - 30; by.x = t.x + 31; is(false, 'the nearer one goes in');
  by.x = t.x + 29; is(true, 'the farther one waits');
  me.x = 400; by.x = t.x + 20;
  for (const state of ['down', 'ko', 'wait']) { by.setState(state); is(false, state); by.setState('idle'); }
  by.alt = 61; is(false, 'overhead'); by.alt = 59; is(true, 'in a low jump');
  t.alt = by.alt = 200; is(true, 'both on a ledge'); t.alt = by.alt = 0;
  rest[0].setState('ko'); is(true, 'seven left');
  for (const state of ['ko', 'wait']) { rest[1].setState(state); is(false, 'six left are no crowd: ' + state); }
});

test('a boss and a king are gone for as before', () => {
  for (const mark of ['boss', 'king']) {
    const { me, t } = scene();
    t[mark] = true;
    assert.ok(!me.waitsTurn(t), 'at the ' + mark);
    t[mark] = false; me[mark] = true;
    assert.ok(!me.waitsTurn(t), 'the ' + mark + ' itself');
  }
});

test('one that has waited picks another target, or goes in when there is no other', () => {
  for (const alone of [false, true]) {
    const { game, me, t, rest, place } = scene({ props: alone ? { gamemode: v('teams') } : {} });
    if (alone) for (const f of game.fighters) f.team = f === t ? 1 : 0;
    let steps = 0;
    // With the rest after me, t would stay the best target but for the wait
    const step = () => { place(); for (const o of rest) o.target = me; game.update(DT); };
    for (; me.target === t && me.waitsTurn(t) && steps < 600; steps++) step();
    assert.ok(Math.abs(steps - 150) <= 2, 'it held off for ' + steps + ' steps');
    step();
    assert.equal(me.target === t, alone);
    if (!alone) { assert.ok(me.waited < 0.1, 'its wait for the new one starts over'); continue; }
    assert.ok(!me.waitsTurn(t), 'it goes in');
    me.startMove(game.MOVES[0]); me.setState('idle');
    assert.ok(me.waitsTurn(t), 'after its move it waits again');
  }
});

test('one that waits starts no strike, but a special that reaches from the ring', () => {
  for (const [id, d, starts, count = 7] of [['jab', 0, false], ['jab', 0, true, 6], ['ice', 92, true], ['ice', 88, false], ['ice', 88, true, 6]]) {
    const { game, me, t, place } = scene({ d, count });
    const move = [...game.MOVES, ...game.MAGIC].find(m => m.id === id);
    assert.ok(move, id);
    if (!d) me.x = t.x - (move.range[0] + move.range[1]) / 2;   // In the middle of its range
    Object.assign(me, { nextMove: move, cool: 0 });
    place(); game.update(DT);
    assert.equal(me.state === 'attack', starts, id + ' from ' + d + ' with ' + count);
  }
});

test('in a crowd one that waits or rests steps off one beside it, and goes on to its target with none there', () => {
  const cases = [
    { does: 'rests', off: true }, { does: 'waits', off: true }, { does: 'rests', none: true }, { does: 'waits', none: true },
    { does: 'rests', overhead: true }, { does: 'is ready' }, { does: 'rests', count: 6 },
    { does: 'is ready', lies: true, off: true }, { does: 'rests', farther: true, off: true },
  ];
  for (const side of [-1, 1]) for (const c of cases) {
    const { game, me, t, by, rest } = scene({ count: c.count });
    put(me, 480, t);
    for (let i = 0; i < 20; i++) {
      put(t, 480 + side * 200, by); put(by, 480 + side * (c.does === 'waits' ? 220 : 300), t);
      if (c.lies) { t.setState('down'); t.downDur = 9; }
      for (const o of rest) put(o, 480 - side * 440, t);
      if (!c.none) put(rest[0], 480 + side * 30, t, { alt: c.overhead ? 200 : 0 });
      if (c.farther) put(rest[1], 480 - side * 70, t);   // Another on its other side, but not as near
      Object.assign(me, { nextMove: game.MOVES[0], evade: 0, dash: 0, standoff: 0, cool: c.does === 'rests' ? 9 : 0 });
      assert.equal(me.waitsTurn(t), c.does === 'waits');
      game.update(DT);
    }
    const went = (me.x - 480) * side;
    assert.equal(me.waited > 0, c.does === 'waits');
    assert.ok(c.off ? went < -5 : went > 5, JSON.stringify(c) + ' went ' + went.toFixed(1));
  }
});
