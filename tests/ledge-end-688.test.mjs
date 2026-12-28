// Runs main.js in a sandbox with floating platforms on and checks that a teleport, the shadow
// clones and the rising uppercut, started near a ledge end, keep their fighter on the ledge
// through their wind-up, and that a dodge's back-step near a ledge end stops at it (issue #688).
// #505 stopped the leftover walking speed at a ledge's ends for the shield, lightning, boomerang
// and barrage; these three carried it on through their wind-up (the fade-out, the split, the
// crouch before the leap), and a dodge only slowed its back-step, so a fighter near an end
// stepped off it and fell. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
// Math.random from a seeded generator, or a fixed number while forced is set
let forced = null;
function load(seed) {
  const base = lcg(seed);
  return loadMain({ random: () => forced ?? base(), properties: { platforms: { value: true } } }).game;
}
const byId = (game, id) => [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA].find(m => m.id === id);
// Each move's wind-up, the phases before it leaves its spot on purpose: the rising uppercut's
// crouch before its leap, the teleport's fade-out and time unseen, the clones' split
const WINDUP = { rising: md => md.ph === 0, teleport: md => md.ph === 'out' || md.ph === 'gone', clones: md => md.ph === 'split' };

// a stands on a side ledge 3 in from its outer end, at depth 40, moving toward that end at
// speed vx, and starts move id at e, which flinches on the floor 150 px beyond the ledge's
// outer end (out) or its inner end. Steps a alone through the move's wind-up; returns each
// step where a was off the ledge's span, below its height or in the air.
function windUpAtEnd(seed, id, side, vx, out) {
  const game = load(seed);
  const ps = [...game.platforms].sort((p, q) => p.x0 - q.x0);
  const p = side < 0 ? ps[0] : ps.at(-1);
  const z = 40, [a, e] = game.fighters;
  const ledge = game.groundY(z) - p.y;
  const x = side < 0 ? p.x0 + 3 : p.x1 - 3;
  const ex = x + (out ? side : -side) * 150;
  Object.assign(a, { x, z, alt: ledge, va: 0, vx: side * Math.abs(vx), vz: 0, facing: side, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: ex, z, alt: 0, va: 0, vx: 0, vz: 0, facing: -side, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(byId(game, id), true);
  const bad = [];
  let steps = 0;
  for (let t = 0; t < 2 && a.state === 'attack' && WINDUP[id](a.md); t += DT) {
    a.update(DT);
    if (!a.rag) a.W = a.joints();
    if (a.state !== 'attack' || !WINDUP[id](a.md)) break;
    steps++;
    if (a.x < p.x0 || a.x > p.x1 || a.alt < ledge - 1 || a.aloft()) bad.push(`t ${t.toFixed(2)} x ${a.x.toFixed(1)} alt ${a.alt.toFixed(1)}`);
  }
  return { bad, steps };
}

for (const id of ['teleport', 'clones', 'rising']) {
  for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
    test(`a ${id} started at the outer end of the ${name} ledge keeps its fighter on the ledge through its wind-up (#688)`, () => {
      for (const vx of [0, 110]) for (const out of [true, false]) for (let seed = 1; seed <= 3; seed++) {
        const r = windUpAtEnd(seed, id, side, vx, out);
        const tag = `seed ${seed}, vx ${vx}, target ${out ? 'outside' : 'inside'}`;
        assert.ok(r.steps > 0, `${tag}: no wind-up step was seen`);
        assert.deepEqual(r.bad, [], `${tag}: left the ledge in its wind-up`);
      }
    });
  }
}

// e stands idle on ledge p, d in from its end on side (-1 the left end, 1 the right), facing
// a, which stands on the ledge 45 in from e and jabs it; the dodge roll is forced (0.3, the
// back-step). Steps e alone for a second; returns each step where e was off the ledge's span
// or below its height.
function dodgeAtEnd(seed, pi, side, d) {
  const game = load(seed);
  const p = [...game.platforms].sort((q, r) => q.x0 - r.x0)[pi];
  const z = 40, [a, e] = game.fighters;
  const ledge = game.groundY(z) - p.y;
  const x = side < 0 ? p.x0 + d : p.x1 - d;
  Object.assign(e, { x, z, alt: ledge, va: 0, vx: 0, vz: 0, facing: -side, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: a, evade: 0, dash: 0 });
  Object.assign(a, { x: x - side * 45, z, alt: ledge, va: 0, vx: 0, vz: 0, facing: side, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  for (const f of game.fighters) f.W = f.joints();
  forced = 0.3;
  try { a.startMove(byId(game, 'jab')); a.warnStrike(); } finally { forced = null; }
  assert.ok(e.evade > 0 && Math.sign(e.vx) === side, `ledge ${pi}, end ${side}, ${d} in: the jab was not dodged with a back-step toward the end`);
  const bad = [];
  for (let t = 0; t < 1; t += DT) {
    e.update(DT);
    if (!e.rag) e.W = e.joints();
    if (e.x < p.x0 || e.x > p.x1 || e.alt < ledge - 1) bad.push(`t ${t.toFixed(2)} x ${e.x.toFixed(1)} alt ${e.alt.toFixed(1)} ${e.state}`);
  }
  return bad;
}

test('a dodge started 10 to 25 px from either end of each ledge ends on the ledge (#688, #418)', () => {
  const n = load(1).platforms.length;
  assert.ok(n >= 2, 'no ledges to dodge on');
  for (let pi = 0; pi < n; pi++) for (const side of [-1, 1]) for (const d of [10, 15, 20, 25]) for (let seed = 1; seed <= 2; seed++) {
    assert.deepEqual(dodgeAtEnd(seed, pi, side, d), [], `seed ${seed}, ledge ${pi}, end ${side}, ${d} in: stepped off the ledge`);
  }
});
