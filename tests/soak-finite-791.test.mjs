// The soak's finite rule reads the items, the props, the shots and the effects as well as the
// fighters (issue #791): with one of them at NaN no rule reported anything, so a thing could vanish
// from the picture with the soak green.
// And every rule of the soak gets a view that breaks it and one that does not (issue #856): eight of
// them could return nothing with every test green, since they ran only in fights that break no rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { source } from './load-main.mjs';
import { matrix, soak, stuckCheck, INVARIANTS, TOL } from './soak.mjs';

const BASE = matrix().find((c) => c.name === '8f ledges items all 100% landscape normal ffa steady props');
const HEAD = 'function update(dt, real = dt) {\n';

// Each put into the fight at step 300, resting, standing or in flight, with its x at NaN
const THINGS = {
  // High over every head: in reach, a hurt fighter would take a heart at NaN in that very step
  'an item': "spawnItem('heart', 300, 50, 900).x = NaN;",
  'a prop': 'props[0].x = NaN;',
  'a shot': "shots.push({ x: NaN, y: 100, vx: 1, vy: 0, z: 50, owner: fighters[0], m: MOVE_BY.fireball, life: 3, col: '#fff', kind: 'fire', dmg: 1 });",
  'an effect': "addFx({ type: 'ring', x: NaN, y: 100, r0: 4, r1: 30, dur: 1, w: 2 });",
};
for (const [what, code] of Object.entries(THINGS)) {
  test('the soak reports ' + what + ' at NaN, at the step it gets there (#791)', () => {
    assert.ok(source.includes(HEAD), 'main.js no longer has ' + HEAD);
    const patch = (src) => src.replace(HEAD, () => HEAD + '  if ((window.__n = (window.__n || 0) + 1) === 300) { ' + code + ' }\n');
    const fails = soak(BASE, { seed: 4, seconds: 6, patch });
    assert.ok(fails.length, what + ' at NaN passed every rule');
    assert.equal(fails[0].id, 'finite');
    assert.equal(fails[0].step, 300);
    assert.match(fails[0].what, new RegExp('^' + what + ' .*\\bx NaN'));
  });
}

test('the finite rule reads every number of them, those in their lists too, and one missing (#791)', () => {
  const rule = INVARIANTS.find((r) => r.id === 'finite');
  const says = (o) => rule.check({ fighters: [], game: { items: [], props: [], shots: [], fx: [], ...o } }).length;
  const item = { kind: 'heart', x: 1, z: 2, alt: 0, va: 0, t: 1, rest: true };
  const prop = { kind: 'crate', s: { floor: true, x0: NaN }, x: 1, y: 2, z: 3, w: 4, h: 5, hp: 2 };
  const shot = { x: 1, y: 2, z: 3, vx: 4, vy: 5, life: 1, owner: { x: NaN } };
  const effect = { type: 'crack', t: 0, dur: 5, x: 1, y: 2, lines: [[[1, 2], [3, 4]]] };
  // A lit bomb's flight and fuse are read as well, and not its thrower (#1014)
  const bomb = { ...item, kind: 'bomb', vx: 1, fuse: 1, by: { x: NaN } };
  assert.equal(says({ items: [bomb] }), 0);
  for (const k of ['vx', 'fuse']) assert.equal(says({ items: [{ ...bomb, [k]: NaN }] }), 1, 'a bomb with ' + k + ' NaN');
  assert.equal(says({ items: [item], props: [prop], shots: [shot], fx: [effect, { type: 'flash', t: 0, dur: 1 }] }), 0);
  for (const bad of [NaN, Infinity, undefined]) {
    for (const k of ['x', 'z', 'alt', 'va']) assert.equal(says({ items: [{ ...item, [k]: bad }] }), 1, 'item ' + k + ' ' + bad);
    for (const k of ['x', 'y', 'z']) assert.equal(says({ props: [{ ...prop, [k]: bad }] }), 1, 'prop ' + k + ' ' + bad);
    for (const k of ['x', 'y', 'vx', 'vy']) assert.equal(says({ shots: [{ ...shot, [k]: bad }] }), 1, 'shot ' + k + ' ' + bad);
    assert.equal(says({ fx: [{ ...effect, t: bad }] }), 1, 'effect t ' + bad);
  }
  assert.equal(says({ fx: [{ ...effect, lines: [[[1, 2], [3, NaN]]] }] }), 1);
  // Where an effect is drawn, and how large a ring is, must be there (#913)
  const ring = { type: 'ring', t: 0, dur: 1, x: 1, y: 2, r0: 3, r1: 4 };
  assert.equal(says({ fx: [ring, { type: 'bolt', t: 0, dur: 1, pts: [[1, 2]] }] }), 0);
  for (const k of ['x', 'y', 'r0', 'r1']) assert.equal(says({ fx: [{ ...ring, [k]: undefined }] }), 1, 'a ring with no ' + k);
  assert.equal(says({ fx: [{ ...effect, x: undefined }] }), 1, 'a crack with no x');
  assert.equal(says({ fx: [{ type: 'debris', t: 0, dur: 1, x: 1, y: 2, bits: [{ vx: 1, tl: NaN }] }] }), 1);
});

test('the soak reports bodies that jump at a change of state once nothing eases them (#846)', () => {
  const c = matrix()[0], START = 'else if (j || (c && f.ease)) startEase(f, J, was);';
  const patch = (src) => { assert.ok(src.includes(START), 'takeJoints no longer has ' + START); return src.replace(START, ''); };
  const run = (o) => soak(c, { seed: 2, seconds: 10, only: ['snap'], ...o });
  assert.ok(run({ patch }).length > 0, 'no jump with the ease taken out');
  assert.deepEqual(run(), []);
});

// ---------- Every rule, on hand-made views (#856) ----------
// A world with its floor from y 500 down and one ledge, its top at y 300 from x 300 to 600. At depth
// 20 the floor is at y 520, so a body on the ledge has alt 220
const LEDGE = { x0: 300, x1: 600, y: 300, ox: 0, oy: 0 };
const GAME = { worldW: 1000, L: { head: 8 }, groundY: (z) => 500 + z, platforms: [LEDGE], items: [], props: [], shots: [], fx: [], cfg: { weather: 'off' } };
const S = { floorTop: 500, worldH: 600, DEPTH: 80, DEBRIS_G: 900, PROP_D: 20, roundOver: false, weather: '', weatherT: 0, props: [], propBase: () => 520,
  platformAt: (x, y) => (Math.abs(y - LEDGE.y) < 1 && x >= LEDGE.x0 && x <= LEDGE.x1 ? LEDGE : null) };
// The joints the rules read, of a body standing at x with its feet at y, and of one lying there, its
// head to the right or, with dir -1, to the left
const stand = (x, y = 520) => ({ hip: { x, y: y - 40 }, sh: { x, y: y - 75 }, head: { x, y: y - 90 } });
const lie = (x, y = 520, dir = 1) => ({ hip: { x, y: y - 2 }, sh: { x: x + 34 * dir, y: y - 2 }, head: { x: x + 46 * dir, y: y - 8 } });
const body = (o) => ({ hp: 100, id: 0, state: 'idle', alive: true, move: null, x: 450, z: 20, alt: 0, vx: 0, va: 0, vz: 0, alpha: 1, rot: 0, dash: 0, aura: 0, ease: null,
  W: stand(450), aloft: () => false, surfaceAlt: () => 0, ...o });
// A step's view: fighter f, what it was the step before, and what else differs from a quiet step
const view = (f, was, more) => ({ game: GAME, S, fighters: f ? [f] : [], prev: new Map(was ? [[f, was]] : []), fresh: [], still: false, displaced: new Map(), moved: null, ...more });
const thing = (o) => view(null, null, { game: { ...GAME, ...o } });
const sky = (cfg, weather, weatherT = 0) => view(null, null, { game: { ...GAME, cfg: { weather: cfg } }, S: { ...S, weather, weatherT } });

const JAB = { id: 'jab', type: 'strike' };
const onLedge = (x) => view(body({ state: 'down', x, alt: 220, W: lie(x, 300) }), { state: 'down' });
const jabbing = (o) => view(body({ state: 'attack', move: JAB, alt: 220, va: -50, ...o }), { state: 'attack', move: JAB, alt: 220, aloft: false });
const shin = (foot) => view(body({ state: 'ko', rag: { bones: [['kB', 'fB']], pts: { kB: { x: 450, y: 280, py: 280 }, fB: { x: 450, y: foot, py: foot } } } }));
const crated = (o) => view(body(o), { state: o.state }, { S: { ...S, props: [{ kind: 'crate', x: 450, z: 20, w: 40, h: 40 }] } });
// A ragdoll upright in the air or, from 520 down, in the floor, its feet out of the picture
const ragAt = (y) => view(body({ state: 'ko', rag: { v: 9, bones: [], pts: { hip: { x: 100, y }, sh: { x: 100, y }, head: { x: 100, y: y - 8 } } } }), { state: 'ko', rag: true });
const dodging = (o) => view(body({ alt: 220, va: -50, evade: 0.2, ...o }), { state: 'idle', evade: 0.3, alt: 220, aloft: false });
const cracked = (x, y, px = x, py = y) => view(null, null, { fresh: [{ type: 'crack', kind: 'ground', x, y, lines: [[[x, y], [px, py]]] }] });
const ringed = (x, y) => view(null, null, { fresh: [{ type: 'ring', flat: true, x, y, r0: 6, r1: 40, w: 3 }] });
const planks = (x, y) => view(null, null, { fresh: [{ type: 'planks', x, y, bits: [{ vx: 100, vy: -900, tl: 1 }] }] });
// Bodies the fight lifts onto the floor, ice held by the hip among them
const LIFTED = [{ state: 'getup' }, { state: 'fall' }, { state: 'frozen', iceHip: true }];
const heart = (o) => thing({ items: [{ kind: 'heart', rest: true, x: 500, z: 20, alt: 0, ...o }] });
const moved = (state, dx) => view(body({ state, W: stand(450 + dx) }), { state: 'idle', move: null, x: 450, vx: 0, va: 0, J: stand(450) });
const ragStill = { pts: Object.fromEntries(Object.entries(stand(450)).map(([k, j]) => [k, { ...j, px: j.x, py: j.y }])) };
const drawn = (dx, o, was) => view(body({ V: stand(450 + dx), ...o }), { state: 'idle', move: null, x: 450, vx: 0, va: 0, J: stand(450), V: stand(450), ...was });

// How a rule that spans steps is run: the default is one step
const halfSecond = (check, v) => Array.from({ length: 31 }, () => check(v)).flat();
const falling = (check, v) => { const a = check(v); v.game.shots[0].y += 20; return [...a, ...check(v)]; };
// A fighter walking on, at its vx, from the first look to one past the stuck time
const waiting = (_, { fighters, S, game }) => {
  const memo = new Map(), a = stuckCheck(fighters, S, memo, 0, game);
  for (const f of fighters) f.x += f.vx;
  return [...a, ...stuckCheck(fighters, S, memo, TOL.stuck + 1, game)];
};

// For each rule: views that each break it, and views near them that do not
const VIEWS = {
  'finite': { breaks: [view(body({ vx: NaN }))], clean: [view(body())] },
  'state-fields': { breaks: [view(body({ trailOn: true }))], clean: [view(body({ trailOn: true, dash: 0.2 }))] },
  'lying-on-air': { breaks: ['down', 'getup'].map((state) => view(body({ state, alt: 10 }))), clean: [view(body({ state: 'down' }))] },
  'lying-past-ledge': { breaks: [onLedge(560)], clean: [onLedge(540)] },
  'lying-turn': {
    breaks: [view(body({ state: 'getup', W: lie(450, 520, -1) }), { state: 'getup', J: lie(450) })],
    clean: [view(body({ state: 'getup', W: lie(450) }), { state: 'getup', J: lie(450) })],
  },
  'move-off-ledge': {
    breaks: [jabbing({ x: 605, alt: 219, aloft: () => true }), dodging({ x: 605, alt: 219, aloft: () => true })],
    clean: [jabbing({ x: 595 }), dodging({ x: 595 }), jabbing({ x: 605, alt: 219, va: 0, hover: true, aloft: () => true })],
  },
  'sunk': {
    // In the floor getting up, falling, frozen as it lay (#969) and as a ragdoll, and in the ledge it stands on
    breaks: [...LIFTED.map((o) => view(body({ ...o, W: lie(450, 530) }))), ragAt(535), view(body({ alt: 220, W: stand(450, 350) }), { state: 'idle' })],
    clean: [...LIFTED.map((o) => view(body({ ...o, W: lie(450) }))), ragAt(500), view(body({ alt: 220, W: stand(450, 300) }), { state: 'idle' })],
  },
  'bone-through-ledge': { breaks: [shin(330)], clean: [shin(298)], run: halfSecond },
  'shot-through-ledge': { breaks: [thing({ shots: [{ x: 450, y: 290 }] })], clean: [thing({ shots: [{ x: 700, y: 290 }] })], run: falling },
  'marks-on-air': {
    // A crack on air; past a ledge's end, under and over the ledge, and over the floor's back edge (#989)
    breaks: [cracked(450, 400), cracked(590, 300, 610, 303), cracked(310, 300, 290, 303), cracked(450, 300, 460, 308), cracked(450, 300, 460, 299), cracked(450, 505, 460, 499), ringed(450, 400), view(null, null, { fresh: [{ type: 'debris', x: 450, y: 290, bits: [{ vx: 200, vy: 0, tl: 1 }] }] }), planks(450, 290)],
    clean: [cracked(590, 300, 600, 306), cracked(310, 300, 300, 306), cracked(450, 505, 700, 500), ringed(450, 300), view(null, null, { fresh: [{ type: 'debris', x: 450, y: 300, bits: [{ vx: 100, vy: -900, tl: 1 }] }] }), planks(450, 300)],
  },
  // A body thrown into a crate, and a fighter standing in one
  'in-prop': {
    breaks: [crated({ state: 'launched', W: lie(450) }), crated({ state: 'idle' })],
    clean: [crated({ state: 'launched', x: 600, W: lie(600) }), crated({ state: 'idle', x: 600, W: stand(600) })],
    run: halfSecond,
  },
  'weather': { breaks: [sky('off', 'rain'), sky('rain', 'snow'), sky('random', ''), sky('snow', 'snow', NaN)], clean: [sky('off', ''), sky('rain', 'rain'), sky('random', 'snow')] },
  'off-screen': {
    // Past a wall, over the top, and an item below the bottom too
    breaks: [view(body({ W: stand(-20) })), view(body({ W: stand(450, 30) })), heart({ x: 1020 }), heart({ alt: 600 }), heart({ alt: -200 })],
    clean: [view(body({ W: stand(20) })), view(body({ W: stand(450, 120) })), heart({ x: 980 }), heart({ alt: 500 }), heart({ alt: -60 })],
  },
  'jump': { breaks: [moved('idle', 110)], clean: [moved('idle', 90)] },
  'flinch-jump': { breaks: [moved('hit', 25)], clean: [moved('hit', 15)] },
  'snap': {
    breaks: [moved('idle', 60), moved('launched', 60)],
    clean: [moved('idle', 40), view(body({ spin: true, W: stand(510) }), { state: 'idle', move: null, x: 450, vx: 0, va: 0, J: stand(450) })],
  },
  // Knocked out too, up to its ragdoll's first step
  'drawn-snap': { breaks: [drawn(45), drawn(50, { ease: {} }), drawn(45, { state: 'ko', rag: ragStill })], clean: [drawn(35), drawn(43, { ease: {} }), drawn(45, { state: 'ko', rag: ragStill }, { flown: true })] },
  // Dragged too fast, held with its head at the top of the screen, and held too long (#1063)
  'held': {
    breaks: [view(body({ state: 'grabbed', vx: 900, va: 900 })), view(body({ state: 'grabbed', W: stand(450, 70) }))],
    clean: [view(body({ state: 'grabbed', vx: 700, va: 700 })), view(body({ state: 'launched', vx: 900, va: 900 }))],
  },
  // Its holder has let go of it a step ago (#1092)
  'held-up': {
    breaks: [view(body({ state: 'thrown', th: { by: body({ md: null }) } }), { state: 'thrown', loose: true })],
    clean: [view(body({ state: 'thrown', th: { by: body({ md: null }) } }), { state: 'thrown', loose: false }), view(body(), { state: 'thrown', loose: true })],
  },
  'stuck': { breaks: [view(body())], clean: [view(body({ vx: 100 }))], run: waiting },
};

test('every rule of the soak has views here that break it and views that do not (#856)', () => {
  assert.deepEqual(Object.keys(VIEWS).sort(), INVARIANTS.map((r) => r.id).sort());
});

for (const [id, { breaks, clean, run = (check, v) => check(v) }] of Object.entries(VIEWS)) {
  test('the soak rule ' + id + ' reports a view that breaks it, and not one that keeps it (#856)', () => {
    const { check } = INVARIANTS.find((r) => r.id === id);
    breaks.forEach((v, i) => assert.ok(run(check, v).length >= 1, 'breaking view ' + (i + 1) + ' passed'));
    clean.forEach((v, i) => assert.deepEqual(run(check, v), [], 'clean view ' + (i + 1)));
  });
}

test('the soak rule held counts the seconds of a hold, and sees who goes for the one held (#1063)', () => {
  const { check } = INVARIANTS.find((r) => r.id === 'held');
  const held = body({ state: 'grabbed' }), v = view(held);
  const after = (secs) => { let out = []; for (let i = 0; i < secs * 60; i++) out = check(v); return out; };
  assert.deepEqual(after(4.9), []);
  assert.match(after(0.2)[0], /held for 5/);
  const w = view(body({ state: 'grabbed' })), hunter = body({ state: 'idle', target: w.fighters[0], st: 1, aloft: () => false });
  w.fighters.push(hunter);
  check(w); check(w);
  assert.match(check(w)[0], /goes for/);
});
