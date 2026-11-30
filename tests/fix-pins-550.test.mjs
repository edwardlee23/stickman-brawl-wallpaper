// Pins fixes whose undoing left every other test green (issue #550): how long a substitution
// waits for a fireball (#38), which way a dodge steps near the front edge (#416), lightning at a
// target walking in under a ledge (#421), the blast warning's outer paths (#382), the rush's
// depth (#494), the head of an upside-down tumble (#496), the Day and night blend (#497), the
// effects that move with the clock (#501) and the crack shadow and beam glow being visible (#356).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
// A fighter held still and out of the fight's own choices, as the tests set it
const HELD = { alt: 0, va: 0, vx: 0, vz: 0, st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, evade: 0, dash: 0,
  move: null, md: null, invis: false, subFrom: null, subT: 0 };
// Loads a fight with Math.random fixed at state.fixed while that is set, seeded otherwise
function load({ search = '?count=2&mode=ffa', props = {}, expose } = {}) {
  const rnd = lcg(550), state = { fixed: null };
  const { game, window } = loadMain({ search, random: () => state.fixed ?? rnd(), expose,
    properties: { platforms: { value: false }, items: { value: false }, ...props } });
  for (const s of Object.keys(game.cfg.styles)) game.cfg.styles[s] = true;
  return { game, window, state };
}
// The distance from point (x, y) to the segment from O to E
function segDist(x, y, O, E) {
  const dx = E.x - O.x, dy = E.y - O.y, l = dx * dx + dy * dy;
  const k = l ? Math.max(0, Math.min(1, ((x - O.x) * dx + (y - O.y) * dy) / l)) : 0;
  return Math.hypot(x - O.x - k * dx, y - O.y - k * dy);
}

test('a substitution readied against a fireball from 600 lasts until the fireball can arrive (#38)', () => {
  const { game, state } = load(), [a, e] = game.fighters, fireball = game.MOVE_BY.fireball;
  Object.assign(a, HELD, { x: 100, z: 60, facing: 1, state: 'idle', target: e });
  Object.assign(e, HELD, { x: 700, z: 60, facing: -1, state: 'idle', target: a });
  for (const f of game.fighters) f.W = f.joints();
  a.move = fireball;
  state.fixed = 0.58;   // The roll that readies a substitution
  a.warn(9999, false);
  state.fixed = null;
  assert.equal(e.subFrom, a, 'no substitution readied');
  const fly = 600 / fireball.speed;
  assert.ok(Math.abs(e.subT - ((fireball.wind || 0.3) + (fireball.act || 0.4) + 0.3 + fly)) < 1e-9, 'subT ' + e.subT);
  Object.assign(e, { state: 'hit', st: 0, dur: 99 });   // Holds still
  for (let t = 0; t < fly - 0.05; t += DT) e.update(DT);
  assert.equal(e.subFrom, a, 'the substitution lapsed before the fireball could arrive');
});

for (const [id, az, ez] of [['beam', 100, 110], ['fireball', 110, 116], ['beam', 105, 113]]) {
  test(`a dodge from a ${id} at depth ${az}, defender at ${ez}, steps away from the front edge, out of its line (#416)`, () => {
    const { game, state } = load(), [a, e] = game.fighters;
    Object.assign(a, HELD, { x: 300, z: az, facing: 1, state: 'idle', target: e });
    Object.assign(e, HELD, { x: 450, z: ez, facing: -1, state: 'idle', target: a });
    for (const f of game.fighters) f.W = f.joints();
    a.move = game.MOVE_BY[id];
    state.fixed = 0.3;   // The roll that dodges
    a.warn(9999, false);
    state.fixed = null;
    assert.ok(e.evade > 0, 'no dodge');
    assert.ok(e.vz < 0, 'stepped toward the front edge at vz ' + e.vz.toFixed(1));
    for (let t = 0; t < 0.5; t += DT) { e.update(DT); e.W = e.joints(); }
    const depth = id === 'beam' ? 22 : 16;   // How deep each hits (warn, u_beam, shots)
    assert.ok(Math.abs(e.z - a.z) > depth, 'ended ' + Math.abs(e.z - a.z).toFixed(1) + ' off the attacker\'s depth');
  });
}

test('lightning does not fit a target on the floor walking in under a ledge (#421)', () => {
  const { game, window } = load({ props: { platforms: { value: true } }, expose: 'window.__fits = specialFits;' });
  const [a, t] = game.fighters, lightning = game.MOVE_BY.lightning;
  // The ledge farthest right; the target walks toward it from 20 short of its left end
  const p = game.platforms.reduce((q, r) => (r.x0 > q.x0 ? r : q));
  const z = 40;
  Object.assign(t, HELD, { x: p.x0 - 20, z, state: 'idle' });
  Object.assign(a, HELD, { x: p.x0 - 300, z, facing: 1, state: 'idle', target: t });
  for (const f of game.fighters) f.W = f.joints();
  t.vx = 0;
  assert.equal(window.__fits(a, lightning, t), true, 'lightning does not fit a target standing on open floor');
  t.vx = 110;
  assert.equal(window.__fits(a, lightning, t), false, 'lightning fits a target walking in under the ledge');
});

// a fires an energy blast at e 300 to its right, with enemies c and d moved by place(game, c, d)
// first; returns the five paths its first shot warns of, and c and d
function blastPaths(place) {
  const { game, state } = load({ search: '?count=4&mode=ffa' }), [a, e, c, d] = game.fighters;
  state.fixed = 0.1;   // The same aim every time, and the roll that blocks
  game.cfg.styles.ninjutsu = game.cfg.styles.magic = false;   // Blocks only, nothing that moves
  Object.assign(a, HELD, { x: 200, z: 60, facing: 1, state: 'idle', target: e });
  Object.assign(e, HELD, { x: 500, z: 60, facing: -1, state: 'hit', target: a });
  Object.assign(c, HELD, { x: 1100, z: 10, facing: -1, state: 'hit' });
  Object.assign(d, HELD, { x: 1150, z: 10, facing: -1, state: 'hit' });
  if (place) place(game, c, d);
  for (const f of game.fighters) f.W = f.joints();
  let paths = null;
  const warn = a.warn;
  a.warn = function (...args) { if (args[3]) paths = args[3]; return warn.apply(this, args); };
  a.startMove(game.MOVE_BY.blast, true);
  for (let i = 0; i < 60 && !paths; i++) { a.update(DT); a.W = a.joints(); }
  assert.ok(paths, 'the blast gave no warning');
  return { paths, c, d };
}

test("an energy blast's warning reaches an enemy on its first shot's path turned 0.24 up, and none outside its five paths (#382)", () => {
  const { paths } = blastPaths();
  assert.equal(paths.length, 5);
  const up = paths[0], mid = paths[2];
  // On the path turned 0.24 upward, 500 out from the hand
  const x = up.O.x + 500, y = up.O.y + (up.E.y - up.O.y) * (500 / (up.E.x - up.O.x));
  const { paths: again, c, d } = blastPaths((game, c, d) => {
    for (const [f, cy] of [[c, y], [d, y - 120]]) {
      Object.assign(f, { x, z: 60, state: 'idle', alt: 0 });
      f.W = f.joints();
      f.alt = (f.W.sh.y + f.W.hip.y) / 2 - cy;   // Its chest on that height
    }
  });
  const parts = ['head', 'sh', 'hip', 'kF', 'kB', 'fF', 'fB'];
  assert.equal(JSON.stringify(again), JSON.stringify(paths), 'the blast aimed elsewhere the second time');
  assert.ok(parts.every(k => segDist(c.W[k].x, c.W[k].y, mid.O, mid.E) > 25), 'the enemy on the outer path is also near the middle one');
  assert.ok(parts.every(k => paths.every(p => segDist(d.W[k].x, d.W[k].y, p.O, p.E) > 25)), 'the enemy above is near a path');
  assert.equal(c.state, 'block', 'an enemy on the path turned 0.24 did not react');
  assert.equal(d.state, 'idle', 'an enemy outside all five paths reacted');
});

// The standoff-rush pair of tests/standoff-rush.test.mjs
function rushFrom(dz) {
  const rnd = lcg(5), state = { fixed: null };
  const { game } = loadMain({ search: '?count=2&mode=ffa', random: () => state.fixed ?? rnd() });
  const [a, b] = game.fighters;
  const cross = game.MOVES.find(m => m.id === 'cross');
  Object.assign(a, { state: 'idle', x: 400, z: 50, alt: 0, vx: 0, vz: 0, facing: 1, cool: 0.5, retarget: 99, target: b, nextMove: cross, dash: 0, evade: 0 });
  Object.assign(b, { state: 'hit', x: 400, z: 50, alt: 0, vx: 0, vz: 0, facing: -1, st: 0, dur: 99, cool: 99, retarget: 99, target: a });
  state.fixed = 0.5;   // No new standoff, no jump, no dash
  const hold = cross.range[1] + 50;
  Object.assign(a, { x: b.x - hold, z: b.z + dz, standoff: DT / 2, standoffD: hold, circle: dz >= 0 ? 1 : -1, vz: dz >= 0 ? 40 : -40 });
  for (const f of game.fighters) f.W = f.joints();
  return { a, b };
}

test('the rush after a standoff 18 off in depth closes it to under 4 and strikes within 8 frames (#494)', () => {
  for (const dz of [18, -18]) {
    const { a, b } = rushFrom(dz);
    const step = () => { a.update(DT); a.W = a.joints(); };
    step();
    assert.ok(a.dash > 0, 'no rush');
    let frames = 1;
    while (a.dash > 0 && frames < 30) { step(); frames++; }
    assert.ok(Math.abs(a.z - b.z) < 4, 'dz ' + dz + ': ' + Math.abs(a.z - b.z).toFixed(2) + ' off in depth at the end of the dash');
    while (a.state !== 'attack' && frames < 30) { step(); frames++; }
    assert.ok(frames <= 8, 'dz ' + dz + ': struck after ' + frames + ' frames');
  }
});

test('an upside-down tumble near the floor keeps the bottom of the head on the floor line (#496)', () => {
  const { game } = load(), f = game.fighters[0];
  Object.assign(f, HELD, { x: 480, z: 50, alt: 2, state: 'idle' });
  f.launch(80, 120);
  f.rot = Math.PI;
  const W = f.joints(), fy = game.groundY(f.z) - f.surfaceAlt();
  assert.ok(W.head.y + game.L.head <= fy + 0.5, 'the head sinks ' + (W.head.y + game.L.head - fy).toFixed(2) + ' below the floor');
});

test('Day and night blends the sky stops at a point over the sky (#497)', () => {
  const { game, window } = loadMain({ width: 1920, height: 1080, expose: 'window.__floorTop = () => floorTop;' });
  const stops = ['#18283e', '#22364e', '#2e4458'], rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const top = window.__floorTop();
  for (const v of [0.1, 0.3]) {
    // The point is v of the way down to the floor: v * 2 stops along the gradient
    const t = v * (stops.length - 1), i = Math.floor(t), k = t - i;
    const want = rgb(stops[i]).map((c, j) => c + (rgb(stops[i + 1])[j] - c) * k);
    const got = rgb(game.bg.dayNightAt(stops, 2, v * top));
    got.forEach((c, j) => assert.ok(Math.abs(c - want[j]) <= 1, v + ' of the floor top: ' + got + ', want ' + want.map(Math.round)));
  }
});

// ---------- Drawing ----------
// A 2D context that logs every method call as [name, ...args] and every property set as ['=name', value]
function recorder(log) {
  const self = new Proxy(function () {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'measureText' ? t => ({ width: String(t).length * 8 }) : (...args) => { log.push([k, ...args]); return self; }),
    set: (_, k, v) => { log.push(['=' + String(k), v]); return true; },
  });
  return self;
}
// A fight drawn on a recorder, its fighters drawn from f.W as they are, every fighter hidden
function drawing() {
  const screen = [];
  const { game } = loadMain({
    stiff: true, search: '?count=2&reducemotion=0',
    canvas: { getContext: () => recorder(screen), style: {}, width: 0, height: 0 },
    document: { createElement: () => { const c = { log: [], width: 0, height: 0, style: {} }; c.getContext = () => recorder(c.log); return c; } },
    globals: { performance: { now: () => 0 } },
  });
  game.update(DT);
  game.fx.length = 0;
  for (const f of game.fighters) Object.assign(f, { invis: true, aura: 0, ghost: false, move: null, md: null, state: 'idle' });
  const render = () => { screen.length = 0; game.render(); return screen; };
  return { game, render, a: game.fighters[0] };
}
const lastSet = (log, name, i) => { for (let j = i - 1; j >= 0; j--) if (log[j][0] === '=' + name) return log[j][1]; };
// Puts a in the firing phase of a beam 300 long, so its end glow is drawn
const BEAM = a => {
  a.move = { id: 'beam', type: 'beam' };
  a.md = { ph: 'fire', w: 3, O: { x: a.x, y: 300 }, E: { x: a.x + 300, y: 300 } };
};

// Effects drawn with drawRand and a clock: set shows one, tick moves its clock to the nth time,
// places reads where it was drawn from the screen log
const EFFECTS = {
  'aura wisps': {
    set: (w) => { w.a.invis = false; w.a.aura = 1; },
    tick: (w, n) => { w.a.time = 1 + n * 0.1; },
    places: log => log.filter(e => e[0] === 'quadraticCurveTo').map(e => e.slice(1).map(v => v.toFixed(3)).join()),
  },
  'ghost fists': {
    set: (w) => { w.a.invis = false; w.a.ghost = true; },
    tick: (w, n) => { w.a.time = 1 + n * 0.1; },
    places: log => log.filter(e => e[0] === 'arc' && e[3] === 2.6).map(e => e[1].toFixed(3) + ',' + e[2].toFixed(3)),
  },
  'beam end glow': {
    set: (w) => { w.a.invis = false; BEAM(w.a); },
    tick: (w, n) => { w.a.time = 1 + n * 0.1; },
    places: (log, w) => log.filter(e => e[0] === 'arc' && e[1] === w.a.md.E.x && e[2] === w.a.md.E.y).map(e => e[3].toFixed(4)),
  },
  flames: {
    set: (w) => { w.fx = { type: 'flame', x: 400, y: 380, t: 0.1, dur: 0.7 }; w.game.fx.push(w.fx); },
    tick: (w, n) => { w.fx.t = 0.1 + n * 0.1; },
    // The tongue's tip leans by drawRand; its height also shrinks with time, so only x is read
    places: log => log.filter(e => e[0] === 'quadraticCurveTo').map(e => e[1].toFixed(3)),
  },
  'focus lines': {
    set: (w) => { w.fx = { type: 'focus', x: 640, y: 360, t: 0.02, dur: 0.6 }; w.game.fx.push(w.fx); },
    tick: (w, n) => { w.fx.t = 0.02 + n * 0.1; },
    places: log => log.filter(e => e[0] === 'moveTo').map(e => e[1].toFixed(3) + ',' + e[2].toFixed(3)),
  },
};
for (const [name, eff] of Object.entries(EFFECTS)) {
  test(`${name}: drawn in new places 0.1 s apart (#501)`, () => {
    const w = drawing();
    eff.set(w);
    const seen = [];
    for (let n = 0; n < 3; n++) {
      eff.tick(w, n);
      const p = eff.places(w.render(), w);
      assert.ok(p.length > 0, 'nothing drawn at ' + n);
      seen.push(p.join(';'));
    }
    assert.equal(new Set(seen).size, 3, 'only ' + new Set(seen).size + ' different places in 3 times 0.1 s apart');
  });
}

test("a floor crack's shadow is drawn with an alpha above 0 (#356)", () => {
  const w = drawing();
  w.game.fx.push({ type: 'crack', kind: 'ground', x: 400, y: 390, size: 60, lines: [[[380, 390], [420, 392]]], t: 0, dur: 1 });
  const log = w.render();
  const i = log.findIndex(e => e[0] === 'ellipse' && e[1] === 400 && e[2] === 390 && e[3] === 60 * 0.35);
  assert.ok(i >= 0, 'no shadow drawn');
  assert.ok(lastSet(log, 'globalAlpha', i) > 0, 'the shadow is drawn at alpha ' + lastSet(log, 'globalAlpha', i));
});

test("a beam's end glow is drawn with an alpha above 0 (#356)", () => {
  const w = drawing();
  w.a.invis = false; BEAM(w.a);
  const log = w.render(), E = w.a.md.E;
  const i = log.findIndex(e => e[0] === 'arc' && e[1] === E.x && e[2] === E.y);
  assert.ok(i >= 0, 'no end glow drawn');
  assert.ok(lastSet(log, 'globalAlpha', i) > 0, 'the end glow is drawn at alpha ' + lastSet(log, 'globalAlpha', i));
});
