// Pins drawing details whose removal left every other test green (issue #552): the ice shard
// pointing where it flies, the flames shrinking, the aura's glow, the glint on a frozen
// fighter's ice, the debris fading, the smoke escape's puff where the fighter reappears and the
// substitution log falling away from the attacker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
// A 2D context that logs every method call as [name, ...args] and every property set as ['=name', value]
function recorder(log) {
  const self = new Proxy(function () {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'measureText' ? t => ({ width: String(t).length * 8 }) : (...args) => { log.push([k, ...args]); return self; }),
    set: (_, k, v) => { log.push(['=' + String(k), v]); return true; },
  });
  return self;
}
// A fight drawn on a recorder, its fighters drawn from f.W as they are, every fighter hidden,
// with Math.random fixed at state.fixed while that is set
function load() {
  const screen = [], rnd = lcg(552), state = { fixed: null };
  const { game } = loadMain({
    stiff: true, search: '?count=2&mode=ffa&reducemotion=0', random: () => state.fixed ?? rnd(),
    canvas: { getContext: () => recorder(screen), style: {}, width: 0, height: 0 },
    document: { createElement: () => { const c = { log: [], width: 0, height: 0, style: {} }; c.getContext = () => recorder(c.log); return c; } },
    globals: { performance: { now: () => 0 } },
    properties: { platforms: { value: false }, items: { value: false } },
  });
  game.update(DT);
  game.fx.length = 0; game.shots.length = 0;
  for (const f of game.fighters) Object.assign(f, { invis: true, aura: 0, ghost: false, move: null, md: null, state: 'idle' });
  const render = () => { screen.length = 0; game.render(); return screen; };
  return { game, state, render, a: game.fighters[0], e: game.fighters[1] };
}
const lastSet = (log, name, i) => { for (let j = i - 1; j >= 0; j--) if (log[j][0] === '=' + name) return log[j][1]; };

test('an ice shard points where it flies: its tip ahead of its centre, left or right', () => {
  for (const vx of [-400, 400]) {
    const w = load();
    const s = { kind: 'ice', x: 480, y: 300, vx, vy: 0, z: 60, owner: w.a, m: w.game.MOVE_BY.ice, life: 3, col: '#9fe8ff', dmg: 6 };
    w.game.shots.push(s);
    const log = w.render();
    // The diamond: a path begun right before four lineTo calls around the shard
    const i = log.findIndex((e, k) => e[0] === 'beginPath' && log[k + 1] && log[k + 1][0] === 'lineTo' && Math.abs(log[k + 1][2] - s.y) < 1 && Math.abs(log[k + 1][1] - s.x) < 15);
    assert.ok(i >= 0, 'no shard drawn');
    const tip = log[i + 1][1] - s.x, tail = log[i + 3][1] - s.x;
    assert.equal(Math.sign(tip), Math.sign(vx), 'flying at vx ' + vx + ', the tip is ' + tip.toFixed(1) + ' from the centre');
    assert.equal(Math.sign(tail), -Math.sign(vx), 'flying at vx ' + vx + ', the tail is ' + tail.toFixed(1) + ' from the centre');
  }
});

test('fire flames shrink: each tongue is under half as tall late as early', () => {
  const heights = u => {
    const w = load();
    w.game.fx.push({ type: 'flame', x: 400, y: 380, t: u * 0.7, dur: 0.7 });
    // Each tongue: moveTo its left foot, then quadraticCurveTo up to its tip
    return w.render().filter(e => e[0] === 'quadraticCurveTo').map(e => 380 - e[2]);
  };
  const early = heights(0.1), late = heights(0.8);
  assert.equal(early.length, 5, 'tongues drawn');
  assert.equal(late.length, 5, 'tongues drawn late');
  early.forEach((h, i) => assert.ok(late[i] < h * 0.5, 'tongue ' + i + ': ' + late[i].toFixed(1) + ' tall late, ' + h.toFixed(1) + ' early'));
});

test("the aura's wisps are drawn with a glow", () => {
  const w = load();
  Object.assign(w.a, { invis: false, aura: 1 });
  const log = w.render();
  const i = log.findIndex(e => e[0] === 'quadraticCurveTo');
  assert.ok(i >= 0, 'no wisp drawn');
  assert.ok(lastSet(log, 'shadowBlur', i) > 0, 'the wisps are drawn at shadowBlur ' + lastSet(log, 'shadowBlur', i));
});

test("a frozen fighter's ice block has a glint in its top left corner", () => {
  const w = load();
  Object.assign(w.a, { invis: false, state: 'frozen', st: 0, dur: 5 });
  const log = w.render();
  const i = log.findIndex(e => e[0] === 'strokeRect');
  assert.ok(i >= 0, 'no ice block drawn');
  const [, x0, y0] = log[i];
  const j = log.findIndex((e, k) => k > i && e[0] === 'moveTo');
  assert.ok(j > 0 && log[j - 1][0] === 'beginPath', 'no glint drawn after the block');
  assert.deepEqual([log[j].slice(1), log[j + 1].slice(), log[j + 2][0]], [[x0 + 4, y0 + 10], ['lineTo', x0 + 12, y0 + 2], 'stroke']);
});

test('debris fades as 0.8 x (1 - u squared): 0.8 at the start, 0.6 halfway', () => {
  for (const [u, want] of [[0, 0.8], [0.5, 0.6]]) {
    const w = load();
    const o = { type: 'debris', x: 123.25, y: 300, bits: [{ vx: 0, vy: 0, tl: 0, s: 3, spin: 0 }], t: u * 0.9, dur: 0.9 };
    w.game.fx.push(o);
    const log = w.render();
    const i = log.findIndex(e => e[0] === 'translate' && e[1] === o.x);
    assert.ok(i >= 0, 'no chip drawn');
    assert.ok(Math.abs(lastSet(log, 'globalAlpha', i) - want) < 1e-9, 'at u ' + u + ': alpha ' + lastSet(log, 'globalAlpha', i));
  }
});

test('a smoke escape puffs where the fighter vanishes and again where it reappears', () => {
  const w = load(), { game, state, a, e } = w;
  Object.assign(a, { x: 300, z: 60, facing: 1, state: 'idle', invis: false, target: e });
  Object.assign(e, { x: 500, z: 60, alt: 0, facing: -1, state: 'idle', invis: false, target: a, hp: 1000, cool: 99, retarget: 99 });
  for (const f of game.fighters) f.W = f.joints();
  state.fixed = 0.5;
  e.startMove(game.MOVE_BY.smoke, true);
  e.md.from = a.x;
  for (let i = 0; i < 120 && e.move && e.move.id === 'smoke'; i++) { e.update(DT); e.W = e.joints(); }
  assert.ok(!e.move || e.move.id !== 'smoke', 'never came out of the smoke');
  assert.ok(Math.abs(e.x - 500) >= 70, 'reappeared at ' + e.x);
  const puffs = game.fx.filter(o => o.type === 'puff').map(o => o.x);
  assert.ok(puffs.includes(500), 'no puff where it vanished: ' + puffs);
  assert.ok(puffs.includes(e.x), 'no puff where it reappeared at ' + e.x + ': ' + puffs);
});

test('a substitution log falls away from the attacker', () => {
  for (const side of [-1, 1]) {
    const w = load(), { game, a, e } = w;
    Object.assign(a, { x: 480 + side * 30, z: 60, facing: -side, state: 'idle' });
    Object.assign(e, { x: 480, z: 60, alt: 0, facing: side, state: 'idle', hp: 1000 });   // Facing the attacker
    for (const f of game.fighters) f.W = f.joints();
    e.substitute(a);
    const log = game.fx.find(o => o.type === 'log');
    assert.ok(log, 'no log left behind');
    assert.equal(log.dir, -side, 'attacker on side ' + side + ': the log falls toward ' + log.dir);
  }
});
