// The settings AGENTS.md states for CI, Dependabot, the check script and the demo recording,
// pinned so that a change to any of them fails a test instead of passing unnoticed (#508).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECS } from '../scripts/record-demo.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the CI job is named check, the check main requires (#508)', () => {
  const ci = read('.github/workflows/ci.yml');
  const job = ci.match(/^jobs:\n {2}check:.*\n((?: {4,}.*\n|\n)*)/m);
  assert.ok(job, 'ci.yml has a check job');
  const name = job[1].split('\n').find((l) => /^ {4}name:/.test(l));
  assert.ok(name, 'the check job has a name');
  assert.equal(name.replace(/^ {4}name:\s*/, '').trim(), 'check');
});

// The tests run in shards (#637); check is the gate over them, and must fail, not be skipped,
// when a shard fails: a required check that is skipped counts as passed
test('the check job passes only when every test shard passed, and runs when one failed (#637)', () => {
  const ci = read('.github/workflows/ci.yml');
  const check = ci.match(/^jobs:\n {2}check:.*\n((?: {4,}.*\n|\n)*)/m)[1];
  assert.match(check, /^ {4}needs: test$/m);
  assert.match(check, /^ {4}if: always\(\)$/m);
  assert.match(check, /run: test "\$RESULT" = success\n {8}env:\n {10}RESULT: \$\{\{ needs\.test\.result \}\}\n/);
  const shards = ci.match(/^ {2}test:\n((?: {4,}.*\n|\n)*)/m);
  assert.ok(shards, 'ci.yml has a test job');
  const n = shards[1].match(/^ {8}shard: \[([\d, ]+)\]$/m)[1].split(',').map(Number);
  assert.deepEqual(n, n.map((_, i) => i + 1), 'shards numbered from 1');
  assert.match(shards[1], /^ {6}fail-fast: false$/m);
  // Each shard runs the files scripts/shard.mjs gives it, split by time (#687)
  assert.match(shards[1], new RegExp('files=\\$\\(node scripts/shard\\.mjs \\$\\{\\{ matrix\\.shard \\}\\}/' + n.length + '\\)\\n {10}npm run check -- \\$files\\n'));
});

test('both Dependabot ecosystems wait 7 days before proposing an update (#508)', () => {
  const dependabot = read('.github/dependabot.yml');
  const entries = dependabot.split(/\n(?= {2}- package-ecosystem:)/).slice(1);
  const ecosystems = entries.map((e) => e.match(/package-ecosystem:\s*(\S+)/)[1]);
  assert.deepEqual(ecosystems.sort(), ['github-actions', 'npm']);
  for (const e of entries) {
    assert.match(e, /\n {4}cooldown:\n {6}default-days: 7\n/, e.match(/package-ecosystem:\s*(\S+)/)[1] + ' has a 7-day cooldown');
  }
});

test('Dependabot updates merge themselves by squash, once the check passes (#508)', () => {
  const autoMerge = read('.github/workflows/dependabot-auto-merge.yml');
  const merges = autoMerge.split('\n').filter((l) => /gh pr merge/.test(l));
  assert.equal(merges.length, 1);
  assert.equal(merges[0].trim(), 'run: gh pr merge --auto --squash "$PR_URL"');
});

test('npm run check checks the syntax of every module, then runs the tests (#508, #620)', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.check, 'node scripts/check-syntax.mjs && node --test');
  // The modules are read as ES modules: export and import are only allowed there
  assert.equal(pkg.type, 'module');
});

test('the syntax check fails on a module with a syntax error, and passes wallpaper/ (#620)', () => {
  const script = fileURLToPath(new URL('../scripts/check-syntax.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'check-syntax-'));
  try {
    writeFileSync(join(dir, 'a.js'), "export const a = 1;\n");
    writeFileSync(join(dir, 'b.js'), "import { a } from './a.js';\nexport const b = a +;\n");
    assert.equal(spawnSync(process.execPath, [script, dir]).status, 1);
    writeFileSync(join(dir, 'b.js'), "import { a } from './a.js';\nexport const b = a + 1;\n");
    assert.equal(spawnSync(process.execPath, [script, dir]).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(spawnSync(process.execPath, [script]).status, 0);
});

test('the demo records six fighters for 14 seconds, as its header and the README say (#508)', () => {
  const script = read('scripts/record-demo.mjs');
  assert.equal(SECS, 14);
  const query = script.match(/^const QUERY = '([^']*)';$/m);
  assert.ok(query, 'record-demo.mjs sets QUERY');
  const params = new URLSearchParams(query[1]);
  assert.equal(params.get('count'), '6');
  assert.equal(params.get('mode'), 'ffa');
  assert.match(script, /Six fighters, free-for-all,\n\/\/ 14 seconds/);
  assert.match(read('README.md'), /!\[Six fighters brawling in free-for-all mode\]\(demo\.gif\)/);
});
