// A fighter's state changes through one function and one table (#628): Fighter.setState starts
// each state as STATE_ENTER says, and Fighter.clearMove ends a move as MOVE_FIELDS says. The soak
// test's state-fields rule checks after every step that nothing a state or move set is left over;
// this file checks that the rule notices each clear in the table taken away, over the soak's
// seeded fights with every style and setting on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source } from './load-main.mjs';
import { matrix, soak, describe, FAST } from './soak.mjs';

test('only setState sets a fighter\'s state (#628)', () => {
  const lines = source.split('\n').map((s, i) => [i + 1, s]).filter(([, s]) => /\.state = /.test(s));
  assert.deepEqual(lines.map(([, s]) => s.trim()), ['this.state = next; this.st = 0;']);
  const at = source.indexOf('  setState(next) {');
  assert.ok(at > 0 && source.indexOf('this.state = next;', at) - at < 400, 'the assignment is in setState');
});

test('endMove ends the move through clearMove (#628)', () => {
  const body = source.slice(source.indexOf('  endMove() {'), source.indexOf('\n  }\n', source.indexOf('  endMove() {')));
  assert.match(body, /this\.clearMove\(true\)/);
  assert.doesNotMatch(body, /this\.(spin|hover|ghost|invis|alpha|trailOn) = /, 'endMove clears no field of its own');
});

// Every clear in the table, as the code to remove it: each field MOVE_FIELDS resets, each field
// DASH_ENDS resets and each state that ends a dash, and each field another state's entry resets.
// A field an entry turns on (the knockout's afterimages) is no clear.
function clears() {
  const { game } = loadMain({ expose: 'window.__stickmanBrawl.T = { MOVE_FIELDS, DASH_ENDS, STATE_ENTER };' });
  const { MOVE_FIELDS, DASH_ENDS, STATE_ENTER } = game.T;
  const out = [];
  for (const k of Object.keys(MOVE_FIELDS)) out.push('delete MOVE_FIELDS.' + k + ';');
  for (const k of Object.keys(DASH_ENDS)) out.push('delete DASH_ENDS.' + k + ';');
  for (const [s, o] of Object.entries(STATE_ENTER)) {
    if (o === DASH_ENDS) { out.push('STATE_ENTER.' + s + ' = {};'); continue; }
    for (const [k, v] of Object.entries(o)) if (v === 0 || v === false || v === null || (k === 'alpha' && v === 1)) out.push('delete STATE_ENTER.' + s + '.' + k + ';');
  }
  return out;
}

const cases = matrix();
const order = [...FAST.cases, ...cases.map((c) => c.name).filter((n) => !FAST.cases.includes(n))];

test('the table has the clears the issue names (#628)', () => {
  const all = clears();
  for (const c of ['delete MOVE_FIELDS.md;', 'delete MOVE_FIELDS.ghost;', 'delete MOVE_FIELDS.invis;', 'delete MOVE_FIELDS.aura;',
    'delete MOVE_FIELDS.trailOn;', 'delete DASH_ENDS.dash;', 'STATE_ENTER.block = {};', 'delete STATE_ENTER.idle.rot;']) assert.ok(all.includes(c), c);
});

for (const cut of clears()) {
  test('the soak notices when the table loses: ' + cut + ' (#628)', () => {
    const patch = (src) => {
      if (!src.includes('\nclass Fighter {')) throw new Error('main.js no longer has class Fighter');
      return src.replace('\nclass Fighter {', () => '\n' + cut + '\nclass Fighter {');
    };
    // The fights the soak runs, a minute each, until one breaks the rule: most do within seconds
    for (const name of order) {
      const c = cases.find((d) => d.name === name);
      const fails = soak(c, { seed: 1, seconds: 60, only: ['state-fields'], max: 1, patch });
      if (fails.length) { assert.equal(fails[0].id, 'state-fields', describe(c, 1, fails[0])); return; }
    }
    assert.fail('no fight in the soak matrix left a field over without ' + cut);
  });
}
