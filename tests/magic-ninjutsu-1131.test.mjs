// Magic's whirlwind and stone spikes, and Ninjutsu's chain and dash through its target (#1131).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const DT = 1 / 60;
const v = value => ({ value });
const NEW = ['whirlwind', 'spikes', 'chain', 'flash'];

// Two fighters: a ready to strike the way dir points, e standing dist in front of it, neither with a will of its own,
// and far, who stands out of the way. roll is what every random draw gives, which a test may change on the way: at 0.9
// nobody answers a warning. on: the ledge the two stand on
function pair({ dir = 1, dist = 150, x, scale = 100, ledges = false, on, mode = 'ffa' } = {}) {
  const roll = { is: 0.9 }, canvas = logCanvas();
  let resize;
  const { game, window } = loadMain({ search: '?count=3&mode=' + mode, random: () => roll.is, look: true, canvas,
    window: { addEventListener: (type, f) => { if (type === 'resize') resize = f; } },
    expose: 'window.__in = { FX_DRAW, inReach, reachable, REACH, addProp, props, FLOOR, takeHold, carryLedge, colorOf, fxKept, drawShot, set heard(list) { const was = sfx; sfx = (k, x, s) => { list.push([k, x, s, shake]); return was(k, x, s); }; }, set round(is) { roundOver = is; roundTimer = 9; } };',
    properties: { figurescale: v(scale), platforms: v(ledges), dragthrow: v(true) } });
  const [a, e, far] = game.fighters;
  const p = on === undefined ? null : game.platforms[on];
  x ??= (p ? (p.x0 + p.x1) / 2 : game.worldW / 2) - dir * dist / 2;
  Object.assign(a, { x, z: 60, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, z: 60, facing: -dir, target: a });
  Object.assign(far, { x: x < game.worldW / 2 ? game.worldW - 40 : 40, z: 0 });
  for (const f of [a, e, far]) { f.state = 'idle'; f.vx = f.vz = f.va = 0; f.hp = 100; f.cool = 99; }
  if (p) for (const f of [a, e]) f.alt = game.groundY(f.z) - p.y;
  for (const f of [a, e, far]) f.W = f.joints();
  const struck = [], land = e.takeHit;
  e.takeHit = function (att, m, zone, H, o) { struck.push({ t: a.time, id: m.id, dir: att.facing, x: e.x, o }); return land.call(this, att, m, zone, H, o); };
  // Runs until done says so, or seconds are over; each sees every step
  const run = (seconds, done = () => false, each = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const f of [a, e, far]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle' && f.evade <= 0) f.vx = f.vz = 0; }
      game.update(DT); each();
      if (done()) return true;
    }
    return false;
  };
  return { game, canvas, a, e, far, p, roll, struck, run, inn: window.__in, start: id => a.startMove(game.MOVE_BY[id], true),
    resize: (w, h) => { window.innerWidth = w; window.innerHeight = h; resize(); }, fx: type => game.fx.filter(o => o.type === type) };
}
const SIDES = [50, 100, 200].flatMap(scale => [1, -1].map(dir => ({ scale, dir })));
const over = a => () => a.state !== 'attack';
// The hold of a whirlwind (md.held) or a chain (md.clasp) on e
const holds = ({ a, e }) => a.md?.held === e || a.md?.clasp?.e === e;
const HOLDS = ['whirlwind', 'chain'];
function held(id, o, secs = 0.05) {
  const w = pair(o);
  w.start(id);
  assert.ok(w.run(1.5, () => holds(w)), id + ' took no hold');
  w.run(secs);
  for (const t = w.a.time; w.a.time === t;) w.run(DT / 2);   // Out of the hit stop
  assert.ok(holds(w), id + ' lost its hold');
  return w;
}

test('Magic and Ninjutsu have two moves more each, which weigh as much together as the moves did before', () => {
  const { game } = pair();
  assert.equal(game.MAGIC.map(m => m.id).sort().join(' '), 'fireball ice lightning shield spikes whirlwind');
  assert.equal(game.NINJA.map(m => m.id).sort().join(' '), 'chain clones flash shuriken smoke substitute');
  const w = l => l.reduce((s, m) => s + m.w, 0);
  assert.ok(Math.abs(w(game.MAGIC) - 7) < 1e-9 && Math.abs(w(game.NINJA) - 4.5) < 1e-9, w(game.MAGIC) + ' ' + w(game.NINJA));
});

test('every new move hits one who stands there, at each figure size and to both sides, and leaves nothing behind', () => {
  for (const id of NEW) for (const o of SIDES) {
    const w = pair(o), { a, e, run, struck, game } = w;
    assert.ok(w.inn.inReach(a, game.MOVE_BY[id], e), id + ' is out of reach');
    w.start(id);
    assert.ok(run(4, over(a)), id + ' does not end');
    assert.ok(struck.length > 0 && struck.every(s => s.id === id && s.dir === o.dir), id + ' ' + JSON.stringify(o));
    assert.ok(e.hp < 95 && e.hp > 80, id + ' left it ' + e.hp.toFixed(0));
    assert.equal(game.stats.att[id], 1);
    assert.ok(e.state !== 'idle', id + ' left it standing');
    run(1);
    assert.deepEqual([a.state, a.md, a.trailOn, a.aura, a.alt], ['idle', null, false, 0, 0], id);
    for (const type of ['wind', 'chain', 'spike', 'slash']) assert.equal(w.fx(type).length, 0, id + ' leaves a ' + type);
    assert.equal(game.shots.length, 0);
  }
});

// Runs move id on a fighter that walks with its back to its target, and notes every sixth step: the phase, where it stands, and its
// shoulders, hands and feet from its hip
function traced(id) {
  const w = pair({ dist: 200 }), { a, e, run } = w, out = [];
  e.setState('hit'); e.dur = 99;
  a.facing = -1; a.vx = 150;
  w.start(id);
  let i = 0;
  run(3, over(a), () => {
    if (i++ % 6 || !a.move) return;
    const J = a.joints(), at = k => [J[k].x - J.hip.x, J[k].y - J.hip.y];
    out.push([a.md.ph, ...[a.x - e.x, ...at('sh'), ...at('hF'), ...at('hB'), ...at('fF'), ...at('fB')].map(n => Math.round(n))]);
  });
  return { ...w, out };
}
const PARTS = {
  whirlwind: [['cast', -198, 4, -34, 27, -31, 19, -30, 10, 42, -23, 37], ['cast', -188, 5, -34, 16, -16, 15, -20, 15, 40, -30, 31], ['cast', -185, 5, -34, 12, -15, 13, -17, 16, 39, -32, 29],
    ['cast', -185, 5, -34, 10, -15, 12, -17, 16, 39, -33, 29], ['blow', -185, 2, -34, 35, -31, 32, -32, 13, 41, -23, 37], ['blow', -185, 2, -34, 32, -49, 33, -44, 13, 41, -21, 38],
    ['blow', -185, 2, -34, 35, -39, 35, -30, 13, 41, -21, 39], ['blow', -185, 2, -34, 35, -28, 33, -23, 13, 41, -21, 39], ['whirl', -185, 2, -34, 35, -40, 33, -38, 13, 41, -21, 39],
    ['whirl', -185, 2, -34, 31, -50, 33, -45, 13, 41, -21, 39], ['whirl', -185, 2, -34, 35, -38, 35, -29, 13, 41, -21, 39], ['whirl', -185, 2, -34, 35, -28, 33, -24, 13, 41, -21, 39],
    ['whirl', -185, 2, -34, 35, -41, 33, -40, 13, 41, -21, 39], ['whirl', -185, 2, -34, 32, -50, 33, -44, 13, 41, -21, 39], ['whirl', -185, 2, -34, 35, -37, 35, -28, 13, 41, -21, 39],
    ['rec', -197, 3, -34, 34, -33, 31, -27, 11, 42, -21, 39], ['rec', -235, 3, -34, 31, -36, 25, -32, 10, 42, -21, 39], ['rec', -273, 4, -34, 29, -37, 22, -33, 9, 42, -21, 39]],
  spikes: [['cast', -198, 2, -34, 27, -46, 19, -34, 9, 43, -21, 39], ['cast', -188, -2, -34, 9, -66, 20, -36, 9, 43, -21, 39], ['cast', -185, -3, -34, 3, -67, 20, -37, 9, 43, -21, 39],
    ['cast', -185, 31, -14, 42, 18, 8, 9, 8, 23, -22, 20], ['run', -185, 31, -14, 41, 19, 8, 9, 8, 22, -22, 19], ['run', -185, 31, -14, 41, 19, 8, 9, 8, 22, -22, 19],
    ['run', -185, 31, -14, 41, 19, 8, 9, 8, 22, -22, 19], ['run', -188, 31, -14, 41, 19, 8, 9, 8, 22, -22, 19], ['rec', -197, 31, -14, 41, 19, 8, 9, 8, 22, -22, 19],
    ['rec', -206, 22, -26, 48, -6, 28, 1, 10, 34, -24, 29], ['rec', -215, 11, -32, 38, -30, 28, -24, 10, 41, -23, 36], ['rec', -224, 6, -33, 31, -36, 22, -31, 9, 42, -21, 38]],
  chain: [['cast', -198, 1, -34, 26, -28, 18, -34, 11, 42, -21, 39], ['cast', -188, -4, -34, 7, -8, 16, -32, 16, 40, -21, 39], ['fly', -185, -5, -34, 4, -7, 16, -32, 17, 40, -21, 39],
    ['fly', -185, 8, -33, 42, -31, 22, -34, 14, 41, -21, 39], ['fly', -185, 8, -33, 42, -33, 22, -34, 14, 41, -21, 39], ['haul', -164, -7, -33, 26, -37, 16, -38, 24, 36, -25, 34],
    ['haul', -122, -12, -32, 20, -37, 13, -39, 27, 34, -26, 32], ['kick', -80, -13, -31, 15, -39, 9, -35, 24, 28, -24, 35], ['kick', -38, -13, -31, 4, -39, 2, -31, 13, 13, -21, 38],
    ['rec', -42, -28, -20, -1, -8, -29, 13, 44, -2, -21, 39], ['rec', -88, -28, -20, -1, -8, -29, 13, 44, -2, -21, 39], ['rec', -134, -8, -33, 18, -33, 11, -22, 27, 34, -21, 39],
    ['rec', -180, 0, -34, 24, -37, 17, -31, 15, 41, -21, 39]],
  flash: [['crouch', -198, 12, -32, 36, -17, 28, -16, 11, 40, -26, 34], ['crouch', -189, 26, -22, 9, 7, 2, 1, 11, 27, -32, 23], ['crouch', -189, 27, -20, 5, 5, -1, -3, 11, 25, -32, 21],
    ['dash', -97, 30, -16, 5, 7, -2, -5, 20, 30, -38, 22], ['dash', 13, 30, -15, 5, 7, -2, -5, 20, 30, -38, 22], ['beat', 46, 24, -24, 56, -13, -8, -12, 18, 31, -37, 23],
    ['rec', 46, 22, -26, 56, -31, -10, -14, 17, 31, -37, 24], ['rec', 61, 22, -26, 56, -31, -10, -14, 17, 31, -37, 24], ['rec', 76, 13, -31, 44, -37, 20, -5, 14, 38, -29, 32],
    ['rec', 91, 7, -33, 33, -38, 25, -25, 11, 42, -24, 37]],
};
test('each goes through its parts at their pace', () => {
  for (const id of NEW) {
    const { out } = traced(id);
    assert.deepEqual(out.map(o => o[0]), PARTS[id].map(o => o[0]), id);
    out.forEach((o, i) => o.forEach((n, k) => { if (k) assert.ok(near(n, PARTS[id][i][k], 1.5), id + ' part ' + i + ': ' + o + ', not ' + PARTS[id][i]); }));
  }
});

test('none of them starts where it cannot land', () => {
  const reach = (id, set, o) => { const w = pair(o); set(w); w.e.W = w.e.joints(); return w.inn.inReach(w.a, w.game.MOVE_BY[id], w.e); };
  for (const id of NEW) {
    assert.equal(reach(id, () => {}), true, id);
    assert.equal(reach(id, () => {}, { dist: 40 }), false, id + ' too near');
    assert.equal(reach(id, () => {}, { dist: 450 }), false, id + ' too far');
    // Up on a ledge, and the target on the floor beside it or on the next one
    assert.equal(reach(id, () => {}, { ledges: true, on: 1, dist: 70 }), id !== 'chain', id + ' on a ledge');   // It throws from 80 on
    assert.equal(reach(id, ({ e }) => { e.alt = 0; }, { ledges: true, on: 1, dist: 90 }), false, id + ' down from a ledge');
    assert.equal(reach(id, ({ game, a, e }) => { a.alt = 0; e.alt = game.groundY(e.z) - game.platforms[1].y; }, { ledges: true, on: 1, dist: 90 }), false, id + ' up to a ledge');
  }
  // Over the ground: spikes do not reach it, and the wind takes up one who jumps low
  const up = alt => ({ e }) => { e.alt = alt; e.hover = true; e.setState('air'); };
  assert.deepEqual(NEW.map(id => reach(id, up(30))), [true, false, true, true]);
  assert.equal(reach('whirlwind', up(70)), false);
  assert.equal(reach('flash', up(40)), false);
  // The dash needs room beyond its target: from a wall, and from a ledge's end
  for (const dir of [1, -1]) {
    const from = d => ({ game, a, e }) => { e.x = dir > 0 ? game.worldW - d : d; a.x = e.x - dir * 120; };
    assert.equal(reach('flash', from(80), { dir }), false); assert.equal(reach('flash', from(95), { dir }), true);
    const end = d => ({ p, a, e }) => { e.x = dir > 0 ? p.x1 - d : p.x0 + d; a.x = e.x - dir * 70; };
    assert.equal(reach('flash', end(40), { dir, ledges: true, on: 1 }), false); assert.equal(reach('flash', end(50), { dir, ledges: true, on: 1 }), true);
  }
});

// ---------- The whirlwind ----------
test('whirlwind takes its target up turning, and throws it out away from the caster at the top', () => {
  for (const dir of [1, -1]) {
    const w = held('whirlwind', { dir }, 0), { a, e, run } = w, y0 = e.W.hip.y;
    let top = y0, turned = 0, was = e.rot, steps = 0;
    assert.ok(run(1, () => !holds(w), () => {
      if (e.state !== 'thrown') return;
      top = Math.min(top, e.W.hip.y); turned += Math.abs(e.rot - was); was = e.rot; steps++;
      assert.ok(Math.abs(e.th.hx - w.fx('wind')[0].x) < 30, 'it is not in the wind');
      assert.ok(!e.hittable);
    }));
    assert.ok(y0 - top > 50, 'it rose ' + (y0 - top).toFixed(0));
    assert.ok(turned > 1.4 * 2 * Math.PI, 'it turned ' + turned.toFixed(1));
    assert.ok(steps * DT > 0.6 && steps * DT < 0.8);
    assert.equal(e.state, 'launched'); assert.ok(e.vx * dir > 300 && e.va > 150, e.vx + ' ' + e.va);
    assert.equal(e.th, null); assert.equal(a.state, 'attack');
  }
});

test('whirlwind runs on past nobody to the end of its reach, of its ledge, and to a wall', () => {
  const run = (o, set = () => {}) => {
    const w = pair(o); set(w); w.far.z = w.e.z = 0; w.e.setState('hit'); w.e.dur = 99;   // Nobody in its depth
    w.start('whirlwind');
    let x = null, y = null;
    w.run(3, over(w.a), () => { const o = w.fx('wind')[0]; if (o && w.inn.fxKept(o) > 0.9) ({ x, y } = o); });
    assert.equal(w.struck.length, 0); assert.equal(w.a.state, 'idle');
    return { ...w, x, y };
  };
  for (const dir of [1, -1]) {
    const far = run({ dir, x: dir > 0 ? 100 : 860 });
    assert.ok(Math.abs((far.x - far.a.x) * dir - 26 - 420) < 8, 'it went ' + (far.x - far.a.x));
    const wall = run({ dir }, ({ game, a, e }) => { a.x = dir > 0 ? game.worldW - 150 : 150; e.x = a.x + dir * 100; });
    assert.ok(wall.x >= 14 && wall.x <= wall.game.worldW - 14 && Math.abs(wall.x - (dir > 0 ? wall.game.worldW : 0)) < 24, 'wall ' + wall.x);
    const led = run({ dir, ledges: true, on: 1 });
    assert.ok(led.x >= led.p.x0 && led.x <= led.p.x1 && Math.abs(led.x - (dir > 0 ? led.p.x1 : led.p.x0)) < 8, 'ledge ' + led.x);
    assert.equal(led.y, led.p.y);
  }
});

test('whirlwind takes the nearer of two, on its own surface and in its depth only', () => {
  const w = pair({ dist: 200 }), { a, e, far } = w;
  Object.assign(far, { x: a.x + 120, z: 60 });
  w.start('whirlwind');
  assert.ok(w.run(2, () => !!a.md?.held));
  assert.equal(a.md.held, far);
  for (const z of [46, 40]) {
    const q = pair(); q.e.z = z; q.e.W = q.e.joints(); q.start('whirlwind');
    assert.equal(q.run(1.5, () => holds(q)), z === 46, 'depth ' + (60 - z));
  }
  assert.equal(e.hp, 100);
});

test('a body in a whirlwind stays between the walls, and under a ledge over it', () => {
  for (const dir of [1, -1]) {
    const w = pair({ dir, dist: 120 }), { game, a, e } = w;
    e.x = dir > 0 ? game.worldW - 18 : 18; a.x = e.x - dir * 120;
    w.start('whirlwind');
    let n = 0, out = 0;
    w.run(2.5, over(a), () => { if (e.state !== 'thrown') return; n++; for (const k of ['hip', 'sh', 'head']) out = Math.max(out, -e.W[k].x, e.W[k].x - game.worldW); });
    assert.ok(n > 30 && out <= 0, n + ' steps, ' + out + ' past the wall');
  }
  const w = pair({ ledges: true }), p = w.game.platforms[0];
  w.e.x = (p.x0 + p.x1) / 2; w.a.x = w.e.x - 90;
  w.start('whirlwind');
  let hip = Infinity;
  assert.ok(w.run(1, () => holds(w)));
  w.run(1, () => !holds(w), () => { if (holds(w)) hip = Math.min(hip, w.e.th.hy); });
  assert.ok(hip >= Math.min(p.y + 10, w.game.groundY(60) - 45), 'its hip at ' + hip + ' over a ledge at ' + p.y);
});

test('the column of wind is lower under a ledge, and goes where its surface goes', () => {
  const w = pair({ ledges: true }), p = w.game.platforms[0];
  w.far.z = 0; w.e.z = 0; w.a.x = p.x0 - 110; w.e.x = p.x0 + 30; w.e.setState('hit'); w.e.dur = 99;
  const seen = { open: 0, under: 0 };
  w.start('whirlwind');
  w.run(2, over(w.a), () => { const o = w.fx('wind')[0]; if (!o || w.a.md?.ph !== 'blow') return; if (o.x < p.x0 - 1) seen.open = Math.max(seen.open, o.h); else if (o.x > p.x0 + 1 && o.x < p.x1) { seen.under = o.h; assert.ok(o.y - o.h > p.y, 'through the ledge'); } });
  assert.equal(seen.open, 125); assert.equal(Math.round(seen.under), 96);   // The ledge is 120 above it, and it keeps 24 clear
});

test('#1137: a body thrown out of a whirlwind turns on the way the wind turned it', () => {
  const tilt = J => Math.atan2(J.sh.x - J.hip.x, J.hip.y - J.sh.y), turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)) / DT;
  for (const { scale, dir } of SIDES) for (const back of [false, true]) {
    const w = pair({ scale, dir, dist: 120 }), { a, e } = w, spins = [], at = [scale, dir, back].join(' ');
    if (back) e.facing = dir;
    w.start('whirlwind');
    assert.ok(w.run(1.5, () => holds(w)), at); assert.ok(w.run(0.6, () => a.st - a.md.t0 > 0.5), at);
    let was = tilt(e.V), time = e.time;
    w.run(0.4, () => e.state === 'down', () => { if (e.time === time) return; time = e.time; spins.push([e.state, turn(was, tilt(e.V))]); was = tilt(e.V); });
    const way = Math.sign(spins[0][1]), out = spins.filter(([s]) => s === 'launched');
    assert.ok(spins[0][0] === 'thrown' && out.length > 8, at);
    for (const [s, n] of spins) assert.ok(n * way > 3, at + ': ' + s + ' turns at ' + n.toFixed(1) + ' after ' + spins[0][1].toFixed(1));
  }
});

test('#1137: the column of wind gets lower before it reaches a ledge over it and higher past it, at a set speed, and is never through it', () => {
  for (const dir of [1, -1]) {
    const w = pair({ ledges: true }), p = w.game.platforms[0];
    w.game.platforms.length = 1; Object.assign(p, { x0: 430, x1: 530, y: w.game.groundY(60) - 70 });
    Object.assign(w.a, { x: 480 - dir * 240, facing: dir }); Object.assign(w.e, { x: 480 + dir * 300, z: 0 }); w.e.setState('hit'); w.e.dur = 99;
    w.start('whirlwind');
    const hs = [];
    w.run(3, over(w.a), () => {
      const o = w.fx('wind')[0];
      if (!o || w.a.md?.ph !== 'blow') return;
      hs.push(o.h);
      // Its top ring, as it is drawn: 32 and a sway of 4 to either side, and 12 higher than its height; the ledge is 6.5 deep
      if (o.x + 36 > p.x0 && o.x - 36 < p.x1) assert.ok(o.y - o.h - 12 > p.y + 6.5, 'through the ledge at ' + o.x);
    });
    assert.ok(hs[0] === 125 && hs.at(-1) === 125, hs[0] + ' ' + hs.at(-1)); assert.ok(near(Math.min(...hs), 46, 0.5));
    for (let i = 1; i < hs.length; i++) assert.ok(Math.abs(hs[i] - hs[i - 1]) < 380 * DT * 2 + 0.01, hs[i - 1] + ' to ' + hs[i]);
  }
});

test('#1137: a column that takes a body up at a wall moves clear of the wall no faster than it runs', () => {
  for (const dir of [1, -1]) {
    const w = pair({ dir, dist: 120 }), { game, a, e } = w;
    e.x = dir > 0 ? game.worldW - 16 : 16; a.x = e.x - dir * 120;
    w.start('whirlwind'); assert.ok(w.run(1.5, () => holds(w)));
    const o = w.fx('wind')[0];
    let { x } = o, n = 0;
    w.run(1, () => !holds(w), () => { assert.ok(Math.abs(o.x - x) < 380 * DT + 0.01, x + ' to ' + o.x); if (o.x !== x) n++; ({ x } = o); });
    assert.ok(n > 2 && near(x, dir > 0 ? game.worldW - 52 : 52, 0.01), n + ' steps to ' + x);
  }
});

// A body in the wind every sixth step: how far its hip is from the column and over the ground, how far it has turned, and its head and
// front foot from its hip
function lifted(w) {
  const { a, e, game, run } = w, out = [];
  let i = 0;
  run(1, () => !holds(w), () => {
    if (!holds(w) || i++ % 6) return;
    const o = w.fx('wind')[0], { hip, head, fF } = e.W;
    out.push([hip.x - o.x, game.groundY(60) - hip.y, e.rot * 10, head.x - hip.x, head.y - hip.y, fF.x - hip.x, fF.y - hip.y].map(Math.round));
  });
  return out;
}
const LIFTS = {
  open: [[8, 44, 2, -17, -44, 0, 43], [1, 46, 16, -43, 20, 23, 32], [0, 63, 29, 13, 45, 37, -9], [0, 68, 43, 47, -2, -1, -39],
    [0, 85, 56, 8, -46, -38, -8], [0, 96, 70, -43, -18, -16, 35], [0, 103, 83, -27, 38, 31, 23]],
  wall: [[16, 44, 2, -17, -44, -2, 43], [6, 46, 16, -43, 20, 23, 32], [0, 63, 29, 13, 45, 37, -9], [0, 68, 43, 47, -2, -1, -39],
    [0, 85, 56, 8, -46, -38, -8], [0, 96, 70, -43, -18, -16, 35], [0, 103, 83, -27, 38, 31, 23]],
  ledge: [[7, 44, 2, -17, -44, 0, 43], [1, 44, 16, -43, 20, 23, 32], [0, 63, 29, 13, 45, 37, -9], [0, 54, 43, 47, -2, -1, -39],
    [0, 61, 56, 8, -46, -38, -8], [0, 66, 70, -43, -18, -16, 35], [0, 69, 83, -27, 38, 31, 23]],
  left: [[-8, 44, 2, 17, -44, 0, 43], [-1, 44, 16, 43, 20, -23, 32], [0, 63, 29, -13, 45, -37, -9], [0, 54, 43, -47, -2, 1, -39],
    [0, 61, 56, -8, -46, 38, -8], [0, 66, 70, 43, -18, 16, 35], [0, 69, 83, 27, 38, -31, 23]],
};
test('a body in a whirlwind goes up turning in the middle of it, in the open, at a wall and under a ledge', () => {
  const at = {
    open: pair({ dist: 120 }),
    wall: pair({ x: 860, dist: 120 }),
    ledge: pair({ ledges: true }),
    left: pair({ ledges: true, dir: -1 }),
  };
  at.wall.e.x = at.wall.game.worldW - 16; at.wall.a.x = at.wall.e.x - 120;
  // The column is beside a low ledge, and the body in it is not
  for (const [w, end, dir] of [[at.ledge, 'x0', 1], [at.left, 'x1', -1]]) {
    const p = w.game.platforms[0];
    p.y = 320; w.e.x = p[end] - dir * 8; w.a.x = w.e.x - dir * 120;
  }
  for (const [k, w] of Object.entries(at)) {
    w.start('whirlwind');
    assert.ok(w.run(1.5, () => holds(w)), k);
    const out = lifted(w);
    assert.equal(out.length, LIFTS[k].length, k);
    out.forEach((o, i) => o.forEach((n, j) => assert.ok(near(n, LIFTS[k][i][j], 2), k + ' ' + i + ': ' + o + ', not ' + LIFTS[k][i])));
  }
});

test('whirlwind takes the first it comes to, and nobody lying or high in the air', () => {
  let w = pair({ dist: 200 });
  Object.assign(w.far, { x: w.e.x + 3, z: 60 });
  w.start('whirlwind');
  assert.ok(w.run(2, () => !!w.a.md?.held)); assert.equal(w.a.md.held, w.e);
  const passes = { lying: f => { f.setState('down'); f.dur = 99; }, high: f => { f.alt = 110; f.hover = true; f.setState('air'); } };
  for (const [k, set] of Object.entries(passes)) {
    w = pair({ dist: 120 }); w.start('whirlwind'); w.run(0.2);
    set(w.e);
    let x = 0;
    w.run(2, over(w.a), () => { w.e.va = 0; const o = w.fx('wind')[0]; if (o) x = o.x; });
    assert.equal(w.struck.length, 0, k); assert.ok(x > w.e.x + 100, k + ' stopped it');
  }
});

// ---------- The chain ----------
test('chain holds its target, pulls it along the ground to the thrower, and a kick sends it off', () => {
  for (const o of SIDES) {
    const w = pair({ ...o, dist: 240 }), { game, a, e, run, struck } = w;
    w.start('chain');
    let last = Infinity, taut = 0;
    assert.ok(run(3, over(a), () => {
      if (!holds(w)) return;
      const gap = (e.x - a.x) * o.dir, r = w.fx('chain')[0];
      assert.ok(gap <= last + 1 && gap > 20, 'gap ' + last + ' to ' + gap); last = gap;
      assert.equal(e.state, 'hit'); assert.equal(e.alt, 0); assert.equal(e.facing, -o.dir);
      if (w.inn.fxKept(r) > 0.8 && Math.hypot(r.x - a.W.hF.x, r.y - a.W.hF.y) < 25) taut++;
    }));
    assert.equal(struck.length, 2); assert.ok(Math.abs(last - 34) < 12, 'kicked at ' + last);
    assert.ok(struck[1].t - struck[0].t > 0.3 && struck[1].t - struck[0].t < 0.9);
    assert.ok(taut > 15); assert.equal(game.stats.hits.chain, 2); assert.equal(game.stats.launches, 1);
  }
});

test('chain falls slack where a block, a shield or a leap was in its way, and past the end of its reach', () => {
  const slack = (set, o) => {
    const w = pair(o); set(w);
    w.start('chain');
    let ever = false;
    assert.ok(w.run(2, over(w.a), () => { ever ||= holds(w); }));
    assert.equal(ever, false); assert.equal(w.a.state, 'idle');
    return w;
  };
  let w = slack(({ e }) => { e.setState('block'); e.dur = 9; });
  assert.equal(w.game.stats.blocked, 1); assert.equal(w.struck.length, 1);
  w = slack(({ game, e }) => { e.startMove(game.MOVE_BY.shield, true); e.md.hold = 9; });
  assert.equal(w.game.stats.shielded, 1);
  w = slack(({ e }) => { e.alt = 40; e.hover = true; e.va = 0; e.update = () => { e.W = e.joints(); }; });
  assert.equal(w.struck.length, 1);
  w = slack(() => {}, { dist: 380 });
  assert.equal(w.struck.length, 0);
});

test('chain flies on for nobody once its thrower has been hit', () => {
  const { game, a, far, run, start, struck } = pair({ dist: 250 });
  start('chain');
  assert.ok(run(1, () => game.shots.length === 1));
  const other = { ...game.shots[0], owner: far, kind: 'star', y: 100, vx: 0, vy: 0, life: 9 };   // One shot later, which flies on
  game.shots.push(other);
  a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint());
  run(DT);
  assert.ok(game.shots.length === 1 && game.shots[0] === other);
  run(1);
  assert.equal(struck.length, 0);
});

test('the chain is drawn from the hand to the middle of its weight, and then to the one it caught (#1140)', () => {
  for (const o of SIDES) {
    const w = pair({ ...o, dist: 240 }), { game, a, e } = w, seen = { fly: 0, held: 0 };
    w.start('chain');
    w.run(3, over(a), () => {
      const [s] = game.shots, at = s ?? (holds(w) && e.bodyPoint());
      if (!at) return;
      seen[s ? 'fly' : 'held']++;
      const [r] = w.fx('chain'), [end] = r.lines;
      assert.ok(near(end[0], at.x, 1e-9) && near(end[1], at.y, 1e-9), 'its end is ' + Math.hypot(end[0] - at.x, end[1] - at.y).toFixed(1) + ' off');
      assert.ok(near(r.x, a.V.hF.x, 1e-9) && near(r.y, a.V.hF.y, 1e-9), 'it starts ' + Math.hypot(r.x - a.V.hF.x, r.y - a.V.hF.y).toFixed(1) + ' off the hand');
    });
    assert.ok(seen.fly > 8 && seen.held > 15, JSON.stringify(seen));
  }
});

test('a chain that is stopped ends where its weight was, and one whose thrower is hit as it throws is never seen (#1140)', () => {
  const w = pair({ dist: 240 });
  w.e.setState('block'); w.e.dur = 9;
  w.start('chain');
  let s = null;
  assert.ok(w.run(1, () => s && !w.game.shots.length, () => { s ??= w.game.shots[0]; }));
  assert.equal(String(w.fx('chain')[0].lines), s.x + ',' + s.y);
  const q = pair({ dist: 240 }), { a, far, game } = q;
  // The hit lands later in the very step the chain is thrown, once all have moved
  far.warnStrike = () => { if (a.md?.shot) a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()); };
  q.start('chain');
  q.run(1, () => false, () => { assert.equal(q.fx('chain').length, 0); });
  assert.ok(a.hp < 100 && !game.shots.length);
});

test('of two chains that reach one body in the same step neither holds it, and both hit (#1140)', () => {
  const w = pair({ dist: 200 }), { game, a, e, far } = w;
  Object.assign(far, { x: e.x + 200, z: 60, facing: -1, target: e });
  w.start('chain'); far.startMove(game.MOVE_BY.chain, true);
  let held = 0;
  w.run(2, () => a.state !== 'attack' && far.state !== 'attack', () => { if (a.md?.clasp || far.md?.clasp) held++; });
  assert.deepEqual(w.struck.map(s => s.dir).sort(), [-1, 1]);
  assert.equal(w.struck[0].t, w.struck[1].t);
  assert.equal(held, 0);
});

test('one whose thrower is hit in the step it lands holds nobody, and the chain that hit the thrower holds it (#1140)', () => {
  const w = pair({ dist: 180 }), { game, a, e, far } = w;
  Object.assign(far, { x: a.x - 180, z: 60, facing: 1, target: a });
  e.setState('hit'); e.dur = 99; far.startMove(game.MOVE_BY.chain, true); w.start('chain');
  let at = null;
  const land = a.takeHit;
  a.takeHit = function (...args) { at = this.time; return land.apply(this, args); };
  assert.ok(w.run(1, () => far.md?.clasp));
  assert.deepEqual(w.struck.map(s => s.t), [at]);   // They did land in one step
  assert.equal(far.md.clasp.e, a); assert.equal(a.md, null);
});

// ---------- Both holds ----------
// Whatever breaks a hold, done to the holder or to the one it holds
const BREAKS = {
  'the holder is hit': ({ game, a, far }) => a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()),
  'the holder freezes': ({ game, a, far }) => a.takeHit({ facing: 1, owner: far }, game.MOVE_BY.ice, 'body', a.bodyPoint(), { freeze: 1 }),
  'the holder is knocked out': ({ game, a, far }) => { a.hp = 1; a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()); },
  'the holder is blown away': ({ a }) => a.blow(300, 300),
  'the holder is thrown': ({ game, a, far }) => { far.startMove(game.MOVE_BY.seoinage, true); far.applyGrab(a); },
  'the pointer takes the holder': ({ game, inn, a }) => {
    const k = 1280 / game.worldW, j = a.V.fB;
    assert.ok(inn.takeHold({ clientX: j.x * k, clientY: j.y * k, pointerId: 1, buttons: 1 }));
    assert.equal(a.state, 'grabbed');
  },
  'the round is decided': ({ inn }) => { inn.round = true; },
  'the held one is blown away': ({ e }) => { e.blow(300, 300); e.th = null; },
  'the held one is knocked out': ({ e }) => { e.ko(0, 0); e.th = null; },
};
for (const id of HOLDS) for (const [what, act] of Object.entries(BREAKS)) {
  test('the hold of a ' + id + ' ends when ' + what + ', and its effect with it', () => {
    for (const secs of [0.05, 0.25]) for (const dir of [1, -1]) {
      const w = held(id, { dir, dist: 240 }, secs), { a, e, run, struck } = w, n = struck.length;
      const effect = w.fx(id === 'chain' ? 'chain' : 'wind')[0];
      act(w);
      const hip = { ...(e.rag ? e.rag.pts : e.joints()).hip };
      run(2 * DT);
      assert.ok(!holds(w), 'it holds on');
      assert.notEqual(e.state, 'thrown');
      const now = (e.rag ? e.rag.pts : e.W).hip;
      assert.ok(Math.hypot(now.x - hip.x, now.y - hip.y) < 25, 'it jumped');
      run(0.4);
      assert.ok(!w.game.fx.includes(effect), 'its effect stays');
      if (e.alive && what !== 'the held one is blown away') { run(2.5); assert.ok(e.alt === 0 && !e.th, 'it ends in ' + e.state + ' at ' + e.alt); }
      assert.equal(struck.length, n, 'it was struck again');
    }
  });
}

test('one held on a chain is let go when another hits, freezes or throws it', () => {
  for (const act of [
    ({ game, e, far }) => e.takeHit({ facing: 1, owner: far }, game.MOVE_BY.jab, 'body', e.bodyPoint()),
    ({ game, e, far }) => e.takeHit({ facing: 1, owner: far }, game.MOVE_BY.ice, 'body', e.bodyPoint(), { freeze: 1 }),
    ({ game, e, far }) => { far.startMove(game.MOVE_BY.seoinage, true); far.applyGrab(e); },
  ]) {
    const w = held('chain', { dist: 240 });
    act(w); w.run(DT);
    assert.ok(!holds(w));
    const n = w.struck.length;
    w.run(1);
    assert.equal(w.struck.length, n, 'the kick came');
  }
});

test('a hold on a ledge drifts with it, and ends when the ledge goes', () => {
  for (const id of HOLDS) {
    const w = held(id, { ledges: true, on: 1, dist: 100 }), { a, e, p, run } = w;
    for (let i = 0; i < 8; i++) {
      w.inn.carryLedge(p, 1, 0.5); run(DT);
      if (!holds(w)) break;
      if (id === 'whirlwind') { const o = w.fx('wind')[0]; assert.ok(o.y === p.y && o.x >= p.x0 && o.x <= p.x1); assert.ok(Math.abs(e.alt - (w.game.groundY(e.z) - p.y)) < 1e-6); }
      else assert.ok(!e.aloft() && !a.aloft());
    }
    assert.ok(holds(w), id);
    w.game.platforms.length = 0;
    run(2 * DT);
    assert.ok(!holds(w), id + ' holds on in the air');
    assert.ok(run(3, () => a.state === 'idle' && a.alt === 0 && e.alt === 0 && !e.th), id + ' ends in ' + a.state + ', ' + e.state);
  }
});

test('a resize in the middle of any of them leaves everyone inside the walls, on a surface', () => {
  for (const id of NEW) for (const ledges of [false, true]) for (const secs of [0.3, 0.45, 0.6, 0.9]) {
    const w = pair({ ledges, on: ledges ? 1 : undefined, dist: 100 }), { game, a, e, run } = w;
    w.start(id); run(secs);
    w.resize(700, 720); run(DT);
    for (const f of [a, e]) for (const k of ['hip', 'sh']) assert.ok(f.W[k].x >= 0 && f.W[k].x <= game.worldW, id + ' ' + k + ' at ' + f.W[k].x);
    for (const o of game.fx) if (o.type === 'wind' || o.type === 'spike') assert.ok(o.x >= 0 && o.x <= game.worldW, id + ' ' + o.type + ' at ' + o.x);
    run(4, () => a.state === 'idle' && !a.aloft() && !e.aloft());
    assert.ok(a.state === 'idle' && !a.aloft() && !e.aloft(), id + ' ends in ' + a.state);
  }
});

test('a glow of the one taken hold of goes out (#1127)', () => {
  for (const id of HOLDS) {
    const w = pair({ dist: 240 });
    w.start(id);
    w.run(1.5, () => holds(w), () => { if (!holds(w)) w.e.aura = 1; });
    assert.equal(w.e.aura, 0, id);
  }
});

// ---------- The spikes ----------
test('spikes come up one after another under the target, once each, and hit it once', () => {
  for (const dir of [1, -1]) {
    const w = pair({ dir }), { a, e, run, struck } = w, x = e.x, at = [], cracks = [];
    w.start('spikes');
    run(3, over(a), () => { for (const o of w.fx('crack')) if (!cracks.includes(o)) cracks.push(o); for (const o of w.fx('spike')) if (!at.includes(o)) { at.push(o); o.since = a.time; } });
    assert.equal(at.length, 4);
    for (let i = 1; i < 4; i++) { assert.ok((at[i].x - at[i - 1].x) * dir > 20); assert.ok(at[i].since > at[i - 1].since); }
    assert.ok(Math.abs((at[0].x + at[3].x) / 2 - x) < 3);
    // Cracks lead there from the caster, and stones fly where each came up
    const marks = cracks.filter(c => (x - c.x) * dir > 20).map(c => Math.round((c.x - a.x) * dir));
    assert.deepEqual(marks, [24, 56, 87, 119]);
    assert.equal(struck.length, 1); assert.equal(struck[0].o.unblockable, true); assert.ok(e.state !== 'idle');
  }
});

test('#1138: no spike comes up through its caster or behind it, and a target that has come close is hit', () => {
  // gap: how far ahead of the caster the target is as the fist lands
  for (const { scale, dir } of SIDES) for (const gap of [-20, 2, 16, 40, 62, 90]) {
    const w = pair({ scale, dir, dist: 70 }), { a, e } = w, seen = [], at = [scale, dir, gap].join(' ');
    e.z = 72;   // In its reach, and too far off in depth to be pushed apart
    w.start('spikes'); w.run(0.28); e.setState('hit'); e.dur = 9;
    w.run(1.2, over(a), () => {
      if (a.md?.ph === 'cast' || (!w.struck.length && e.state === 'hit')) e.x = a.x + dir * (gap < 0 && a.md?.ph === 'cast' ? 2 : gap);
      if (a.md?.ph === 'run' && gap < 0 && !seen.length) a.md.at = e.x;   // It is seen to go behind the caster
      for (const o of w.fx('spike')) if (!seen.includes(o)) {
        seen.push(o);
        for (const k of ['hip', 'sh', 'head', 'hF', 'hB', 'fF', 'fB', 'kF', 'kB']) for (const J of [a.W, a.V]) {
          assert.ok((o.x - J[k].x) * dir >= 9 + (k === 'head' ? 8 : 0) - 1, at + ': ' + ((o.x - a.x) * dir).toFixed(0) + ' ahead, its ' + k + ' at ' + ((J[k].x - a.x) * dir).toFixed(0));
        }
      }
    });
    assert.equal(seen.length, 4, at);
    seen.forEach((o, i) => assert.ok(!i || near((o.x - seen[i - 1].x) * dir, 24, 0.5), at));
    assert.equal(w.struck.length, gap < 0 ? 0 : 1, at);
  }
});

test('#1138: a target close by with its back to a wall or a ledge\'s end is hit, though no stone has room there', () => {
  for (const dir of [1, -1]) for (const on of [undefined, 1]) {
    const w = pair({ dir, dist: 45, ledges: on === 1, on }), { a, e, game, p } = w, at = dir + ' ' + on;
    const [x0, x1] = p ? [p.x0, p.x1] : [0, game.worldW], marks = new Set();
    e.x = dir > 0 ? x1 - 14 : x0 + 14; a.x = e.x - dir * 45; e.W = e.joints(); a.W = a.joints();
    w.start('spikes');
    w.run(0.3); e.setState('hit'); e.dur = 9;
    w.run(1, over(a), () => { assert.equal(w.fx('spike').length, 0, at); for (const k of ['crack', 'debris']) for (const o of w.fx(k)) if (a.md?.ph === 'run') marks.add(o); });
    assert.equal(w.struck.length, 1, at);
    for (const o of marks) assert.ok(o.x >= x0 && o.x <= x1, at + ': ' + o.type + ' at ' + o.x);
  }
});

test('#1138: the first spike of a row moved on strikes no farther back than it would have where it was aimed', () => {
  // The target is 70 ahead: the first would have come up at 34, and struck from 20 on
  for (const dir of [1, -1]) for (const [gap, n] of [[12, 0], [28, 1]]) {
    const w = pair({ dir, dist: 70 }), { a, e, far } = w;
    let hits = 0;
    far.takeHit = () => { hits++; return true; };
    w.start('spikes'); w.run(0.28); e.setState('hit'); e.dur = 9;
    w.run(1, over(a), () => { if (!w.struck.length) e.x = a.x + dir * 70; Object.assign(far, { x: a.x + dir * gap, z: 72 }); });
    assert.equal(hits, n, dir + ' ' + gap); assert.equal(w.struck.length, 1);
  }
});

test('#1138: a row moved on warns whom it may hit past its target', () => {
  const w = pair({ dist: 62 }), { a, e, far } = w;
  Object.assign(far, { x: a.x + 130, z: 60 }); far.W = far.joints();
  w.roll.is = 0.05; w.start('spikes');
  assert.ok(w.run(0.5, () => far.state === 'air'));
});

test('the cracks run to the target a quarter of the way at a time, from the depth of the caster to its depth', () => {
  const w = pair(), { a, e, game, inn, run } = w, at = [];
  e.z = 20; e.W = e.joints();
  w.start('spikes');
  run(0.32 + DT, () => a.md.ph === 'run');
  const t0 = a.time, seen = new Set();
  run(0.34, () => false, () => { for (const o of w.fx('crack')) if (!seen.has(o) && e.x - o.x > 20) { seen.add(o); at.push([a.time - t0, o.x - a.x, o.y - game.groundY(60)]); } });
  assert.equal(at.length, 4);
  const up = game.groundY(e.z) - game.groundY(60);   // Where it has drifted to in depth by then
  at.forEach((o, i) => assert.ok(near(o[1], 24 + 31.5 * i, 1) && near(o[2], up * i / 4, 2), 'crack ' + i + ': ' + o));
  at.forEach((o, i) => assert.ok(near(o[0], 0.075 * i, 0.025), 'crack ' + i + ' at ' + o[0]));
});

test('spikes hit one they cannot throw once, and nobody lying, past their radius or out of their depth', () => {
  const boss = pair(); boss.e.boss = true;
  boss.start('spikes'); boss.run(1.5, over(boss.a));
  assert.equal(boss.struck.length, 1);
  // They come up in the place and the depth of its target, 24 apart. far is kept where it is put
  const hits = (dx, dz, set = () => {}) => {
    const w = pair({ dist: 120 }), { far, e } = w, at = { x: e.x + dx, z: 60 + dz };
    let n = 0;
    far.takeHit = () => { n++; return true; };
    w.start('spikes');
    w.run(1.5, over(w.a), () => { Object.assign(far, at); set(far); });
    return n;
  };
  assert.equal(hits(0, 15), 1); assert.equal(hits(0, 18), 0);
  assert.equal(hits(36 + 13, 10), 1); assert.equal(hits(36 + 16, 10), 0);
  assert.equal(hits(0, 0, f => { if (f.state !== 'down') f.setState('down'); f.dur = 9; }), 0);
});

test('spikes do not start at one who will have run off their ledge by the time they come up', () => {
  for (const dir of [1, -1]) for (const [vx, can] of [[0, true], [60, true], [200, false]]) {
    const w = pair({ dir, ledges: true, on: 1, dist: 80 }), { p, a, e, inn, game } = w;
    e.x = dir > 0 ? p.x1 - 60 : p.x0 + 60; a.x = e.x - dir * 80;
    e.setState('hit'); e.dur = 9; e.vx = dir * vx * 3;   // It slides
    e.W = e.joints();
    assert.equal(inn.inReach(a, game.MOVE_BY.spikes, e), can, vx + ' ' + dir);
  }
});

test('one that jumps over spikes goes up at once, and out of a rush straight up', () => {
  for (const dash of [0, 1]) {
    const w = pair({ dist: 200 }); w.start('spikes');
    w.run(0.28); w.e.dash = dash; w.e.vx = 200; w.roll.is = 0.05;
    w.run(0.1, () => w.e.state === 'air');
    assert.equal(w.e.state, 'air'); assert.ok(near(w.e.va, 564, 40), 'up at ' + w.e.va); assert.ok(w.e.alt >= 1);
    if (dash) assert.equal(w.e.vx, 0);
    w.roll.is = 0.9;
  }
});

test('spikes miss one who has jumped by then, and hit one who blocks', () => {
  const at = set => { const w = pair(); w.start('spikes'); w.run(0.5); set(w.e); w.run(1); return w; };
  assert.equal(at(e => { e.va = 600; e.alt = 1; e.setState('air'); }).struck.length, 0);
  assert.equal(at(e => { e.setState('block'); e.dur = 9; }).e.hp < 95, true);
});

test('spikes come up only on their own surface, and none once the caster is hit or the ledge gone', () => {
  for (const dir of [1, -1]) {
    const w = pair({ dir, ledges: true, on: 1, dist: 80 }), { p, a, e } = w;
    e.x = dir > 0 ? p.x1 - 4 : p.x0 + 4; a.x = e.x - dir * 80;
    w.start('spikes');
    const seen = new Set();
    w.run(1.5, over(a), () => { for (const o of w.fx('spike')) { seen.add(o); assert.ok(o.x >= p.x0 && o.x <= p.x1 && o.y === p.y); } });
    assert.equal(seen.size, 2); assert.equal(w.struck.length, 1);
  }
  for (const stop of [({ game, a, far }) => a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()), ({ game }) => { game.platforms.length = 0; }]) {
    const w = pair({ ledges: true, on: 1, dist: 80 });
    w.start('spikes'); w.run(0.45); stop(w);
    w.run(1, () => false, () => assert.equal(w.fx('spike').length, 0));
    assert.equal(w.struck.length, 0);
  }
});

test('one warned of spikes may jump over them, and of a wind, a chain or a dash step aside', () => {
  let w = pair(); w.roll.is = 0.05; w.start('spikes');
  assert.ok(w.run(0.5, () => w.e.state === 'air')); w.roll.is = 0.9;
  w.run(1); assert.equal(w.struck.length, 0);
  for (const id of NEW) {
    w = pair({ dist: 200 }); w.roll.is = 0.3; w.start(id);
    assert.ok(w.run(1, () => w.e.evade > 0), id + ' warned nobody'); w.roll.is = 0.9;
    assert.ok(Math.abs(w.e.vz) > 200, id);
    w.run(1.5); assert.equal(w.struck.length, 0, id + ' hit it');
  }
});

// ---------- The dash through ----------
test('flash passes its target, stands behind it, and only then is it hit, flying up and not through the dasher', () => {
  for (const o of SIDES) {
    const w = pair(o), { a, e, run, struck } = w, x = e.x;
    w.start('flash');
    let passed = null, trail = 0;
    assert.ok(run(2, () => struck.length > 0, () => { if ((a.x - e.x) * o.dir > 0) passed ??= a.time; trail = Math.max(trail, a.trail.length); assert.ok(struck.length || (Math.abs(e.x - x) < 2 && e.hp === 100)); }));
    assert.ok(struck[0].t - passed > 0.12 && struck[0].t - passed < 0.3, 'hit ' + (struck[0].t - passed).toFixed(2) + ' after');
    assert.ok((a.x - e.x) * o.dir > 35 && a.facing === o.dir && trail >= 4, 'behind by ' + (a.x - e.x) * o.dir);
    assert.ok(e.vx * o.dir < 0 && e.va > 200);
    assert.equal(a.trailOn, false); assert.equal(w.fx('slash').length, 1);
  }
});

test('flash cuts everyone it passes, in its depth and at its height, and nobody else', () => {
  const cut = set => { const w = pair({ dist: 200 }); Object.assign(w.far, { x: w.a.x + 100, z: 60, dur: 99, state: 'hit' }); set(w.far, w); w.far.W = w.far.joints(); w.start('flash'); w.run(1.2, over(w.a)); return w.far.hp < 100; };
  assert.equal(cut(() => {}), true);
  assert.equal(cut(f => { f.z = 76; }), true); assert.equal(cut(f => { f.z = 77; }), false);
  assert.equal(cut(f => { f.alt = 34; f.update = () => {}; }), true); assert.equal(cut(f => { f.alt = 36; f.update = () => {}; }), false);
  assert.equal(cut((f, { a }) => { f.x = a.x - 20; }), false, 'one behind it');
  assert.equal(cut((f, { a }) => { f.x = a.x + 0.5; f.z = 75; }), true, 'one beside it');
});

// Gives f a walk at v while it stands free
function walk(f, v) {
  const { travel } = f;
  f.travel = function (dt) { if (this.state === 'idle') { this.vx = v; this.vz = 0; } travel.call(this, dt); };
}
test('flash cuts one it passes once, whether that one stands, walks toward it or walks away (#1139)', () => {
  for (const [dir, by] of [[1, 0.5], [-1, 5]]) for (const v of [0, -110, 110]) {
    const w = pair({ dir }), { game, a, e, far, struck } = w, x = a.x, cuts = {};
    walk(e, v * dir); far.update = () => {};
    for (let dist = 100; dist < 200; dist += by) {
      for (const f of [a, e]) { f.setState('idle'); Object.assign(f, { z: 60, alt: 0, vx: 0, vz: 0, va: 0, rot: 0, hp: 100, cool: 99, retarget: 99, standoff: 0 }); }
      a.x = x; e.x = x + dir * dist; struck.length = 0;
      w.start('flash');
      for (let t = 0; t < 2 && a.md?.ph !== 'rec'; t += DT) game.update(DT);   // Not run(), which has e choose a move in every step
      (cuts[struck.length] ??= []).push(dist);
    }
    assert.deepEqual(Object.keys(cuts), ['1'], 'walking at ' + v + ': ' + JSON.stringify(cuts));
  }
});

test('flash cuts one it met in its last step, and nobody who goes behind it after that or while out of reach (#1139)', () => {
  // far, past the target, is put where the dash ends just short of it, and then goes behind the dasher
  const met = set => {
    const w = pair({ dist: 150 }), { a, far } = w;
    Object.assign(far, { x: w.e.x + 80, z: 60, dur: 99, state: 'hit' });
    w.start('flash');
    assert.ok(w.run(1, () => a.md?.ph === 'beat'));
    assert.ok(far.x > a.x);
    set(far, a, w); w.run(1, over(a));
    return far.hp < 100;
  };
  assert.equal(met((f, a) => { f.x = a.x - 3; }), true);
  assert.equal(met((f, a, w) => { w.run(DT); f.x = a.x - 3; }), false);
  assert.equal(met((f, a, w) => { f.invis = true; f.x = a.x - 3; w.run(DT); f.invis = false; }), false);
});

test('flash is stopped by a guard, does not hit one who got away, and ends when its target is gone', () => {
  let w = pair(); w.e.setState('block'); w.e.dur = 9; w.start('flash'); w.run(1.5, over(w.a));
  assert.equal(w.game.stats.blocked, 1); assert.ok(w.e.hp > 97);
  w = pair(); w.start('flash'); assert.ok(w.run(1, () => w.a.md?.ph === 'beat')); w.e.x += 100; w.run(1);
  assert.equal(w.struck.length, 0);
  w = pair(); w.start('flash'); w.run(0.1); w.e.ko(0, 0); let went = false; w.run(1, () => false, () => { went ||= w.a.md?.ph === 'dash'; });
  assert.ok(!went && w.a.state !== 'attack');
});

test('flash warns whom it may reach, and nobody far past its end', () => {
  for (const [past, warned] of [[-20, true], [150, false]]) {
    const w = pair({ dist: 200 }); Object.assign(w.far, { x: w.e.x + 46 + past, z: 60, target: w.a }); w.far.W = w.far.joints();
    w.start('flash'); w.run(0.2); w.roll.is = 0.3;
    assert.equal(w.run(0.2, () => w.far.evade > 0), warned, past + ' past');
  }
});

test('flash hit in its beat lands no cut', () => {
  const { game, a, far, run, start, struck } = pair();
  start('flash');
  assert.ok(run(1, () => a.md?.ph === 'beat'));
  a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()); run(1);
  assert.equal(struck.length, 0);
});

test('flash at a target that has moved to a wall still ends', () => {
  for (const dir of [1, -1]) {
    const w = pair({ dir });
    w.e.x = dir > 0 ? w.game.worldW - 16 : 16; w.a.x = w.e.x - dir * 100;
    w.start('flash');
    assert.ok(w.run(1.2, over(w.a)), 'it runs in place at the wall');
  }
  // Held where it is, it gives up a moment after it should have been there
  const w = pair(), { a } = w, { x } = a;
  w.start('flash');
  assert.ok(w.run(1, () => a.md?.ph === 'dash'));
  const from = a.st, late = () => a.st - from - (a.md.to - x) / 1100 - 0.05;
  assert.ok(w.run(1, () => a.md?.ph === 'beat', () => { a.x = x; }));
  assert.ok(late() >= -1e-9 && late() < DT, late() + ' s late');
});

// ---------- Props, weather, rules ----------
test('a crate in the way takes the hit of a whirlwind, a chain and a dash, and stops them', () => {
  for (const [id, hp] of [['whirlwind', 1], ['flash', 0]]) for (const dir of [1, -1]) {
    const w = pair({ dir, dist: 180 }), { inn, a, struck } = w;
    inn.addProp('crate', inn.FLOOR, -1, a.x + dir * 90, 60);
    const crate = inn.props[0];
    w.start(id); w.run(2.5, over(a));
    assert.equal(struck.length, 0, id + ' went through');
    assert.equal(Math.max(0, crate.hp), hp); assert.equal(inn.props.length, hp ? 1 : 0);
    if (id === 'flash') assert.ok((a.x - crate.x) * dir < 0, 'it went through the crate');
  }
  // The chain passes over a crate, and the body it pulls breaks it
  const w = pair({ dist: 240 }), { inn, a, e } = w;
  inn.addProp('crate', inn.FLOOR, -1, a.x + 110, 60);
  const { x } = inn.props[0], half = inn.props[0].w / 2;
  w.start('chain');
  assert.ok(w.run(3, () => !inn.props.length)); assert.equal(w.struck.length, 1, 'it came through the crate, which its flight broke');
  assert.ok(near(e.x - x, half + 12, 6) && near(e.z, 60, 1), 'broken at ' + (e.x - x));
  w.run(3, over(a));
  assert.equal(w.struck.length, 2); assert.ok(e.x > a.x);
  // On a ledge too
  for (const [id, gone] of [['chain', true], ['flash', true], ['whirlwind', false]]) {
    const q = pair({ ledges: true, on: 1, dist: 100 });
    q.inn.addProp('crate', q.p, 1, q.a.x + 50, 60);
    const crate = q.inn.props[0];
    q.start(id); q.run(3, () => crate.hp < 2 || q.struck.length > 1);
    assert.ok(gone ? !q.inn.props.length : crate.hp === 1, id + ' left it at ' + crate.hp);
    if (id !== 'chain') assert.equal(q.struck.length, 0, id + ' went through');
  }
});

test('a boss may take a chain or a whirlwind on its feet, and is not held then', () => {
  for (const id of HOLDS) {
    const w = pair({ dist: 200 }); w.e.boss = true; w.roll.is = 0.7;   // Under a boss's poise, over any answer to a warning
    w.start(id);
    let ever = false;
    w.run(3, over(w.a), () => { ever ||= holds(w); });
    assert.equal(ever, false, id); assert.equal(w.struck.length, 1); assert.equal(w.e.alt, 0);
  }
});

test('a readied substitution slips out of a whirlwind and of a chain', () => {
  for (const id of HOLDS) {
    const w = pair({ dist: 200 }); w.e.subFrom = w.a; w.e.subT = 9;
    w.start(id);
    assert.ok(w.run(2, () => w.game.stats.subs === 1), id);
    assert.ok(!holds(w)); w.run(DT); assert.ok(!holds(w) && w.e.state !== 'thrown');
  }
});

// ---------- How they are drawn ----------
// The strokes and fills an effect is drawn with
function drawn(o) {
  const w = pair(), { draw } = w.inn.FX_DRAW[o.type];
  w.canvas.log.length = 0;
  draw(o, o.t / o.dur);
  assert.equal(w.canvas.depth(), 0);
  return w.canvas.log;
}
const points = log => log.flatMap(c => c.path.flat());
const near = (a, b, d) => Math.abs(a - b) <= d;

test('a whirlwind is drawn as high as it stands, and fades once nobody keeps it up', () => {
  const at = o => { const log = drawn({ type: 'wind', x: 300, y: 400, h: 120, t: 1, dur: 1.3, col: '#bff0e0', ...o }); assert.equal(log.length, 18); return Math.max(...log.map(c => c.globalAlpha)); };
  assert.ok(near(at({}), 0.9, 0.01));
  assert.ok(at({ dur: 1.13 }) < 0.5 && at({ dur: 1 }) === 0);
  assert.ok(at({ t: 0.05, dur: 0.35 }) < 0.5);   // It comes up, too
});

test('a spike stands on its surface, a head lower than a fighter, and sinks as it goes', () => {
  const tall = (t, n = 0) => { const P = points(drawn({ type: 'spike', x: 300, y: 400, n, t, dur: 0.95 })); assert.equal(Math.max(...P.map(p => p[1])), 400); assert.ok(P.every(p => near(p[0], 300, 12))); return 400 - Math.min(...P.map(p => p[1])); };
  assert.ok(near(tall(0.4), 46, 4) && near(tall(0.4, 1), 58, 4));
  assert.ok(tall(0.02) < 20 && tall(0.9) < 35 && tall(0.9) > 10);
});

test('a chain runs from the hand to its other end while it is held, and lies on the floor when it is let go', () => {
  const P = o => points(drawn({ type: 'chain', x: 300, y: 340, lines: [[440, 350]], fy: 400, t: 1, dur: 1.3, ...o }));
  let p = P();
  assert.ok(p.length > 30 && near(p[0][0], 300, 2) && near(p[0][1], 340, 2) && near(p.at(-1)[0], 440, 2) && near(p.at(-1)[1], 350, 2));
  assert.ok(p.every(([, y]) => y < 354));
  p = P({ dur: 1.02 });
  assert.ok(p.every(([, y]) => y <= 398) && p.some(([, y]) => y === 398));
});

test('a cut is drawn across the body, up along the way of the dash', () => {
  for (const dir of [1, -1]) {
    const [c] = drawn({ type: 'slash', x: 300, y: 350, dir, t: 0.14, dur: 0.28 });
    assert.ok(near(c.path[0][0][0], 300 - 46 * dir, 1) && near(c.path[0][0][1], 350 + 46 * 0.45, 1));
    assert.ok(near(c.globalAlpha, 0.75, 0.01));
  }
});

test('the weight on the chain is a ball at its end, of steel, and glows', () => {
  const w = pair({ dist: 240 }); w.start('chain'); w.run(1, () => w.game.shots.length > 0);
  const [s] = w.game.shots, { log } = w.canvas;
  log.length = 0; w.inn.drawShot(s);
  const [ball, fill] = log;
  assert.equal(log.length, 2); assert.deepEqual([ball.k, ...ball.a.slice(0, 4)], ['arc', s.x, s.y, 4.5, 0]); assert.ok(near(ball.a[4], 2 * Math.PI, 0.01));
  assert.deepEqual([fill.k, fill.fillStyle, fill.globalAlpha], ['fill', '#c3c9d4', 1]); assert.ok(fill.shadowBlur > 0);
});

// ---------- The parts of each, to the step ----------
// The sound, how far it is from where the thrower ends, how loud, and the shake of the picture by then
const SOUNDS = {
  whirlwind: [['gust', 26, null, 0], ['hit', 203, null, 0]],
  spikes: [['boom', 0, null, 0], ['wall', 165, 0.5, 6], ['wall', 189, 0.5, 6], ['wall', 213, 0.5, 6], ['hitBig', 205, null, 6], ['wall', 237, 0.5, 9]],
  chain: [['toss', 0, null, 0], ['hit', 194, null, 0], ['block', 202, 0.7, 4], ['hitBig', 25, null, 4]],
  flash: [['whiff', -246, 1.5, 0], ['hitBig', -44, null, 0]],
};
test('each is heard as it goes, where it is, and the fist of the spikes shakes the picture', () => {
  for (const id of NEW) {
    const w = pair({ dist: 200 }), list = [];
    w.inn.heard = list; w.start(id);
    w.run(3, over(w.a));
    const at = list.slice(0, SOUNDS[id].length).map(([k, x, s, shakes]) => [k, Math.round(x - w.a.x), s ?? null, Math.round(shakes)]);
    assert.deepEqual(at, SOUNDS[id], id);
  }
});

test('a caster of magic glows until its move is through', () => {
  for (const [id, parts] of [['whirlwind', 'cast blow whirl'], ['spikes', 'cast']]) {
    const w = pair({ dist: 200 }), lit = new Set();
    w.start(id);
    w.run(3, over(w.a), () => { if (w.a.aura > 0.5 && w.a.aura < 0.7) lit.add(w.a.md.ph); });
    for (const ph of parts.split(' ')) assert.ok(lit.has(ph), id + ' in ' + ph);
  }
});

test('each passes by one of its own side', () => {
  for (const id of NEW) {
    const w = pair({ dist: 200, mode: 'teams' }), { a, e, far } = w;
    a.team = far.team = 0; e.team = 1;
    let hit = false;
    far.takeHit = () => { hit = true; };
    w.start(id);
    w.run(3, over(a), () => { if (!w.struck.length) Object.assign(far, { x: e.x - (id === 'spikes' ? 20 : 60), z: 60 }); });
    assert.ok(w.struck.length > 0 && !hit, id);
  }
});

test('each hits on a ledge as on the floor', () => {
  for (const id of NEW) for (const dir of [1, -1]) {
    const w = pair({ dir, ledges: true, on: 1, dist: 90 }); w.start(id); w.run(3, over(w.a));
    assert.equal(w.struck.length, id === 'chain' ? 2 : 1, id + ' ' + dir);
  }
});

test('one on a chain is pulled over toward the thrower, its legs trailing', () => {
  const J = held('chain', { dist: 260 }, 0.2).e.joints();
  const at = [[-19, -28], [-12, 4], [2, -2], [6, 42], [34, 24]];
  ['sh', 'hF', 'hB', 'fF', 'fB'].forEach((k, i) => assert.ok(near(J[k].x - J.hip.x, at[i][0], 1.5) && near(J[k].y - J.hip.y, at[i][1], 1.5), k));
});

test('a resize in the middle moves the wind and the spikes along with the fighters', () => {
  for (const [id, type] of [['whirlwind', 'wind'], ['spikes', 'spike']]) {
    const w = pair({ x: 700, dist: 120, ledges: true }); w.e.z = 90;
    w.start(id); assert.ok(w.run(2, () => w.fx(type).length > 0));
    const [o] = w.fx(type), { x } = o, { worldW } = w.game;
    w.resize(700, 720);
    assert.ok(w.game.worldW < worldW - 200); assert.ok(x > w.game.worldW); assert.equal(o.x, w.game.worldW - 14, type);
  }
});

test('the blows of each throw a body as they were given', () => {
  const force = id => { const { struck, run, a } = held1(id); run(3, over(a)); const { o } = struck.at(-1); return [o.launch?.vx, o.launch?.va, o.dmg].join(' '); };
  const held1 = id => { const w = pair(); w.start(id); return w; };
  assert.equal(force('chain'), '460 320 9'); assert.equal(force('flash'), '-150 380 '); assert.equal(force('spikes'), '90 480 ');
  const w = held('whirlwind', {}, 0);
  w.run(1, () => !holds(w));
  assert.ok(near(w.e.vx, 380, 10) && near(w.e.va, 240, 30), w.e.vx + ' ' + w.e.va);
});

test('none of them needs a target any more once it is under way, and none steps off its ledge', () => {
  for (const id of NEW) for (const gone of [w => { w.a.target = null; }, w => { w.e.ko(0, 0); }]) {
    const w = pair(); w.start(id); gone(w);
    w.e.x = w.a.x - 100; w.far.x = w.a.x - 300;   // Behind it: it turns to nobody who is gone
    assert.ok(w.run(2, over(w.a), () => { if (w.a.state === 'attack') assert.equal(w.a.facing, 1, id); }), id);
  }
  for (const id of NEW) for (const dir of [1, -1]) {
    const w = pair({ dir, ledges: true, on: 1, dist: 80 }), { a, p } = w;
    a.x = dir > 0 ? p.x0 + 4 : p.x1 - 4; a.vx = -dir * 200;
    w.start(id);
    w.run(3, over(a), () => assert.ok(a.x >= p.x0 && a.x <= p.x1 && !a.aloft(), id + ' steps off at ' + a.x));
  }
});

test('one on a chain is brought to the depth of the thrower, and let go when it cannot be pulled in or is torn away', () => {
  let w = held('chain', { dist: 240 });
  for (const from of [48, 72]) {
    w = held('chain', { dist: 240 });
    w.e.z = from; w.run(0.049);
    assert.ok(near(Math.abs(w.e.z - from), 3.8, 0.3), 'depth ' + w.e.z);
    w.run(0.1);
    assert.ok(near(w.e.z, 60, 1), 'depth ' + w.e.z);
  }
  w = held('chain', { dist: 240 });
  const { x } = w.e, t = w.a.time;
  assert.ok(w.run(3, () => !holds(w), () => { w.e.x = x; }));
  assert.ok(near(w.a.time - t, 1.05, 0.1), 'let go after ' + (w.a.time - t)); assert.equal(w.struck.length, 1);
  const t1 = w.a.time; w.run(1, over(w.a)); assert.ok(near(w.a.time - t1, 0.37, 0.03), 'over after ' + (w.a.time - t1));
  // Its kick waits for a body that is not there yet
  w = held('chain', { dist: 240 });
  assert.ok(w.run(1, () => w.a.md?.ph === 'kick'));
  w.e.x = w.a.x + 200;
  assert.ok(w.run(1, () => w.struck.length > 1)); assert.ok(w.e.x - w.a.x < 69, 'kicked from ' + (w.e.x - w.a.x));
  w = held('chain', { dist: 240 });
  w.e.x += 160; w.run(DT); assert.ok(!holds(w));
});

test('a chain at the end of its reach falls slack with no burst, and pulls through a crate on its own surface alone', () => {
  let w = pair({ dist: 380 });
  w.start('chain'); w.run(1, () => false, () => assert.equal(w.fx('ring').length, 0));
  w = pair({ ledges: true, on: 1, dist: 100 });
  w.inn.addProp('crate', w.inn.FLOOR, -1, w.a.x + 50, 60);
  w.start('chain'); w.run(2, over(w.a), () => { for (const o of w.fx('chain')) assert.equal(o.fy, w.p.y); });
  assert.equal(w.inn.props.length, 1); assert.equal(w.struck.length, 2);
});
