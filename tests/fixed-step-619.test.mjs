// The fight runs on a true fixed time step with an accumulator, and its random numbers come
// from a generator of its own seeded by ?seed= (issue #619). The same seed must give the same
// fight whatever the display's refresh rate and whatever the Speed: every frame interval and
// Speed hands game time to the same steps, so each step ends with the fighters in the same
// places, and the knockouts and winners are the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source } from './load-main.mjs';

const STEP_ANCHOR = 'setFreezeGap(freezeGap - dt);';
const GAME_SECONDS = 180;

// Runs ?seed=<seed> through the real frame loop, frames every `ms` milliseconds at Speed
// `speed` (1 is 100%), until two rounds have ended, or GAME_SECONDS of game time have been stepped.
// Returns the rounds: for each, the state after each step of the fight, up to and including the
// step that ended it, and whether that step was reached.
// Two fighters and seed 215 end the first two rounds in 28 and 25 s of game time. A change to the
// fight can make them longer: GAME_SECONDS leaves room, and the run stops at the second round's end.
// The win banner counts real time (#472), and the steps run on under it, so at another Speed
// another number of steps runs before the next round (4.5 s of game time at 100%, 13.5 s at 300%).
// Each round is still the same fight whatever the Speed: newRound() seeds every one (#856)
function run({ seed = 215, ms = 1000 / 60, speed = 1, count = 2 } = {}) {
  let next = null;
  const rounds = [];
  let arr = null, cur = null, steps = 0;
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa&seed=' + seed, random: null,
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
    patch: src => {
      assert.ok(src.includes(STEP_ANCHOR), 'main.js no longer has ' + STEP_ANCHOR);
      return src.replace(STEP_ANCHOR, () => STEP_ANCHOR + ' window.__step();');
    },
    expose: 'window.__in = { get roundOver() { return roundOver; } };',
    window: {
      __step() {
        steps++;
        if (game.fighters !== arr) { arr = game.fighters; cur = { steps: [], ended: false, winners: null, ko: 0 }; rounds.push(cur); }
        if (cur.ended) return;
        const over = window.__in.roundOver;
        cur.steps.push(arr.map(f => [f.id, f.state, f.alive, f.hp, f.x, f.z, f.alt].join(':')).join('|'));
        if (over) {
          cur.ended = true;
          cur.winners = arr.filter(f => f.alive).map(f => f.id).join(',');
          cur.ko = arr.filter(f => !f.alive).length;
        }
      },
    },
    properties: { gamespeed: { value: speed * 100 } },
  });
  assert.equal(game.cfg.speed, speed);
  let t = 0;
  while (steps < GAME_SECONDS * 60 && !rounds[1]?.ended) next(t += ms);
  return rounds;
}

// Both runs' rounds, compared one by one: the same steps, knockouts and winners. Both must have
// finished two, so that a round after a win banner is compared whole (#856)
function same(a, b, what) {
  for (let i = 0; i < 2; i++) {
    const x = a[i], y = b[i];
    assert.ok(x && y, what + ': round ' + (i + 1) + ' never started in ' + GAME_SECONDS + ' s');
    const m = Math.min(x.steps.length, y.steps.length);
    for (let k = 0; k < m; k++) assert.equal(y.steps[k], x.steps[k], what + ': round ' + (i + 1) + ', step ' + (k + 1) + ' differs');
    assert.ok(x.ended && y.ended, what + ': round ' + (i + 1) + ' did not finish in ' + GAME_SECONDS + ' s');
    assert.equal(y.steps.length, x.steps.length, what + ': round ' + (i + 1) + ' ended on another step');
    assert.equal(y.winners, x.winners, what + ': round ' + (i + 1) + ' has other winners');
    assert.equal(y.ko, x.ko, what + ': round ' + (i + 1) + ' has other knockouts');
  }
}

test('a seed plays the same fight at 30, 60, 144 and 240 Hz and at 25% and 300% Speed (#619)', () => {
  const ref = run();
  assert.ok(ref.filter(r => r.ended).every(r => r.ko > 0 && r.winners), 'a round ended with no knockout or no winner');
  for (const hz of [30, 144, 240]) same(ref, run({ ms: 1000 / hz }), hz + ' Hz');
  for (const speed of [0.25, 3]) same(ref, run({ speed }), (speed * 100) + '% Speed');
});

test('another seed plays another fight, and the same seed the same one again (#619)', () => {
  const a = run({ seed: 7 }), b = run({ seed: 7 }), c = run({ seed: 8 });
  const text = r => JSON.stringify(r);
  assert.ok(text(b) === text(a), 'the same seed played another fight');
  assert.ok(text(c[0].steps) !== text(a[0].steps), 'seeds 7 and 8 played the same first round');
});

// At 240 Hz most frames hold no step: the bodies are drawn between the last two steps, by the
// share of a step the frame is behind the fight, so they move on every frame
test('at 240 Hz the bodies are drawn between the last two steps, moving on frames without a step (#619)', () => {
  let next = null;
  const { game } = loadMain({
    search: '?count=2&mode=ffa&seed=7', random: null,
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
  });
  let t = 0, between = 0;
  for (let i = 0; i < 240 * 10; i++) {
    next(t += 1000 / 240);
    for (const f of game.fighters) {
      const A = f.V0, B = f.V1, D = f.V;
      if (!A || !B || !D || D === B || f.jolt) continue;   // One just hit shakes on top of it (#1165)
      for (const k of ['hip', 'head', 'hF']) {
        for (const c of ['x', 'y']) {
          const lo = Math.min(A[k][c], B[k][c]) - 1e-9, hi = Math.max(A[k][c], B[k][c]) + 1e-9;
          assert.ok(D[k][c] >= lo && D[k][c] <= hi, `frame ${i}: ${k}.${c} drawn at ${D[k][c]}, outside ${lo}..${hi}`);
        }
      }
      if (Math.abs(D.hip.x - B.hip.x) > 1e-6) between++;
    }
  }
  assert.ok(between > 1000, 'only ' + between + ' fighter frames were drawn between steps');
});

test('?seed= takes a whole number from 0 to 4294967295; any other value seeds from the clock (#619)', () => {
  const seed = s => loadMain({ search: '?count=2&seed=' + s, random: null }).game.seed;
  assert.equal(seed('28'), 28);
  assert.equal(seed('%2028%20'), 28);
  assert.equal(seed('0'), 0);
  assert.equal(seed('4294967295'), 4294967295);
  for (const s of ['4294967296', '-1', '1e3', '0x10', '2.5', 'abc', '']) {
    const v = seed(s);
    assert.ok(Number.isInteger(v) && v >= 0 && v <= 4294967295, s + ' gave ' + v);
    assert.notEqual(v, Number(s), s + ' was taken as given');
  }
});

test('main.js never calls Math.random (#619)', () => {
  assert.ok(!source.includes('Math.random'), 'main.js still uses Math.random');
});
