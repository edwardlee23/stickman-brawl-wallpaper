// The CI shards split the test files by how long each takes (issue #687): node's --test-shard
// split them by file index, and one shard waited about 45 s longer than the other. Every test
// file still runs in exactly one shard, a new one with no time yet included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shards, testFiles, readTimes } from '../scripts/shard.mjs';

const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const N = Number(ci.match(/^ {8}shard: \[([\d, ]+)\]$/m)[1].split(',').length);
// What CI's shards run: the files the script prints for each, as the workflow calls it (#969)
const script = fileURLToPath(new URL('../scripts/shard.mjs', import.meta.url));
const printed = Array.from({ length: N }, (_, i) => ({
  files: execFileSync(process.execPath, [script, (i + 1) + '/' + N], { encoding: 'utf8' }).trim().split(/\r?\n/),
}));
// The tests of the times in shard-times.json are left out while --measure times this file: they
// fail on the old times it is about to replace, and it stops at a file that fails (#789)
const timed = { skip: process.env.SHARD_MEASURE ? 'the times are being measured' : false };

function exactlyOnce(split, files) {
  const seen = new Map();
  split.forEach((s, i) => s.files.forEach(f => {
    assert.ok(!seen.has(f), f + ' is in shard ' + (seen.get(f) + 1) + ' and shard ' + (i + 1));
    seen.set(f, i);
  }));
  assert.deepEqual([...seen.keys()].sort(), [...files].sort(), 'the shards hold every test file and nothing else');
}

test('the test files are every file node --test runs, every tests/*.test.mjs among them (#687)', () => {
  const files = testFiles();
  const own = readdirSync(new URL('./', import.meta.url)).filter(f => f.endsWith('.test.mjs')).map(f => 'tests/' + f);
  for (const f of own) assert.ok(files.includes(f), f + ' is missing from the shards');
  assert.ok(files.includes('tests/ci-shards-687.test.mjs'));
});

test('every test file runs in exactly one CI shard (#687)', () => {
  const files = testFiles();
  exactlyOnce(printed, files);
  // A test file with no time yet still lands in one shard
  const added = [...files, 'tests/new-file.test.mjs'];
  exactlyOnce(shards(N, added), added);
  // And so with no times at all, and with other shard counts
  for (const n of [1, 2, 3, 4]) exactlyOnce(shards(n, files, {}), files);
});

test('the CI shards take times within 20% of each other (#687)', timed, () => {
  // Added up here from the stored times, not taken from shards(), whose own sums can be wrong (#969)
  const times = readTimes(), known = Object.values(times).sort((a, b) => a - b), median = known[known.length >> 1];
  const s = printed.map(x => x.files.reduce((sum, f) => sum + (times[f] ?? median), 0));
  const [lo, hi] = [Math.min(...s), Math.max(...s)];
  assert.ok(hi <= lo * 1.2, 'shards take ' + s.map(x => x.toFixed(1)).join(' and ') + ' s; run node scripts/shard.mjs --measure');
});

test('every file shard-times.json times is a test file (#687)', timed, () => {
  const files = new Set(testFiles());
  const stale = Object.keys(readTimes()).filter(f => !files.has(f));
  assert.deepEqual(stale, [], 'times for files no longer there; run node scripts/shard.mjs --measure');
});

// A file with no time counts as the median, 0.2 s, whatever it takes, and the even split above
// adds up those numbers: with many of them it says nothing about the shards' real times (#789)
test('at most 10 test files have no time in shard-times.json (#789)', timed, () => {
  const times = readTimes(), missing = testFiles().filter(f => times[f] === undefined);
  assert.ok(missing.length <= 10, missing.length + ' test files have no time; run node scripts/shard.mjs --measure: ' + missing.join(', '));
});

test('the time scripts/shard.mjs says --measure takes is about what the stored times add up to (#1049)', timed, () => {
  const text = readFileSync(script, 'utf8'), said = +/--measure +# time every file again \(about (\d+) minutes\)/.exec(text)[1];
  const minutes = Object.values(readTimes()).reduce((a, b) => a + b, 0) / +/^const CI_CONCURRENCY = (\d+);/m.exec(text)[1] / 60;
  assert.ok(said > minutes / 1.5 && said < minutes * 1.5, 'it says ' + said + ' minutes, and the times add up to ' + minutes.toFixed(1));
});

test('each CI shard runs the files scripts/shard.mjs gives it (#687)', () => {
  const job = ci.match(/^ {2}test:\n((?: {4,}.*\n|\n)*)/m)[1];
  assert.match(job, /^ {6}- run: \|\n {10}files=\$\(node scripts\/shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)\)\n {10}npm run check -- \$files\n/m);
  assert.equal(Number(job.match(/shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)/)[1]), N, 'shard.mjs splits into as many shards as the matrix has');
  assert.doesNotMatch(job.split('\n').filter(l => !/^\s*#/.test(l)).join('\n'), /--test-shard/, 'no shard by index as well');
});
