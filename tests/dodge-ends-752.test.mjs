// evade, the time left of a dodge, counted down only while the fighter was idle, so a fighter
// struck in the middle of a long dodge (a sidestep from a far shot) had the rest of it when it was
// back on its feet, and stood rooted until it ran out (issue #752). Being hit, launched, thrown,
// frozen or knocked down, or falling, ends the dodge. A jump, a block or a move of its own does not:
// the dodge's time runs on through it (issue #786).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const DODGE = 1.83;   // A fireball's sidestep from 700 away

// a dodging on the floor, its enemy b lying 600 away
function dodging() {
  const { game } = loadMain({ search: '?count=2&mode=ffa', seed: 752 });
  const [a, b] = game.fighters;
  const held = { z: 50, alt: 0, va: 0, vx: 0, vz: 0, st: 0, hp: 1000, cool: 999, retarget: 999, dash: 0, standoff: 0, subFrom: null };
  Object.assign(a, held, { x: 300, state: 'idle', facing: 1, target: b, evade: DODGE });
  Object.assign(b, held, { x: 900, state: 'down', downDur: 999, facing: -1, target: a, evade: 0 });
  a.W = a.joints(); b.W = b.joints();
  return { game, a, b };
}
const jab = game => game.MOVES.find(m => m.id === 'jab');
const strike = (game, a, b, o) => a.takeHit(b, jab(game), 'body', a.bodyPoint(), o);

const CUTS = {
  hit: ({ game, a, b }) => strike(game, a, b, { hold: true }),
  launched: ({ game, a, b }) => strike(game, a, b, { launch: { vx: -200, va: 400 } }),
  splat: ({ game, a, b }) => { a.x = 40; strike(game, a, b, { launch: { vx: -900, va: 300 } }); },
  frozen: ({ game, a, b }) => strike(game, a, b, { freeze: 0.5 }),
  fall: ({ a }) => a.knockDown(1, 0.3),
  thrown: ({ game, a, b }) => {
    Object.assign(b, { x: a.x + 30, state: 'idle' });
    b.W = b.joints();
    b.startMove(game.MOVES.find(m => m.id === 'suplex'), true);
  },
  air: ({ a }) => { a.alt = 120; },   // Its ledge is gone from under it
};
for (const [state, cut] of Object.entries(CUTS)) {
  test(`a fighter whose dodge is cut short has none left back on its feet: ${state} (#752)`, () => {
    const w = dodging(), { game, a } = w;
    cut(w);
    let seen = a.state === state, t = 0;
    for (; t < 6 && !(seen && a.state === 'idle'); t += DT) { game.update(DT); if (a.state === state) seen = true; }
    assert.ok(seen, 'it never was ' + state);
    assert.equal(a.state, 'idle', 'it never got back on its feet');
    assert.ok(a.evade <= 0, `${a.evade.toFixed(2)} s of the dodge left`);
  });
}

test('a fighter knocked down in a dodge walks as soon as one that was not dodging (#752)', () => {
  const walkAfter = evade => {
    const { game, a, b } = dodging();
    Object.assign(b, { state: 'hit', dur: 999 });
    a.evade = evade;
    a.knockDown(1, 0.3);
    for (let t = 0; t < 6 && a.state !== 'idle'; t += DT) game.update(DT);
    const x = a.x;
    let t = 0;
    for (; t < 3 && Math.abs(a.x - x) < 10; t += DT) game.update(DT);
    return t;
  };
  assert.equal(walkAfter(DODGE), walkAfter(0));
});

// What a fighter does of its own in a dodge, which leaves the dodge on
const PAUSES = {
  jump: ({ a }) => { a.va = 560; a.alt = 1; a.setState('air'); },
  block: ({ a }) => { a.setState('block'); a.dur = 0.5; },
  jab: ({ game, a }) => a.startMove(jab(game), true),
};
// The seconds from the start of act until a, with evade left of a dodge, is idle again (back), and
// until it has walked 1 px from there (walk)
function pause(act, evade) {
  const w = dodging(), { game, a, b } = w;
  Object.assign(b, { state: 'hit', dur: 999 });   // One to walk to
  a.evade = evade;
  act(w);
  assert.notEqual(a.state, 'idle');
  let t = 0;
  for (; t < 6 && a.state !== 'idle'; t += DT) game.update(DT);
  assert.equal(a.state, 'idle', 'it never was idle again');
  Object.assign(a, { cool: 999, nextMove: jab(game), vx: 0 });
  const back = t, x = a.x;
  for (; t < 6 && Math.abs(a.x - x) < 1; t += DT) game.update(DT);
  return { back, walk: t };
}
for (const [name, act] of Object.entries(PAUSES)) {
  test(`a dodge runs on through a ${name}: the fighter walks at once when its time has passed, else at its end (#786)`, () => {
    const free = pause(act, 0);
    const over = pause(act, free.back - 0.1), left = pause(act, DODGE);
    assert.ok(free.back < DODGE - 0.2, 'the ' + name + ' outlasts the dodge');
    assert.deepEqual(over, free);
    const late = left.walk - (DODGE + free.walk - free.back);
    assert.ok(Math.abs(late) <= 2 * DT, `it walked ${late.toFixed(2)} s after the dodge's end`);
  });
}

test('a dodge that nothing interrupts runs its full time (#752)', () => {
  const { a } = dodging();
  let t = 0;
  // Stepped as an idle fighter alone, and never with a random jump
  for (; t < 3 && a.evade > 0; t += DT) { a.update(DT); assert.equal(a.state, 'idle'); }
  assert.ok(Math.abs(t - DODGE) <= 2 * DT, 'the dodge took ' + t.toFixed(2) + ' s');
});
