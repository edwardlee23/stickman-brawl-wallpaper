// Pins item rules, tuning and drawing details that could change with every other test green
// (issue #598): the boomerang's catch radius, life and damage, the pickup reach, the held
// boomerang's size and the staff's length, the afterimage trail, the arms' swing, the health
// bar's track, the breath's period, the light-backdrop threshold, the name tag over a fighter
// lying down, dust rising and the size of a puff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// A direct eval at the end of the wallpaper's closure, to read its variables and call its functions
const PEEK = 'window.__peek = code => eval(code);';
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

// A 2D context that logs every method call as [name, ...args] and every property set as ['=name', value]
function recorder(log) {
  const self = new Proxy(function () {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'measureText' ? t => ({ width: String(t).length * 5 }) : (...args) => { log.push([k, ...args]); return self; }),
    set: (_, k, v) => { log.push(['=' + String(k), v]); return true; },
  });
  return self;
}
const lastSet = (log, name, i) => { for (let j = i - 1; j >= 0; j--) if (log[j][0] === '=' + name) return log[j][1]; };

// The wallpaper on a recording screen, its fighters drawn from f.W as they are
function load(opts = {}) {
  const screen = [];
  const { game, window } = loadMain({
    stiff: true, random: 0.99, expose: PEEK,
    canvas: { getContext: () => recorder(screen), style: {}, width: 0, height: 0 },
    document: { createElement: () => { const c = { log: [], width: 0, height: 0, style: {} }; c.getContext = () => recorder(c.log); return c; } },
    globals: { performance: { now: () => 0 } },
    ...opts,
  });
  const run = code => window.__peek(code);
  const render = () => { screen.length = 0; game.render(); return screen; };
  const [a, e] = game.fighters;
  return { game, run, render, screen, a, e };
}
// a at x 400 facing e at 400 + gap, both on the floor at depth 50, idle and out of the fight
function place(w, gap = 200) {
  const { a, e } = w;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 100, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: 400 + gap, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hp: 100, cool: 99, retarget: 99, target: a });
  for (const f of w.game.fighters) f.W = f.joints();
}

// ---------- Boomerang ----------
// A boomerang on its way back, d px from its thrower's front hand
function returning(d) {
  const w = load();
  place(w);
  const H = w.a.W.hF;
  const s = { kind: 'boomerang', owner: w.a, x: H.x + d, y: H.y, vx: 0, vy: 0, v0x: 600, v0y: 0, age: 1.5, life: 1 };
  w.run('steerBoomerang')(s, 0);
  return s;
}
test('a thrower catches its boomerang 20 px from its hand, not 30 (#598)', () => {
  assert.equal(returning(20).life, 0, 'not caught 20 px from the hand');
  assert.equal(returning(30).life, 1, 'caught 30 px from the hand');
});

// a throws a boomerang at e, gap away; returns the shot once it is out, and the fight
function thrown(gap = 250) {
  const w = load();
  w.game.cfg.items = true;
  place(w, gap);
  Object.assign(w.a, { cool: 0, hp: 1000 });
  Object.assign(w.e, { state: 'hit', st: 0, dur: 99, hp: 1000 });
  w.a.held = { kind: 'boomerang' }; w.a.nextMove = w.game.MOVE_BY.jab;   // A strike picked with one in hand is its throw
  for (let t = 0; t < 2; t += 1 / 60) {
    w.game.update(1 / 60);
    const s = w.game.shots.find(q => q.kind === 'boomerang');
    if (s) return { w, s };
  }
  assert.fail('no boomerang thrown');
}
test('a boomerang that is never caught lasts 2.6 s (#598)', () => {
  const { s } = thrown();
  assert.ok(near(s.life + s.age, 2.6, 0.02), 'life ' + s.life + ' at age ' + s.age);
});
// About 6: takeHit scales the damage a little (5.85 here)
test('a boomerang hit does about 6 damage (#598)', () => {
  const { w } = thrown(250);
  for (let t = 0; t < 1.5 && w.e.hp === 1000; t += 1 / 60) { w.game.update(1 / 60); w.e.x = 650; }
  const took = 1000 - w.e.hp;
  assert.ok(took > 5.5 && took < 6.5, 'a boomerang hit took ' + took);
});

// ---------- Picking up ----------
// Whether a fighter alt px above the floor, over a staff lying there, picks it up
function picksUp(alt) {
  const w = load();
  w.game.cfg.items = true;
  place(w, 400);
  Object.assign(w.a, { alt, state: alt > 0 ? 'air' : 'idle' });
  w.a.W = w.a.joints();
  w.game.items.length = 0;
  w.game.spawnItem('staff', w.a.W.hip.x, w.a.z, 0);
  w.run('updateItems')(0);
  return !!w.a.held;
}
test('a fighter picks up a floor item from up to 12 px above it, not 20 (#598)', () => {
  assert.ok(picksUp(0), 'not picked up standing on it');
  assert.ok(picksUp(10), 'not picked up 10 px above it');
  assert.ok(!picksUp(20), 'picked up from 20 px above it');
});

// ---------- Held items ----------
test('a held boomerang is drawn with arms 7 long (#598)', () => {
  const w = load();
  place(w);
  w.a.held = { kind: 'boomerang' };
  const log = w.render(), H = w.a.W.hF;
  // boomerangPath: moveTo one arm's end, lineTo the hand, lineTo the other arm's end
  const i = log.findIndex((e, k) => e[0] === 'lineTo' && near(e[1], H.x) && near(e[2], H.y) && log[k - 1][0] === 'moveTo' && log[k + 1][0] === 'lineTo');
  assert.ok(i > 0, 'no boomerang drawn in the hand');
  for (const j of [i - 1, i + 1]) {
    const r = Math.hypot(log[j][1] - H.x, log[j][2] - H.y);
    assert.ok(near(r, 7), 'an arm ' + r.toFixed(2) + ' long');
  }
});
test('a held staff is drawn 1.35 x 26 long, from behind the hand to its tip (#598)', () => {
  const w = load();
  place(w);
  w.a.held = { kind: 'staff', n: 3 };
  const log = w.render();
  const i = log.findIndex((e, k) => e[0] === 'moveTo' && log[k + 1][0] === 'lineTo' && log[k + 2][0] === 'stroke' && lastSet(log, 'strokeStyle', k) === '#a0703f');
  assert.ok(i >= 0, 'no staff drawn');
  const len = Math.hypot(log[i + 1][1] - log[i][1], log[i + 1][2] - log[i][2]);
  assert.ok(near(len, 1.35 * 26), 'a staff ' + len.toFixed(2) + ' long');
});

// ---------- Motion ----------
test('an afterimage trail keeps 9 or 10 snapshots, no more (#598)', () => {
  const w = load();
  place(w);
  let most = 0;
  for (let t = 0; t < 1; t += 1 / 120) {
    w.a.trailOn = true; w.a.vx = 0;
    w.game.update(1 / 120);
    most = Math.max(most, w.a.trail.length);
  }
  assert.ok(most >= 9 && most <= 10, 'at most ' + most + ' snapshots');
});
test('walking at speed swings the arms 0.22 each way (#598)', () => {
  const { run } = load();
  const p = run('walkPose')({ t: 0, aF: 0, aB: 0, lF: 0, lB: 0, kF: 0, kB: 0 }, Math.PI / 2, 60);
  assert.ok(near(p.aF, -0.22) && near(p.aB, 0.22), 'arms ' + p.aF + ', ' + p.aB);
});
test('a standing fighter breathes once in about 2.6 s, timed, not read from BREATH (#598)', () => {
  const w = load();
  const f = w.a;
  Object.assign(f, { state: 'idle', vx: 0 });
  f.flair.w = 0;
  const chest = time => { f.time = time; const p = { t: 0, aF: 0, aB: 0, eF: 0, eB: 0 }; f.addFlair(p); return p.t; };
  // The times the chest passes its rest on the way in, over 12 s
  const ups = [];
  for (let t = 0, prev = chest(0); t < 12; t += 0.001) {
    const c = chest(t + 0.001);
    if (prev > 0 && c <= 0) ups.push(t);
    prev = c;
  }
  assert.ok(ups.length >= 3, 'no breathing');
  const period = (ups[ups.length - 1] - ups[0]) / (ups.length - 1);
  assert.ok(period > 2.5 && period < 2.7, 'one breath in ' + period.toFixed(3) + ' s');
});

// ---------- Drawing ----------
test("the health bar's track is drawn at 0.25 alpha (#598)", () => {
  const w = load();
  place(w);
  const log = w.render();
  const bars = log.map((e, i) => [e, i]).filter(([e]) => e[0] === 'fillRect' && e[3] === 26 && e[4] === 2.5);
  assert.ok(bars.length >= 2, 'no health bar track');
  assert.ok(near(lastSet(log, 'globalAlpha', bars[0][1]), 0.25 * w.a.alpha), 'track alpha ' + lastSet(log, 'globalAlpha', bars[0][1]));
});
// Light is where black stands out more than white does: a WCAG luminance over 0.179 (#745)
test('a backdrop on which black stands out more than white is light, one just under it is not (#598, #745)', () => {
  const { game, run } = load();
  game.cfg.bgTheme = 'plain';
  for (const [bg, light] of [['#767676', true], ['#757575', false], ['rgb(118,118,118)', true], ['rgb(117,117,117)', false], ['#c8c8c8', true]]) {
    game.cfg.bg = bg;
    assert.equal(run('lightBackdrop')(), light, bg);
  }
});
test('the name tag over a fighter lying down sits 3 px over its health bar (#598)', () => {
  const w = load({ properties: { names: { value: 'Ann' } } });
  place(w);
  w.game.cfg.names = ['Ann', 'Bo'];
  w.a.rot = Math.PI / 2;
  w.a.W = w.a.joints();
  const log = w.render();
  const tag = log.find(e => e[0] === 'fillText' && e[1] === 'Ann');
  assert.ok(tag, 'no name tag drawn');
  // Its own bar: the one nearest its head (the other fighter stands 200 px away)
  const bar = log.filter(e => e[0] === 'fillRect' && e[3] === 26 && e[4] === 2.5)
    .sort((p, q) => Math.abs(p[1] + 13 - w.a.W.head.x) - Math.abs(q[1] + 13 - w.a.W.head.x))[0];
  assert.ok(bar, 'no health bar drawn');
  assert.ok(near(tag[3], bar[2] - 3), 'tag at y ' + tag[3].toFixed(1) + ', bar at ' + bar[2].toFixed(1));
});
test('dust rises from the floor (#598)', () => {
  const { game, run } = load();
  game.fx.length = 0;
  run('dust')(400, 380, 8);
  const o = game.fx.find(f => f.type === 'dust');
  assert.ok(o && o.balls.length === 8, 'no dust');
  for (const b of o.balls) assert.ok(b.vy < 0, 'a ball moving down at ' + b.vy);
});
test('a puff of size 0.5 has balls of radius 4 to 7.5 (#598)', () => {
  const { game, run } = load();
  game.fx.length = 0;
  run('puff')(400, 300, 0.5);
  const o = game.fx.find(f => f.type === 'puff');
  assert.ok(o, 'no puff');
  for (const b of o.balls) assert.ok(b.r >= 4 && b.r <= 7.5, 'a ball of radius ' + b.r);
});
