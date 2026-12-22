// Pins for the rules of the props, the weather, the moving platforms and the replay's drawing
// (issue #681). Each test fails if the rule it names changes: the numbers the README and the
// comments give (the drop count, the rain's dimming of a fireball, the planks' fade), and the
// drawing that no other test reads (the replay's own moment, props among the fighters by depth,
// ledges eased between steps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__t = { drawWeather, setWeatherT, get weatherT() { return weatherT; }, get worldW() { return worldW; },' +
  ' get worldH() { return worldH; }, get floorTop() { return floorTop; }, DEPTH, drawShot, updateShots, shots, sparks, fx, drawFx,' +
  ' drawProp, FLOOR, props, breakProp, bodiesBreakProps, replay, recordReplay, musicListener, music, carryLedge, resize, takeBefore,' +
  ' renderBetween, STEP, ledgeOf };';

// drawProp and drawFighter tell window.__drawn what they draw, in order, while it is a list
function patch(src) {
  const at = [['function drawProp(p) {\n', 'if (window.__drawn) window.__drawn.push({ prop: p, x: p.x, y: p.y, z: p.z, kind: p.kind });'],
    ['function drawFighter(f) {\n', 'if (window.__drawn) window.__drawn.push({ fighter: f.id, z: f.z });']];
  for (const [from, line] of at) {
    if (!src.includes(from)) throw new Error('no ' + JSON.stringify(from));
    src = src.replace(from, () => from + line + '\n');
  }
  return src;
}

// A 2D context that logs each call with the style it was made in, and keeps save() and restore()
function recorder() {
  const log = [], stack = [];
  const st = { globalAlpha: 1, fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1 };
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'save') return () => { stack.push({ ...st }); };
      if (k === 'restore') return () => { if (stack.length) Object.assign(st, stack.pop()); };
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (k in st) return st[k];
      return (...a) => { log.push({ op: k, a, alpha: st.globalAlpha, fill: st.fillStyle, stroke: st.strokeStyle }); };
    },
    set: (_, k, v) => { st[k] = v; return true; },
  });
  return { ctx, log, st };
}

function load({ count = 2, seed = 1, size = [1280, 720], properties = {}, look = false } = {}) {
  const rec = recorder();
  const offscreen = () => ({ getContext: () => stubContext(), style: {}, width: 0, height: 0 });
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa', width: size[0], height: size[1], seed, look, ctx: rec.ctx,
    document: { createElement: offscreen }, expose: EXPOSE, patch, properties,
  });
  return { game, T: window.__t, window, rec };
}
// A value of the sandbox's realm as one of this realm, so deepEqual compares it by value
const plain = (v) => JSON.parse(JSON.stringify(v));
const run = (game, secs, each = () => {}) => { for (let t = 0; t < secs; t += DT) { game.update(DT); each(); } };
// Everyone but the fighters under test stays out of the way, flinching on the floor at the far right
function park(game, keep = []) {
  for (const [i, f] of game.fighters.entries()) {
    if (keep.includes(f)) continue;
    Object.assign(f, { x: game.worldW - 20 - i * 3, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1e6, cool: 999 });
  }
}

// ---------- Weather ----------

// The drops drawWeather() draws now, as { x0, y0, x1, y1 } (rain) or { x, y, r } (snow), and the style
function drops(T, rec) {
  rec.log.length = 0;
  T.drawWeather();
  const out = [];
  let style = null;
  for (let i = 0; i < rec.log.length; i++) {
    const c = rec.log[i];
    if (c.op === 'moveTo' && rec.log[i + 1] && rec.log[i + 1].op === 'lineTo') {
      out.push({ x0: c.a[0], y0: c.a[1], x1: rec.log[i + 1].a[0], y1: rec.log[i + 1].a[1] }); i++;
    } else if (c.op === 'arc') out.push({ x: c.a[0], y: c.a[1], r: c.a[2] });
    else if (c.op === 'stroke') style = c.stroke;
    else if (c.op === 'fill') style = c.fill;
  }
  return { out, style };
}

test('the drop count is min(400, area / 3500) for rain and min(400, area / 5000) for snow', () => {
  let capped = 0;
  for (const size of [[1280, 720], [720, 1280], [1280, 1024]]) for (const scale of [50, 100, 200]) {
    for (const [w, area] of [['rain', 3500], ['snow', 5000]]) {
      const { T, rec } = load({ size, properties: { weather: { value: w }, figurescale: { value: scale } } });
      const n = drops(T, rec).out.length, want = Math.round(T.worldW * T.worldH / area);
      assert.equal(n, Math.min(400, want), w + ' at ' + size.join('x') + ', ' + scale + '%');
      if (want > 400) capped++;
    }
  }
  // A small figure size makes a world large enough to reach the cap
  assert.ok(capped >= 2, 'no world reached the cap');
});

test('rain falls with weatherT, slanted 0.2 across for each unit down, from above the top to the floor', () => {
  const { T, rec } = load({ properties: { weather: { value: 'rain' } } });
  T.setWeatherT(3);
  const a = drops(T, rec).out;
  for (const d of a) {
    const len = d.y1 - d.y0;
    assert.ok(len >= 9 - 1e-9 && len <= 18 + 1e-9, 'a drop ' + len + ' long');
    assert.ok(Math.abs((d.x0 - d.x1) - 0.2 * len) < 1e-9, 'a drop slanted ' + (d.x0 - d.x1) / len);
    // Wrapped across the screen: every drop is within 30 of its sides
    assert.ok(d.x1 >= -30 - 1e-9 && d.x1 <= T.worldW + 30 + 1e-9, 'a drop at x ' + d.x1.toFixed(1));
    assert.ok(d.y0 >= -18 - 1e-9 && d.y1 <= T.floorTop + T.DEPTH + 1e-9, 'a drop at y ' + d.y0.toFixed(1));
  }
  // Drops end at depths over the whole floor, not all at its back edge
  const ends = a.map(d => d.y1).sort((p, q) => p - q);
  assert.ok(ends[ends.length - 1] > T.floorTop + T.DEPTH * 0.6, 'the lowest drop ends at ' + (ends[ends.length - 1] - T.floorTop).toFixed(1) + ' into the floor');
  // Some drops have drifted past the left edge and been wrapped round: without the wrap none
  // would be near the right edge at this time
  assert.ok(a.some(d => d.x1 > T.worldW - 60), 'no drop near the right edge');
  // A short while later (less than any drop takes to fall its span) each drop has fallen v t,
  // 560 to 800 a second, and drifted 0.2 of that to the left, unless it wrapped
  T.setWeatherT(3.01);
  const b = drops(T, rec).out;
  assert.equal(b.length, a.length);
  let fell = 0;
  for (let i = 0; i < a.length; i++) {
    const dy = b[i].y0 - a[i].y0;
    if (dy < 0) continue;   // Started over from the top
    assert.ok(dy >= 5.6 - 1e-6 && dy <= 8 + 1e-6, 'a drop fell ' + dy.toFixed(2) + ' in 0.01 s');
    const dx = b[i].x1 - a[i].x1;
    if (Math.abs(dx) < 10) assert.ok(Math.abs(dx + 0.2 * dy) < 1e-6, 'a drop drifted ' + dx.toFixed(2) + ' as it fell ' + dy.toFixed(2));
    fell++;
  }
  assert.ok(fell > a.length * 0.9, 'only ' + fell + ' of ' + a.length + ' drops fell');
});

test('snow falls with weatherT and sways across', () => {
  const { T, rec } = load({ properties: { weather: { value: 'snow' } } });
  T.setWeatherT(5);
  const a = drops(T, rec).out;
  T.setWeatherT(5.5);
  const b = drops(T, rec).out;
  assert.equal(a.length, b.length);
  let fell = 0, swayed = 0;
  for (let i = 0; i < a.length; i++) {
    const dy = b[i].y - a[i].y, dx = b[i].x - a[i].x;
    if (dy >= 0) { fell++; assert.ok(dy >= 14 - 1e-6 && dy <= 32 + 1e-6, 'a flake fell ' + dy.toFixed(2) + ' in 0.5 s'); }
    // Each drifts 8 a second and sways on a sine of 10
    if (Math.abs(dx) < 100) { assert.ok(Math.abs(dx - 4) <= 20 + 1e-6, 'a flake moved ' + dx.toFixed(2) + ' across'); if (Math.abs(dx - 4) > 1) swayed++; }
  }
  assert.ok(fell > a.length * 0.9, 'only ' + fell + ' of ' + a.length + ' flakes fell');
  assert.ok(swayed > a.length * 0.5, 'only ' + swayed + ' of ' + a.length + ' flakes swayed');
  // A flake moves across even where it has not fallen: the drift and the sway, not the fall
  assert.ok(a.some((d, i) => Math.abs(b[i].x - d.x) > 1 && Math.abs(b[i].x - d.x) < 100));
});

// A fireball flown into a fighter standing in its path; returns the damage it did
function fireballDamage(weather) {
  const { game, T } = load({ properties: { weather: { value: weather } } });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 200, z: 50, alt: 0, state: 'hit', st: 0, dur: 999, facing: 1 });
  Object.assign(e, { x: 400, z: 50, alt: 0, state: 'idle', vx: 0, vz: 0, hp: 100, maxHp: 100, cool: 999, facing: -1 });
  e.W = e.joints();
  const s = { x: 330, y: e.W.sh.y + 6, vx: 500, vy: 0, z: 50, owner: a, m: game.MOVES[0], dmg: 10, life: 3, col: '#ff7a1a', kind: 'fire' };
  T.shots.push(s);
  for (let i = 0; i < 30 && T.shots.includes(s); i++) T.updateShots(DT);
  assert.ok(!T.shots.includes(s), 'the fireball flew on');
  return 100 - e.hp;
}

test('rain fire damage is 0.7 of dry', () => {
  const dry = fireballDamage('off'), wet = fireballDamage('rain');
  assert.ok(dry > 0);
  assert.ok(Math.abs(wet - dry * 0.7) < 1e-9, 'in rain ' + wet + ', dry ' + dry);
});

test("a fireball's alpha in rain is 0.55 of its dry alpha; snow leaves it as it is", () => {
  const alphas = (weather) => {
    const { T, rec } = load({ properties: { weather: { value: weather } } });
    rec.log.length = 0;
    T.drawShot({ x: 300, y: 200, vx: 100, vy: 0, life: 1, col: '#ff7a1a', kind: 'fire' });
    return rec.log.filter(c => c.op === 'fill').map(c => c.alpha);
  };
  const dry = alphas('off'), wet = alphas('rain'), snow = alphas('snow');
  assert.equal(dry.length, 2);
  assert.deepEqual(snow, dry);
  assert.equal(wet.length, dry.length);
  dry.forEach((a, i) => assert.ok(Math.abs(wet[i] - a * 0.55) < 1e-9, 'rain alpha ' + wet[i] + ', dry ' + a));
});

test("a fireball's trail is half as dense in rain", () => {
  const trail = (weather) => {
    const { game, T } = load({ properties: { weather: { value: weather } } });
    park(game);
    const s = { x: 200, y: 100, vx: 1, vy: 0, z: 50, owner: game.fighters[0], m: game.MOVES[0], dmg: 1, life: 1e9, col: '#ff7a1a', kind: 'fire' };
    T.shots.push(s);
    let n = 0;
    for (let i = 0; i < 3000; i++) { T.sparks.length = 0; T.updateShots(DT); n += T.sparks.length; }
    assert.ok(T.shots.includes(s), 'the fireball burst');
    return n;
  };
  const dry = trail('off'), wet = trail('rain');
  // 0.6 a step dry, 0.3 in rain
  assert.ok(Math.abs(dry / 3000 - 0.6) < 0.05, 'dry trail ' + dry);
  assert.ok(Math.abs(wet / 3000 - 0.3) < 0.05, 'rain trail ' + wet);
});

// ---------- Knockout replay ----------

test('a replay frame draws the rain of its recorded moment, and leaves weatherT as it was', () => {
  const { game, T, rec } = load({ properties: { weather: { value: 'rain' } } });
  run(game, 1);
  T.recordReplay();
  const wt = T.replay.buf[0].wt;
  run(game, 1);
  const now = T.weatherT;
  assert.ok(now - wt > 0.5);
  T.setWeatherT(wt); const then = drops(T, rec); T.setWeatherT(now);
  T.replay.phase = 'play'; T.replay.pos = 0;
  rec.log.length = 0;
  game.render();
  const k = rec.log.findIndex(c => c.op === 'stroke' && c.stroke === then.style);
  assert.ok(k >= 0, 'no rain drawn');
  const drawn = rec.log.slice(0, k).filter(c => c.op === 'moveTo').slice(-then.out.length).map(c => c.a);
  assert.deepEqual(drawn, then.out.map(d => [d.x0, d.y0]));
  assert.equal(T.weatherT, now);
});

test('a replay frame draws the recorded props, not those of now', () => {
  const { game, T, window } = load({ properties: { props: { value: true } } });
  run(game, 0.5);
  assert.ok(T.props.length >= 2);
  const was = plain(T.props.map(p => ({ x: p.x, z: p.z, kind: p.kind })));
  T.recordReplay();
  for (const p of [...T.props]) T.breakProp(p, 1);
  T.replay.phase = 'play'; T.replay.pos = 0;
  window.__drawn = [];
  game.render();
  const drawn = plain(window.__drawn.filter(d => d.prop).map(d => ({ x: d.x, z: d.z, kind: d.kind }))).sort((a, b) => a.z - b.z);
  assert.deepEqual(drawn, was.sort((a, b) => a.z - b.z));
  assert.equal(T.props.length, 0, 'the replay left its props in the fight');
});

// The ledge tops render() drew: their x0, y and length
const ledgeTops = (rec) => plain(rec.log.filter(c => c.op === 'fillRect' && c.a[3] === 2.5 && Math.abs(c.alpha - 0.85) < 1e-9).map(c => [c.a[0], c.a[1], c.a[2]]));

test('a replay frame draws the ledges where they were, and leaves them where they are', () => {
  const { game, T, rec } = load({ properties: { platforms: { value: true }, movingplatforms: { value: true } } });
  run(game, 3);
  T.recordReplay();
  const then = plain(game.platforms.map(p => [p.x0, p.y, p.x1 - p.x0]));
  run(game, 3);
  const now = plain(game.platforms.map(p => [p.x0, p.y, p.x1 - p.x0]));
  assert.notDeepEqual(now, then, 'no ledge drifted');
  T.replay.phase = 'play'; T.replay.pos = 0;
  rec.log.length = 0;
  game.render();
  assert.deepEqual(ledgeTops(rec), then);
  assert.deepEqual(plain(game.platforms.map(p => [p.x0, p.y, p.x1 - p.x0])), now);
});

// ---------- Props ----------

test('a prop with a higher z than a fighter is drawn after it, one with a lower z before', () => {
  const { game, T, window } = load({ properties: { props: { value: true } } });
  const [a, b] = game.fighters;
  const [p, q] = T.props;
  Object.assign(p, { z: 70 }); Object.assign(q, { z: 30 });   // Listed out of depth order
  Object.assign(a, { z: 50 }); Object.assign(b, { z: 90 });
  T.props.length = 2;
  window.__drawn = [];
  game.render();
  const order = plain(window.__drawn.map(d => (d.prop ? 'prop ' : 'fighter ') + d.z));
  assert.deepEqual(order, ['prop 30', 'fighter 50', 'prop 70', 'fighter 90']);
});

test('a prop draws its shadow, a barrel its two hoops, and a cracked prop its crack', () => {
  const { T, rec, game } = load({ properties: { props: { value: true } } });
  const drawn = (p) => { rec.log.length = 0; T.drawProp(p); return rec.log.slice(); };
  for (const kind of ['crate', 'barrel']) {
    const w = kind === 'crate' ? 30 : 24, h = kind === 'crate' ? 28 : 32;
    const p = { kind, s: T.FLOOR, li: -1, x: 300, z: 50, y: game.groundY(50), w, h, hp: 2 };
    const whole = drawn(p);
    const e = whole.findIndex(c => c.op === 'ellipse');
    assert.ok(e >= 0, kind + ': no shadow');
    const sh = whole.slice(e).find(c => c.op === 'fill');
    assert.ok(Math.abs(sh.alpha - 0.12) < 1e-9, kind + ': shadow at alpha ' + sh.alpha);
    const t = p.y - h, l = p.x - w / 2;
    const at = (log, x, y) => log.some(c => c.op === 'moveTo' && Math.abs(c.a[0] - x) < 1e-9 && Math.abs(c.a[1] - y) < 1e-9);
    if (kind === 'barrel') for (const v of [0.25, 0.75]) assert.ok(at(whole, l + 1, t + h * v), 'no hoop at ' + v);
    assert.ok(!at(whole, p.x - 2, t + 2), kind + ': a crack on a whole prop');
    const cracked = drawn({ ...p, hp: 1 });
    assert.ok(at(cracked, p.x - 2, t + 2), kind + ': no crack');
    const k = cracked.findIndex(c => c.op === 'moveTo' && Math.abs(c.a[0] - (p.x - 2)) < 1e-9 && Math.abs(c.a[1] - (t + 2)) < 1e-9);
    assert.equal(cracked.slice(k + 1, k + 4).filter(c => c.op === 'lineTo').length, 3, kind + ': the crack is not three lines');
    assert.equal(cracked.slice(k).find(c => c.op === 'stroke').op, 'stroke');
  }
});

test('planks tumble, lie flat once they land, and fade over their last 25%', () => {
  const { T, rec } = load();
  const bit = { vx: 40, vy: -120, tl: 0.4, len: 10, spin: 6 };
  const at = (t) => {
    rec.log.length = 0;
    T.drawFx({ type: 'planks', x: 300, y: 200, bits: [bit], dur: 1.6, t }, 1);
    const f = rec.log.find(c => c.op === 'fillRect'), r = rec.log.find(c => c.op === 'rotate');
    return { alpha: f.alpha, turn: r.a[0] };
  };
  assert.ok(Math.abs(at(0.2).turn - 1.2) < 1e-9, 'a plank in the air turned ' + at(0.2).turn);
  for (const t of [0.5, 1, 1.5]) assert.equal(at(t).turn, 0, 'a plank landed at ' + t + ' s is turned');
  for (const t of [0, 0.6, 1.19]) assert.equal(at(t).alpha, 1, 'faded at ' + t + ' s');
  assert.ok(Math.abs(at(1.4).alpha - 0.5) < 1e-9, 'alpha ' + at(1.4).alpha + ' at 87.5%');
  assert.ok(at(1.59).alpha < 0.05, 'alpha ' + at(1.59).alpha + ' at the end');
});

test('a body launched through a crate keeps 0.7 of its speed', () => {
  const { game, T } = load({ properties: { props: { value: true } } });
  const p = T.props[0], a = game.fighters[0];
  park(game, [a]);
  Object.assign(a, { x: p.x, z: p.z, alt: 0, vx: 500, state: 'launched' });
  a.W = a.joints();
  T.bodiesBreakProps();
  assert.ok(!T.props.includes(p), 'the prop still stands');
  assert.ok(Math.abs(a.vx - 350) < 1e-9, 'flew on at ' + a.vx);
});

test('after a narrowing resize the props stay on screen, at their place along their surface', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { T, window } = load({ seed, properties: { props: { value: true }, platforms: { value: true } } });
    const u = T.props.map(p => p.u);
    window.innerWidth = 640; T.resize();
    T.props.forEach((p, i) => {
      assert.ok(p.x - p.w / 2 > 0 && p.x + p.w / 2 < T.worldW, 'seed ' + seed + ': a prop at x ' + p.x.toFixed(0) + ' of ' + T.worldW.toFixed(0));
      assert.equal(p.u, u[i]);
    });
  }
});

test('a boomerang in flight draws at full alpha, whatever the shot drawn before it left (#672)', () => {
  const { game, rec } = load();
  park(game);
  game.shots.push({ x: 300, y: 200, vx: 100, vy: 0, z: 50, life: 1, col: '#00ffff', kind: 'ice' },
    { x: 400, y: 200, vx: 100, vy: 0, z: 50, life: 1, age: 0.3, col: '#123456', kind: 'boomerang' });
  rec.log.length = 0;
  game.render();
  const ice = rec.log.find(c => c.op === 'fill' && c.fill === '#00ffff'), bm = rec.log.find(c => c.op === 'stroke' && c.stroke === '#123456');
  assert.ok(ice && bm, 'a shot was not drawn');
  assert.equal(ice.alpha, 0.9);
  assert.equal(bm.alpha, 1, 'the boomerang drawn at alpha ' + bm.alpha);
});

// ---------- Music ----------

test('a NaN in the audio feed leaves music.level finite', () => {
  const { T } = load({ properties: { audioreactive: { value: true } } });
  const feed = Array.from({ length: 128 }, (_, i) => (i % 7 ? 0.6 : NaN));
  for (let i = 0; i < 30; i++) T.musicListener(feed);
  assert.ok(Number.isFinite(T.music.level) && T.music.level > 0, 'level ' + T.music.level);
  assert.ok(Number.isFinite(T.music.avg) && Number.isFinite(T.music.beat));
});

// ---------- Moving platforms ----------

// A ledge drifting on axis, long enough to hold a body, and the game
function onMover(axis, properties = {}) {
  for (let seed = 1; seed <= 40; seed++) {
    const l = load({ seed, count: 4, properties: { platforms: { value: true }, movingplatforms: { value: true }, ...properties } });
    const p = l.game.platforms.find(q => q.drift && q.drift.axis === axis && q.x1 - q.x0 > 100);
    if (p) return { ...l, p };
  }
  assert.fail('no seed drifts a ledge on ' + axis);
}

for (const axis of ['x', 'y']) {
  test('a resting ragdoll keeps its place on a ledge drifting on ' + axis, () => {
    const { game, p } = onMover(axis);
    const b = game.fighters[1];
    park(game, [b]);
    Object.assign(b, { x: (p.x0 + p.x1) / 2, z: 80, va: 0, vx: 0, vz: 0, state: 'idle', hp: 1e6 });
    b.alt = game.groundY(b.z) - p.y;
    b.W = b.joints(); b.hp = 0; b.ko(0, 0);
    run(game, 5);   // Comes to rest
    assert.ok(b.rag.age > 3.5, 'the ragdoll is not at rest');
    const rel = () => Object.values(b.rag.pts).map(o => [o.x - p.x0, o.y - p.y]);
    const start = rel(), was = [p.x0, p.y];
    run(game, 4, () => {
      rel().forEach(([x, y], i) => assert.ok(Math.abs(x - start[i][0]) < 1e-6 && Math.abs(y - start[i][1]) < 1e-6, 'a ragdoll point slid ' +
        (x - start[i][0]).toFixed(2) + ', ' + (y - start[i][1]).toFixed(2) + ' on the ledge'));
    });
    assert.ok(Math.abs(p.x0 - was[0]) + Math.abs(p.y - was[1]) > 2, 'the ledge hardly moved');
  });
}

test('a drifting ledge moves where a thrown body will land on it, and where a lying body settles from', () => {
  const { game, T, p } = onMover('y');
  const [a, b] = game.fighters;
  park(game, [a, b]);
  Object.assign(a, { x: p.x0 + 30, z: 50, state: 'thrown', th: { on: p, hx: 10, hy: 20, hx1: p.x0 + 30, hy1: p.y - 14 } });
  a.alt = game.groundY(a.z) - p.y;
  Object.assign(b, { x: p.x0 + 60, z: 50, va: 0, vx: 0, vz: 0, state: 'down', st: 0, settle: { x: p.x0 + 60, y: p.y - 10 } });
  b.alt = game.groundY(b.z) - p.y;
  assert.equal(T.ledgeOf(b), p);
  const th = { ...a.th }, se = { ...b.settle }, alt = a.alt;
  T.carryLedge(p, 3, -2);
  assert.equal(a.th.hx1, th.hx1 + 3); assert.equal(a.th.hy1, th.hy1 - 2);
  assert.equal(a.th.hx, th.hx, 'the flying hip was moved');
  assert.equal(a.alt, alt + 2);
  assert.equal(b.settle.x, se.x + 3); assert.equal(b.settle.y, se.y - 2);
});

test('a ragdoll lying across a ledge end down to the floor simulates again, not carried', () => {
  const { game, T, p } = onMover('x');
  const b = game.fighters[1];
  park(game, [b]);
  Object.assign(b, { x: p.x1 - 10, z: 50, alt: game.groundY(50) - p.y, state: 'idle', hp: 1e6 });
  b.W = b.joints(); b.hp = 0; b.ko(0, 0);
  const P = b.rag.pts, keys = Object.keys(P);
  keys.forEach((k, i) => {
    const o = P[k];
    if (i === 0) { o.x = p.x1 + 20; o.y = game.groundY(b.z) - 1.5; }
    else { o.x = p.x1 - 5 - i; o.y = p.y - (k === 'head' ? game.L.head : 1.5); }
    o.px = o.x; o.py = o.y;
  });
  b.rag.age = 10;
  const was = keys.map(k => [P[k].x, P[k].y]);
  T.carryLedge(p, 2, 0);
  assert.ok(b.rag.age <= 3.5, 'the ragdoll stays at rest');
  assert.deepEqual(keys.map(k => [P[k].x, P[k].y]), was, 'the ragdoll was carried');
});

test('after a resize the drifting ledges keep their drift', () => {
  const { game, T, window } = load({ count: 4, properties: { platforms: { value: true }, movingplatforms: { value: true } } });
  run(game, 3);
  const was = plain(game.platforms.map(p => p.drift && { axis: p.drift.axis, t0: p.drift.t0, phase: p.drift.phase }));
  assert.ok(was.some(Boolean));
  window.innerWidth = 1200; T.resize();
  assert.deepEqual(plain(game.platforms.map(p => p.drift && { axis: p.drift.axis, t0: p.drift.t0, phase: p.drift.phase })), was);
});

test('a drifting ledge, and a prop on it, are drawn on the way between steps', () => {
  let tried = 0;
  for (let seed = 1; seed <= 40 && !tried; seed++) {
    const { game, T, rec, window } = load({ seed, count: 2, properties: { platforms: { value: true }, movingplatforms: { value: true }, props: { value: true } } });
    const q = T.props.find(r => r.s.drift);
    if (!q) continue;
    tried++;
    park(game);
    run(game, 1);
    T.takeBefore();
    const before = game.platforms.map(p => [p.x0, p.y]), qb = [q.x, q.y];
    game.update(T.STEP);
    const after = game.platforms.map(p => [p.x0, p.y]), qa = [q.x, q.y];
    assert.ok(Math.abs(qa[0] - qb[0]) + Math.abs(qa[1] - qb[1]) > 0.05, 'the prop did not move');
    rec.log.length = 0; window.__drawn = [];
    T.renderBetween(0.5);
    const tops = ledgeTops(rec);
    game.platforms.forEach((p, i) => {
      const mid = [(before[i][0] + after[i][0]) / 2, (before[i][1] + after[i][1]) / 2];
      assert.ok(Math.abs(tops[i][0] - mid[0]) < 1e-9 && Math.abs(tops[i][1] - mid[1]) < 1e-9, 'ledge ' + i + ' drawn at ' + tops[i] + ', not ' + mid);
    });
    const d = window.__drawn.find(r => r.prop === q);
    assert.ok(Math.abs(d.x - (qa[0] + qb[0]) / 2) < 1e-9 && Math.abs(d.y - (qa[1] + qb[1]) / 2) < 1e-9, 'the prop drawn at ' + d.x + ', ' + d.y);
    assert.deepEqual([q.x, q.y], qa, 'the prop was left where it was drawn');
  }
  assert.ok(tried, 'no seed puts a prop on a drifting ledge');
});
