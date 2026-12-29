// Pins fight tuning that could change with every other test green (issue #551): knockback,
// the knockout fling, the over-the-shoulder throw, walking to an item, the sidestep's braking,
// standoff circling and spacing, jumps, the stride, the thrown victim's pose, the strike's hit
// window, the dive and wall-run kick's hit pad, the clones' reach, the wall-run climb and kick,
// and how long a combo holds its target. Each test fails when its value changes by half.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
// Loads a fight with Math.random fixed at state.fixed while that is set, seeded otherwise.
// Every fighter flinches on the floor at the far right, out of the way, until a test moves it.
function load({ props = {}, count = 2 } = {}) {
  const rnd = lcg(551), state = { fixed: null };
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa', random: () => state.fixed ?? rnd(),
    properties: { platforms: { value: false }, items: { value: false }, ...props },
    expose: 'window.__in = { seekItem, DOWN, items };',
  });
  for (const s of Object.keys(game.cfg.styles)) game.cfg.styles[s] = true;
  for (const [i, f] of game.fighters.entries()) {
    Object.assign(f, { x: 900 - i * 5, z: 60, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1000,
      cool: 999, retarget: 999, evade: 0, dash: 0, standoff: 0, move: null, md: null });
    f.W = f.joints();
  }
  return { game, state, inn: window.__in, a: game.fighters[0], e: game.fighters[1] };
}
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, what + ': ' + v.toFixed(3) + ', want ' + want + ' +- ' + tol);
// a idle at x facing e at x + d on the same depth, both fresh
function face(w, x, d) {
  Object.assign(w.a, { x, z: 60, facing: Math.sign(d), state: 'idle', target: w.e });
  Object.assign(w.e, { x: x + d, z: 60, facing: -Math.sign(d), target: w.a });
  w.a.W = w.a.joints(); w.e.W = w.e.joints();
}
// Calls f.method with its arguments recorded in calls, then runs it as usual
function spy(f, method) {
  const calls = [], orig = f[method];
  f[method] = function (...args) { calls.push(args); return orig.apply(this, args); };
  return calls;
}

test('a hit that knocks a fighter down launches it at 4 times the push plus 200', () => {
  const w = load(), { a, e, game, state } = w;
  face(w, 300, 40);
  state.fixed = 0;   // The roll that knocks down
  for (const m of game.MOVES.filter(n => n.kd && !n.grab && !n.trip)) {
    Object.assign(e, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0, vx: 0, hp: 1000 });
    e.takeHit(a, m, 'body', { x: e.x, y: 300 });
    assert.equal(e.state, 'launched', m.id);
    near(e.vx, (m.push || 30) * 4 + 200, 0.01, m.id + ' launch speed');
  }
});

test('a knockout with no launch of its own flings the body at 520 x 1.4 and 380 x 1.3 + 150', () => {
  const w = load(), { a, e, game, state } = w;
  face(w, 300, 40);
  e.hp = 1;
  const calls = spy(e, 'ko');
  state.fixed = 0.99;   // No knockdown roll, so no launch
  e.takeHit(a, game.MOVE_BY.jab, 'body', { x: e.x, y: 300 });
  assert.equal(calls.length, 1, 'no knockout');
  near(calls[0][0], 520 * 1.4, 0.01, 'fling across');
  near(calls[0][1], -380 * 1.3 - 150, 0.01, 'fling up');
});

test('an over-the-shoulder throw lands the victim\'s hip 68 behind the thrower', () => {
  for (const id of ['seoinage', 'suplex']) {
    for (const d of [20, -20]) {
      const w = load(), { a, e, game } = w;
      face(w, 480, d);
      a.move = game.MOVE_BY[id];
      a.applyGrab(e);
      assert.equal(e.state, 'thrown', id);
      near((e.th.hx1 - a.x) * -a.facing, 68, 0.01, id + ' facing ' + a.facing + ': landing behind the thrower');
    }
  }
});

test('a fighter walks to an item at 110', () => {
  const w = load({ props: { items: { value: true } } }), { a, inn } = w;
  Object.assign(a, { x: 300, state: 'idle', vx: 0 });
  inn.items.length = 0;
  inn.items.push({ kind: 'staff', x: 450, z: 60, alt: 0, va: 0, rest: true, n: 3 });
  for (let i = 0; i < 30; i++) inn.seekItem(a, DT);
  near(a.vx, 110, 0.01, 'walk speed');
});

test('a sidestep in depth slows to a stop about 43 out', () => {
  const w = load(), { a, state } = w;
  face(w, 300, 300);
  state.fixed = 0.99;   // No jump
  Object.assign(a, { z: 20, vz: 245, evade: 5 });
  for (let i = 0; i < 120 && a.vz > 0; i++) a.update(DT);
  assert.equal(a.vz, 0, 'never stopped');
  near(a.z - 20, 43, 3, 'sidestep depth');
});

// a waits in a standoff, holding standoffD from e, which flinches in place
function standoff(w, dist, dz = 0, circle = 1) {
  const { a, e, game, state } = w, cross = game.MOVE_BY.cross;
  face(w, 400, dist);
  state.fixed = 0.99;   // No jump, no new standoff, no dash
  Object.assign(a, { z: e.z + dz, nextMove: cross, cool: 5, standoff: 1, standoffD: cross.range[1] + 50, circle, vx: 0, vz: 0, time: 0 });
  a.W = a.joints();
  return cross.range[1] + 50;
}

test('circling in a standoff turns back at 18 from the target\'s depth', () => {
  for (const [dz, circle, turned] of [[17, 1, false], [19, 1, true], [-17, -1, false], [-19, -1, true]]) {
    const w = load();
    const D = standoff(w, 0, dz, circle);
    w.a.x = w.e.x - D; w.a.W = w.a.joints();
    w.a.update(DT);
    assert.equal(w.a.circle === -circle, turned, dz + ' off in depth circling ' + circle + ': circle ' + w.a.circle);
  }
});

test('a standoff holds its distance within 8: closer it backs off, farther it steps in', () => {
  for (const [off, sign] of [[-10, -1], [-5, 0], [5, 0], [10, 1]]) {
    const w = load();
    const D = standoff(w, 0);
    w.a.x = w.e.x - (D + off); w.a.W = w.a.joints();
    w.a.update(DT);
    const v = w.a.vx * w.a.facing;
    if (sign) near(v, sign * 10, 0.01, (D + off) + ' from the target (hold ' + D + ')');
    else assert.ok(Math.abs(v) <= 3.5 + 1e-9, (D + off) + ' from the target: walks at ' + v.toFixed(2));
  }
});

test('a jump carries the fighter forward at 100 to 260', () => {
  for (const r of [0.004, 0.019]) {
    const w = load(), { a, e, state } = w;
    face(w, 300, 300);
    Object.assign(e, { alt: 100, state: 'idle', cool: 999 });   // A target up high makes jumps likely
    e.W = e.joints();
    Object.assign(a, { cool: 5, nextMove: w.game.MOVE_BY.cross });
    state.fixed = r;   // A roll under the jump chance, over the dash chance
    a.update(DT);
    assert.equal(a.state, 'air', 'no jump at roll ' + r);
    near(a.vx * a.facing, 100 + 160 * r, 0.01, 'forward speed at roll ' + r);
  }
});

test('walking, the stride advances 0.11 per unit walked', () => {
  const w = load(), { a, state } = w;
  face(w, 300, 300);
  state.fixed = 0.99;
  Object.assign(a, { nextMove: w.game.MOVE_BY.cross, cool: 5, vx: 100 });
  const before = a.walk;
  a.update(DT);
  near((a.walk - before) / (DT * a.vx * a.facing), 0.11, 0.001, 'stride per unit');
});

test('a thrown victim turns to the lying pose at 1.5 times the throw\'s progress', () => {
  const w = load(), { a, e, game, inn } = w;
  face(w, 480, 20);
  a.move = game.MOVE_BY.seoinage;
  a.applyGrab(e);
  const from = { ...e.from }, keys = Object.keys(inn.DOWN).filter(k => Math.abs(inn.DOWN[k] - from[k]) > 0.3);
  assert.ok(keys.length, 'the grab pose is already the lying one');
  for (let i = 0; i < 12; i++) e.update(DT);
  const u = e.st / e.th.dur;
  assert.ok(u < 0.6, 'the throw is past ' + u.toFixed(2));
  for (const k of keys) near((e.pose[k] - from[k]) / (inn.DOWN[k] - from[k]), 1.5 * u, 0.01, k + ' at progress ' + u.toFixed(3));
});

test('a strike hits only in the first 85% of its active time', () => {
  for (const [part, hits] of [[0.84, true], [0.86, false]]) {
    const w = load(), { a, e, game, state } = w, jab = game.MOVE_BY.jab;
    face(w, 300, 30);
    state.fixed = 0.99;   // No parry
    a.startMove(jab, true);
    a.st = jab.wind + jab.act * part;
    a.W = a.joints();
    // e's body right on the fist
    const H = a.W[jab.hit];
    e.x += H.x - (e.W.sh.x + e.W.hip.x) / 2; e.W = e.joints();
    a.prevHP = null;
    const h = a.checkHit(); if (h) a.landHit(h);
    assert.equal(e.hp < 1000, hits, 'at ' + part + ' of the active time: hp ' + e.hp);
  }
});

test('a throw takes hold of a target it faces within its reach, and of one behind it within 8 only (#1084)', () => {
  const w = load(), { a, e, game } = w, m = game.MOVE_BY.seoinage;
  for (const [d, holds] of [[m.reach - 1, true], [m.reach + 1, false], [-7.5, true], [-8.5, false]]) {
    face(w, 300, d);
    a.facing = 1;
    a.startMove(m, true);
    a.st = m.wind + m.act * 0.5;
    assert.equal(a.checkHit()?.e === e, holds, 'at ' + d);
  }
});

// The distance from point P to the segment from A to B
function segDist(P, A, B) {
  const dx = B.x - A.x, dy = B.y - A.y, k = Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(P.x - A.x - k * dx, P.y - A.y - k * dy);
}
// Puts the middle of e's body level with point P, its body line gap to the right of P
function bodyNear(e, P, gap) {
  e.W = e.joints();
  e.alt += (e.W.sh.y + e.W.hip.y) / 2 - P.y;
  e.x += P.x + gap - (e.W.sh.x + e.W.hip.x) / 2;
  for (let i = 0; i < 3; i++) { e.W = e.joints(); e.x += gap - segDist(P, e.W.hip, e.W.sh); }
  e.W = e.joints();
  near(segDist(P, e.W.hip, e.W.sh), gap, 0.01, 'body line from the foot');
}
// A body is hit within 7 of its line; a pad of 8 adds 8. 13 from the foot is in reach of that
// pad, out of reach of one of 4; 16 is out of reach, in reach of one of 12
const PADDED = [[13, true], [16, false]];

test('a dive kick hits with a pad of 8 around the foot', () => {
  for (const [gap, hit] of PADDED) {
    const w = load(), { a, e, game, state } = w;
    state.fixed = 0.99;
    face(w, 300, 100);
    Object.assign(a, { alt: 200, hover: true, state: 'attack', move: game.MOVE_BY.dive, st: 0.5, vx: 300, va: -300 });
    a.md = { ph: 'dive', a: 0.8, prev: null };
    a.W = a.joints();
    Object.assign(e, { state: 'hit' });
    bodyNear(e, a.W.fF, gap);
    const hp = e.hp;
    a.update(DT);
    assert.equal(e.hp < hp, hit, 'a body ' + gap + ' from the foot: hp ' + e.hp);
  }
});

test('a dive kick spikes down a target more than 30 up, and launches a lower one', () => {
  for (const [up, va] of [[27, 300], [34, -650]]) {
    const w = load(), { a, e, game, state } = w;
    state.fixed = 0.99;
    face(w, 300, 100);
    Object.assign(a, { alt: 200, hover: true, state: 'attack', move: game.MOVE_BY.dive, st: 0.5, vx: 300, va: -300 });
    a.md = { ph: 'dive', a: 0.8, prev: null };
    a.W = a.joints();
    Object.assign(e, { state: 'hit' });
    bodyNear(e, a.W.fF, 5);
    // Both moved down by as much, so that the target is up over the floor
    a.alt += up - e.alt; e.alt = up;
    for (const f of [a, e]) f.W = f.joints();
    const calls = spy(e, 'takeHit');
    a.update(DT);
    assert.equal(calls.length, 1, up + ' up: missed');
    assert.equal(calls[0][4].launch.va, va, up + ' up');
  }
});

test('a wall-run flying kick hits with a pad of 8 around the foot, for 12', () => {
  for (const [gap, hit] of PADDED) {
    const w = load(), { a, e, game, state } = w;
    state.fixed = 0.99;
    face(w, 300, 100);
    Object.assign(a, { alt: 150, hover: true, state: 'attack', move: game.MOVE_BY.wallrun, st: 1, vx: 700, va: 0 });
    a.md = { ph: 'leap', t0: 0.9, dir: -1, prev: null };
    a.W = a.joints();
    Object.assign(e, { state: 'hit' });
    bodyNear(e, a.W.fF, gap);
    const calls = spy(e, 'takeHit');
    a.update(DT);
    assert.equal(calls.length, hit ? 1 : 0, 'a body ' + gap + ' from the foot: ' + calls.length + ' hits');
    if (hit) assert.equal(calls[0][4].dmg, 12, 'kick damage');
  }
});

test('shadow clones strike a target within 60 across, no farther', () => {
  for (const [d, hit] of [[50, true], [70, false]]) {
    const w = load(), { a, e, game, state } = w;
    state.fixed = 0.99;
    face(w, 300, d);
    Object.assign(a, { state: 'attack', move: game.MOVE_BY.clones, st: 1 });
    a.md = { ph: 'strike', t0: 1, hit: false, clones: [{ x: a.x - 40, x0: a.x - 40, alt: 0, a: 1, fac: 1 }, { x: a.x + 40, x0: a.x + 40, alt: 0, a: 1, fac: 1 }] };
    const hp = e.hp, calls = spy(e, 'takeHit');
    a.update(DT);
    if (hit) {
      assert.deepEqual(calls.map(c => c[4].dmg), [5, 5, 8], 'damage of the two clones and of the fighter');
      assert.equal(calls[2][4].launch.va, 360, 'how the last hit throws its target up');
    }
    assert.equal(e.hp < hp, hit, 'target ' + d + ' away: hp ' + e.hp);
  }
});

test('a wall run climbs for 0.35 to 0.75 s', () => {
  for (const [r, want] of [[0, 0.35], [0.999, 0.35 + 0.4 * 0.999]]) {
    const w = load(), { a, game, state } = w;
    face(w, 20, 400);
    state.fixed = r;
    Object.assign(a, { x: 16, facing: -1, state: 'attack', move: game.MOVE_BY.wallrun, st: 0.5 });
    a.md = { ph: 'run', dir: -1 };
    a.updAttack(DT);
    assert.equal(a.md.ph, 'climb', 'did not start climbing');
    near((a.md.top - 1) / 440, want, 1e-9, 'climb time at roll ' + r);   // From 1 over the floor, at 440 a second
  }
});

test('a combo holds its reeling target for the next strike\'s wind-up, half its active time and 0.05', () => {
  const w = load(), { a, e, game, state } = w, jab = game.MOVE_BY.jab;
  state.fixed = 0;   // The first strike that fits
  face(w, 300, 30);
  Object.assign(e, { state: 'hit', st: 0.3, dur: 0.32, vx: 0 });
  Object.assign(a, { state: 'attack', move: jab, chain: e });
  assert.ok(a.chainOn(), 'no strike chained');
  const n = a.move;
  near(e.dur - e.st, n.wind + n.act * 0.5 + 0.05, 1e-9, 'hold after ' + n.id);
});
