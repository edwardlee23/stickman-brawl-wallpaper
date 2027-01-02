// Whoever is hit shakes while the hit stop lasts (#1165): drawn only, so a seed gives the fight it gave without;
// gone as the stop ends; feet, walls and ledges hold it; and all that goes with the body goes along.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

const DT = 1 / 60;
const v = (value) => ({ value });
// Loads the wallpaper with its real frame loop on a clock of its own
function start({ search = '?count=2&mode=ffa', properties = {}, ...more } = {}) {
  let next = null, t = 0;
  const loaded = loadMain({
    search, properties: { items: v(false), reducemotion: v(false), ...properties },
    globals: { performance: { now: () => t }, requestAnimationFrame: (cb) => { next = cb; } },
    expose: 'window.__in = { get freeze() { return freeze; }, get stop() { return stop; }, get paused() { return paused; }, setFreezeGap, hitStop, shaken, JOLT_MOST, joltOf, snapJoints, clonePose, platforms };', ...more,
  });
  return { ...loaded, IN: loaded.window.__in, frame: (ms = 1000 / 60) => next(t += ms), set: (p) => loaded.window.wallpaperPropertyListener.applyUserProperties(p) };
}
// Nobody shakes: the fight and the picture as they were
const WITHOUT = (src) => {
  const from = 'if (D && f.jolt &&';
  assert.ok(src.includes(from));
  return src.replace(from, 'if (false && f.jolt &&');
};
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const copy = (J) => Object.fromEntries(Object.entries(J).map(([k, p]) => [k, { x: p.x, y: p.y }]));

for (const [name, search, properties] of [
  ['six fighters', '?count=6&mode=ffa', {}],
  ['ledges, items, props and main styles', '?count=10&mode=ffa', { signaturestyles: v(true), platforms: v(true), movingplatforms: v(true), items: v(true), props: v(true) }],
]) {
  test('a seed gives the same fight, step for step, with and without the shake: ' + name, () => {
    const run = (patch) => {
      const { game, context, frame, IN } = start({ search: search + '&seed=7', properties, patch, seed: 7, entrance: true }), out = [];
      let shaken = 0;
      for (let i = 0; i < 1500; i++) {
        if (i % 500 === 499) game.newRound();
        frame();
        if (IN.freeze > 0) shaken += game.fighters.filter((f) => f.V !== f.V1).length;
        out.push(JSON.stringify([context.__seed, game.roundOver, game.stats, IN.freeze,
          game.fighters.map((f) => [f.state, f.st, f.move?.id, f.x, f.z, f.alt, f.vx, f.va, f.rot, f.rotV, f.hp, f.facing, f.cool, f.pose, f.rag ? f.rag.pts : f.W, f.V1]),
          game.shots.map((s) => [s.x, s.y]), game.items.map((it) => [it.kind, it.x, it.alt]), game.fx.length]));
      }
      return { out, shaken };
    };
    const on = run(), without = run(WITHOUT);
    assert.ok(on.shaken > without.shaken + 20, 'bodies shake: ' + on.shaken + ', ' + without.shaken);
    assert.equal(on.out.findIndex((s, i) => s !== without.out[i]), -1, 'the fights part');
  });
}

// Two fighters standing, the second dist ahead of the first, which is about to strike with the move id. Frames are
// drawn at 240 Hz until the strike lands; then returns the two
function hit(loaded, id, { dist = 40, x = 600, face = 1, place = () => {} } = {}) {
  const { game, IN, frame } = loaded, m = game.MOVE_BY[id];
  game.newRound();
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { z: 20, cool: 99, retarget: 99, evade: 0 });
  a.x = x; b.x = x + dist * face; a.facing = face; b.facing = -face; a.target = b; b.target = a; b.hp = b.maxHp = 1e6;
  place(a, b);
  a.startMove(m, true); a.st = m.wind - DT / 2; a.pose = IN.clonePose(m.W); IN.snapJoints(a);
  for (let i = 0; i < 60 && !a.hitDone; i++) { Object.assign(b, { cool: 99, evade: 0 }); IN.setFreezeGap(0); frame(1000 / 240); }
  assert.ok(a.hitDone && IN.freeze > 0 && b.jolt > 0, id + ' lands, with a hit stop');
  return [a, b];
}
// The offsets of the joints of f from where the step left them, in each frame of the stop
function stop({ IN, frame }, f, each = () => {}) {
  const off = [], from = copy(f.V1);
  while (IN.freeze > 0) {
    assert.deepEqual(copy(f.V1), from, 'each frame is shaken from where the step left the body, not from the last frame');
    off.push(Object.fromEntries(Object.keys(f.V).map((k) => [k, { x: f.V[k].x - f.V1[k].x, y: f.V[k].y - f.V1[k].y }])));
    each();
    frame(1000 / 240);
    assert.ok(off.length < 99);
  }
  return off.slice(1);   // The first is drawn on the way into the step
}
const most = (off, k, c) => Math.max(...off.map((o) => Math.abs(o[k][c])));

test('one on the ground shakes sideways over feet that stay put, less and less, and not once the stop is over', () => {
  const loaded = start(), { IN, frame } = loaded, [a, b] = hit(loaded, 'hook');
  const still = copy(a.V1), off = stop(loaded, b, () => { if (a.V === a.V1) assert.deepEqual(copy(a.V), still, 'the striker stays still'); });
  assert.ok(off.length > 5);
  for (const o of off) for (const k in o) assert.equal(o[k].y, 0, k + ' goes sideways only');
  assert.ok(most(off, 'head', 'x') > 1.5 && most(off, 'head', 'x') <= IN.JOLT_MOST, 'the head by ' + most(off, 'head', 'x'));
  assert.ok(most(off, 'fF', 'x') < 1e-9 || most(off, 'fB', 'x') < 1e-9);
  assert.ok(Math.max(most(off, 'fF', 'x'), most(off, 'fB', 'x')) < 0.5, 'the feet stay');
  assert.ok(Math.abs(most(off, 'head', 'x') - most(off, 'sh', 'x')) < 1e-9, 'from halfway up it moves in one piece');
  assert.ok(off.some((o) => o.head.x > 0) && off.some((o) => o.head.x < 0), 'to both sides');
  const third = Math.floor(off.length / 3);
  assert.ok(most(off.slice(-third), 'head', 'x') < most(off.slice(0, third), 'head', 'x') / 2, 'it fades');
  assert.equal(IN.freeze, 0);
  if (b.jolt) assert.equal(b.V, b.V1, 'a frame before the next step draws it where it is');
  frame(1000 / 60);
  assert.equal(b.jolt, 0);
});

test('one in the air shakes up and down', () => {
  const loaded = start(), [, b] = hit(loaded, 'hook', { place: (a, e) => { for (const f of [a, e]) { f.alt = 60; f.va = 60; } } });
  const off = stop(loaded, b);
  for (const o of off) for (const k in o) { assert.ok(Math.abs(o[k].x) < 1e-9); assert.ok(Math.abs(o[k].y - o.hip.y) < 1e-9, 'in one piece'); }
  assert.ok(off.some((o) => o.hip.y > 0.5) && off.some((o) => o.hip.y < -0.5));
});

test('a heavier hit shakes more, up to a limit, which a knockout has, and Reduce motion makes it smaller', () => {
  const loaded = start(), { IN, game, set } = loaded;
  assert.ok(IN.joltOf(3) > 2 && IN.joltOf(10) > IN.joltOf(3) + 2 && IN.joltOf(99) === IN.JOLT_MOST);
  const size = (id, place) => { const [, b] = hit(loaded, id, { place }); return [b.jolt, most(stop(loaded, b), 'head', 'x'), b]; };
  const [jab] = size('jab'), [over] = size('overhand');
  assert.ok(over > jab, jab + ' and ' + over);
  const [ko, by, dead] = size('jab', (a, b) => { b.hp = 0.1; });
  assert.equal(dead.state, 'ko');
  assert.equal(ko, IN.JOLT_MOST);
  assert.ok(by > 4 && by <= IN.JOLT_MOST, 'the body knocked out by ' + by);
  const f = game.fighters[0]; f.jolt = 5;
  const V = copy(f.V1), full = IN.shaken(f, V, 1, 0).head.x - V.head.x;
  set({ reducemotion: v(true) });
  const g = game.fighters[0]; g.jolt = 5;
  const calm = IN.shaken(f, V, 1, 0).head.x - V.head.x;
  assert.ok(Math.abs(full - 5) < 1e-9 && Math.abs(calm - 3) < 1e-9, full + ' and ' + calm);
});

test('no body is shaken through a wall, a ledge or the top of the screen', () => {
  const loaded = start(), { game, IN } = loaded, f = game.fighters[0];
  const base = () => { game.update(DT); f.jolt = 7; return copy(f.V); };
  const times = [0, 0.005, 0.0114, 0.017, 0.0227, 0.03, 0.045];
  const moved = (V, by) => Object.fromEntries(Object.entries(V).map(([k, p]) => [k, { x: p.x + (by.x || 0), y: p.y + (by.y || 0) }]));
  const V = base(), xs = Object.values(V).map((p) => p.x).concat(V.head.x), gy = game.groundY(f.z);
  // At either wall: whatever was inside stays there, and it still shakes the other way
  for (const [by, side] of [[2 - Math.min(...xs), -1], [game.worldW - 2 - Math.max(...xs), 1]]) {
    const at = moved(V, { x: by });
    let out = 0;
    for (const t of times) for (const p of Object.values(IN.shaken(f, at, 1, t))) { assert.ok(p.x >= -1e-9 && p.x <= game.worldW + 1e-9, p.x); }
    for (const t of times) out = Math.max(out, -side * (IN.shaken(f, at, 1, t).head.x - at.head.x));
    assert.ok(out > 5, 'it shakes away from the wall');
    // One that leans past the wall already goes no farther, and is not pushed in
    const past = moved(at, { x: side * 5 });
    for (const t of times) {
      const by = side * (IN.shaken(f, past, 1, t).head.x - past.head.x), free = side * (IN.shaken(f, V, 1, t).head.x - V.head.x);
      assert.ok(Math.abs(by - Math.min(0, free)) < 1e-9, by + ' of ' + free);
    }
  }
  // Over the floor by less than it is shaken, and with its head near the top of the screen
  const low = (J) => Math.max(...Object.values(J).map((p) => p.y)), high = (J) => J.head.y - game.L.head;
  const near = moved(V, { y: gy - 4 - low(V) }), up = moved(V, { y: 1 - high(V) });
  for (const t of times) {
    assert.ok(low(IN.shaken(f, near, 1, t)) <= gy + 1e-9);
    assert.ok(high(IN.shaken(f, up, 1, t)) >= -1e-9);
  }
  assert.ok(times.some((t) => low(IN.shaken(f, near, 1, t)) > gy - 0.5) && times.some((t) => high(IN.shaken(f, up, 1, t)) < 0.5));
  const over = moved(V, { y: -5 - high(V) });
  for (const t of times) assert.ok(high(IN.shaken(f, over, 1, t)) >= -5 - 1e-9);
  // Standing on a ledge it goes sideways
  const stand = { x0: V.hip.x - 80, x1: V.hip.x + 80, y: gy - 100 }, on = moved(V, { y: stand.y - low(V) }), alt = f.alt;
  IN.platforms.push(stand); f.alt = 100;
  for (const t of times) { const S = IN.shaken(f, on, 1, t); for (const k in S) assert.equal(S[k].y, on[k].y); }
  IN.platforms.pop(); f.alt = alt;
  // Under a ledge
  const mid = moved(V, { y: -30 }), q = { x0: V.hip.x - 80, x1: V.hip.x + 80, y: high(mid) - 8.5 };
  IN.platforms.push(q);
  for (const t of times) assert.ok(high(IN.shaken(f, mid, 1, t)) >= q.y + 6.5 - 1e-9);
  assert.ok(times.some((t) => high(IN.shaken(f, mid, 1, t)) < q.y + 6.6));
  IN.platforms.pop();
});

test('the health bar goes with the body', () => {
  let rects = [];
  const plain = stubContext(), ctx = new Proxy({}, { get: (_, k) => (k === 'fillRect' ? (...a) => { rects.push(a); } : plain[k]), set: () => true });
  const loaded = start({ ctx, properties: { showhealth: v(true) } }), { frame, IN } = loaded, [, b] = hit(loaded, 'hook');
  let n = 0;
  rects = [];
  frame(1000 / 240);
  while (IN.freeze > 0) {
    const bars = rects.filter((r) => r[2] === 26 && r[3] === 2.5);
    assert.ok(bars.some((r) => Math.abs(r[0] + 13 - b.V.head.x) < 1e-9 && Math.abs(r[1] + 20.5 - b.V.head.y) < 1e-9));
    if (far(b.V.head, b.V1.head) > 1) n++;
    rects = []; frame(1000 / 240);
  }
  assert.ok(n > 2);
});

test('a paused wallpaper redrawn by a changed setting keeps the body where it was drawn (#424)', () => {
  const loaded = start(), { frame, window, set, IN } = loaded, [, b] = hit(loaded, 'hook');
  for (let i = 0; i < 4; i++) frame(1000 / 240);
  const at = copy(b.V);
  assert.ok(far(b.V.head, b.V1.head) > 0.1);
  window.wallpaperPropertyListener.setPaused(true);
  for (const on of [true, false]) { set({ showhealth: v(on) }); frame(); frame(500); assert.deepEqual(copy(b.V), at); }
  assert.ok(IN.freeze > 0);
});

test('a hit whose stop is refused does not shake, nor in a stop that comes later', () => {
  const loaded = start(), { game, IN, frame } = loaded, [, b] = hit(loaded, 'hook');
  while (IN.freeze > 0) frame(1000 / 240);
  IN.setFreezeGap(9);
  game.update(DT);
  b.jolt = 7;   // As of a hit in the last step, refused; then a click stops the fight
  while (IN.stop > 0) { IN.setFreezeGap(9); frame(1000 / 60); }
  b.jolt = 7; IN.setFreezeGap(0); IN.hitStop(0.09);
  frame(1000 / 240); frame(1000 / 240);
  assert.ok(IN.freeze > 0);
  assert.equal(b.V, b.V1);
});
