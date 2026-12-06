// A fighter's state changes through one function and one table (#628): Fighter.setState starts
// each state as STATE_ENTER says, and Fighter.clearMove ends a move as MOVE_FIELDS says. The soak
// test's state-fields rule checks after every step that nothing a state or move set is left over;
// this file checks that the rule notices each clear in the table taken away, over the soak's
// seeded fights with every style and setting on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { source } from './load-main.mjs';
import { clears, cutTests } from './state-table-cuts.mjs';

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

// Every clear in the table, taken out one at a time, is noticed by the soak's state-fields rule:
// half of them here, the other half in state-table-2.test.mjs (#687)
test('the table has the clears the issue names (#628)', () => {
  const all = clears();
  for (const c of ['delete MOVE_FIELDS.md;', 'delete MOVE_FIELDS.ghost;', 'delete MOVE_FIELDS.invis;', 'delete MOVE_FIELDS.aura;',
    'delete MOVE_FIELDS.trailOn;', 'delete DASH_ENDS.dash;', 'STATE_ENTER.block = {};', 'delete STATE_ENTER.idle.rot;']) assert.ok(all.includes(c), c);
});

cutTests(0, 2);
