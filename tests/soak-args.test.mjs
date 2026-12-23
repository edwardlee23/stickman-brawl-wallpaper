// scripts/soak.mjs (#686): a bad number or an unknown argument stops it with a message instead of
// a run of nothing that reports no break, and --case with a case's exact name runs that case only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, pickCases } from '../scripts/soak.mjs';
import { matrix } from './soak.mjs';

const script = fileURLToPath(new URL('../scripts/soak.mjs', import.meta.url));

test('the full matrix by default, and each option changes it', () => {
  assert.deepEqual(parseArgs([]), { seconds: 120, seeds: [1, 2, 3], name: '', stressRate: 3, list: false });
  const o = parseArgs(['--seconds', '2.5', '--seeds', '2-4', '--case', 'x', '--stress', '0', '--list']);
  assert.deepEqual([o.seconds, o.seeds, o.name, o.stressRate, o.list], [2.5, [2, 3, 4], 'x', 0, true]);
  assert.deepEqual(parseArgs(['--seed', '4']).seeds, [4]);
});

test('a bad number, a flag with no value or an unknown argument is refused (#686)', () => {
  for (const argv of [['--seconds', 'abc'], ['--seconds', '0'], ['--seconds', '-1'], ['--stress', 'x'], ['--stress', '-1'],
    ['--seed', '0'], ['--seed', '3-1'], ['--seed', 'abc'], ['--seeds', '1.5'], ['--seconds'], ['--case'], ['--case', '--list'],
    ['--cases', 'nothing'], ['--fast'], ['extra']]) {
    assert.throws(() => parseArgs(argv), Error, argv.join(' '));
  }
});

test('a --seconds too short for one step is refused, and one step is enough (#856)', () => {
  for (const v of ['0.001', '0.008']) assert.throws(() => parseArgs(['--seconds', v]), /one step/, v);
  assert.equal(parseArgs(['--seconds', '0.017']).seconds, 0.017);
});

test('the script exits 2 with a message on a bad argument, and runs nothing (#686)', () => {
  for (const argv of [['--seconds', 'abc'], ['--seconds', '0.001'], ['--cases', 'nothing']]) {
    let err = null;
    try { execFileSync(process.execPath, [script, ...argv], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { err = e; }
    assert.ok(err, argv.join(' ') + ' exited 0');
    assert.equal(err.status, 2);
    assert.match(err.stderr, /takes a number|Unknown argument/, argv.join(' '));
    assert.doesNotMatch(err.stdout, /runs \(/, argv.join(' ') + ' ran the soak');
  }
});

test('--case with a case\'s exact name picks that case only; a part of names picks every case holding it (#686)', () => {
  const cases = matrix();
  const name = '8f ledges items all 100% landscape normal ffa steady';
  assert.ok(cases.filter((c) => c.name.includes(name)).length > 1, 'the name is part of other cases\' names');
  assert.deepEqual(pickCases(cases, name).map((c) => c.name), [name]);
  // Every case of the matrix is picked alone by its own name
  for (const c of cases) assert.deepEqual(pickCases(cases, c.name), [c], c.name);
  const part = pickCases(cases, '16f ledges');
  assert.ok(part.length > 1 && part.every((c) => c.name.includes('16f ledges')));
  assert.equal(pickCases(cases, '').length, cases.length);
  assert.throws(() => pickCases(cases, 'no such case'), /no case matches/);
});

test('--list with an exact name prints that case only (#686)', () => {
  const name = '8f ledges items all 100% landscape normal ffa steady';
  const out = execFileSync(process.execPath, [script, '--list', '--case', name], { encoding: 'utf8' });
  assert.deepEqual(out.trim().split(/\r?\n/), [name]);
});
