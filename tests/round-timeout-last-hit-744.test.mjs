// The round time-out counts 150 real seconds from the last time a hit took health (issue #744).
// Counted from the round's start, it cut every healthy round short at 25% to 35% Speed, where
// the 50 to 70 s of game time a round takes are 200 to 280 real seconds. A round in which
// nobody is hurt still ends after 150 real seconds at any Speed (#533, also covered by
// round-timeout-real-time.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const FRAME = 1 / 60;
const EXPOSE = 'window.__in = { get roundTime() { return roundTime; }, setRoundTime };';

// Drawing plays no part in the time-out and takes most of the time, so no frame is drawn
const DRAW = '  try { render(); }\n';
function noDraw(source) {
  assert.ok(source.includes(DRAW), 'main.js no longer draws a frame with ' + DRAW.trim());
  return source.replace(DRAW, '  try {}\n');
}
// The real frame loop on a fake clock, 60 Hz unless hz says otherwise: step() runs one frame.
// props: settings by their key in project.json
function load(props, speed, { seed = 1, hz = 60 } = {}) {
  let next = null;
  const l = loadMain({ search: '?count=2&mode=ffa', seed, look: false, expose: EXPOSE, patch: noDraw,
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } } });
  const values = Object.entries({ gamespeed: speed, ...props }).map(([k, value]) => [k, { value }]);
  l.window.wallpaperPropertyListener.applyUserProperties(Object.fromEntries(values));
  let n = 0;
  return { game: l.game, inner: l.window.__in, step: () => next(++n * 1000 / hz) };
}

// Frames at 20 Hz: the fight runs the same fixed steps as at 60 (#619)
for (const [name, props] of [
  ['6 fighters', { fightercount: 6 }],
  ['16 fighters', { fightercount: 16 }],
  ['8 in teams', { fightercount: 8, gamemode: 'teams' }],
  ['Survival', { fightercount: 6, roundrules: 'survival' }],
  ['Ladder', { fightercount: 6, roundrules: 'ladder' }],
  ['Tournament', { fightercount: 6, roundrules: 'tournament' }],
  ['6 fighters with Items', { fightercount: 6, items: true }],
]) {
  test(`at 25% Speed a round ends with a result, not a time-out: ${name} (#744)`, () => {
    for (const seed of [1, 2]) {
      const hz = 20, { game, step } = load(props, 25, { seed, hz });
      const first = game.fighters[0];
      let i = 0;
      for (; i < 1200 * hz && !game.roundOver; i++) {
        step();
        assert.equal(game.fighters[0], first, `seed ${seed}: the round was dropped after ${(i / hz).toFixed(0)} s`);
      }
      assert.ok(game.roundOver, `seed ${seed}: the round did not end within 1200 s`);
      assert.ok(i > 150 * hz || props.roundrules === 'tournament', `seed ${seed}: over after ${i / hz} s, which tests nothing`);
    }
  });
}

test('every loss of health in a fight restarts the time-out, and nothing else does (#744)', () => {
  const kinds = new Set();
  for (const props of [{ fightercount: 6, items: true }, { fightercount: 8, gamemode: 'teams' }]) {
    for (const seed of [1, 2]) {
      const { game, inner } = load(props, 100, { seed });
      for (let i = 0; i < 60 * 60; i++) {
        const list = game.fighters, hp = list.map(f => f.hp), blocked = game.stats.blocked, throws = game.stats.throws;
        const hits = { ...game.stats.hits };
        inner.setRoundTime(1);
        game.update(1 / 60, 0);
        if (game.fighters !== list) continue;   // A new round starts the clock itself
        const hurt = list.some((f, j) => f.hp < hp[j]);
        // A heart picked up in the same step as a hit can hide the loss, so a hit counts too
        const hit = game.stats.throws > throws || game.stats.blocked > blocked || Object.keys(game.stats.hits).some(k => game.stats.hits[k] !== hits[k]);
        if (hurt) assert.equal(inner.roundTime, 0, `${JSON.stringify(props)} seed ${seed} step ${i}: health was taken and the clock ran on`);
        else if (!hit) assert.equal(inner.roundTime, 1, `${JSON.stringify(props)} seed ${seed} step ${i}: the clock restarted with nobody hurt`);
        if (hurt) {
          if (game.stats.blocked > blocked) kinds.add('blocked');
          if (game.stats.throws > throws) kinds.add('throw');
          for (const k in game.stats.hits) if (game.stats.hits[k] !== hits[k]) kinds.add(game.MOVE_BY[k]?.type ?? 'strike');
        }
      }
    }
  }
  for (const k of ['blocked', 'throw', 'strike', 'beam', 'blast']) assert.ok(kinds.has(k), `no ${k} in these fights: ${[...kinds]}`);
});

// Real seconds until the round gives way to a new one, nobody in the bout able to attack.
// each(s, l) runs before every frame, s seconds in.
function stalled(props, speed, each = () => {}) {
  const l = load(props, speed);
  const { game, step } = l;
  const hold = () => { for (const f of game.fighters) if (f.alive && f.state !== 'wait') Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 }); };
  hold(); step();
  const first = game.fighters[0];
  let i = 0;
  for (; i < 400 / FRAME && game.fighters[0] === first; i++) { hold(); each(i * FRAME, l); step(); }
  assert.notEqual(game.fighters[0], first, 'no new round within 400 s');
  return i * FRAME;
}

for (const speed of [25, 100]) {
  test(`a round stalled after a hit ends 150 real seconds after that hit at ${speed}% Speed (#744)`, () => {
    let done = false;
    const s = stalled({ fightercount: 2 }, speed, (t, { game }) => {
      if (done || t < 100) return;
      done = true;
      const [a, b] = game.fighters;
      b.takeHit(a, game.MOVE_BY.jab, 'body', b.bodyPoint(), {});
    });
    assert.ok(Math.abs(s - 250) < 0.2, `the round timed out after ${s.toFixed(2)} s`);
  });
}

test('hearts picked up in a stalled round do not put off its time-out (#744)', () => {
  let healed = 0;
  const s = stalled({ fightercount: 2, items: true }, 100, (t, { game }) => {
    const f = game.fighters[0];
    if (f.hp > 50) healed++;
    f.hp = 50;
    if (!game.items.some(it => it.kind === 'heart')) game.spawnItem('heart', f.x);
    for (const it of game.items) if (it.kind === 'heart') Object.assign(it, { x: f.x, z: f.z, alt: 0, va: 0 });
  });
  assert.ok(healed > 5, `only ${healed} hearts were picked up`);
  assert.ok(Math.abs(s - 150) < 0.2, `the round timed out after ${s.toFixed(2)} s`);
});

for (const rules of ['ladder', 'tournament']) {
  test(`a stalled ${rules} bout times out after 150 s with fighters waiting (#744)`, () => {
    const s = stalled({ fightercount: 6, roundrules: rules }, 25, (t, { game }) => {
      assert.equal(game.fighters.filter(f => f.state === 'wait').length, 4);
    });
    assert.ok(Math.abs(s - 150) < 0.2, `the round timed out after ${s.toFixed(2)} s`);
  });
}
