// The state table's cut tests (#628), shared by state-table.test.mjs and state-table-2.test.mjs:
// each takes one clear out of the table and runs the soak's fights until the state-fields rule
// notices. They take most of a minute each, so the two files each run half of them, and CI can
// put the halves in different shards (#687).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { matrix, soak, describe, FAST } from './soak.mjs';

// Every clear in the table, as the code to remove it: each field MOVE_FIELDS resets, each field
// DASH_ENDS resets and each state that ends a dash, and each field another state's entry resets.
// A field an entry turns on (the knockout's afterimages) is no clear.
export function clears() {
  const { game } = loadMain({ expose: 'window.__stickmanBrawl.T = { MOVE_FIELDS, DASH_ENDS, STATE_ENTER };' });
  const { MOVE_FIELDS, DASH_ENDS, STATE_ENTER } = game.T;
  const out = [];
  for (const k of Object.keys(MOVE_FIELDS)) out.push('delete MOVE_FIELDS.' + k + ';');
  for (const k of Object.keys(DASH_ENDS)) out.push('delete DASH_ENDS.' + k + ';');
  for (const [s, o] of Object.entries(STATE_ENTER)) {
    if (o === DASH_ENDS) { out.push('STATE_ENTER.' + s + ' = {};'); continue; }
    // One that ends a dash and sets more of its own (#1117) loses the dash's fields together too, as the others do
    const ends = Object.keys(DASH_ENDS).every(k => o[k] === DASH_ENDS[k]);
    if (ends) out.push('for (const k in DASH_ENDS) delete STATE_ENTER.' + s + '[k];');
    for (const [k, v] of Object.entries(o)) if (!(ends && k in DASH_ENDS) && (v === 0 || v === false || v === null || (k === 'alpha' && v === 1))) out.push('delete STATE_ENTER.' + s + '.' + k + ';');
  }
  return out;
}

const cases = matrix();
const order = [...FAST.cases, ...cases.map((c) => c.name).filter((n) => !FAST.cases.includes(n))];

// The tests for the clears whose index is part, modulo parts
export function cutTests(part, parts) {
  clears().forEach((cut, i) => {
    if (i % parts !== part) return;
    test('the soak notices when the table loses: ' + cut + ' (#628)', () => {
      const patch = (src) => {
        if (!src.includes('\nclass Fighter extends HittingBody {')) throw new Error('fighter.js no longer has class Fighter');
        return src.replace('\nclass Fighter extends HittingBody {', () => '\n' + cut + '\nclass Fighter extends HittingBody {');
      };
      // The fights the soak runs, a minute each, until one breaks the rule: most do within seconds
      // Only the pointer brings a fighter into 'grabbed', so its cut starts with the cases that have one (#1063)
      for (const name of cut.includes('grabbed') ? order.filter((n) => n.endsWith('drag')) : order) {
        const c = cases.find((d) => d.name === name);
        const fails = soak(c, { seed: 1, seconds: 60, only: ['state-fields'], max: 1, patch });
        if (fails.length) { assert.equal(fails[0].id, 'state-fields', describe(c, 1, fails[0])); return; }
      }
      assert.fail('no fight in the soak matrix left a field over without ' + cut);
    });
  });
}
