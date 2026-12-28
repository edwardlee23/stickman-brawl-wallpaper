// A dive starts only at a target it reaches from the depth it starts at (issue #1017). Its reach model
// flew it as if it were at its target's depth already: at large figure sizes, where the jump tops out
// level with the side ledges, a target a step nearer the viewer put the modelled start below the ledge
// that caught the real dive, and in the air a target 60 deeper or nearer counted as hit though the
// dive closes only part of that. Each test sweeps a diver and a target held still over the floor, asks
// inReach, and runs the dive for real. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

function world(size, platforms) {
  const { game, window } = loadMain({ look: false, expose: 'window.__in = { inReach, reachable, GUARD, clonePose };',
    properties: { platforms: { value: platforms }, figurescale: { value: size } } });
  return { game, ...window.__in };
}
// The diver at x, depth 60, and the target d to its side dir and dz nearer the viewer, on the floor
function place({ game, GUARD, clonePose }, x, d, dir, dz, diver) {
  const [a, e] = game.fighters;
  a.setState('idle'); e.setState('hit');
  const both = { va: 0, vx: 0, vz: 0, hp: 1000, cool: 99, retarget: 99, hover: false, invis: false, alpha: 1, held: null, evade: 0, dash: 0, subFrom: null };
  Object.assign(a, both, { x, z: 60, alt: 0, facing: dir, target: e }, diver);
  Object.assign(e, both, { x: x + dir * d, z: 60 + dz, alt: 0, facing: -dir, target: a, dur: 99, st: 1, pose: clonePose(GUARD) });
  if (a.alt) a.setState('air');
  e.update = () => { e.W = e.joints(); };
  for (const f of game.fighters) { f.ease = f.drawn = null; f.W = f.joints(); }   // Put here, not moved here (ease.js)
  return [a, e];
}
// Over the sweep: how many dives inReach allows, how many of those hit and end on a ledge, and how many
// hit whether allowed or not
function sweep(w, dz, diver = {}, step = 12) {
  const n = { allowed: 0, hit: 0, ledge: 0, real: 0 }, { game } = w, dive = game.MOVE_BY.dive;
  for (let x = 30; x < game.worldW - 30; x += step) for (const d of [70, 100, 130, 160, 200]) for (const dir of [1, -1]) {
    if (x + dir * d < 30 || x + dir * d > game.worldW - 30) continue;
    const [a, e] = place(w, x, d, dir, dz, diver), allowed = w.inReach(a, dive, e);
    a.startMove(dive);
    for (let t = 0; t < 4 && a.state === 'attack' && a.md.ph !== 'rec' && e.hp === 1000; t += DT) game.update(DT, 0);
    const hit = e.hp < 1000;
    if (hit) n.real++;
    if (allowed) { n.allowed++; if (hit) n.hit++; else if (a.alt > 1) n.ledge++; }
  }
  return n;
}

test('at figure size 200% a dive at a target a little nearer the viewer is not started into the ledge overhead (#1017)', () => {
  const w = world(200, true);
  for (const dz of [-8, 0, 1, 8]) {
    const n = sweep(w, dz), at = `${dz} nearer: ${JSON.stringify(n)}`;
    assert.ok(n.real > 100, at);
    assert.ok(n.ledge <= n.allowed * 0.05, at);
    assert.ok(n.hit >= n.real * 0.95, at);
  }
});

test('a dive from the air is started only at a target whose depth it reaches (#1017)', () => {
  const w = world(100, false), STEP = 60;   // With no ledge every place on the floor is much alike
  for (const alt of [40, 80, 120]) {
    for (const dz of [-60, 60]) assert.equal(sweep(w, dz, { alt }, STEP).allowed, 0, `${alt} up, ${dz} nearer`);
    let hits = 0;
    for (const dz of [-30, 0, 30]) {
      const n = sweep(w, dz, { alt }, STEP), at = `${alt} up, ${dz} nearer: ${JSON.stringify(n)}`;
      hits += n.hit;
      assert.equal(n.hit, n.real, at);
      assert.ok(n.hit >= n.allowed * 0.6, at);
    }
    assert.ok(hits > 70, `${alt} up: ${hits} hits`);
  }
});

test('the speed a diver glides at in depth as it rises counts (#1017)', () => {
  const w = world(100, false);
  for (const [dz, vz, lands] of [[40, 0, true], [40, -45, false], [50, 45, true], [50, -45, false]]) {
    const n = sweep(w, dz, { alt: 60, va: 600, vz }, 60), at = `${dz} nearer, gliding at ${vz}: ${JSON.stringify(n)}`;
    assert.equal(n.real > 0, lands, at);
    assert.equal(n.allowed, n.real, at);
  }
});

test('a dive closes a gap in depth at 6 times the gap a second, at most 120 (#1017)', () => {
  const w = world(100, false), dive = w.game.MOVE_BY.dive;
  for (const [dz, vz] of [[10, 60], [-10, -60], [50, 120], [-50, -120]]) {
    const [a] = place(w, 300, 200, 1, dz, { alt: 120 });
    a.startMove(dive);
    a.update(DT); a.W = a.joints();   // Turns down
    a.update(DT);
    assert.ok(Math.abs(a.vz - vz) < 1e-9, `${dz} nearer: ${a.vz}`);
  }
});

test('a dive at a target almost under it comes down at 1.25 rad at most (#1017)', () => {
  const w = world(100, false), [a] = place(w, 300, 30, 1, 0, { alt: 200 });
  a.startMove(w.game.MOVE_BY.dive);
  a.update(DT);
  assert.equal(a.md.ph, 'dive');
  assert.ok(Math.abs(a.md.a - 1.25) < 1e-9, 'dive angle ' + a.md.a);
});

test('a dive is still picked at a target whose depth the fighter has yet to walk to (#1017)', () => {
  const w = world(100, false), [a, e] = place(w, 300, 200, 1, 60);
  assert.equal(w.reachable(a, w.game.MOVE_BY.dive, e), true, 'reachable once walked in');
  a.alt = 80; a.setState('air');
  assert.equal(w.inReach(a, w.game.MOVE_BY.dive, e), false, 'in reach from here');
});
