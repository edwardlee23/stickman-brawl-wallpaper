// Moving platforms (issue #625, part 2 of 3): with Floating platforms on, the "Moving platforms"
// setting makes some ledges drift slowly up and down or side to side, carrying whoever and
// whatever stands or lies on them (fighters, lying bodies, ragdolls, items, props, a crack in the
// top), never into a wall, off screen or through another ledge, and the fighters jump onto a
// ledge where it will be. The last tests are the issue's acceptance run: five minutes of fight
// at 2, 8 and 16 fighters with no fighter stuck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe } from './soak.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__m = { get floorTop() { return floorTop; }, get worldW() { return worldW; }, FIG_TOP, WALL, DRIFT_SPEED,' +
  ' props, items, fx, spawnItem, ledgeOf, crack };';

function load({ count = 4, seed = 1, size = [1280, 720], moving = true, extra = {} } = {}) {
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa', width: size[0], height: size[1], seed, expose: EXPOSE, look: false,
    properties: { platforms: { value: true }, movingplatforms: { value: moving }, ...extra },
  });
  return { game, M: window.__m, we: window.wallpaperPropertyListener };
}
// Everyone but the fighters under test stays out of the way, flinching on the floor at the far right
function park(game, keep = []) {
  for (const [i, f] of game.fighters.entries()) {
    if (keep.includes(f)) continue;
    Object.assign(f, { x: game.worldW - 20 - i * 3, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1e6, cool: 999 });
  }
}
const run = (game, secs, each = () => {}) => { for (let t = 0; t < secs; t += DT) { game.update(DT); each(); } };
// Array.from makes the list in this realm, not main.js's, so deepEqual compares it by value
const snap = (game) => Array.from(game.platforms, p => ({ x0: p.x0, x1: p.x1, y: p.y }));
const moving = (game) => game.platforms.filter(p => p.drift);

test('Moving platforms is off by default, and with it off no ledge moves', () => {
  const { game } = loadMain({ search: '?count=4&mode=ffa', properties: { platforms: { value: true } } });
  assert.equal(game.cfg.moving, false);
  const a = snap(game);
  run(game, 5);
  assert.deepEqual(snap(game), a);
});

test('the setting is in the panel only with Floating platforms on, labelled in every language', async () => {
  const { readFileSync } = await import('node:fs');
  const pj = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8'));
  const p = pj.general.properties.movingplatforms;
  assert.ok(p, 'no movingplatforms setting');
  assert.equal(p.type, 'bool'); assert.equal(p.value, false); assert.equal(p.condition, 'platforms.value');
  for (const lang of ['en-us', 'zh-cht', 'zh-chs', 'ja-jp']) assert.ok(pj.general.localization[lang][p.text], lang + ' has no ' + p.text);
});

test('with it on, some ledges drift, slowly, inside the screen and apart from each other', () => {
  for (const size of [[1280, 720], [720, 1280], [1280, 1024]]) for (const scale of [50, 100, 200]) for (let seed = 1; seed <= 4; seed++) {
    const { game, M } = load({ seed, size, extra: { figurescale: { value: scale } } });
    const what = size.join('x') + ' ' + scale + '% seed ' + seed;
    // A portrait screen at 200% has its two short side ledges at the jump ceiling, by the walls and
    // too near each other to drift toward: no room, so they stay still
    const room = !(size[0] === 720 && scale === 200);
    assert.equal(moving(game).length >= 1, room, what + (room ? ': no ledge drifts' : ': a ledge with no room drifts'));
    let was = snap(game), far = 0;
    const start = snap(game);
    run(game, 20, () => {
      const now = snap(game);
      now.forEach((p, i) => {
        const d = Math.max(Math.abs(p.x0 - was[i].x0), Math.abs(p.y - was[i].y));
        assert.ok(d <= M.DRIFT_SPEED * DT + 1e-9, what + ': a ledge moved ' + d.toFixed(2) + ' in a step');
        assert.ok(Math.abs(p.x1 - p.x0 - (start[i].x1 - start[i].x0)) < 1e-6, what + ': a ledge changed its length');
        far = Math.max(far, Math.abs(p.x0 - start[i].x0), Math.abs(p.y - start[i].y));
        assert.ok(p.x0 >= M.WALL + 16 - 1e-6 || p.x0 >= start[i].x0 - 1e-6, what + ': a ledge at x ' + p.x0.toFixed(1) + ', by the wall');
        assert.ok(p.x1 <= M.worldW - M.WALL - 16 + 1e-6 || p.x1 <= start[i].x1 + 1e-6, what + ': a ledge at x ' + p.x1.toFixed(1) + ', by the wall');
        assert.ok(p.y >= M.FIG_TOP - 1e-6 && p.y <= M.floorTop - 25 + 1e-6, what + ': a ledge at y ' + p.y.toFixed(1));
      });
      const xs = now.slice().sort((a, b) => a.x0 - b.x0);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i].x0 - xs[i - 1].x1 >= Math.min(60, start.map(q => q.x0).sort((a, b) => a - b)[i] - start.map(q => q.x1).sort((a, b) => a - b)[i - 1]) - 1e-6, what + ': two ledges ' + (xs[i].x0 - xs[i - 1].x1).toFixed(1) + ' apart');
      was = now;
    });
    if (room) assert.ok(far >= 8, what + ': the ledges drifted only ' + far.toFixed(1));
  }
});

// A ledge that drifts on the given axis, and the game with everyone else parked
function onMover(axis, opts = {}) {
  for (let seed = 1; seed <= 40; seed++) {
    const l = load({ seed, ...opts });
    const p = l.game.platforms.find(q => q.drift && q.drift.axis === axis && q.x1 - q.x0 > 100);
    if (p) return { ...l, p };
  }
  assert.fail('no seed drifts a ledge on ' + axis);
}

for (const axis of ['x', 'y']) {
  test('a ledge drifting on ' + axis + ' carries a fighter standing on it, its feet on the top', () => {
    const { game, p } = onMover(axis);
    const a = game.fighters[0];
    park(game, [a]);
    const mid = (p.x0 + p.x1) / 2;
    Object.assign(a, { x: mid, z: 60, va: 0, vx: 0, vz: 0, state: 'block', st: 0, dur: 999, hp: 1e6 });
    a.alt = game.groundY(a.z) - p.y;
    let moved = 0;
    run(game, 8, () => {
      a.st = 0;
      assert.ok(!a.aloft(), 'it fell off');
      assert.ok(Math.abs(game.groundY(a.z) - a.alt - p.y) < 1e-6, 'its feet left the top');
      assert.ok(Math.abs(a.x - (p.x0 + p.x1) / 2) < 1e-6, 'it slid along the ledge');
      moved = Math.max(moved, Math.abs(a.x - mid), Math.abs(game.groundY(a.z) - a.alt - (game.groundY(a.z) - game.groundY(a.z))));
    });
    assert.ok(moved > 0);
  });

  test('a ledge drifting on ' + axis + ' carries a lying body, a ragdoll, an item, a prop and a crack', () => {
    const { game, M, p } = onMover(axis, { extra: { items: { value: true }, props: { value: true } } });
    const [a, b] = game.fighters;
    park(game, [a, b]);
    const mid = (p.x0 + p.x1) / 2;
    Object.assign(a, { x: mid - 25, z: 40, va: 0, vx: 0, vz: 0, state: 'down', st: 0, downDur: 999, hp: 1e6, rot: Math.PI / 2, fallSign: 1 });
    a.alt = game.groundY(a.z) - p.y;
    Object.assign(b, { x: mid + 25, z: 80, va: 0, vx: 0, vz: 0, state: 'idle', hp: 1e6 });
    b.alt = game.groundY(b.z) - p.y;
    b.W = b.joints(); b.hp = 0; b.ko(0, 0);
    run(game, 3);   // The ragdoll comes to rest on the top
    const it = M.spawnItem('heart', mid, 100, game.groundY(100) - p.y);
    it.rest = true; it.va = 0;
    M.crack(mid + 10, p.y, 'ground', 10);
    const ck = M.fx[M.fx.length - 1];
    const prop = M.props.find(q => q.s === p);
    const rel = (x) => x - p.x0;
    const ra = { x: rel(a.x) }, rit = rel(it.x), rck = rel(ck.x), rp = prop && rel(prop.x);
    run(game, 6, () => {
      a.st = 0;
      assert.ok(Math.abs(rel(a.x) - ra.x) < 1e-6, 'the lying body slid on the ledge');
      assert.ok(Math.abs(a.alt - a.surfaceAlt()) < 0.5 && Math.abs(game.groundY(a.z) - a.alt - p.y) < 1e-6, 'the lying body left the top');
      const hip = b.rag.pts.hip;
      assert.ok(hip.x > p.x0 && hip.x < p.x1 && hip.y < p.y && hip.y > p.y - 30, 'the ragdoll left the ledge: hip at ' + hip.x.toFixed(1) + ', ' + (hip.y - p.y).toFixed(1));
      for (const [k, o] of Object.entries(b.rag.pts)) if (o.x > p.x0 + 1 && o.x < p.x1 - 1) assert.ok(o.y - p.y < 8, 'ragdoll ' + k + ' sank ' + (o.y - p.y).toFixed(1) + ' into the ledge');
      if (M.items.includes(it)) {
        assert.ok(Math.abs(rel(it.x) - rit) < 1e-6 && Math.abs(game.groundY(it.z) - it.alt - p.y) < 1e-6, 'the item left its place on the ledge');
      }
      if (M.fx.includes(ck)) assert.ok(Math.abs(rel(ck.x) - rck) < 1e-6 && Math.abs(ck.y - p.y) < 1e-6, 'the crack stayed behind');
      if (prop && M.props.includes(prop)) {
        assert.ok(Math.abs(rel(prop.x) - rp) < 1e-6, 'the prop slid on the ledge');
        assert.ok(Math.abs(prop.y - p.y) < 1e-6, 'the prop is not on the top');
      }
    });
  });
}

test('a throw onto a drifting ledge lands the body lying on it, not on air', () => {
  let tried = 0;
  for (let seed = 1; seed <= 40 && tried < 6; seed++) {
    const { game } = load({ seed });
    const p = game.platforms.find(q => q.drift && q.drift.axis === 'y' && q.x1 - q.x0 > 150);
    if (!p) continue;
    tried++;
    const [a, b] = game.fighters;
    park(game);
    run(game, 2.5 * seed % 3);   // Throws at different points of the drift
    const z = 60, alt = game.groundY(z) - p.y;
    Object.assign(a, { x: p.x0 + 110, z, alt, va: 0, vx: 0, vz: 0, state: 'idle', facing: 1, hp: 1e6, cool: 999 });
    Object.assign(b, { x: p.x0 + 130, z, alt, va: 0, vx: 0, vz: 0, state: 'idle', facing: -1, hp: 1e6, cool: 999 });
    a.W = a.joints(); b.W = b.joints();
    a.move = game.MOVES.find(m => m.grab === 'over');
    a.applyGrab(b);
    a.move = null; a.state = 'hit'; a.st = 0; a.dur = 999;
    run(game, 0.8, () => { a.st = 0; });
    assert.equal(b.state, 'down', 'seed ' + seed + ': ' + b.state);
    const gap = b.alt - b.surfaceAlt();
    assert.ok(Math.abs(gap) <= 0.5, 'seed ' + seed + ': the body lies ' + gap.toFixed(2) + ' above its surface');
  }
  assert.ok(tried > 0, 'no seed drifts a long ledge up and down');
});

test('a fighter on the floor jumps onto a target on a drifting ledge', () => {
  let tried = 0;
  for (let seed = 1; seed <= 40 && tried < 12; seed++) {
    const { game } = load({ seed, count: 2 });
    const p = game.platforms.find(q => q.drift && q.x1 - q.x0 > 100);
    if (!p) continue;
    tried++;
    const [a, b] = game.fighters;
    Object.assign(b, { x: (p.x0 + p.x1) / 2, z: 60, va: 0, vx: 0, vz: 0, state: 'block', st: 0, dur: 999, hp: 1e6 });
    b.alt = game.groundY(b.z) - p.y;
    // Held from attacking, so it only gets there
    Object.assign(a, { x: p.x0 - 120 > 30 ? p.x0 - 120 : p.x1 + 120, z: 60, alt: 0, va: 0, vx: 0, state: 'idle', hp: 1e6, target: b, retarget: 999, cool: 999 });
    let on = false;
    for (let t = 0; t < 6 && !on; t += DT) {
      game.update(DT);
      b.st = 0; a.cool = 999;
      on = a.state === 'idle' && !a.aloft() && a.alt > 0 && Math.abs(game.groundY(a.z) - a.alt - p.y) < 0.5;
    }
    assert.ok(on, 'seed ' + seed + ': still ' + a.state + ' at x ' + a.x.toFixed(0) + ', alt ' + a.alt.toFixed(0) + ' after 6 s');
  }
  assert.ok(tried > 0);
});

test('turning it off stops the ledges where they are; a new round puts them back', () => {
  const { game, we } = load();
  run(game, 3);
  const a = snap(game);
  we.applyUserProperties({ movingplatforms: { value: false } });
  run(game, 2);
  assert.deepEqual(snap(game), a);
  game.newRound();
  const b = snap(game);
  const { game: g2 } = loadMain({ search: '?count=4&mode=ffa', look: false, properties: { platforms: { value: true } } });
  assert.deepEqual(b, snap(g2));
});

// The issue's acceptance: five minutes of simulated fights at 2, 8 and 16 fighters, with Floating
// platforms, Moving platforms and Items on, and no fighter stuck, on its ledge or anywhere
for (const count of [2, 8, 16]) {
  test('acceptance: five minutes at ' + count + ' fighters on moving ledges with no fighter stuck (#625)', () => {
    const c = matrix().find(d => d.count === count && d.moving && d.platforms && d.items && !d.props && d.styles === 'all' && d.scale === 100 &&
      d.size === 'landscape' && d.rules === 'normal' && d.mode === 'ffa' && !d.change);
    assert.ok(c, 'no soak case with moving ledges at ' + count + ' fighters');
    const fails = soak(c, { seed: 1, seconds: 300, only: ['stuck', 'lying-on-air', 'sunk', 'lying-past-ledge'] });
    assert.deepEqual(fails.slice(0, 10).map(f => describe(c, 1, f)), []);
  });
}
