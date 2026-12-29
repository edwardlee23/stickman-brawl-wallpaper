// Splits the test files into CI shards of about equal time (issue #687). node's own
// --test-shard splits by file index and ignores how long each file takes, so one shard waited
// about 45 s longer than the other. This splits by the times in scripts/shard-times.json:
// the longest file first, each into the shard with the least time so far. A file with no time
// yet (a new test) counts as the median, so every test file is in exactly one shard.
//
//   node scripts/shard.mjs 1/2          # the files of shard 1 of 2, one a line
//   node scripts/shard.mjs --measure    # time every file again (8 to 14 minutes, by how
//                                       # busy the machine is) and rewrite shard-times.json
//
// CI runs `npm run check -- <the files>`. Measure again when the split drifts, after a test
// file that takes long is added or made faster.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIMES = path.join(REPO, 'scripts', 'shard-times.json');
// The files `node --test` runs with no file named: its default patterns, outside node_modules
const PATTERNS = ['**/*.test.{cjs,mjs,js}', '**/*-test.{cjs,mjs,js}', '**/*_test.{cjs,mjs,js}',
  '**/test-*.{cjs,mjs,js}', '**/test.{cjs,mjs,js}', '**/test/**/*.{cjs,mjs,js}'];

// Every test file, as a path from the repository with forward slashes, sorted
export function testFiles(root = REPO) {
  const out = new Set();
  for (const p of PATTERNS) {
    for (const f of fs.globSync(p, { cwd: root, exclude: d => /(^|[\\/])(node_modules|\.git|\.claude)$/.test(d) })) {
      out.add(f.split(path.sep).join('/'));
    }
  }
  return [...out].sort();
}

export function readTimes() { return JSON.parse(fs.readFileSync(TIMES, 'utf8')); }

// The files split into n shards: an array of n { files, seconds }, each shard's files longest first
export function shards(n, files = testFiles(), times = readTimes()) {
  const known = files.filter(f => times[f] !== undefined).map(f => times[f]).sort((a, b) => a - b);
  const median = known.length ? known[known.length >> 1] : 1;
  const weight = f => times[f] ?? median;
  const order = [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0));
  const out = Array.from({ length: n }, () => ({ files: [], seconds: 0 }));
  for (const f of order) {
    const s = out.reduce((best, x) => x.seconds < best.seconds ? x : best);
    s.files.push(f); s.seconds += weight(f);
  }
  // Each shard's files stay longest first: node --test starts them in the order given, so a long
  // file started last would keep its shard running long after the rest had finished
  return out;
}

// CI runs a shard on a 4-core runner, where node --test runs 3 files at once
const CI_CONCURRENCY = 3;

// Times every test file alone, from the start of its process to its end, so the time holds
// what it does outside its tests too (loading the modules, building tables), CI_CONCURRENCY
// files at once as on CI
async function measure() {
  const files = testFiles(), times = {};
  // ci-shards-687.test.mjs leaves out its tests of the old times, which would fail and stop this (#789)
  const env = { ...process.env, SHARD_MEASURE: '1' };
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const f = files[next++], t0 = performance.now();
      const code = await new Promise(r => spawn(process.execPath, ['--test', f], { cwd: REPO, stdio: 'ignore', env }).on('exit', r));
      if (code !== 0) throw new Error(f + ' failed; times are taken from a passing run');
      times[f] = Math.round((performance.now() - t0) / 100) / 10;
    }
  }
  await Promise.all(Array.from({ length: CI_CONCURRENCY }, worker));
  const sorted = Object.fromEntries(Object.keys(times).sort().map(k => [k, times[k]]));
  fs.writeFileSync(TIMES, JSON.stringify(sorted, null, 2) + '\n');
}

async function main() {
  const arg = process.argv[2];
  if (arg === '--measure') return measure();
  const m = /^(\d+)\/(\d+)$/.exec(arg ?? '');
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error('usage: node scripts/shard.mjs <i>/<n> | --measure');
  console.log(shards(+m[2])[+m[1] - 1].files.join('\n'));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
