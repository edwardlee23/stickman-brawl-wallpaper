// Pins fixes whose undoing left every other test green (issue #596): glows on a light Background
// color with a painted theme (#532), lightning at a target standing on a ledge (#421), a slam at a
// hovering target (#539), the boomerang's reach from a ledge (#420) and how far a clash pushes
// both fighters back. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

const EXPOSE = 'window.__in = { glowOp: () => glowOpFor(ELEMENT.fire), reachable, BOOMERANG, clash, CLASH_STAGGER };';
// A fighter held still and out of the fight's own choices, as the tests set it
const HELD = { va: 0, vx: 0, vz: 0, st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, evade: 0, dash: 0, hover: false,
  move: null, md: null, invis: false };
function load({ width = 1280, platforms = false, properties = {} } = {}) {
  const { game, window } = loadMain({
    seed: 596, width, expose: EXPOSE, globals: { performance: { now: () => 0 } },
    document: { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => stubContext() }) },
    properties: { platforms: { value: platforms }, items: { value: false }, ...properties },
  });
  return { game, h: window.__in };
}
const byId = (game, id) => [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA].find(m => m.id === id);

test('on a light Background color a painted theme keeps the glows adding light (#532)', () => {
  const LIGHT = { backgroundcolor: { value: '0.94 0.92 0.86' } };
  const plain = load({ properties: LIGHT });
  plain.game.render();
  assert.equal(plain.h.glowOp(), 'multiply', 'the light Plain backdrop no longer darkens its glows');
  for (const theme of ['dojo', 'rooftop', 'comic', 'daynight', 'arena']) {
    const { game, h } = load({ properties: { ...LIGHT, backgroundtheme: { value: theme } } });
    game.render();
    assert.equal(h.glowOp(), 'lighter', theme + ' draws its glows under ' + h.glowOp());
  }
});

// a casts from the floor at e, which stands on the floor or on the left ledge at x, both at depth
// 40, with magic the only style. Returns how often pickMove chose lightning in 3000 picks.
function boltPicks(onLedge, x) {
  const { game } = load({ platforms: true });
  for (const s of Object.keys(game.cfg.styles)) game.cfg.styles[s] = s === 'magic';
  const p = game.platforms.reduce((q, r) => (r.x0 < q.x0 ? r : q)), z = 40, [a, e] = game.fighters;
  if (onLedge) assert.ok(x > p.x0 + 20 && x < p.x1 - 20, 'x ' + x + ' is not on the left ledge');
  Object.assign(a, HELD, { x: x + 250, z, alt: 0, facing: -1, state: 'idle', target: e });
  Object.assign(e, HELD, { x, z, alt: onLedge ? game.groundY(z) - p.y : 0, facing: 1, state: 'idle', target: a });
  for (const f of game.fighters) f.W = f.joints();
  let n = 0;
  for (let i = 0; i < 3000; i++) if (game.pickMove(a, e).id === 'lightning') n++;
  return n;
}

test('lightning is picked at a target standing on a ledge, though not at one under it (#421)', () => {
  assert.ok(boltPicks(true, 200) > 0, 'no lightning at a target standing on the left ledge');
  assert.equal(boltPicks(false, 200), 0, 'lightning picked at a target under the left ledge');
});

test('a slam from the air counts a hovering target low over the floor as in reach, rising or not (#539)', () => {
  const { game, h } = load();
  const [a, e] = game.fighters;
  // In the air the slam comes down after about 0.2 s, by when a target rising at 440 would be past 40
  Object.assign(a, HELD, { x: 400, z: 60, alt: 120, facing: 1, state: 'air', target: e });
  // A dive's leap hovers its fighter with va 440 (see u_dive): held there, it does not fly up
  Object.assign(e, HELD, { x: 520, z: 60, alt: 20, va: 440, facing: -1, state: 'attack', hover: true, target: a });
  for (const f of game.fighters) f.W = f.joints();
  assert.equal(h.reachable(a, game.MOVE_BY.slam, e), true, 'a hovering target 20 up is treated as flying on up');
  e.hover = false;
  assert.equal(h.reachable(a, game.MOVE_BY.slam, e), false, 'a target 20 up rising at 440 is no longer out of reach');
});

test('a boomerang turns back before it comes down on its ledge, and reaches a target on it (#420, #626)', () => {
  // On a wide screen the left ledge is long: from near its left end a shot thrown at a target
  // 900 away on the floor would come down on it; a boomerang turns back before that (BOOMERANG.speed / 2),
  // so it does not reach that target either, but does reach one on the ledge in its flight
  const { game, h } = load({ width: 2880, platforms: true });
  const p = game.platforms.reduce((q, r) => (r.x0 < q.x0 ? r : q)), [a, e] = game.fighters;
  Object.assign(a, HELD, { x: p.x0 + 5, z: 40, alt: game.groundY(40) - p.y, facing: 1, state: 'idle', target: e });
  Object.assign(e, HELD, { x: p.x0 + 905, z: 70, alt: 0, facing: -1, state: 'idle', target: a });
  for (const f of game.fighters) f.W = f.joints();
  assert.equal(h.reachable(a, game.MOVE_BY.ice, e), false, 'an ice shard on the same aim no longer comes down on the ledge');
  assert.equal(h.reachable(a, h.BOOMERANG, e), false, 'the boomerang reaches past where it turns back');
  Object.assign(e, { x: p.x0 + 205, z: 40, alt: a.alt });
  e.W = e.joints();
  assert.equal(h.reachable(a, h.BOOMERANG, e), true, 'the boomerang does not reach a target on its ledge in its flight');
});

test('a clash pushes both fighters back 220 a second, about 42 each over its stagger', () => {
  const { game, h } = load();
  const [a, b] = game.fighters;
  Object.assign(a, HELD, { x: 500, z: 60, alt: 0, facing: 1, state: 'idle' });
  Object.assign(b, HELD, { x: 540, z: 60, alt: 0, facing: -1, state: 'idle' });
  for (const f of game.fighters) f.W = f.joints();
  h.clash(a, b, { x: 520, y: 400 }, { x: 520, y: 400 });
  assert.equal(a.vx, -220); assert.equal(b.vx, 220);
  const x0 = [a.x, b.x];
  for (let t = 0; t < h.CLASH_STAGGER; t += 1 / 120) { a.update(1 / 120); b.update(1 / 120); }
  assert.ok(x0[0] - a.x > 35 && b.x - x0[1] > 35, 'pushed back only ' + (x0[0] - a.x).toFixed(1) + ' and ' + (b.x - x0[1]).toFixed(1));
});
