// Runs main.js in a node:vm sandbox and checks that a hit stop pauses the fight
// for as long as asked, not for whole substeps (issue #122): it spends exactly the
// game time asked, and the fixed steps run on from there (#619). The steps run up to
// one step ahead of the frame, so the game time a frame range spends is the time it
// hands over plus what the accumulator held before, less what it holds after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source, mulberry32 } from './load-main.mjs';

// A copy of main.js that adds up, in window.__upd, the game time update() simulates,
// and exposes hitStop as window.__hitStop
const UPDATE_ANCHOR = 'function update(dt, real = dt) {';
assert.ok(source.includes(UPDATE_ANCHOR), 'anchor not found in main.js');
const count = src => src.replace(UPDATE_ANCHOR, UPDATE_ANCHOR + ' window.__upd += dt;');

// Loads the wallpaper with a seeded Math.random and returns its debug hook, a
// function that runs one animation frame at the given time in ms, hitStop, and
// the game time simulated so far
function load(search, seed = 1) {
  const stub = new Proxy(function () {}, { get: () => stub, set: () => true, apply: () => stub });
  let next = null;
  const { window } = loadMain({
    search, ctx: stub, random: mulberry32(seed), window: { __upd: 0 },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
    patch: count, expose: 'window.__hitStop = hitStop; window.__acc = () => acc;',
  });
  return { game: window.__stickmanBrawl, frame: now => next(now), hitStop: t => window.__hitStop(t), upd: () => window.__upd, acc: () => window.__acc() };
}

// Holds every fighter in a long flinch, so nobody attacks and no other hit stop starts
function hold(game) {
  for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0, hp: 1e6 });
  game.shots.length = 0;
}

// Asks for a hit stop of `t` seconds and returns the game time it paused over
// `frames` frames at `fps` and 100% speed
function paused(t, fps, frames = 30) {
  const { game, frame, hitStop, upd, acc } = load('?count=2');
  const ms = 1000 / fps;
  let now = ms;
  hold(game); frame(now);
  const u0 = upd(), a0 = acc();
  hitStop(t);
  for (let i = 0; i < frames; i++) { hold(game); frame(now += ms); }
  return frames / fps + a0 - acc() - (upd() - u0);
}

for (const [t, fps] of [[0.035, 60], [0.09, 60], [0.035, 30], [0.07, 144]]) {
  test(`a ${t} s hit stop at ${fps} fps pauses ${t} s of game time`, () => {
    const p = paused(t, fps);
    assert.ok(Math.abs(p - t) <= 0.002, `paused ${p.toFixed(4)} s instead of ${t} s`);
  });
}

// A fight in which nobody attacks, run frame by frame at 60 fps (issue #1163): run() runs it for secs
// seconds of real time and returns how much game time it paused in them, and ko() knocks the last
// fighter still up out with a jab
function still(search) {
  const { game, frame, hitStop, upd, acc } = load(search);
  let now = 0;
  const run = secs => {
    const u0 = upd(), a0 = acc(), n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) { hold(game); frame(now += 1000 / 60); }
    return n / 60 + a0 - acc() - (upd() - u0);
  };
  const ko = () => {
    const [a] = game.fighters, e = game.fighters.findLast(f => f.alive);
    e.takeHit(a, game.MOVE_BY.jab, 'body', e.bodyPoint(), { dmg: 1e9 });
    assert.ok(!e.alive, 'the jab knocked it out');
  };
  run(1 / 60);
  return { game, run, ko, hitStop };
}
const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 0.002, `${what} paused ${got.toFixed(4)} s instead of ${want} s`);

test('a knockout pauses the fight for 0.16 s in the gap of an earlier hit, where a plain hit does not', () => {
  for (const before of [0.035, 0.09]) {
    const { run, ko, hitStop } = still('?count=6&mode=ffa');
    hitStop(before);
    near(run(0.2), before, 'the earlier hit');
    hitStop(0.09);
    near(run(0.1), 0, 'a plain hit in the gap');
    ko();
    near(run(0.3), 0.16, 'the knockout');
    hitStop(0.09);
    near(run(0.3), 0, 'a plain hit in the gap of the knockout');
  }
});

test('a bigger hit inside a running hit stop lengthens it', () => {
  const { run, hitStop } = still('?count=2&mode=ffa');
  hitStop(0.035); hitStop(0.09);
  near(run(0.2), 0.09, 'the two');
});

test('knockouts close together do not add up to a long freeze', () => {
  // Half a second of fight between two of their stops
  for (const [gap, want] of [[0.45, 0], [0.55, 0.16]]) {
    const { run, ko } = still('?count=6&mode=ffa');
    ko(); near(run(0.16 + gap), 0.16, 'the first knockout');
    ko(); near(run(0.3), want, `a knockout ${gap} s after it`);
  }
  const { run, ko } = still('?count=16&mode=ffa');
  // One every 0.05 s of fight, none while it is paused, as no step is taken then
  let frozen = 0;
  for (let i = 0; i < 14; i++) {
    ko();
    for (let fought = 0; fought < 0.045;) { const p = run(1 / 60); frozen += p; fought += 1 / 60 - p; }
  }
  assert.ok(frozen <= 0.33, `14 knockouts in 0.7 s of fight paused ${frozen.toFixed(2)} s`);
});

test('under Slow-motion finish the knockout that ends a round has no hit stop in the gap either (#495)', () => {
  // At a quarter of the speed 0.3 s of real time hold 0.075 s of game time: what is not spent is the slow motion's
  for (const [slow, want] of [[false, 0.16], [true, 0.225]]) {
    const { game, run, ko, hitStop } = still('?count=2&mode=ffa');
    game.cfg.slowmo = slow;
    hitStop(0.035); run(0.1);
    ko(); game.checkRound(0, 0);   // The round is judged in the step of the knockout
    near(run(0.3), want, `slow motion ${slow}`);
  }
});
