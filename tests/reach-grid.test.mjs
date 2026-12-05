// Every move's reach model agrees with its hit (issue #626): over the grid of tests/reach-grid.mjs,
// inReach says a move hits from a cell where the move, run for real, lands there, and not where it
// misses. The tolerance: TOLERANCE lists, per move, the share of its cells that may disagree, which
// cells, and why; every other move must agree in every cell. Each move must also have cells it hits and cells
// it cannot, so a model that says yes, or no, everywhere fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGrid, misses } from './reach-grid.mjs';

// Per move: the share of its cells that may disagree, and which cells may: every other cell
// must agree. The shares are a little over what the seeded grid shows today, so a model that
// drifts fails, and the cells name where the hit depends on more than the model reads.
const AIR = /at air/;
// A strike swung at a body 12 deeper, drawn 12 lower, can pass over or under it (the hook's arc,
// the uppercut, the back kick), or one at a body held up in the air can pass under its feet
const STRIKE = /depth 12|at air/;
// A shot's random spread grazes a body its aim passes, or misses one it grazes
const SHOT = /./;
export const TOLERANCE = {
  jab: [0.03, STRIKE], cross: [0.02, STRIKE], hook: [0.07, STRIKE], uppercut: [0.05, STRIKE], backkick: [0.04, STRIKE],
  axekick: [0.01, STRIKE], tsuppari: [0.02, STRIKE], oshidashi: [0.02, STRIKE],
  doubleleg: [0.07, STRIKE],       // Reaches for a body 12 deeper, drawn lower, or one held up in the air, past its legs
  fireball: [0.02, SHOT], ice: [0.02, SHOT], shuriken: [0.02, SHOT], blast: [0.02, SHOT], boomerang: [0.02, SHOT],
  dive: [0.05, /depth (12|19|25)/],  // Its flight is followed as at the target's depth, which it homes in on as it dives
  // It appears at the target and strikes with a strike picked at random, which may pass under a
  // target held up in the air; on a surface it lands every time
  teleport: [0.2, AIR],
  wallrun: [0.12, AIR],             // Its climb runs a random time, so its leap at a target in the air starts from a random height
};

for (const group of ['strikes', 'grabs', 'staff', 'specials']) {
  test(`every ${group === 'staff' ? 'staff strike' : group.replace(/s$/, '')}'s reach model agrees with where it lands (#626)`, () => {
    const grid = runGrid(group), bad = [];
    for (const [id, cells] of Object.entries(grid)) {
      const [share, where] = TOLERANCE[id] || [0, null], wrong = misses(cells), allowed = Math.floor(cells.length * share);
      const outside = wrong.filter(c => !where || !where.test(c.at));
      if (outside.length) bad.push(`${id}: disagrees where it may not: ` + outside.slice(0, 6).map(c => `${c.at} ${c.pred ? 'predicted, missed' : 'not predicted, landed'}`).join('; '));
      if (!cells.some(c => c.hit) || !cells.some(c => !c.hit)) bad.push(`${id}: lands in ${cells.filter(c => c.hit).length} of ${cells.length} cells`);
      if (wrong.length > allowed) bad.push(`${id}: ${wrong.length} of ${cells.length} cells disagree (${allowed} allowed): ` +
        wrong.slice(0, 6).map(c => `${c.at} ${c.pred ? 'predicted, missed' : 'not predicted, landed'}`).join('; '));
    }
    assert.deepEqual(bad, []);
  });
}
