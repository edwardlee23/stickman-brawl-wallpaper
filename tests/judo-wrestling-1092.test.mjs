// Judo and Wrestling's six moves of #1092: the foot sweep, the leg throw over the hip and the throw
// over a thrower who drops onto its back; the running arm, the kick with both feet and the lift and slam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });

// Two fighters: a ready to strike the way dir points, e standing dist in front of it, neither with a will of its own
function pair({ dir = 1, dist = 20, x, z = 60, scale = 100, ledges = false, alt = 0 } = {}) {
  const { game, window } = loadMain({ random: () => 0.5, look: false, expose: 'window.__in = { fx };', properties: { figurescale: v(scale), platforms: v(ledges) } });
  const [a, e] = game.fighters;
  x ??= game.worldW / 2 - dir * dist / 2;
  Object.assign(a, { x, z, alt, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, z, alt, facing: -dir, target: a });
  const step = () => {
    for (const f of [a, e]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
    game.update(DT);
  };
  for (const f of [a, e]) { f.state = 'idle'; f.vx = f.vz = f.va = 0; f.hp = 100; f.W = f.joints(); }
  // Runs until done says so, or seconds are over; each sees every step
  const run = (seconds, done = () => false, each = () => {}) => {
    for (let t = 0; t < seconds; t += DT) { step(); each(); if (done()) return true; }
    return false;
  };
  return { game, a, e, run, fx: window.__in.fx, start: id => a.startMove(game.MOVE_BY[id], true) };
}
const SIDES = [100, 200].flatMap(scale => [1, -1].map(dir => ({ scale, dir })));

test('Judo and Wrestling have five moves each', () => {
  const { MOVES, MOVE_BY } = pair().game;
  // The two that run or jump in start from farther off than their reach alone
  assert.equal([...MOVE_BY.lariat.range, ...MOVE_BY.dropkick.range].join(' '), '76 104 66 94');
  const of = style => MOVES.filter(m => m.style === style).map(m => m.id).sort().join(' ');
  assert.equal(of('judo'), 'deashibarai haraigoshi osotogari seoinage tomoenage');
  assert.equal(of('wrestling'), 'bodyslam doubleleg dropkick lariat suplex');
});

test('deashibarai takes a foot away: its target falls on the spot, and one off the ground is knocked flying', () => {
  for (const o of SIDES) {
    const { game, a, e, run, start } = pair({ ...o, dist: 28 }), x = e.x;
    e.poise = 0; start('deashibarai'); a.move = Object.assign(Object.create(a.move), { kd: 1 });
    assert.ok(run(0.4, () => e.state === 'fall'), 'no fall, but ' + e.state);
    let up = 0;   // The swept foot flies up in front of the other
    assert.ok(run(1, () => e.state === 'down', () => { if (e.state === 'fall' && e.st < 0.16) up = Math.max(up, Math.abs(e.W.fF.y - e.W.fB.y)); }));
    assert.ok(up > 8, 'the feet at most ' + up.toFixed(1) + ' apart in height');
    assert.ok(Math.abs(e.x - x) < 50, 'it fell ' + (e.x - x).toFixed(0) + ' away');
    assert.ok((e.W.head.x - e.W.hip.x) * o.dir > 20, 'it fell toward the sweep');
    // Knocked down in any other way, the feet stay together
    e.setState('idle'); e.rot = 0; e.pose = { ...game.GUARD };
    e.knockDown(o.dir, 0.32);
    run(0.16);
    assert.ok(e.pose.lF - e.pose.lB < 0.7, 'a leg flies up in every fall');
  }
  // The swept one slides a little, and one that is not knocked down only flinches
  const swept = (state, alt = 0, kd = 1) => {
    const { game, a, e } = pair();
    e.alt = alt; e.setState(state); e.dur = 9; e.splatSide = 1; e.W = e.joints();
    e.takeHit(a, Object.assign(Object.create(game.MOVE_BY.deashibarai), { kd }), 'leg', { x: e.x, y: 300 });
    return e;
  };
  const e = swept('hit');
  assert.deepEqual([e.state, e.vx, e.dur], ['fall', 60, 0.32]);
  assert.equal(swept('hit', 0, 0).state, 'hit');
  // One off its feet has none to take away
  for (const [state, alt] of [['air', 20], ['launched', 0], ['splat', 0], ['frozen', 0]]) assert.equal(swept(state, alt).state, 'launched', state);
});

test('haraigoshi turns its back in, sweeps a leg up behind and wheels the other over to land in front', () => {
  for (const o of SIDES) {
    const { game, a, e, run, start } = pair(o), x = a.x;
    let leg = 0, over = 0, back = 0;
    start('haraigoshi');
    assert.ok(run(2, () => e.state === 'down', () => {
      if (a.hitDone && a.drawFacing() !== -o.dir) back++;
      if (a.state === 'attack') leg = Math.max(leg, a.W.hip.y - a.W.fB.y);
      if (e.state === 'thrown') over = Math.max(over, e.W.hip.y - e.W.head.y < 0 ? 1 : 0);
    }));
    assert.equal(back, 0, 'the thrower turned back round');
    assert.ok(leg > 0, 'the leg never rose above the hip');
    assert.ok(over, 'the body never went over head down');
    assert.equal(a.facing, -o.dir);
    const d = (e.W.hip.x - x) * a.facing;
    assert.ok(d > 10 && d < 80, 'it landed ' + d.toFixed(0) + ' in front');
    assert.ok(game.MOVE_BY.haraigoshi.spin && !a.spin);
  }
});

test('tomoenage sends the other far over a thrower on its back, who lies a moment and gets up', () => {
  for (const o of SIDES) {
    const { game, a, e, run, start } = pair(o), x = a.x;
    let top = Infinity, over = false;
    start('tomoenage');
    assert.ok(run(3, () => e.state === 'down', () => {
      if (e.state !== 'thrown') return;
      top = Math.min(top, e.W.hip.y - game.groundY(e.z));
      // Passing over the thrower, which has its back on the floor
      if (Math.abs(e.W.hip.x - a.W.head.x) < 12) over = a.W.head.y > game.groundY(a.z) - 30 && e.W.hip.y < a.W.head.y;
    }));
    assert.ok(over, 'it did not pass over the thrower');
    assert.ok(top < -80, 'its hip rose only to ' + (-top).toFixed(0));
    assert.ok((x - e.W.hip.x) * o.dir > 80, 'it landed ' + ((x - e.W.hip.x) * o.dir).toFixed(0) + ' behind');
    assert.ok(a.state === 'down' || a.state === 'getup', 'the thrower is in ' + a.state);
    assert.ok(run(2, () => a.state === 'idle'), 'the thrower never got up');
  }
});

test('each throw goes as far, as high and for as long as its kind says, and lands turned as a lying body is', () => {
  for (const [id, far, arc, dur] of [['seoinage', -68, 150, 0.75], ['haraigoshi', -50, 34, 0.5], ['tomoenage', -150, 90, 0.8], ['bodyslam', 50, 0, 0.2]]) {
    const { a, e, run, start } = pair();
    start(id);
    assert.ok(run(3, () => e.th?.dur), id);
    const { th } = e;
    assert.ok(Math.abs(th.hx1 - a.x - far) < 3, id + ': ' + (th.hx1 - a.x).toFixed(0) + ' away');
    assert.equal(th.dur, dur, id);
    assert.ok(Math.abs(th.arc - arc) < 1e-9, id + ': an arc of ' + th.arc);
    assert.ok(Math.abs(Math.sin(th.turn) + 1) < 1e-9, id + ': turned to ' + th.turn);
  }
});

test('lariat runs in from afar and turns its target over backward', () => {
  for (const o of SIDES) {
    const { a, e, run, start } = pair({ ...o, dist: 90 }), x = a.x;
    start('lariat'); a.move = Object.assign(Object.create(a.move), { kd: 1 });
    assert.ok(run(0.5, () => e.state === 'launched'), 'it did not land');
    assert.ok((a.x - x) * o.dir > 35, 'it ran ' + ((a.x - x) * o.dir).toFixed(0));
    const hand = a.W.hF, neck = e.W.sh;
    assert.ok(Math.abs(hand.y - neck.y) < 22, 'the hand ' + (hand.y - neck.y).toFixed(0) + ' from the neck in height');
    // Facing the arm, it turns with its head away from it: the way its own back points
    const rot = e.rotV;
    assert.ok(rot < 0, 'it turns forward');
  }
});

test('dropkick flies level with both feet out, and its fighter lands lying and gets up, hit or miss', () => {
  for (const o of SIDES) for (const dist of [75, 300]) {
    const { game, a, e, run, start } = pair({ ...o, dist }), at = 'at ' + dist;
    let level = false;
    start('dropkick');
    run(0.165);
    assert.ok(a.alt > 0, at + ': not off the floor yet');
    assert.ok(run(2, () => a.state === 'down', () => {
      const { hip, fF, fB, sh } = a.W, floor = game.groundY(a.z);
      if (a.alt > 20 && [fF, fB, sh].every(p => Math.abs(p.y - hip.y) < 22) && (fF.x - hip.x) * o.dir > 35 && (fB.x - hip.x) * o.dir > 35 && hip.y < floor - 45) level = true;
    }), at + ': the fighter ended ' + a.state);
    assert.ok(level, at + ': never level in the air');
    assert.equal(e.hp < 100, dist === 75, at);
    assert.ok((a.W.hip.x - a.W.head.x) * o.dir > 20, at + ': it lies on its front');
    assert.ok(run(2, () => a.state === 'idle'), at + ': it never got up');
    assert.ok(a.alt === 0);
  }
});

test('a dropkick whose ledge has drifted away falls on, lying, and ends on the surface it meets; any other strike ends on time', () => {
  const { game, a, run, start } = pair({ dist: 300 });
  start('dropkick');
  run(0.4);
  a.alt = 200;
  assert.ok(run(3, () => a.state !== 'attack', () => {
    if (a.st > 0.72) for (const k of ['t', 'lF', 'aB']) assert.ok(Math.abs(Math.abs(a.pose[k]) - Math.PI / 2) < 0.3, 'not lying as it falls: ' + k + ' ' + a.pose[k]);
  }));
  assert.equal(a.state, 'down');
  assert.ok(a.alt < 1, 'it lies ' + a.alt.toFixed(0) + ' up in the air');
  const w = pair({ dist: 300 });
  w.a.alt = 200; w.start('jab');
  const { wind, act, rec } = game.MOVE_BY.jab;
  w.run(wind + act + rec + 2 * DT);
  assert.notEqual(w.a.state, 'attack');
});

test('a kick that jumps reaches as high as from where it jumped (#626)', () => {
  const { a, e, run, start } = pair({ dist: 80 });
  e.alt = 60; e.hover = true; e.update = () => { e.W = e.joints(); };
  start('dropkick'); run(1);
  assert.equal(e.hp, 100);
});

test('bodyslam holds the body level overhead, its hands on it, then slams it down in front', () => {
  for (const o of SIDES) for (const ledges of [false, true]) {
    const { a, e, run, start, fx } = pair({ ...o, ledges, z: 20 });
    let held = 0, far = 0, slam = 0;
    start('bodyslam');
    assert.ok(run(3, () => e.state === 'down', () => {
      if (e.state !== 'thrown') return;
      const off = Math.max(...['hF', 'hB'].map(h => Math.hypot(a.W[h].x - e.W.hip.x, a.W[h].y - e.W.hip.y)));
      if (!e.th.by) { if (e.st < 0.08) slam = Math.max(slam, off); } else if (a.st > 0.35) {
        far = Math.max(far, off);
        assert.equal(e.facing, -o.dir);
        assert.equal(a.move.id, 'bodyslam');
        assert.ok(Math.abs(e.W.hip.x - a.x) < 3 && e.pose.lF < 0.1, 'it hangs beside its thrower, or as it stood');
      }
      if (e.th.by && Math.abs(e.W.head.y - e.W.hip.y) < 12 && e.W.hip.y < a.W.head.y) held++;
    }), 'it never came down: ' + e.state);
    assert.equal(Math.max(...fx.filter(f => f.type === 'ring' && f.flat).map(f => f.r1)), 140);   // The floor shakes wide
    assert.ok(held * DT > 0.35, 'held up ' + (held * DT).toFixed(2) + ' s');
    assert.ok(far < 10, 'a hand ' + far.toFixed(1) + ' from its hip');
    assert.ok(slam < 20, 'a hand ' + slam.toFixed(1) + ' from its hip as it goes down');
    assert.ok((e.W.hip.x - a.x) * o.dir > 20, 'it landed ' + ((e.W.hip.x - a.x) * o.dir).toFixed(0) + ' in front');
    assert.ok(run(1, () => a.state === 'idle'), 'the thrower is in ' + a.state);
  }
});

test('a body held up is let go when its thrower is struck, and a thrower whose body is taken goes on without it', () => {
  // The thrower is hit: the body drops from where it hung, and lands
  let { game, a, e, run, start } = pair();
  const lifted = () => e.state === 'thrown' && e.th.by && a.st > 0.35;
  start('bodyslam');
  assert.ok(run(1, lifted));
  const { hip, head } = e.W;
  a.takeHit(e, game.MOVE_BY.jab, 'body', { x: a.x, y: 300 });
  run(DT);
  assert.equal(e.state, 'launched');
  assert.equal(e.th, null);
  assert.deepEqual([e.trailOn, e.juggle, game.stats.launches], [false, 0, 0], 'let go of, it counts as launched');
  assert.ok(Math.hypot(e.W.hip.x - hip.x, e.W.hip.y - hip.y) < 12, 'it jumped as it was let go');
  assert.ok(Math.hypot(e.W.head.x - head.x, e.W.head.y - head.y) < 25, 'it turned as it was let go');
  assert.ok(run(3, () => e.state === 'down'), 'it never came down');
  // The body is taken out of its hands
  ({ game, a, e, run, start } = pair());
  start('bodyslam');
  assert.ok(run(1, lifted));
  e.launch(300, 300);
  run(DT);
  assert.ok(!a.md.held, 'its hands still move it');
  assert.ok(run(2, () => a.state === 'idle'), 'the thrower is in ' + a.state);
  assert.notEqual(e.state, 'thrown');
});

test('a body lifted under a ledge or by a wall stays under the ledge and inside the walls', () => {
  // Under a ledge
  const { game, a, e, run, start } = pair({ ledges: true });
  const p = game.platforms[1];
  a.x = (p.x0 + p.x1) / 2; e.x = a.x + 20; start('bodyslam');
  let top = Infinity;
  assert.ok(run(3, () => e.state === 'down', () => { if (e.state === 'thrown') top = Math.min(top, e.W.hip.y); }));
  assert.ok(e.alt === 0 && top > p.y, 'its hip ' + top.toFixed(0) + ', the ledge at ' + p.y.toFixed(0));
  // Beside a wall, facing it and away from it
  for (const dir of [1, -1]) {
    const w = pair({ x: 30, dir, dist: dir > 0 ? 20 : 8 });
    w.start('bodyslam');
    let min = Infinity;
    w.run(3, () => w.e.state === 'down', () => { if (w.e.state === 'thrown') min = Math.min(min, ...['head', 'sh', 'hip'].map(k => w.e.W[k].x)); });
    assert.equal(w.e.state, 'down');
    assert.ok(min > -4, 'the body ' + min.toFixed(0) + ' past the wall');
  }
});

test('a body lifted from a little above the floor, or from another depth, is held over the floor its thrower stands on', () => {
  for (const dz of [-12, 0, 12]) {
    const { a, e, run, start } = pair();
    e.facing = 1;   // Its back to the thrower
    e.z = a.z + dz; e.alt = 20; e.hover = true;
    start('bodyslam');
    assert.ok(run(1, () => e.state === 'thrown' && a.st > 0.3), 'depth ' + dz);
    assert.equal(e.facing, -1);
    assert.ok(e.alt >= 0 && e.alt <= 12, 'depth ' + dz + ': it is ' + e.alt.toFixed(0) + ' up');
    assert.ok(run(2, () => e.state === 'down'));
    assert.equal(e.alt, 0);
  }
});

// The acceptance of #1092
for (const style of ['judo', 'wrestling']) for (const [scale, seed] of [[50, 1], [100, 2], [200, 3]]) {
  test('with only ' + style + ' on at ' + scale + '%, five minutes run to knockouts, and all five moves land, none more than half the time', () => {
    const { game, window } = loadMain({ search: '?count=4&mode=ffa', random: lcg(seed), look: false });
    const props = { figurescale: v(scale), platforms: v(true) };
    for (const s of Object.keys(game.cfg.styles)) props['style' + s] = v(s === style);
    window.wallpaperPropertyListener.applyUserProperties(props);
    let sunk = 0, out = 0;
    for (let i = 0; i < 5 * 60 * 60; i++) {
      game.update(DT);
      for (const f of game.fighters) if (f.alive && f.W) {
        if (['attack', 'thrown', 'fall'].includes(f.state)) for (const k in f.W) sunk = Math.max(sunk, f.W[k].y - game.groundY(f.z));
        for (const k of ['head', 'sh', 'hip']) out = Math.max(out, -f.W[k].x, f.W[k].x - game.worldW);
      }
    }
    const ids = game.MOVES.filter(m => m.style === style).map(m => m.id), n = ids.map(id => game.stats.hits[id] || 0);
    assert.ok(game.stats.ko >= 3, game.stats.ko + ' knockouts');
    assert.ok(Math.min(...n) > 0 && Math.max(...n) <= n.reduce((s, k) => s + k) / 2, ids.map((id, i) => id + ' ' + n[i]).join(', '));
    assert.ok(sunk < 2.5, 'a joint ' + sunk.toFixed(1) + ' under the floor');
    assert.ok(out < 1, 'a body ' + out.toFixed(1) + ' past a wall');
  });
}
