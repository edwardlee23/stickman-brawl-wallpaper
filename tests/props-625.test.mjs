// Breakable props (issue #625, part 1 of 3): the Props setting stands crates and barrels on the
// floor and, with Floating platforms on, on a ledge. A fighter on its feet steps round one in
// depth; a body thrown, knocked flying, falling or knocked out into one breaks it; a fireball or an
// energy blast stops at one and breaks it, and a smaller shot stops at it; props come back with
// each round. The last test is the issue's acceptance run: five minutes of fight at 2, 8 and 16
// fighters with nobody stuck inside a prop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe } from './soak.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__p = { props, DEPTH, PROP_D, PROP_STAND, breakProp, layoutProps, propBase, updateShots, shots, fx, items, spawnItem,' +
  ' get worldW() { return worldW; } };';

function load({ count = 4, platforms = false, seed = 1, size = [1280, 720], extra = {} } = {}) {
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa', width: size[0], height: size[1], seed, expose: EXPOSE, look: false,
    properties: { props: { value: true }, platforms: { value: platforms }, ...extra },
  });
  return { game, P: window.__p, we: window.wallpaperPropertyListener };
}
// Everyone but the fighters under test stays out of the way, flinching at the far right
function park(game, keep = []) {
  for (const [i, f] of game.fighters.entries()) {
    if (keep.includes(f)) continue;
    Object.assign(f, { x: game.worldW - 20 - i * 3, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1e6, cool: 999 });
  }
}
const run = (game, secs, until = () => false) => { for (let t = 0; t < secs && !until(); t += DT) game.update(DT); };
const floorProps = (game, P) => P.props.filter(p => p.y === game.groundY(p.z));

test('Props is off by default and lays out nothing', () => {
  const { game } = loadMain({ search: '?count=4&mode=ffa' });
  assert.equal(game.cfg.props, false);
  assert.equal(game.props.length, 0);
});

test('Props on stands crates and barrels on the floor, inside the screen, apart from each other', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { game, P } = load({ seed });
    const ps = floorProps(game, P);
    assert.ok(ps.length >= 2, 'seed ' + seed + ': ' + ps.length + ' props on the floor');
    for (const p of ps) {
      assert.ok(['crate', 'barrel'].includes(p.kind), p.kind);
      assert.ok(p.x - p.w / 2 > 0 && p.x + p.w / 2 < P.worldW, 'prop at x ' + p.x);
      // Far enough from the front and back of the floor that a fighter can step round it either way
      assert.ok(p.z >= P.PROP_STAND && p.z <= P.DEPTH - P.PROP_STAND, 'prop at depth ' + p.z);
    }
    const xs = ps.map(p => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 80, 'seed ' + seed + ': props ' + (xs[i] - xs[i - 1]).toFixed(0) + ' apart');
  }
});

test('with Floating platforms on, a ledge can hold a prop, standing on its top', () => {
  let onLedge = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { game, P } = load({ seed, platforms: true });
    for (const p of P.props) {
      if (p.y === game.groundY(p.z)) continue;
      const q = game.platforms.find(l => Math.abs(l.y - p.y) < 1e-9 && p.x - p.w / 2 >= l.x0 && p.x + p.w / 2 <= l.x1);
      assert.ok(q, 'seed ' + seed + ': a prop at ' + p.x.toFixed(0) + ', ' + p.y.toFixed(0) + ' on no ledge');
      onLedge++;
    }
  }
  assert.ok(onLedge > 0, 'no prop on a ledge in 20 seeds');
});

test('turning Floating platforms off takes the props on the ledges with them', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { game, P, we } = load({ seed, platforms: true });
    if (P.props.every(p => p.y === game.groundY(p.z))) continue;
    we.applyUserProperties({ platforms: { value: false } });
    assert.ok(P.props.every(p => p.y === game.groundY(p.z)), 'a prop left in mid-air');
    return;
  }
  assert.fail('no seed put a prop on a ledge');
});

test('props come back with a new round, and Props off clears them', () => {
  const { game, P, we } = load();
  const n = P.props.length;
  for (const p of [...P.props]) P.breakProp(p, 1);
  assert.equal(P.props.length, 0);
  game.newRound();
  assert.ok(P.props.length >= Math.min(n, 2), 'only ' + P.props.length + ' props in the new round');
  we.applyUserProperties({ props: { value: false } });
  assert.equal(P.props.length, 0);
});

test('a fighter knocked flying into a prop breaks it, with planks and debris', () => {
  const { game, P } = load();
  const p = floorProps(game, P)[0], a = game.fighters[0];
  park(game, [a]);
  Object.assign(a, { x: p.x - 70, z: p.z, alt: 0, vx: 0, state: 'idle' });
  a.W = a.joints();
  a.launch(500, 250);
  run(game, 1.5, () => !P.props.includes(p));
  assert.ok(!P.props.includes(p), 'the prop still stands');
  assert.ok(P.fx.some(o => o.type === 'planks'), 'no planks flew');
});

test('the planks of a broken prop fly the way of the hit, every third one back (#970)', () => {
  for (const dir of [1, -1]) {
    const { P } = load();
    P.breakProp(P.props[0], dir);
    const { bits } = P.fx.find(o => o.type === 'planks');
    assert.deepEqual(bits.map(b => Math.sign(b.vx)), bits.map((_, i) => (i % 3 ? dir : -dir)));
  }
});

test('a body knocked out into a prop breaks it', () => {
  const { game, P } = load();
  const p = floorProps(game, P)[0], a = game.fighters[0];
  park(game, [a]);
  Object.assign(a, { x: p.x - 60, z: p.z, alt: 0, vx: 0, state: 'idle' });
  a.W = a.joints(); a.hp = 0; a.ko(400, -150);
  run(game, 2, () => !P.props.includes(p));
  assert.ok(!P.props.includes(p), 'the prop still stands');
});

test('a fireball and an energy blast stop at a prop and break it; a shuriken stops at it', () => {
  for (const kind of ['fire', undefined, 'star']) {
    const { game, P } = load();
    const p = floorProps(game, P)[0], a = game.fighters[0];
    park(game);
    const y = P.propBase(p) - p.h / 2;
    const s = { x: p.x - 60, y, vx: 500, vy: 0, z: p.z, owner: a, m: game.MOVES[0], dmg: 5, life: 3, col: '#fff', kind };
    P.shots.push(s);
    for (let i = 0; i < 30 && P.shots.includes(s); i++) P.updateShots(DT);
    assert.ok(!P.shots.includes(s), kind + ': the shot flew on');
    assert.ok(s.x <= p.x, kind + ': the shot passed through the prop to ' + s.x.toFixed(0));
    if (kind === 'star') {
      assert.ok(P.props.includes(p), 'one shuriken broke the prop');
      const s2 = { ...s, x: p.x - 60 };
      P.shots.push(s2);
      for (let i = 0; i < 30 && P.shots.includes(s2); i++) P.updateShots(DT);
      assert.ok(!P.props.includes(p), 'a second shuriken did not break it');
    } else assert.ok(!P.props.includes(p), (kind || 'blast') + ' did not break the prop');
  }
});

test('a shot at another depth passes a prop by', () => {
  const { game, P } = load();
  const p = floorProps(game, P)[0];
  park(game);
  const s = { x: p.x - 60, y: P.propBase(p) - p.h / 2, vx: 500, vy: 0, z: p.z + P.PROP_D + 12, owner: game.fighters[0], m: game.MOVES[0], dmg: 5, life: 3, col: '#fff', kind: 'fire' };
  P.shots.push(s);
  for (let i = 0; i < 20; i++) P.updateShots(DT);
  assert.ok(s.x > p.x + p.w, 'the shot stopped at ' + s.x.toFixed(0));
  assert.ok(P.props.includes(p));
});

test('a fighter standing inside a prop steps out of it in depth within half a second', () => {
  for (const side of [-1, 1]) {
    const { game, P } = load();
    const p = floorProps(game, P)[0], a = game.fighters[0];
    park(game, [a]);
    Object.assign(a, { x: p.x, z: p.z + side, alt: 0, vx: 0, vz: 0, state: 'block', st: 0, dur: 999 });
    run(game, 0.5);
    assert.ok(Math.abs(a.z - p.z) >= P.PROP_STAND - 1e-6, 'still ' + Math.abs(a.z - p.z).toFixed(1) + ' from the prop in depth');
    assert.equal(Math.sign(a.z - p.z), side, 'stepped out the far side');
  }
});

test('a fighter standing inside a prop on a ledge steps out with its feet on the ledge', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { game, P } = load({ seed, platforms: true });
    const p = P.props.find(q => q.y !== game.groundY(q.z));
    if (!p) continue;
    const a = game.fighters[0];
    park(game, [a]);
    Object.assign(a, { x: p.x, z: p.z - 2, va: 0, vx: 0, vz: 0, state: 'block', st: 0, dur: 999 });
    a.alt = game.groundY(a.z) - p.y;
    run(game, 0.5);
    assert.ok(Math.abs(a.z - p.z) >= P.PROP_STAND - 1e-6, 'still inside');
    assert.ok(Math.abs(game.groundY(a.z) - a.alt - p.y) < 0.5, 'its feet left the ledge');
    assert.ok(!a.aloft(), 'it fell');
    return;
  }
  assert.fail('no seed put a prop on a ledge');
});

test('a fighter walking at a prop turns aside in depth and never walks into it', () => {
  const { game, P } = load({ count: 2 });
  const p = floorProps(game, P)[0], [a, b] = game.fighters;
  Object.assign(b, { x: p.x + 200, z: p.z, alt: 0, vx: 0, state: 'hit', st: 0, dur: 999, hp: 1e6 });
  Object.assign(a, { x: p.x - 120, z: p.z, alt: 0, vx: 0, vz: 0, state: 'idle', cool: 999, hp: 1e6, target: b, retarget: 999 });
  let deepest = Infinity;
  for (let t = 0; t < 3; t += DT) {
    game.update(DT);
    b.st = 0; a.cool = 999;
    if (a.state === 'idle' && !a.aloft() && Math.abs(a.x - p.x) < p.w / 2) deepest = Math.min(deepest, Math.abs(a.z - p.z));
  }
  assert.ok(a.x > p.x, 'never got past the prop, at x ' + a.x.toFixed(0));
  assert.ok(deepest >= P.PROP_D, 'walked ' + deepest.toFixed(1) + ' from its middle in depth');
});

test('an item that drops over a prop comes to rest clear of it', () => {
  const { game, P } = load({ extra: { items: { value: true } } });
  const p = floorProps(game, P)[0];
  park(game);
  const it = P.spawnItem('heart', p.x, p.z);
  run(game, 3, () => it.rest);
  assert.ok(it.rest, 'still falling');
  assert.ok(Math.abs(it.z - p.z) >= P.PROP_D + 4, 'resting ' + Math.abs(it.z - p.z).toFixed(1) + ' from the prop in depth');
});

test('props are drawn in wood with a dark outline, whatever the background and line color', () => {
  for (const extra of [{}, { backgroundcolor: { value: '0.94 0.92 0.86' }, linecolor: { value: '0.1 0.1 0.12' } }, { backgroundtheme: { value: 'daynight' } }]) {
    const fills = [], strokes = [];
    const state = {};
    const ctx = new Proxy({}, {
      get: (_, k) => k === 'fill' || k === 'fillRect' ? () => fills.push(state.fillStyle) : k === 'stroke' || k === 'strokeRect' ? () => strokes.push(state.strokeStyle)
        : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k in state ? state[k] : () => ({ addColorStop() {} }),
      set: (_, k, v) => { state[k] = v; return true; },
    });
    const offscreen = () => ({ getContext: () => ctx, style: {}, width: 0, height: 0 });
    const { game } = loadMain({ search: '?count=2&mode=ffa', ctx, document: { createElement: offscreen },
      properties: { props: { value: true }, ...extra } });
    game.render();
    assert.ok(fills.includes('#a0703f'), 'no wood fill');
    assert.ok(strokes.includes('#5a3d22'), 'no dark outline');
  }
});

// The issue's acceptance: five minutes of simulated fights at 2, 8 and 16 fighters, with Floating
// platforms and Items on, and nobody stuck inside a prop
for (const count of [2, 8, 16]) {
  test('acceptance: five minutes at ' + count + ' fighters with nobody stuck inside a prop (#625)', () => {
    const c = matrix().find(d => d.count === count && d.props && d.platforms && d.items && d.styles === 'all' && d.scale === 100 &&
      d.size === 'landscape' && d.rules === 'normal' && d.mode === 'ffa' && !d.change);
    assert.ok(c, 'no soak case with props at ' + count + ' fighters');
    const fails = soak(c, { seed: 1, seconds: 300, only: ['in-prop'] });
    assert.deepEqual(fails.slice(0, 10).map(f => describe(c, 1, f)), []);
  });
}
