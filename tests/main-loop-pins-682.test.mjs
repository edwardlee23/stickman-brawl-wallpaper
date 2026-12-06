// Pins the knockout replay's hold on the steps and on clicks, and three main-loop numbers, which
// could each change with every other test green (issue #682): the steps left in a frame when the
// replay starts are not run, a click during the replay does nothing, settings sent again
// unchanged keep broken props broken, LERP_JUMP is 60 and teammates spread front to back at 0.08.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Loads the wallpaper with a frame driver, the window's listeners and, as window.__in, the
// internals these tests read
function load(search = '?count=2&mode=ffa', properties) {
  const listeners = {};
  let next = null;
  const { game, window } = loadMain({
    search, properties, random: null,
    window: { addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Math, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
    expose: 'window.__in = { replay, takeBefore, renderBetween, update, STEP, copyJoints };',
  });
  return { game, inn: window.__in, we: window.wallpaperPropertyListener, listeners, frame: now => next(now) };
}
// Holds every standing fighter in a long flinch, so nobody attacks and the round never ends by itself
const hold = game => { for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0 }); };

// A 300% fight with Knockout replay on, knocked out after 3 s and run until the tail has at most
// 20 steps left; returns it with the time of its last frame
// (a settings change ends a replay, so every setting comes at load)
function knockedOut(properties = {}) {
  const w = load('?count=2&mode=ffa&seed=7&speed=3', { knockoutreplay: { value: true }, ...properties });
  let t = 0;
  for (let i = 0; i < 180; i++) { hold(w.game); w.frame(t += 1000 / 60); }
  const f = w.game.fighters[1];
  f.hp = 0; f.ko(0, -40);
  for (let n = 0; !(w.inn.replay.phase === 'tail' && w.inn.replay.tail <= 20); n++) {
    assert.ok(n < 600, 'the tail did not start');
    hold(w.game); w.frame(t += 1000 / 60);
  }
  return { ...w, t };
}

test('the replay starts on the last step recorded, even when a long frame at 300% has steps left (#682)', () => {
  const w = knockedOut();
  const { replay } = w.inn;
  // A 250 ms frame (capped at 0.2 s): 36 steps at 300%, more than the tail has left
  hold(w.game); w.frame(w.t + 250);
  assert.equal(replay.phase, 'play', 'the replay did not start');
  const rec = replay.buf[replay.buf.length - 1];
  w.game.fighters.forEach((f, k) => {
    const r = rec.fighters[k];
    assert.equal(f.time, r.time, `fighter ${k + 1} ran on past the last recorded step`);
    for (const j in r.V) {
      assert.equal(f.V1[j].x, r.V[j].x, `fighter ${k + 1}'s ${j} is not where the replay ends`);
      assert.equal(f.V1[j].y, r.V[j].y, `fighter ${k + 1}'s ${j} is not where the replay ends`);
    }
  });
});

test('a click during the replay leaves the live fighters and the effects alone (#682)', () => {
  const w = knockedOut({ clickblast: { value: true } });
  let t = w.t;
  for (let n = 0; w.inn.replay.phase !== 'play'; n++) { assert.ok(n < 600); hold(w.game); w.frame(t += 1000 / 60); }
  hold(w.game); w.frame(t += 1000 / 60);
  assert.equal(w.inn.replay.phase, 'play');
  const a = w.game.fighters[0], c = a.bodyPoint();
  // The click lands on the standing fighter, where render() last drew it
  const S = 720 / 540;
  const before = { x: a.x, state: a.state, vx: a.vx }, fxs = w.game.fx.length;
  for (const fn of w.listeners.pointerdown ?? []) fn({ clientX: c.x * S, clientY: c.y * S, button: 0, timeStamp: 100000 });
  assert.deepEqual({ x: a.x, state: a.state, vx: a.vx }, before, 'the click moved the live fighter');
  assert.equal(w.game.fx.length, fxs, 'the click added effects');
});

test('Props sent again unchanged keep broken props broken and cracked ones cracked (#682)', () => {
  const w = load('?count=2&mode=ffa&seed=3', { props: { value: true } });
  const { props } = w.game;
  assert.ok(props.length >= 2, 'no props were laid out');
  const n = props.length;
  w.game.breakProp(props[0], 1);
  props[0].hp = 1;
  const kept = props.slice();
  w.we.applyUserProperties({ props: { value: true } });
  assert.equal(props.length, n - 1, 'a broken prop came back');
  assert.deepEqual(props, kept, 'the props were laid out again');
  assert.equal(props[0].hp, 1, 'a cracked prop was mended');
});

// Draws a fighter half way through a step that moved every joint d units right; returns how far
// its hip was drawn from where the step started
function drawnHalfWay(d) {
  const w = load();
  const f = w.game.fighters[0];
  const A = w.inn.copyJoints(f.V || f.joints()), B = {};
  for (const k in A) B[k] = { x: A[k].x + d, y: A[k].y };
  f.V0 = A; f.V1 = f.V = B;
  w.inn.renderBetween(0.5);
  return f.V.hip.x - A.hip.x;
}

test('a body that moved up to 60 units in a step is drawn on the way, one that moved more where it is (LERP_JUMP, #682)', () => {
  assert.ok(Math.abs(drawnHalfWay(55) - 27.5) < 1e-9, 'a 55-unit move was not drawn half way');
  assert.ok(Math.abs(drawnHalfWay(59.9) - 29.95) < 1e-9, 'a 59.9-unit move was not drawn half way');
  assert.ok(Math.abs(drawnHalfWay(60.5) - 60.5) < 1e-9, 'a 60.5-unit jump was drawn on the way');
  assert.ok(Math.abs(drawnHalfWay(90) - 90) < 1e-9, 'a 90-unit jump was drawn on the way');
});

test('teammates standing together spread front to back by 0.08 of their overlap each step (#682)', () => {
  const w = load('?count=4&mode=teams&seed=1');
  const fs = w.game.fighters;
  const a = fs[0], b = fs.find(f => f !== a && f.team === a.team);
  assert.ok(b, 'no teammate');
  fs.forEach((f, i) => Object.assign(f, { x: 1100 - i * 60, z: 60, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 999 }));
  Object.assign(a, { x: 400, z: 50 }); Object.assign(b, { x: 410, z: 54 });
  const dz0 = b.z - a.z;
  w.inn.update(w.inn.STEP);
  // dz 4 of 10: each moves (10 - 4) * 0.08 = 0.48 away from the other
  assert.ok(Math.abs(b.z - a.z - dz0 - 0.96) < 0.02, `spread ${(b.z - a.z - dz0).toFixed(3)} front to back, want 0.96`);
});
