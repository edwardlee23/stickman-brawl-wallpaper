// The line a soak failure prints carries the length of its run: a mid-fight change comes at a third
// and two thirds of it, so the same case and seed at another length is another fight (issue #830)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe, FAST } from './soak.mjs';
import { parseArgs, pickCases } from '../scripts/soak.mjs';

test('what a failure after a mid-fight change prints replays it at the same step (#830)', () => {
  const c = matrix().find((d) => d.change === 'settings' && FAST.cases.includes(d.name));
  // Plants a failure: the first fighter's speed is no number from 25 s on, 5 s after the first change
  const plant = (src) => {
    const at = 'function update(dt, real = dt) {\n';
    assert.ok(src.includes(at), 'main.js no longer has ' + at);
    return src.replace(at, () => 'let planted = 0;\n' + at + '  if (++planted === 1500) fighters[0].vx = NaN;\n');
  };
  const run = ({ name, seeds: [seed], seconds, stressRate }) => {
    const d = pickCases(matrix(), name)[0];
    const [f] = soak(d, { seed, seconds, stressRate, max: 1, only: ['finite'], patch: plant });
    assert.ok(f, 'nothing failed');
    return { line: describe(d, seed, f), step: f.step, f };
  };
  const first = run({ name: c.name, seeds: [1], seconds: FAST.seconds, stressRate: 3 });
  assert.ok(first.step > FAST.seconds * 60 / 3, 'it failed before the change');
  const [, name, seed, seconds] = /^\[[a-z-]+\] (.*), seed (\d+), --seconds (\S+), step /.exec(first.line);
  const again = run(parseArgs(['--case', name, '--seed', seed, '--seconds', seconds]));
  assert.equal(again.line, first.line);
});
