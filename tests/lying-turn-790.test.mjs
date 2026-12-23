// Runs main.js in a sandbox on a portrait screen with Moving platforms on and checks that a fighter
// lying on a side ledge keeps the way it lies while the ledge carries it (issue #790). A side ledge
// there is shorter than a lying body, which reaches 91 from its feet, so one lying from the far end
// with its head to the wall fits only while the ledge is 32.1 or more from the wall. The ledge is
// laid out 30.4 from it: a body that lay down while the ledge was farther out was carried past that
// and turned head for feet in one step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { soak, matrix, describe, INVARIANTS } from './soak.mjs';

const DT = 1 / 60;
const PORTRAIT = matrix().find((c) => c.name === '8f ledges items all 100% portrait normal ffa steady moving');

// A side ledge (side -1 left, 1 right) drifted out from its wall and on its way back to it, with
// the first fighter coming down on it at u of its length, tumbling, or knocked down there on its feet
function onto(side, out, u, facing, how) {
  const { game, window } = loadMain({ width: 720, height: 1280, look: false, expose: 'window.__in = { setDrift };',
    properties: { platforms: { value: true }, movingplatforms: { value: true } } });
  const [l, r] = [...game.platforms].sort((p, q) => p.x0 - q.x0), p = side < 0 ? l : r;
  for (const q of game.platforms) q.drift = null;
  p.ox = -side * out; p.x0 = p.bx0 + p.ox; p.x1 = p.bx1 + p.ox;
  window.__in.setDrift(p, 'x', 1, side);
  const [a, e] = game.fighters, z = 14, alt = game.groundY(z) - p.y;
  const at = { x: p.x0 + 2 + (p.x1 - p.x0 - 4) * u, z, vx: 0, vz: 0, facing, st: 0, hp: 1000, cool: 99, retarget: 99, target: e };
  if (how === 'fall') { Object.assign(a, at, { alt, va: 0, rot: 0, state: 'idle' }); a.knockDown(1, 0.35); }
  else Object.assign(a, at, { alt: alt + 2, va: -220, rot: how, rotV: 0, state: 'launched' });
  Object.assign(e, { x: game.worldW / 2, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  return { game, a, p, again: () => window.__in.setDrift(p, 'x', 1, side) };
}

for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
  test(`a body lying on the ${name} ledge keeps the way it lies as the ledge carries it to the wall (#790)`, () => {
    const bad = [];
    let near = 0;
    for (const out of [2, 4, 8, 12]) for (const u of [0, 0.3, 0.7, 1]) for (const facing of [-1, 1]) for (const how of ['fall', 2.75, 3.55]) {
      const { game, a, p } = onto(side, out, u, facing, how);
      let was = null, lay = false;
      for (let i = 0; i < 240; i++) {
        game.update(DT);
        const lies = a.state === 'getup' || (a.state === 'down' && a.st > 0.1);
        if (lay && !lies) break;
        lay ||= lies;
        const dx = a.W.head.x - a.W.hip.x;
        if (lies && was !== null && Math.abs(dx - was) > 20) bad.push(`${out} out, at ${u}, facing ${facing}, ${how}: ${a.state} turned at ledge ${p.x0.toFixed(1)}`);
        was = lies ? dx : null;
        if (lies && Math.abs(p.ox) < 1.7) near++;
        if (lies && Object.values(a.W).some((j) => j.x < 3.9 || j.x > game.worldW - 3.9)) bad.push(`${a.state} in the wall`);
        if (lies && a.alt - a.surfaceAlt() > 0.5) bad.push(`${a.state} off the ledge`);
      }
      assert.ok(lay, 'never lay down');
    }
    assert.ok(near > 100, 'the ledge came by the wall under a lying body for only ' + near + ' steps');
    assert.deepEqual(bad.slice(0, 5), [], bad.length + ' in all');
  });
}

// A body already lying is not judged by where its ledge may still drift (issue #804): one that lay
// down with its head to the wall on a ledge stopped out from it stays so as the ledge drifts again
test('a body lying with its head to the wall on a stopped ledge does not turn as Moving platforms is turned on again (#804)', () => {
  let towards = 0;
  for (const side of [-1, 1]) for (const u of [0, 0.3, 0.7, 1]) for (const facing of [-1, 1]) {
    const { game, a, p, again } = onto(side, 8, u, facing, 'fall');
    p.drift = null;
    for (let i = 0; i < 120 && !(a.state === 'down' && a.st > 0.1); i++) game.update(DT);
    assert.equal(a.state, 'down', 'never lay down');
    const was = a.W.head.x - a.W.hip.x;
    if (was * side > 0) towards++;
    again();
    for (let i = 0; i < 3; i++) {
      game.update(DT);
      assert.ok(Math.abs(a.W.head.x - a.W.hip.x - was) < 20, `side ${side}, at ${u}, facing ${facing}: turned at ledge ${p.x0.toFixed(1)}`);
    }
  }
  assert.ok(towards > 0, 'no body lay with its head to the wall');
});

test('the soak reports a lying body that turns head for feet in one step, and not one getting up (#790)', () => {
  const rule = INVARIANTS.find((r) => r.id === 'lying-turn');
  assert.ok(rule, 'no rule named lying-turn');
  const says = (f, p, view = {}) => rule.check({ prev: new Map([[f, { state: 'down', st: 0.5, ...p }]]), fighters: [f], still: false, displaced: new Map(), ...view }).length;
  const J = (dx, dy = 0) => ({ hip: { x: 100, y: 0 }, head: { x: 100 + dx, y: dy } });
  const f = { id: 1, state: 'down', x: 100, W: J(47) };
  assert.equal(says(f, { J: J(-47) }), 1);
  assert.equal(says({ ...f, state: 'getup' }, { J: J(-47) }), 1);
  assert.equal(says({ ...f, state: 'getup' }, { state: 'getup', st: 0, J: J(-30) }), 1);
  assert.equal(says(f, { J: J(46) }), 0);
  assert.equal(says({ ...f, state: 'getup', W: J(2) }, { state: 'getup', J: J(-2) }), 0, 'coming upright is no turn');
  // Landing from a tumble, it turns onto its side over the settle (#817)
  assert.equal(says(f, { st: 0.05, J: J(-47) }), 1, 'as it settles');
  assert.equal(says(f, { state: 'launched', J: J(-47) }), 1, 'in the step it lands');
  assert.equal(says(f, { state: 'launched', st: 0, J: J(-47) }), 0, 'its joints taken before the launch');
  assert.equal(says(f, { state: 'launched', J: J(44, 16) }), 0, 'its share of the settle');
  assert.equal(says(f, { state: 'launched', J: J(40, 27) }), 1, 'more than its share');
  assert.equal(says({ ...f, state: 'launched' }, { J: J(-47) }), 0, 'knocked flying again');
  assert.equal(says(f, { J: J(-47) }, { still: true }), 0, 'a resize or a new round');
});

// The issue's case, over the stretch of each seed where a body turned
for (const [seed, seconds] of [[5, 62], [8, 78]]) {
  test('the soak case that found it, seed ' + seed + ', turns no lying body (#790)', () => {
    assert.deepEqual(soak(PORTRAIT, { seed, seconds }).map((f) => describe(PORTRAIT, seed, f)), []);
  });
}
