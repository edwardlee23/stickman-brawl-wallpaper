// Runs main.js in a sandbox with floating platforms on and checks that a martial-arts strike or
// grab started near a ledge end keeps its fighter on the ledge. A strike's lunge set the speed
// with nothing to stop it at the ledge's end, so a fighter walking toward the end, or lunging at
// a target past it, stepped off and fell mid-strike: the soak test found it (#629), a sibling of
// the casts #383 and #505 kept on the ledge. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// a stands on a side ledge 3 in from its outer end, at depth 40, moving toward that end at
// speed vx, and starts move m at e, which flinches on the floor 150 px beyond the ledge's outer
// end. Steps a alone through the whole move; returns each step where a was off the ledge's span
// or had dropped below its height.
function strikeAtEnd(seed, id, side, vx) {
  const { game } = loadMain({ seed, properties: { platforms: { value: true } } });
  const ps = [...game.platforms].sort((p, q) => p.x0 - q.x0);
  const p = side < 0 ? ps[0] : ps.at(-1);
  const z = 40, [a, e] = game.fighters;
  const ledge = game.groundY(z) - p.y;
  const x = side < 0 ? p.x0 + 3 : p.x1 - 3;
  Object.assign(a, { x, z, alt: ledge, va: 0, vx: side * vx, vz: 0, facing: side, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: x + side * 150, z, alt: 0, va: 0, vx: 0, vz: 0, facing: -side, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(game.MOVES.find(m => m.id === id), true);
  const bad = [];
  for (let t = 0; t < 3 && a.state === 'attack'; t += DT) {
    a.update(DT);
    a.W = a.joints();
    if (a.x < p.x0 || a.x > p.x1 || a.alt < ledge - 1) bad.push(`t ${t.toFixed(2)} x ${a.x.toFixed(1)} alt ${a.alt.toFixed(1)}`);
  }
  return { bad, ended: a.state !== 'attack' };
}

const ids = loadMain().game.MOVES.map(m => m.id);

for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
  test(`every martial-arts move started at the outer end of the ${name} ledge keeps its fighter on the ledge (#629)`, () => {
    for (const id of ids) for (const vx of [0, 130]) for (let seed = 1; seed <= 2; seed++) {
      const r = strikeAtEnd(seed, id, side, vx);
      const tag = `${id}, seed ${seed}, vx ${vx}`;
      assert.ok(r.ended, `${tag}: the move did not end`);
      assert.deepEqual(r.bad.slice(0, 3), [], `${tag}: left the ledge`);
    }
  });
}
