// Every move's reach model agrees with its hit (issue #626): over the grid of tests/reach-grid.mjs,
// inReach says a move hits from a cell where the move, run for real, lands there, and not where it
// misses. The tolerance: TOLERANCE lists, per move, the share of its cells that may disagree, which
// cells, and why; every other move must agree in every cell. Each move must also have cells it hits and cells
// it cannot, so a model that says yes, or no, everywhere fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGrid, runAirGrid, runTumbleGrid, misses, SLOW } from './reach-grid.mjs';

// Per move: the share of its cells that may disagree, and which cells may: every other cell
// must agree. The shares are a little over what the seeded grid shows today, so a model that
// drifts fails, and the cells name where the hit depends on more than the model reads.
const AIR = /at air/;
// A strike swung at a body 12 deeper, drawn 12 lower, can pass over or under it (the arcs of the hook, the overhand and the spinning elbow,
// the uppercut, the back kick), or one at a body held up in the air can pass under its feet
const STRIKE = /depth 12|at air/;
// A shot's random spread grazes a body its aim passes, or misses one it grazes
const SHOT = /./;
export const TOLERANCE = {
  jab: [0.03, STRIKE], cross: [0.02, STRIKE], hook: [0.07, STRIKE], uppercut: [0.05, STRIKE], backkick: [0.04, STRIKE],
  cabecada: [0.02, STRIKE], armada: [0.05, STRIKE], meialua: [0.05, STRIKE], aubatido: [0.05, STRIKE], bananeira: [0.05, STRIKE],
  axekick: [0.01, STRIKE], dolgae: [0.01, STRIKE], overhand: [0.07, STRIKE], spinelbow: [0.04, STRIKE], tsuppari: [0.02, STRIKE], oshidashi: [0.02, STRIKE],
  hammer: [0.02, STRIKE],          // Its arc passes over one both lower and deeper
  doubleleg: [0.07, STRIKE],       // Reaches for a body 12 deeper, drawn lower, or one held up in the air, past its legs
  fireball: [0.02, SHOT], ice: [0.02, SHOT], shuriken: [0.02, SHOT], blast: [0.02, SHOT], boomerang: [0.02, SHOT],
  // It strikes a body in the air or on another surface too, but holds, and so is thrown at, only one on the thrower's own (#1131)
  chain: [0.22, /, (\w+) at (?!\1,)/],
  dive: [0.015, /depth 25/],        // Its kick's leg is followed as it is first held out, though it turns with the flight (#1017)
  // It appears at the target and strikes with a strike picked at random, which may pass under a
  // target held up in the air; on a surface it lands every time
  teleport: [0.2, AIR],
  wallrun: [0.12, AIR],             // Its climb runs a random time, so its leap at a target in the air starts from a random height
};

for (const group of ['strikes', 'grabs', 'staff', 'hammer', 'specials']) {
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

// An attacker in the air (#670): updAir starts a special exactly where inReach says it hits (not
// at a target 16 to 20 deeper, past a shot's depth, which the air took before), and inReach agrees
// with where it lands
test('in the air, a special starts where its reach model says it hits, and lands there (#670)', () => {
  const grid = runAirGrid(), bad = [];
  for (const [id, cells] of Object.entries(grid)) {
    for (const c of cells) {
      if (c.started !== c.pred) bad.push(`${id}: ${c.at}: ${c.started ? 'started' : 'not started'}, ${c.pred ? 'in reach' : 'out of reach'}`);
      if (c.hit !== c.pred) bad.push(`${id}: ${c.at}: ${c.pred ? 'predicted, missed' : 'not predicted, landed'}`);
    }
    // Each lands in some cells and misses in others, but the dive, which closes all of these depths
    if (!cells.some(c => c.hit) || (id !== 'dive' && !cells.some(c => !c.hit))) bad.push(`${id}: lands in ${cells.filter(c => c.hit).length} of ${cells.length} cells`);
  }
  assert.ok(grid.fireball.some(c => /depth 18/.test(c.at)), 'no cell at depth 18');
  assert.deepEqual(bad, []);
});

// A target tumbling through the air (#668): a move that takes a while to hit is not picked at one
// that will have come down lying before it can, and is still picked at one that will be up.
// TUMBLE_ALLOWED lists, per move, the cells where the model may say otherwise, and why
const TUMBLE_ALLOWED = {
  // Its climb runs a random time from 0.35 s, and the model takes the shortest: a longer one leaps
  // at a target already lying
  wallrun: [/at 700 up|from 60 at 450 up, 150 away/, null],
  // Its model skips a body more than 40 above the floor as the slam starts (#539); one falling
  // from 120 bounces down into its shockwave, and one going up from 60 has just come down to it
  slam: [null, /from (120 at 0|60 at 450) up/],
};
test('a move that takes a while to hit is picked at a tumbling target only when the target will still be up (#668)', () => {
  const grid = runTumbleGrid(), bad = [];
  assert.deepEqual(Object.keys(grid).sort(), [...SLOW].sort());
  for (const [id, cells] of Object.entries(grid)) {
    const [early, late] = TUMBLE_ALLOWED[id] || [null, null];
    for (const c of cells) {
      if (c.pred && c.early && !c.hit && !(early && early.test(c.at))) bad.push(`${id}: ${c.at}: predicted, lying before it could hit`);
      if (c.hit && !c.pred && !(late && late.test(c.at))) bad.push(`${id}: ${c.at}: not predicted, landed`);
    }
    // Each move but the slam is picked in some cells and not in others, so a model that says yes, or no,
    // everywhere fails. The slam's shockwave reaches only a body 40 or less above the floor (#539),
    // which a tumbling one is only on its way down to lying
    if (id !== 'slam' && (!cells.some(c => c.pred) || !cells.some(c => !c.pred))) bad.push(`${id}: predicted in ${cells.filter(c => c.pred).length} of ${cells.length} cells`);
  }
  assert.deepEqual(bad, []);
});
