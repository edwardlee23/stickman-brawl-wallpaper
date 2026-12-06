// Runs main.js in a sandbox with floating platforms on and checks that two teammates standing
// close together on a ledge, spread apart front to back by the fight's step, keep their feet on
// the ledge (issue #719). The spread moved a body's depth and left its altitude as it was, so the
// one moved to the front had its feet below the ledge's top, in mid-air: it dropped through the
// ledge in whatever move it was making (an uppercut, the shadow clones). A step in depth of the
// fighter's own keeps its feet on the top (platformBase, #588); the spread now does too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
function load(seed, moving) {
  const base = lcg(seed);
  const properties = { platforms: { value: true } };
  if (moving) properties.movingplatforms = { value: true };
  return loadMain({ search: '?count=2&mode=teams', random: () => base(), properties }).game;
}
const byId = (game, id) => [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA].find(m => m.id === id);

// a and b, teammates, stand on ledge pi 6 apart at depths z and z + dz, a idle or starting move
// id; one step of the fight spreads them. Returns where either was then off the ledge's top.
function spread(seed, pi, dz, id, moving) {
  const game = load(seed, moving);
  const p = [...game.platforms].sort((q, r) => q.x0 - r.x0)[pi];
  const [a, b] = game.fighters;
  b.team = a.team;
  const z = 40, x = (p.x0 + p.x1) / 2;
  for (const [f, fx, fz] of [[a, x, z], [b, x + 6, z + dz]]) {
    Object.assign(f, { x: fx, z: fz, alt: game.groundY(fz) - p.y, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99 });
  }
  a.target = b; b.target = a;
  for (const f of game.fighters) f.W = f.joints();
  if (id) a.startMove(byId(game, id), true);
  game.update(DT);
  const bad = [];
  for (const f of [a, b]) {
    const top = game.groundY(f.z) - p.y;
    if (f.aloft() || Math.abs(f.alt - top) > 0.5) bad.push(`#${f.id} z ${f.z.toFixed(2)} alt ${f.alt.toFixed(2)}, the top at ${top.toFixed(2)}`);
  }
  assert.ok(a.z !== z || b.z !== z + dz, 'the two were not spread in depth');
  return bad;
}

for (const moving of [false, true]) {
  test(`teammates spread front to back on a ${moving ? 'moving' : 'still'} ledge keep their feet on it (#719)`, () => {
    for (const id of [null, 'uppercut', 'clones']) for (const dz of [-0.5, 0, 0.5]) for (let seed = 1; seed <= 2; seed++) for (const pi of [0, 1]) {
      assert.deepEqual(spread(seed, pi, dz, id, moving), [], `seed ${seed}, ledge ${pi}, dz ${dz}, ${id || 'idle'}: off the ledge's top`);
    }
  });
}
