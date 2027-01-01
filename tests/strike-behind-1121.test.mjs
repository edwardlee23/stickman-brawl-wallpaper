// Whom a strike and a clinch may take: a strike with the rear leg hit an enemy behind the kicker, whose foot its
// first sweep started at, and sent it through the kicker (#1121); a clinch stood a body up in the air that
// another's blow had launched in the same step (#1122), and left one it held the glow of its last special (#1127).
// Whom a shot may take as it leaves the hand: one drawn back hit an enemy leaning in from behind (#1149).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// a, which faces dir with e standing dist in front of it and b standing back behind it, none with a will of its own
function three({ dir = 1, dist = 50, back = 24 } = {}) {
  const { game, window } = loadMain({ search: '?count=3&mode=ffa', random: () => 0.9, look: false, expose: 'window.__in = { HAMMER, BOOMERANG };' });
  const [a, e, b] = game.fighters, x = game.worldW / 2;
  Object.assign(a, { x, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, facing: -dir, target: a });
  Object.assign(b, { x: x - dir * back, facing: dir, target: a });
  for (const f of [a, e, b]) { f.state = 'idle'; f.z = 60; f.vx = f.vz = f.va = 0; f.hp = 100; f.W = f.joints(); }
  const run = (seconds, done = () => false) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const f of [a, e, b]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
      game.update(DT);
      if (done()) return true;
    }
    return false;
  };
  return { game, a, e, b, run, ...window.__in };
}

test('a strike hits the one in front of it, not one behind (#1121)', () => {
  // How far in front its target stands: rasteira and aubatido swing the leg through from behind too, under the body and over it
  const strikes = { roundhouse: 55, lowkick: 50, deashibarai: 36, cross: 50, sidekick: 55, rasteira: 45, aubatido: 48, hammer: 52 };
  for (const [id, dist] of Object.entries(strikes)) for (const back of [9, 16, 20, 24, 28, 32]) for (const dir of [1, -1]) {
    const { game, a, e, b, run, HAMMER } = three({ dir, dist, back }), at = id + ', one ' + back + ' behind, facing ' + dir;
    a.startMove(game.MOVE_BY[id] || HAMMER, true);
    run(1.2);
    assert.equal(b.hp, 100, at + ': the one behind is hit');
    assert.ok(e.hp < 100, at + ': the one in front is not');
  }
});

test('a strike still hits one that all but stands in the striker (#1121)', () => {
  for (const [back, hit] of [[7.9, true], [8.1, false]]) for (const dir of [1, -1]) {
    const { game, a, b } = three({ dir, dist: 300, back });
    a.startMove(game.MOVE_BY.roundhouse, true);
    a.st = a.move.wind; a.prevHP = [{ ...b.W.hip }]; a.W.fB = { ...b.W.hip };   // The foot in the body, whatever way it came
    assert.equal(a.checkHit()?.e === b, hit, back + ' behind');
  }
});

test('a strike that turns round hits one behind on the way (#1121)', () => {
  for (const id of ['armada', 'dolgae']) {
    const { game, a, b } = three({ dist: 300 });
    a.startMove(game.MOVE_BY[id], true);
    a.st = a.move.wind; a.prevHP = null;
    for (const k of a.move.limb ?? [a.move.hit]) a.W[k] = { ...b.W.hip };
    assert.equal(a.checkHit()?.e, b, id);
  }
});

// a throws a shot of move id at e, and its own blows alone count: b's do not stop it. Who was hit by it, in order
function thrower(id, o) {
  const w = three(o), { game, a, e, b } = w, hit = [];
  a.takeHit = () => {};
  for (const f of [e, b]) {
    const land = f.takeHit;
    f.takeHit = function (att, m, ...rest) { if (m.id === id) hit.push(f === e ? 'target' : 'behind'); return land.call(this, att, m, ...rest); };
  }
  if (id === 'boomerang') a.held = id;
  a.startMove(game.MOVE_BY[id] || w.BOOMERANG, true);
  return { ...w, hit };
}
// The moves that throw from a hand drawn back, and the moves of one behind, with when they start, that lean into that hand,
// or dash by it, as the shot leaves
const THROWN = { chain: { sidekick: 0.08, flash: 0 }, ice: { sidekick: 0.08, flash: 0 }, shuriken: { sidekick: 0.04, flash: 0 },
  boomerang: { sidekick: 0.04, flash: 0 }, fireball: { overhand: 0.08, flash: 0.22 } };

test('a shot passes an enemy behind its thrower as it leaves the hand, and goes on to the target (#1149)', () => {
  for (const id in THROWN) for (const [move, at] of Object.entries(THROWN[id])) for (const back of [8, 16, 24]) for (const dir of [1, -1]) {
    const { game, b, run, hit } = thrower(id, { dir, dist: 90, back });
    run(at);
    b.startMove(game.MOVE_BY[move], true);
    run(1, () => hit.length);
    assert.equal(hit[0], 'target', id + ', one ' + back + ' behind in a ' + move + ', facing ' + dir);
  }
});

test('a target at the shortest range of each shot is hit, with nobody behind (#1149)', () => {
  for (const id in THROWN) for (const dir of [1, -1]) {
    const { game, BOOMERANG } = three(), dist = (game.MOVE_BY[id] || BOOMERANG).range[0];
    const { run, hit } = thrower(id, { dir, dist, back: 200 });
    assert.ok(run(1, () => hit.length), id + ', facing ' + dir);
    assert.equal(hit[0], 'target');
  }
});

test('a shot hits one that was behind as it left the hand and has got ahead of it since (#1149)', () => {
  for (const dir of [1, -1]) {
    const { game, a, b, run, hit } = thrower('ice', { dir, dist: 400, back: 24 });
    assert.ok(run(1, () => game.shots.length));
    b.x = a.x + dir * 200; b.W = b.joints();
    assert.ok(run(1, () => hit.length));
    assert.equal(hit[0], 'behind');
  }
});

test('a shot takes note of who is behind its thrower, and is clear of them 90 from it (#1149)', () => {
  // A slow, level shot past b, who is moved to ahead of its thrower as soon as it has left the hand
  const shot = (back, ahead, dir) => {
    const { game, a, b } = three({ dir, dist: 400, back });
    a.startMove(game.MOVE_BY.ice, true); a.target = null;
    a.castShot({ x: a.x, y: b.W.sh.y + 10 }, 'ice', 120, 0);
    b.x = a.x + dir * ahead; b.W = b.joints();
    for (let t = 0; t < 1.5; t += DT) game.updateShots(DT);
    return b.hp < 100;
  };
  for (const dir of [1, -1]) {
    assert.ok(shot(-0.5, 65, dir), 'one just in front');
    assert.ok(!shot(0.5, 65, dir), 'one just behind');
    assert.ok(shot(0.5, 100, dir), 'one just behind, met farther on');
  }
});

test('a clinch takes no hold of one that another blow launches in the same step, which lands lying (#1122)', () => {
  for (const kd of [1, 0]) {
    const { game, a, e, b, run } = three({ dist: 36, back: 60 });
    const blow = Object.assign(Object.create(game.MOVE_BY.elbow), { kd });
    // b's blow lands on e in the step in which the clinch reaches it
    b.checkHit = () => a.checkHit()?.e === e ? { m: blow, e, zone: 'body', H: e.W.sh, order: 2 } : null;
    a.startMove(game.MOVE_BY.clinch, true);
    assert.ok(run(0.5, () => e.hp < 100), 'the blow did not land');
    assert.equal(!!a.md.clasp, !kd, kd ? 'it holds one that flies' : 'it holds nobody');
    if (!kd) continue;
    assert.equal(e.state, 'launched');
    assert.ok(run(2, () => e.state !== 'launched'));
    assert.equal(e.state, 'down');
    assert.equal(game.stats.hits.clinch || 0, 0);
  }
});

test('a clinch leaves no glow on the one it takes hold of (#1127)', () => {
  const { game, a, e, run } = three({ dist: 36, back: 200 });
  a.startMove(game.MOVE_BY.clinch, true);
  assert.ok(run(0.5, () => { if (!a.md.clasp) e.aura = 0.8; return a.md.clasp; }), 'it took no hold');
  assert.equal(e.state, 'hit');
  assert.equal(e.aura, 0);
});

test('a throw takes the nearer of two in front, whichever is first in the list', () => {
  for (const [dist, near] of [[20, 10], [10, 20]]) {
    const { game, a, e, b } = three({ dist, back: -near });
    a.startMove(game.MOVE_BY.seoinage, true);
    a.st = a.move.wind + a.move.act * 0.5;
    assert.equal(a.checkHit().e, near < dist ? b : e);
  }
});

test('a strike passes one whose joints no step has taken yet', () => {
  const { game, a, e } = three();
  a.startMove(game.MOVE_BY.cross, true);
  a.st = a.move.wind; a.prevHP = null; a.W.hB = { ...e.W.sh };
  assert.equal(a.checkHit()?.e, e);
  a.prevHP = null; e.W = null;
  assert.equal(a.checkHit(), null);
});
