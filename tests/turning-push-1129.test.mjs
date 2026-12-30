// Where a turning strike sends an enemy it hits behind the striker (#1129): away from the striker on that side, not
// the way the striker faces, which drove it through the striker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// a, which faces dir, with b standing at x = at from it (behind when negative), as it is after set. Every random
// draw gives roll: 0.1 launches, and parries a strike that is blocked; 0.9 does neither
function pair({ dir = 1, at = -16, roll = 0.9, set = () => {} } = {}) {
  const { game } = loadMain({ search: '?count=3&mode=ffa', random: () => roll, look: false });
  const [a, b, far] = game.fighters, x = game.worldW / 2;
  Object.assign(a, { x, facing: dir, target: far });
  Object.assign(b, { x: x + dir * at, facing: dir, target: a });
  Object.assign(far, { x: x + dir * 500, facing: -dir, target: a });
  for (const f of [a, b, far]) { f.state = 'idle'; f.z = 60; f.vx = f.vz = f.va = 0; f.hp = 100; f.W = f.joints(); }
  set(b);
  const gap = () => ((b.rag ? b.W.hip.x : b.x) - a.x) * dir;   // A body knocked out moves as a ragdoll
  const run = (seconds, each = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const f of [a, b, far]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
      game.update(DT); each();
    }
  };
  return { game, a, b, dir, gap, run };
}
// a's strike id meets b in its next step
function meet(w, id) {
  const { game, a, b } = w;
  a.startMove(game.MOVE_BY[id], true);
  a.st = a.move.wind; a.prevHP = null;
  for (const k of a.move.limb ?? [a.move.hit]) a.W[k] = b.bodyPoint();
  const h = a.checkHit();
  assert.equal(h?.e, b, id + ' does not meet it');
  a.landHit(h);
}

test('a turning kick sends one behind the kicker away from it, not through it (#1129)', () => {
  for (const id of ['armada', 'meialua', 'backkick']) for (const roll of [0.1, 0.9]) for (const dir of [1, -1]) for (const hp of [100, 1]) {
    const w = pair({ dir, roll, set: b => { b.hp = hp; } }), { game, a, b, gap, run } = w, what = [id, roll, dir, hp].join(' ');
    let hit = null, near = -Infinity;
    a.startMove(game.MOVE_BY[id], true);
    run(0.8, () => { if (b.hp < hp) { hit ??= gap(); near = Math.max(near, gap()); } });
    assert.ok(hit < -8, what + ': it is not hit behind');
    assert.ok(near <= hit + 1, what + ': it comes to ' + near.toFixed(0) + ' from ' + hit.toFixed(0));
    assert.ok(gap() < hit - 8, what + ': it is not driven off');
  }
});

test('every turning strike drives one in front the way it faces, and one behind the other way (#1129)', () => {
  for (const id of ['armada', 'meialua', 'backkick', 'spinelbow', 'dolgae']) for (const dir of [1, -1]) for (const at of [30, -7.9, -8.1, -30]) {
    const w = pair({ dir, at, roll: 0.1 });
    meet(w, id);
    assert.equal(w.b.state, 'launched');
    assert.equal(Math.sign(w.b.vx), at > -8 ? dir : -dir, id + ' at ' + at);
  }
});

test('one behind blocks a turning strike when it faces the striker, not with its back to it (#1129)', () => {
  for (const dir of [1, -1]) for (const faces of [true, false]) {
    const w = pair({ dir, set: b => { b.facing = faces ? dir : -dir; b.setState('block'); b.dur = 9; } });
    meet(w, 'armada');
    assert.equal(w.game.stats.blocked, faces ? 1 : 0);
    assert.equal(w.b.state, faces ? 'block' : 'hit');
    assert.equal(Math.sign(w.b.vx), -dir);
  }
});

test('one behind that parries a turning strike throws the striker off away from it (#1129)', () => {
  for (const dir of [1, -1]) for (const at of [-30, 30]) {
    const w = pair({ dir, at, roll: 0.1, set: b => { b.facing = at < 0 ? dir : -dir; b.setState('block'); b.dur = 9; } });
    meet(w, 'armada');
    assert.equal(w.game.stats.parries, 1);
    assert.equal(w.a.state, 'hit');
    assert.equal(w.a.vx, at < 0 ? dir * 90 : -dir * 90);
  }
});
