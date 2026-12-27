// Lines of recent fixes that could be taken out with every test green (issue #947): the gear of a frozen or
// knocked-out body, the spin a strike has near a ledge's end, a throw whose ledge is now too short for it,
// and where a shot in flight ends. Runs the modules in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, on = { value: true };

for (const how of ['frozen', 'ko']) test('head gear partway through a turn turns on with its body ' + how + ' (#879, #898)', () => {
  const { game } = loadMain({ random: 0.5 }), [a, e] = game.fighters;
  Object.assign(e, { x: 1200, z: 50, cool: 99, retarget: 99 });
  Object.assign(a, { x: 600, z: 50, facing: 1, cool: 99, retarget: 99, target: e });
  for (let i = 0; i < 20; i++) game.update(DT);
  a.facing = -1; a.stepLook(DT);
  let was = a.viewGear();
  assert.ok(Math.abs(was) < 1, 'the gear is not partway: ' + was);
  if (how === 'ko') { a.hp = 0; a.ko(100, 100); } else { a.setState('frozen'); a.dur = 9; }
  for (let i = 0; i < 6; i++) {
    game.update(DT);
    assert.ok(Math.abs(a.viewGear() - was) < 0.34, 'the gear turned by ' + Math.abs(a.viewGear() - was) + ' of 2 in one step');
    was = a.viewGear();
  }
  assert.equal(a.state, how);
  assert.equal(was, a.viewFacing(), 'the gear stopped partway');
});

test("a spinning strike near a ledge's end is not turned round before it starts (#923)", () => {
  const { game } = loadMain({ random: 0.99, look: false, properties: { platforms: on } });
  const [a, b] = game.fighters, L = game.platforms[0], spins = game.MOVES.filter(m => m.spin && !m.type);
  assert.ok(spins.length >= 4, spins.length + ' spinning strikes');
  for (const m of spins) for (const side of [-1, 1]) {
    a.clearMove(); a.ease = a.drawn = null;
    Object.assign(a, { x: side > 0 ? L.x1 - 10 : L.x0 + 10, z: 60, alt: game.groundY(60) - L.y, va: 0, vx: 0, vz: 0, facing: -side, cool: 99, retarget: 99, target: null });
    a.setState('idle'); a.startMove(m, true);
    let wound = 0, struck = 0;
    while (a.move === m && a.st < m.wind + m.act - DT) {
      Object.assign(b, { x: 1000, z: 0, alt: 0, va: 0, vx: 0, cool: 99, state: 'idle' });
      game.update(DT);
      if (a.move !== m) break;
      const spin = a.st >= m.wind;
      spin ? struck++ : wound++;
      assert.equal(a.drawFacing(), spin ? side : -side, m.id + ' at ' + a.st.toFixed(3) + ', active from ' + m.wind);
    }
    assert.ok(wound && struck, m.id + ' did not strike');
  }
});

test('a wall-run kick throws its target away from the kicker, who falls back off it (#907)', () => {
  for (const right of [false, true]) {
    const { game, window } = loadMain({ seed: 1, look: false,
      expose: 'window.__w = () => worldW; const go = Fighter.prototype.launch; Fighter.prototype.launch = function (vx, va, q) { window.__launch = { vx, va }; go.call(this, vx, va, q); };' });
    const [a, b] = game.fighters, W = window.__w(), at = d => (right ? W - d : d);
    const stand = (f, d) => { Object.assign(f, { x: at(d), z: 60, alt: 0, vx: 0, va: 0, evade: 0, cool: 9, nextMove: null }); f.setState('idle'); };
    game.update(DT);
    stand(a, 100); stand(b, 300); a.target = b; b.target = a;
    a.startMove(game.MOVE_BY.wallrun);
    for (let i = 0; i < 240 && a.move && !window.__launch; i++) { stand(b, 300); game.update(DT); }
    const away = right ? -1 : 1;
    assert.deepEqual({ ...window.__launch }, { vx: away * 720, va: 320 });
    assert.equal(a.state, 'air');
    assert.ok(a.vx * away < 0, 'the kicker flies on at ' + a.vx);
    const va = a.va;
    for (let i = 0; i < 6; i++) game.update(DT);
    assert.ok(a.va < va - 50, 'the kicker floats on: its speed upward went from ' + va + ' to ' + a.va);
  }
});

// A throw onto the left side ledge at 200%, the window made to width by 1280 on the way
function narrowed(width) {
  const listeners = {};
  const { game, window } = loadMain({ random: 0.5, properties: { platforms: on, figurescale: { value: 200 } }, window: { addEventListener: (k, f) => { listeners[k] = f; } } });
  const [a, b] = game.fighters, p = game.platforms[0], x = p.x0 + 10;
  for (const [f, dx, facing] of [[a, 0, -1], [b, -5, 1]]) {
    f.clearMove();
    Object.assign(f, { x: x + dx, z: 60, alt: game.groundY(60) - p.y, va: 0, vx: 0, vz: 0, facing, hp: 1000, cool: 99, retarget: 99 });
    f.setState('idle'); f.W = f.joints();
  }
  a.move = game.MOVE_BY.seoinage; a.applyGrab(b); a.clearMove();
  assert.equal(b.th.on, p, 'the throw does not land on the ledge');
  for (let i = 0; i < 12; i++) game.update(DT);
  window.innerWidth = width; window.innerHeight = 1280; listeners.resize();
  return { game, b };
}

test('a throw whose ledge is now too short for the body lands on the floor (#905)', () => {
  const { game, b } = narrowed(700), { hx1, lie } = b.th;
  const q = game.platforms.find(p => hx1 >= p.x0 && hx1 <= p.x1);
  assert.ok(q, 'no ledge under the landing at ' + hx1);
  assert.ok(q.x1 - q.x0 < lie, 'the ledge is long enough');
  assert.equal(b.th.on, null);
  assert.equal(b.alt, 0);
  assert.equal(b.th.hy1, game.groundY(b.z) - 5, 'the hip comes to 5 above the floor');
  for (let i = 0; i < 60 && b.state === 'thrown'; i++) game.update(DT);
  assert.equal(b.state, 'down');
  assert.equal(b.alt, 0);
});

// Whether a shot at x, y going vx, vy with life seconds left is still in flight a step later
function flies(o, properties) {
  const { game } = loadMain({ random: 0.5, look: false, properties }), at = typeof o === 'function' ? o(game) : o;
  game.shots.push({ x: 640, y: 100, vx: 0, vy: 0, z: 60, owner: game.fighters[0], m: game.MOVE_BY.ice, dmg: 5, life: 3, col: '#fff', kind: 'ice', ...at });
  game.updateShots(DT);
  return game.shots.length === 1;
}

test('a shot flies until it is 20 past a side or the top, or its life is over (#947)', () => {
  const { window, game } = loadMain({ expose: 'window.__w = () => worldW;' }), W = window.__w();
  assert.ok(game);
  for (const [o, want] of [[{ x: -19 }, true], [{ x: -21 }, false], [{ x: W + 19 }, true], [{ x: W + 21 }, false], [{ y: -19 }, true], [{ y: -21 }, false],
    [{ life: 0.5 }, true], [{ life: DT }, false], [{ life: DT / 2 }, false]]) assert.equal(flies(o), want, JSON.stringify(o));
});

test("a shot coming down just past a ledge's end flies on, and one over the end stops (#947)", () => {
  for (const [dx, want] of [[0.5, true], [-0.5, false]]) for (const side of [0, 1]) {
    assert.equal(flies(({ platforms: [p] }) => ({ x: side ? p.x1 + dx : p.x0 - dx, y: p.y - 2, vy: 300 }), { platforms: on }), want, dx + ' past end ' + side);
  }
});
