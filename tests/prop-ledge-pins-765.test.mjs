// Pins for rules of the props and the ledges that could change with every test green (issue #765):
// how a fighter is moved out of a prop, where props may be laid out and slid to, which shots a prop
// stops, how fast a ledge drifts, and where a settling body is after a resize.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__t = { props, items, addProp, layoutProps, placeProps, standClear, clearOfBodies, propOnPath, ledgeOf, FLOOR, setDrift, driftRoom };';

// The game with nobody on the floor's middle, and rolls: the numbers the fight draws next, each 0
// to 1, then 0.5
function load(opts = {}) {
  const rolls = [], listeners = {};
  const l = loadMain({
    random: () => (rolls.length ? rolls.shift() : 0.5), look: false, expose: EXPOSE,
    window: { addEventListener: (k, f) => { listeners[k] = f; } }, ...opts,
  });
  const resize = (w, h) => { l.window.innerWidth = w; l.window.innerHeight = h; listeners.resize(); };
  const T = l.window.__t;
  l.game.fighters.forEach((f, i) => put(l.game, f, l.game.worldW - 20 - i * 3, 0));
  T.props.length = 0;
  return { ...l, T, rolls, resize };
}
// Fighter f at x and depth z, on ledge p or the floor, held in state
function put(game, f, x, z, p = null, state = 'hit', more = {}) {
  f.setState(state);
  Object.assign(f, { x, z, alt: p ? game.groundY(z) - p.y : 0, va: 0, vx: 0, vz: 0, facing: 1, rot: 0, dur: 99, downDur: 99, hp: 1000, cool: 99 }, more);
  f.W = f.joints();
}
const LIE = { rot: Math.PI / 2, fallSign: 1 };
const LEDGES = { platforms: { value: true } }, PROPS = { props: { value: true } };

// ---------- Out of a prop ----------

test('a fighter on a ledge moved out of a prop keeps its feet on the top', () => {
  const { game, T } = load({ properties: LEDGES });
  const p = game.platforms[0], f = game.fighters[0], x = (p.x0 + p.x1) / 2;
  T.addProp('crate', p, 0, x, 60);
  for (const z of [62, 58]) {
    put(game, f, x, z, p);
    for (let i = 0; i < 12; i++) {
      T.standClear(DT);
      assert.ok(Math.abs(game.groundY(f.z) - f.alt - p.y) < 1e-9, 'its feet are ' + (game.groundY(f.z) - f.alt - p.y).toFixed(1) + ' off the top');
    }
    assert.ok(Math.abs(Math.abs(f.z - 60) - 16) < 1e-9, 'it is ' + (f.z - 60) + ' from the middle of the prop');
  }
});

test('a vanished fighter is not moved out of a prop', () => {
  const { game, T } = load();
  const f = game.fighters[0];
  T.addProp('crate', T.FLOOR, -1, 400, 60);
  put(game, f, 400, 62);
  f.invis = true;
  T.standClear(DT);
  assert.equal(f.z, 62);
  f.invis = false;
  T.standClear(DT);
  assert.ok(f.z > 62, 'one in sight is not moved out either');
});

// ---------- Where props go ----------

test('a prop slid clear of a body lying on its ledge stays whole on the ledge', () => {
  const { game, T } = load({ properties: LEDGES });
  const p = game.platforms[0], f = game.fighters[0];
  let slid = 0;
  for (const side of [-1, 1]) for (let back = 20; back <= 100; back += 5) {
    const end = side < 0 ? p.x0 : p.x1;
    T.props.length = 0;
    T.addProp('crate', p, 0, end - side * 16, 60);
    put(game, f, end - side * back, 60, p, 'down', { ...LIE, facing: side });
    if (T.clearOfBodies('crate', p, end - side * 16, 60)) continue;
    slid++;
    T.placeProps();
    for (const q of T.props) assert.ok(q.x - q.w / 2 >= p.x0 && q.x + q.w / 2 <= p.x1, 'a crate at ' + q.x.toFixed(0) + ' hangs past the ledge, ' + p.x0.toFixed(0) + ' to ' + p.x1.toFixed(0));
  }
  assert.ok(slid >= 6, 'only ' + slid + ' bodies lay in the crate');
});

// The rolls that try a crate at x and depth z of a stretch from a to b
const tryAt = (x, z, a, b) => [(x - a) / (b - a), (z - 16) / (120 - 32), 0.1];

test('no prop is laid out on an item', () => {
  const { game, T, rolls } = load({ properties: PROPS });
  const W = game.worldW, floor = x => tryAt(x, 60, 0.15 * W, 0.85 * W);
  T.items.push({ kind: 'heart', x: 400, z: 60, alt: 0, va: 0, t: 0, rest: true });
  rolls.push(...floor(400), ...floor(429), ...floor(371), ...floor(431), ...floor(300), ...floor(600));
  T.layoutProps();
  assert.deepEqual(Array.from(T.props, p => Math.round(p.x)), [431, 300, 600]);
});

test('a ledge holds a prop only from 120 wide', () => {
  const { game, T, rolls } = load({ properties: { ...PROPS, ...LEDGES } });
  const W = game.worldW, [a, b, c] = game.platforms, floor = x => tryAt(x, 60, 0.15 * W, 0.85 * W);
  const on = widths => {
    [a, b, c].forEach((p, i) => { p.x1 = p.x0 + widths[i]; });
    rolls.length = 0;
    rolls.push(...floor(200), ...floor(400), ...floor(600));
    // For each ledge wide enough: a prop, please, in its middle
    for (const w of widths) if (w >= 120) rolls.push(0.9, 0.5, 0.5, 0.1);
    rolls.push(0.9, 0.5, 0.5, 0.1, 0.9, 0.5, 0.5, 0.1);
    T.layoutProps();
    return [a, b, c].map(p => T.props.filter(q => q.s === p).length);
  };
  assert.deepEqual(on([119, 60, 90]), [0, 0, 0]);
  assert.deepEqual(on([121, 119, 160]), [1, 0, 1]);
});

test('a prop is laid out at least 12 from a body lying down (#677)', () => {
  const { game, T, rolls } = load({ properties: PROPS });
  const f = game.fighters[0], W = game.worldW, floor = x => tryAt(x, 60, 0.15 * W, 0.85 * W);
  put(game, f, 480, 60, null, 'down', LIE);
  const J = Object.entries(f.W).map(([k, j]) => [j.x, k === 'head' ? game.L.head : 1]);
  const lo = Math.min(...J.map(([x, r]) => x - r)), hi = Math.max(...J.map(([x, r]) => x + r));
  assert.ok(hi - lo > 60, 'the body does not lie');
  // A crate is 30 wide
  rolls.push(...floor(hi + 15 + 11), ...floor(lo - 15 - 11), ...floor(hi + 15 + 13), ...floor(lo - 15 - 13), ...floor(700));
  T.layoutProps();
  assert.deepEqual(Array.from(T.props, p => Math.round(p.x)), [hi + 28, lo - 28, 700].map(Math.round));
});

// ---------- Shots past a prop ----------

test('a prop stops the shots within 13 of its middle in depth, and lets those of a fighter beside it past', () => {
  const { game, T } = load();
  const a = game.fighters[0];
  const flies = z => {
    T.props.length = 0; game.shots.length = 0;
    T.addProp('crate', T.FLOOR, -1, 400, 60);
    game.shots.push({ x: 370, y: game.groundY(60) - 24, vx: 620, vy: 0, z, life: 3, kind: 'star', col: '#fff', dmg: 3, owner: a, m: game.MOVE_BY.shuriken });
    for (let i = 0; i < 5; i++) game.updateShots(DT);
    return game.shots.length === 1;
  };
  for (const dz of [0, 12, -12]) assert.ok(!flies(60 + dz), 'a shot ' + dz + ' off in depth flew through');
  // A fighter moved out of the prop (standClear) stands 16 from its middle
  put(game, a, 400, 61);
  for (let i = 0; i < 12; i++) T.standClear(DT);
  assert.equal(a.z, 76);
  for (const z of [a.z, 44, 74]) assert.ok(flies(z), 'a shot at ' + (z - 60) + ' off in depth was stopped');
});

// ---------- Drifting ledges ----------

// The fastest ledge p moves over secs, in units a second
function fastest(game, p, secs) {
  let v = 0;
  for (let t = 0; t < secs; t += DT) {
    const { x0, y } = p;
    game.update(DT);
    v = Math.max(v, Math.abs(p.x0 - x0) / DT, Math.abs(p.y - y) / DT);
  }
  return v;
}

test('a ledge drifts at most 18 a second, however short a period it is given', () => {
  const { game, T } = load({ properties: LEDGES });
  let tried = 0;
  for (const p of game.platforms) for (const axis of ['x', 'y']) {
    const [lo, hi] = T.driftRoom(p, axis);
    if (hi - lo < 12) continue;
    tried++;
    T.setDrift(p, axis, 1, 1);
    const v = fastest(game, p, 14);
    assert.ok(v > 17.5 && v <= 18 + 1e-6, 'a ledge drifts at ' + v.toFixed(1) + ' on ' + axis);
    p.drift = null;
  }
  assert.ok(tried >= 3, 'only ' + tried + ' ways to drift');
});

test('a ledge with more room to drift after a resize still drifts at most 18 a second', () => {
  const { game, T, resize } = load({ width: 720, height: 1280, properties: { ...LEDGES, movingplatforms: { value: true } } });
  const p = game.platforms[0], room = () => { const [lo, hi] = T.driftRoom(game.platforms[0], 'x'); return hi - lo; };
  for (const q of game.platforms) q.drift = null;
  const narrow = room();
  T.setDrift(p, 'x', 1, 1);
  resize(1280, 720);
  assert.ok(room() > narrow * 1.5, 'room ' + narrow.toFixed(0) + ', then ' + room().toFixed(0));
  assert.ok(game.platforms[0].drift, 'the ledge stopped');
  const v = fastest(game, game.platforms[0], 14);
  assert.ok(v > 17.5 && v <= 18 + 1e-6, 'it drifts at ' + v.toFixed(1));
});

// ---------- Resize ----------

test('a resize while a body settles from a landing leaves it lying where it landed (#630)', () => {
  const { game, resize } = load();
  const f = game.fighters[0];
  put(game, f, 480, 60);
  f.retake();
  f.launch(60, -200); f.rot = 2;
  for (let i = 0; i < 30 && f.state !== 'down'; i++) game.update(DT);
  assert.ok(f.state === 'down' && f.ease, 'it did not land');
  const off = (A, B) => Math.max(...Object.keys(A).map(k => Math.hypot(A[k].x - B[k].x, A[k].y - B[k].y)));
  assert.ok(off(f.W, f.joints()) > 10, 'it had settled already');
  resize(1000, 640);
  assert.equal(f.ease, null);
  assert.ok(off(f.W, f.joints()) < 1e-9, 'it is drawn ' + off(f.W, f.joints()).toFixed(0) + ' from where it lies');
});
