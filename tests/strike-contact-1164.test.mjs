// A strike is drawn at full reach from the step it lands on, through its hit stop (#1164): drawn only, so a
// seed gives the fight it gave without; at A, or at the body where that is nearer; and back with no jump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = (value) => ({ value });
// Loads the wallpaper with its real frame loop on a clock of its own
function start({ search = '?count=2&mode=ffa', properties = {}, ...more } = {}) {
  let next = null, t = 0;
  const loaded = loadMain({
    search, properties: { items: v(false), ...properties },
    globals: { performance: { now: () => t }, requestAnimationFrame: (cb) => { next = cb; } },
    expose: 'window.__in = { get freeze() { return freeze; }, setFreezeGap, snapJoints, turnOver, toolPoints, clonePose, fk, stoppedAt, limbTo, GUARD };', ...more,
  });
  return { ...loaded, IN: loaded.window.__in, frame: (ms = 1000 / 60) => next(t += ms) };
}
// The fight as it was: nothing is drawn at the contact
const WITHOUT = (src) => {
  const from = '  showContact({ m, e }) {\n';
  assert.ok(src.includes(from));
  return src.replace(from, () => from + '    return;\n');
};
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

for (const [name, search, properties] of [
  ['six fighters', '?count=6&mode=ffa', {}],
  ['ledges, items, props and main styles', '?count=10&mode=ffa', { signaturestyles: v(true), platforms: v(true), movingplatforms: v(true), items: v(true), props: v(true) }],
  ['two teams with a boss', '?count=8&mode=teams', { roundrules: v('boss'), reducemotion: v(false) }],
]) {
  test('a seed gives the same fight, step for step, with and without the contact: ' + name, () => {
    const run = (patch) => {
      const { game, context, frame } = start({ search: search + '&seed=7', properties, patch, seed: 7, entrance: true }), out = [];
      let held = 0;
      for (let i = 0; i < 1800; i++) {
        if (i % 600 === 599) game.newRound();
        frame();
        held += game.fighters.filter((f) => f.contact).length;
        out.push(JSON.stringify([context.__seed, game.roundOver, game.stats,
          game.fighters.map((f) => [f.state, f.st, f.move?.id, f.x, f.z, f.alt, f.vx, f.va, f.rot, f.rotV, f.hp, f.facing, f.cool, f.pose, f.rag ? f.rag.pts : f.W]),
          game.shots.map((s) => [s.x, s.y]), game.items.map((it) => [it.kind, it.x, it.alt]), game.fx.length]));
      }
      return { out, held };
    };
    const on = run(), without = run(WITHOUT);
    assert.ok(on.held > 15 && !without.held, 'strikes are drawn at the contact: ' + on.held);
    assert.equal(on.out.findIndex((s, i) => s !== without.out[i]), -1, 'the fights part');
  });
}

// Every strike of MOVES, and the strikes that take over from one
const parts = (m) => (m ? [m, ...parts(m.again)] : []);
const strikes = (game) => game.MOVES.flatMap(parts).filter((m) => !m.grab && m.hit);
// Two fighters, the first in strike m at the end of its wind-up with the other dist ahead, standing
function stage(loaded, m, dist, x = 600) {
  const { game, IN } = loaded;
  game.newRound();
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { z: 20, cool: 99, retarget: 99, evade: 0 });
  a.x = x; b.x = x + dist; a.facing = 1; b.facing = -1; a.target = b; b.target = a; b.hp = b.maxHp = 1e6;
  game.update(DT);
  IN.setFreezeGap(0);
  a.startMove(m, true); a.st = m.wind - DT / 2; a.pose = IN.clonePose(m.W);
  if (m.hop) { a.md.hopAlt = 0; a.alt = 12; }
  IN.snapJoints(a);   // Put in its wind-up at once, it has no ease to come from
  return [a, b];
}
// Steps until a's strike has landed, and the frames drawn meanwhile with every other fighter standing still
function land(game, a, b) {
  for (let i = 0; i < 12 && !a.hitDone; i++) { Object.assign(b, { cool: 99, evade: 0 }); game.update(DT); }
  return a.hitDone;
}
const LINES = [['sh', 'hip'], ['sh', 'head'], ['hip', 'kF'], ['hip', 'kB'], ['kF', 'fF'], ['kB', 'fB']];
function offLine(p, A, B) {
  const vx = B.x - A.x, vy = B.y - A.y, t = Math.max(0, Math.min(1, ((p.x - A.x) * vx + (p.y - A.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - A.x - vx * t, p.y - A.y - vy * t);
}
const offBody = (p, J) => Math.min(...LINES.map(([a, b]) => offLine(p, J[a], J[b])));

test('each strike of MOVES is drawn at A through its hit stop, or at the body where that is nearer', () => {
  const loaded = start(), { game, IN, frame } = loaded, seen = { at: 0, body: 0 };
  for (const m of strikes(game)) {
    let landed = 0;
    for (const share of [0.3, 0.5, 0.7, 0.9, 1.1]) {   // Of how far it reaches at A
      const [a, b] = stage(loaded, m, 8 + Math.abs(IN.fk(m.A)[m.hit].x) * share);
      if (!land(game, a, b) || a.move !== m) continue;
      landed++;
      assert.ok(IN.freeze > 0, m.id + ' has a hit stop');
      const J = a.place(IN.fk(m.A)), P = J[m.hit], V = a.V[m.hit], root = J[m.hit[0] === 'f' ? 'hip' : 'sh'];
      if (far(V, P) < 0.01) seen.at++;
      else {
        seen.body++;
        assert.ok(!m.limb && /^[hf]/.test(m.hit), m.id + ' has a fist or foot to stop');
        assert.ok(offBody(V, b.V) < 0.6, m.id + ' at ' + share + ' is stopped ' + offBody(V, b.V).toFixed(1) + ' from the body');
        assert.ok(far(V, P) > 5.5 && Math.abs(far(root, V) + far(V, P) - far(root, P)) < 1, m.id + ' is stopped on its way out to A');
      }
      // And so in every frame of the stop
      const held = JSON.stringify(a.V);
      for (let i = 0; i < 20 && IN.freeze > 1 / 60; i++) { frame(); if (IN.freeze > 0) assert.equal(JSON.stringify(a.V), held, m.id); }
      for (let i = 0; i < 12; i++) frame();
    }
    assert.ok(landed, m.id + ' lands');
  }
  assert.ok(seen.at > 40 && seen.body > 20, JSON.stringify(seen));
});

test('a strike whose hit stop is refused is drawn there too, and goes back in a few steps with no jump', () => {
  const loaded = start(), { game, IN } = loaded;
  for (const id of ['jab', 'roundhouse', 'axekick', 'backkick', 'sidekick']) {
    const m = game.MOVE_BY[id], [a, b] = stage(loaded, m, m.range[0] + (m.range[1] - m.range[0]) * 0.6);
    IN.setFreezeGap(9);
    assert.ok(land(game, a, b), id);
    assert.equal(IN.freeze, 0);
    assert.equal(a.contact.left, 1);
    assert.ok(far(a.V[m.hit], a.place(IN.fk(m.A))[m.hit]) < 0.01 || offBody(a.V[m.hit], b.V) < 0.6, id);
    let was = a.V, left = 1, steps = 0;
    while (a.contact) {
      game.update(DT); steps++;
      for (const k of ['hip', 'sh', 'head']) assert.ok(far(a.V[k], was[k]) < 8, id + ' ' + k + ' moves ' + far(a.V[k], was[k]).toFixed(1));
      assert.ok(far(a.V[m.hit], was[m.hit]) < 20, id + ' ' + m.hit + ' moves ' + far(a.V[m.hit], was[m.hit]).toFixed(1));
      if (a.contact) { assert.ok(a.contact.left < left); left = a.contact.left; }
      was = a.V;
      assert.ok(steps < 6, id + ' is back within 5 steps');
    }
    assert.ok(steps >= 4, id + ' takes a few steps: ' + steps);
    assert.ok(far(a.V[m.hit], a.W[m.hit]) < 6, id);
  }
});

test('a tool strikes along its length, so it is not stopped at the body', () => {
  const loaded = start({ properties: { items: v(true) } }), { game, IN } = loaded;
  const [a0] = stage(loaded, game.MOVE_BY.cross, 40);
  a0.held = { kind: 'staff', n: 3 };
  const m = game.withStaff(a0, game.MOVE_BY.cross);
  assert.ok(m !== game.MOVE_BY.cross);
  const [a, b] = stage(loaded, m, m.range[0]);
  a.held = { kind: 'staff', n: 3 };
  assert.ok(land(game, a, b));
  assert.deepEqual({ ...a.contact.pose }, { ...m.A });
});

test('one that is hit in the step its own strike lands is not drawn at the contact', () => {
  const loaded = start(), { game, IN } = loaded;
  let trades = 0;
  for (const m of [game.MOVE_BY.lowkick, game.MOVE_BY.teep]) for (const n of [game.MOVE_BY.jab, game.MOVE_BY.cross]) for (let dist = 20; dist < 60; dist += 2) {
    const [a, b] = stage(loaded, m, dist), hp = [a.hp, b.hp] = [1e6, 1e6], clashes = game.stats.clashes;
    b.startMove(n, true); b.st = n.wind - DT / 2; b.pose = IN.clonePose(n.W); IN.snapJoints(b);
    for (let i = 0; i < 6 && a.hp === hp[0] && b.hp === hp[1]; i++) game.update(DT);
    if (a.hp === hp[0] || b.hp === hp[1] || game.stats.clashes !== clashes) continue;
    trades++;
    for (const f of [a, b]) { assert.ok(f.state !== 'attack', f.state); assert.equal(f.contact, null, m.id + ' for ' + n.id + ' at ' + dist); }
  }
  assert.ok(trades > 0, 'some trade blows in one step');
});

test('one whose strike lands on the glide of an entrance cut short is drawn on that glide', () => {
  const loaded = start(), { game } = loaded, m = game.MOVE_BY.roundhouse, [a, b] = stage(loaded, m, 50);
  a.entrance = {};   // Asked for, and cut short by the strike in the first step
  assert.ok(land(game, a, b));
  assert.ok(a.entrance.cut);
  assert.equal(a.contact, null);
});

test('the smear of a strike goes on to where the limb is drawn at the contact', () => {
  const loaded = start(), { game } = loaded, m = game.MOVE_BY.roundhouse, [a, b] = stage(loaded, m, 50);
  assert.ok(land(game, a, b));
  const [from, to] = a.smear.slice(-2);
  assert.equal(from.t, to.t, 'both of the step it lands in');
  assert.deepEqual([to.ex, to.ey, to.rx, to.ry], [a.V.fB.x, a.V.fB.y, a.V.kB.x, a.V.kB.y]);
  assert.ok(Math.hypot(to.ex - from.ex, to.ey - from.ey) > 10);
});

test('a special, a grab, a strike that did not land and one met by a substitution have no contact', () => {
  const loaded = start(), { game } = loaded, m = game.MOVE_BY.hook, [a, b] = stage(loaded, m, 40);
  const held = (move, done = true) => { a.contact = null; a.move = move; a.hitDone = done; a.showContact({ m: move, e: b }); return !!a.contact; };
  assert.ok(held(m));
  assert.ok(!held({ ...m, type: 'rising' }) && !held({ ...m, grab: 'hip' }) && !held(m, false));
  b.move = { type: 'substitute' };
  assert.ok(!held(m));
  b.move = { type: 'smoke' };
  assert.ok(held(m));
});

test('beside a wall the head and shoulders of the one that struck stay inside it', () => {
  const loaded = start(), { game } = loaded;
  for (const id of ['roundhouse', 'sidekick', 'teep']) {
    const m = game.MOVE_BY[id], [a, b] = stage(loaded, m, (m.range[0] + m.range[1]) / 2, 4);
    assert.ok(land(game, a, b), id);
    assert.ok(a.contact);
    for (const k of ['head', 'sh']) assert.ok(a.V[k].x >= -1e-9, id + ' ' + k + ' at ' + a.V[k].x.toFixed(1));
    // The whole body is moved, not bent
    const J = a.place(a.look && loaded.IN.fk(a.contact.pose));
    for (const k in J) assert.ok(Math.abs(a.V[k].x - a.V.hip.x - (J[k].x - J.hip.x)) < 5.1, id + ' ' + k);
  }
});

test('a body turned over while it is drawn so is drawn as before, and one put elsewhere is not drawn so', () => {
  const loaded = start(), { game, IN } = loaded, m = game.MOVE_BY.roundhouse, [a, b] = stage(loaded, m, 50);
  assert.ok(land(game, a, b));
  const was = a.viewJoints();
  a.rot = 0; IN.turnOver(a); a.face = a.drawFacing();
  const now = a.viewJoints();
  for (const k in was) assert.ok(far(was[k], now[k]) < 12, k + ' moved ' + far(was[k], now[k]).toFixed(1));   // The lag of head and hands is not turned
  for (const k of ['hip', 'sh', 'kB', 'fB', 'kF', 'fF']) assert.ok(far(was[k], now[k]) < 0.01, k);
  IN.snapJoints(a);
  assert.equal(a.contact, null);
});

test('a limb is bent to where it is stopped the way it bends already, or as its joint does', () => {
  const { IN, game } = start(), { arm, thigh } = { arm: game.L.uarm, thigh: game.L.thigh };
  assert.ok(arm && thigh);
  for (const [a, b, root, end, bent] of [['aF', 'eF', 'sh', 'hF', [[0, 1], [-0.1, 1], [-0.7, -1], [0.9, 1]]], ['lB', 'kB', 'hip', 'fB', [[0, -1], [0.1, -1], [0.7, 1], [-0.9, -1]]]]) {
    for (const [now, way] of bent) {
      const p = { ...IN.GUARD, [b]: now };
      IN.limbTo(p, a, b, 14, 9);
      const J = IN.fk(p);
      assert.ok(Math.abs(J[end].x - J[root].x - 14) < 1e-9 && Math.abs(J[end].y - J[root].y - 9) < 1e-9, a);
      assert.equal(Math.sign(p[b]), way, b + ' of ' + now);
    }
  }
});

test('a flying strike that is hit or caught while it is drawn at the contact goes on from there with no jump (#1192)', () => {
  const loaded = start(), { game } = loaded, caught = game.MOVE_BY.suplex;
  const flying = strikes(game).filter((m) => m.hop);
  assert.ok(flying.length >= 5 && caught, flying.length + ' flying strikes');
  const ends = {
    launched: (a) => a.blow(-200 * a.facing, 250),
    thrown: (a, b) => { b.startMove(caught, true); b.st = caught.wind; b.hitDone = true; b.applyGrab(a); },
  };
  let tipped = 0;
  for (const m of flying) for (const [state, end] of Object.entries(ends)) for (const way of [1, -1]) {
    const [a, b] = stage(loaded, m, way * (8 + Math.abs(loaded.IN.fk(m.A)[m.hit].x) * 0.9));
    a.facing = way; b.facing = -way; a.face = b.face = null; loaded.IN.snapJoints(a);
    assert.ok(land(game, a, b), m.id);
    assert.equal(a.contact.left, 1);
    tipped += a.tipped;
    let was = a.V;
    end(a, b);
    assert.equal(a.state, state, m.id);
    for (let i = 0; i < 8; i++) {
      for (const k of ['hip', 'sh', 'head']) assert.ok(far(a.V[k], was[k]) < 30, m.id + ' ' + state + ', step ' + i + ': ' + k + ' moves ' + far(a.V[k], was[k]).toFixed(1));
      was = a.V;
      game.update(DT);
    }
  }
  assert.ok(tipped >= 4, 'bodies tipped over: ' + tipped);
});
