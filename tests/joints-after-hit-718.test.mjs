// Runs main.js in a sandbox and checks that a hit that moves its target after the step took the
// target's joints takes them again where the body now is (#718). The step takes every fighter's
// joints (W, and the drawn ones, V) before the hits land; a substitution that put its fighter
// behind an attacker on a ledge, and a freeze that held a body in the air by its hip and so lifted
// it onto the ledge beside it, left the joints where the body had been for a step: the legs of the
// one 72 to 82 below the top of the ledge it now stood on, a foot of the other 8 below it. The soak
// test found both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const SINK = 8;   // As the soak test's ledgeSink: the lying pose rests a hand 6.6 below a ledge top

function load() {
  return loadMain({ seed: 718, properties: { platforms: { value: true } } }).game;
}

// The farthest any joint of J is from the same joint of K
function worst(J, K) {
  let d = 0;
  for (const k in K) d = Math.max(d, Math.hypot(J[k].x - K[k].x, J[k].y - K[k].y));
  return d;
}

// How far the deepest joint of f.W inside ledge p's span hangs below its top
function sunk(game, f, p) {
  let d = -Infinity;
  for (const [k, j] of Object.entries(f.W)) {
    if (j.x > p.x0 && j.x < p.x1) d = Math.max(d, j.y + (k === 'head' ? game.L.head : 0) - p.y);
  }
  return d;
}

test('#718: a substitution that appears on a ledge takes its joints there, not on the floor it left', () => {
  const game = load();
  const [a, e] = game.fighters;
  const z = 60, p = game.platforms[0], alt = game.groundY(z) - p.y;
  // The attacker stands in the middle of the ledge; the victim, readied to substitute, on the floor
  Object.assign(a, { x: (p.x0 + p.x1) / 2, z, alt, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: (p.x0 + p.x1) / 2 - 30, z, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, cool: 99, retarget: 99, target: a });
  // The step has taken the joints, then the hit lands
  for (const f of [a, e]) { f.W = f.joints(); f.V = f.viewJoints(); }
  e.subFrom = a; e.subT = 1;
  assert.equal(e.takeHit(a, game.MOVE_BY.jab, 'head', e.bodyPoint()), 'sub', 'the substitution took the hit');
  assert.ok(Math.abs(e.alt - alt) < 0.5 && !e.aloft(), 'appeared at alt ' + e.alt.toFixed(1) + ', not on the ledge at ' + alt.toFixed(1));
  const d = sunk(game, e, p);
  assert.ok(d <= SINK, 'a joint ' + d.toFixed(1) + ' below the top of the ledge it stands on');
  assert.ok(worst(e.W, e.joints()) < 1e-6, 'the joints are where the body was, ' + worst(e.W, e.joints()).toFixed(1) + ' from where it is');
  assert.ok(worst(e.V, e.viewJoints()) < 1e-6, 'the drawn joints are where the body was');
});

test('#718: a body frozen in the air beside a ledge, lifted onto it, takes its joints on it', () => {
  const game = load();
  const [a, e] = game.fighters;
  const z = 60, p = game.platforms[0], top = game.groundY(z) - p.y;
  // Hovering in a shuriken cast just inside the ledge's end, its feet 8 below the top, as a body
  // rising past a ledge passes through it
  Object.assign(a, { x: p.x1 + 200, z, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', st: 0, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: p.x0 + 3, z, alt: top - 8, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', st: 0, cool: 99, retarget: 99, target: a });
  e.startMove(game.MOVE_BY.shuriken, true);
  e.va = 0;
  assert.ok(e.state === 'attack' && e.aloft(), 'not in the air in its cast');
  for (const f of [a, e]) { f.W = f.joints(); f.V = f.viewJoints(); }
  e.takeHit(a, game.MOVE_BY.jab, 'body', e.bodyPoint(), { freeze: 1, dmg: 0.1 });
  assert.equal(e.state, 'frozen');
  assert.ok(e.iceHip, 'not held by its hip in the ice');
  assert.ok(e.alt > top - 2, 'frozen at alt ' + e.alt.toFixed(1) + ', not lifted onto the ledge at ' + top.toFixed(1));
  const d = sunk(game, e, p);
  assert.ok(d <= SINK, 'a joint ' + d.toFixed(1) + ' below the top of the ledge it stands on');
  assert.ok(worst(e.W, e.joints()) < 1e-6, 'the joints are where the body was, ' + worst(e.W, e.joints()).toFixed(1) + ' from where it is');
  assert.ok(worst(e.V, e.viewJoints()) < 1e-6, 'the drawn joints are where the body was');
});
