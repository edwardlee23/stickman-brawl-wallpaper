// Every move's reach model agrees with its hit (issue #626): over the grid of tests/reach-grid.mjs,
// inReach says a move hits from a cell where the move, run for real, lands there, and not where it
// misses. The tolerance: TOLERANCE lists, per move, the share of its cells that may disagree, and
// why; every other move must agree in every cell. Each move must also have cells it hits and cells
// it cannot, so a model that says yes, or no, everywhere fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGrid, misses } from './reach-grid.mjs';

const SHOTS = 0.02;    // A shot's random spread grazes a body its aim passes, or misses one it grazes
// A strike swung at a body 12 deeper, drawn 12 lower, can pass over or under it (the hook's arc,
// the uppercut, the back kick), or lunge past a body close in that, at another depth, does not stop it
const STRIKES = 0.07;
export const TOLERANCE = {
  jab: STRIKES, cross: STRIKES, hook: STRIKES, uppercut: STRIKES, elbow: STRIKES, backkick: STRIKES, axekick: STRIKES, knee: STRIKES,
  doubleleg: STRIKES,
  fireball: SHOTS, ice: SHOTS, shuriken: SHOTS, blast: SHOTS, boomerang: SHOTS,
  dive: 0.05,       // Its flight is followed as at the target's depth, which it homes in on as it dives
  wallrun: 0.15,    // Its climb runs a random time, so its leap starts from a random height
  teleport: 0.2,    // It strikes with a strike picked at random, which may pass under a target held up in the air
};

for (const group of ['strikes', 'grabs', 'staff', 'specials']) {
  test(`every ${group === 'staff' ? 'staff strike' : group.replace(/s$/, '')}'s reach model agrees with where it lands (#626)`, () => {
    const grid = runGrid(group), bad = [];
    for (const [id, cells] of Object.entries(grid)) {
      const wrong = misses(cells), allowed = Math.floor(cells.length * (TOLERANCE[id] || 0));
      if (!cells.some(c => c.hit) || !cells.some(c => !c.hit)) bad.push(`${id}: lands in ${cells.filter(c => c.hit).length} of ${cells.length} cells`);
      if (wrong.length > allowed) bad.push(`${id}: ${wrong.length} of ${cells.length} cells disagree (${allowed} allowed): ` +
        wrong.slice(0, 6).map(c => `${c.at} ${c.pred ? 'predicted, missed' : 'not predicted, landed'}`).join('; '));
    }
    assert.deepEqual(bad, []);
  });
}
