// scripts/balance.mjs (#1013): its statistics on made-up tallies, and that it reports a fight in which one
// fighter has the better chance. The long runs are the weekly workflow's, not npm run check's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadMain } from './load-main.mjs';
import { CASES, atLeast, jobsOf, judge, limits, parseArgs, play } from '../scripts/balance.mjs';

const script = fileURLToPath(new URL('../scripts/balance.mjs', import.meta.url));
const named = name => CASES.find(c => c.name === name);
const tally = (c, wins) => new Map(c.sides.map((s, i) => [s, wins[i]]));
const SHARES = CASES.reduce((n, c) => n + c.sides.length, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9 * b, a + ' is not ' + b);

// What each case plays, as the fight itself has it once the case's settings are in (#1048)
test('the cases are those the balance is watched by: fighters, teams, styles and rounds', () => {
  const all = ['boxing', 'capoeira', 'judo', 'magic', 'muaythai', 'ninjutsu', 'sumo', 'super', 'taekwondo', 'wrestling'];
  const seen = CASES.map(c => {
    const { game } = loadMain({ search: '?seed=1', random: null, look: false, properties: c.props }), { cfg, fighters } = game;
    const teams = cfg.mode === 'ffa' ? 0 : new Set(fighters.map(f => f.team)).size;
    return [c.name, fighters.length, teams, Object.keys(cfg.styles).filter(s => cfg.styles[s]).sort(), new Set(fighters.map(f => f.main).filter(Boolean)).size, c.sides.length, c.rounds];
  });
  assert.deepEqual(seen, [
    // name, fighters, teams, styles on, main styles dealt, sides, rounds
    ['main styles', 10, 0, all, 10, 10, 3000],
    ['duel all styles', 2, 0, all, 0, 2, 3000],
    ['duel super', 2, 0, ['super'], 0, 2, 3000],
    ['duel magic', 2, 0, ['magic'], 0, 2, 3000],
    ['duel ninjutsu', 2, 0, ['ninjutsu'], 0, 2, 3000],
    ['teams 2, fighters 6', 6, 2, all, 0, 2, 960],
    ['teams 2, fighters 5', 5, 2, all, 0, 2, 960],
    ['teams 3, fighters 6', 6, 3, all, 0, 3, 960],
    ['teams 3, fighters 4', 4, 3, all, 0, 3, 960],
    ['teams 4, fighters 8', 8, 4, all, 0, 4, 960],
    ['teams 4, fighters 6', 6, 4, all, 0, 4, 960],
    ['free-for-all 3', 3, 0, all, 0, 3, 3000],
    ['free-for-all 6', 6, 0, all, 0, 6, 1200],
  ]);
});

test('the jobs of a case play its rounds, each from a seed of its own, on from the first (#1048)', () => {
  CASES.forEach((c, index) => {
    const jobs = jobsOf(c, 7);
    assert.ok(jobs.every((j, i) => j.index === index && j.seed === 7 + i && j.rounds > 0), c.name);
    assert.equal(jobs.reduce((n, j) => n + j.rounds, 0), c.rounds, c.name);
  });
  assert.deepEqual(jobsOf({ ...CASES[1], rounds: 50 }, 5001).map(j => [j.seed, j.rounds]), [[5001, 24], [5002, 24], [5003, 2]]);
});

test('the chance of so many wins is the binomial one, for thousands of rounds too', () => {
  assert.equal(atLeast(0, 10, 0.5), 1);
  near(atLeast(8, 10, 0.5), 56 / 1024);
  near(atLeast(10, 10, 0.1), 1e-10);
  near(atLeast(1, 3000, 0.001), 1 - 0.999 ** 3000);
  assert.ok(Math.abs(atLeast(5001, 10001, 0.5) - 0.5) < 1e-9);
});

test('honest runs of every case together raise a false alarm once in a hundred at most, and the limits are no wider than that asks', () => {
  let all = 0;
  for (const c of CASES) {
    const n = c.rounds, k = c.sides.length, { min, max } = limits(n, k, c.band);
    // The chance that a side as far from even as the case allows comes out over the most, or under the fewest
    const over = w => atLeast(w + 1, n, (1 + c.band) / k), under = w => 1 - atLeast(w, n, (1 - c.band) / k);
    all += k * (over(max) + under(min));
    for (const [at, next] of [[over(max), over(max - 1)], [under(min), under(min + 1)]]) {
      assert.ok(at < 0.005 / SHARES && next >= 0.005 / SHARES, c.name + ': ' + at + ', ' + next);
    }
  }
  assert.ok(all < 0.01, 'a false alarm in ' + all + ' of the runs');
});

test('a side with the share the table names is reported 9 times in 10', () => {
  for (const c of CASES) {
    const { max, seen } = limits(c.rounds, c.sides.length, c.band);
    assert.ok(atLeast(max + 1, c.rounds, seen) >= 0.9 && atLeast(max + 1, c.rounds, seen - 0.001) < 0.9, c.name + ': ' + seen);
  }
});

test('the tallies of the unfair rules found by hand are not fair, and even ones are', () => {
  const styles = named('main styles');
  for (const [name, bad, even] of [
    ['main styles', [264, 287, 248, 333, 324, 257, 239, 423, 338, 287], [291, 274, 286, 285, 314, 320, 275, 330, 325, 300]],   // #1013: its table's shares of 3000 rounds
    ['duel super', [671, 529], [610, 590]],                 // #993
    ['teams 3, fighters 4', [210, 22, 18], [90, 75, 85]],   // #996
    ['free-for-all 3', [1059, 700, 1041], [708, 701, 691]], // #998, and with it fixed
  ]) {
    const c = named(name);
    assert.equal(judge(c, tally(c, bad)).fair, false, name + ': ' + bad);
    assert.equal(judge(c, tally(c, even)).fair, true, name + ': ' + even);
  }
  // Too few wins are reported as well as too many
  assert.equal(judge(styles, tally(styles, [315, 315, 315, 315, 315, 315, 315, 315, 315, 165])).fair, false);
});

test('the table marks the sides that are not fair, and leaves out the rounds nobody won', () => {
  const c = named('duel magic'), won = tally(c, [700, 500]).set(null, 7), { text } = judge(c, won);
  assert.match(text, /^duel magic: 1200 rounds won, 7 by nobody\. Even is 50\.0%/);
  assert.match(text, /^ {2}#1 +700 +58\.3% {2}NOT FAIR$/m);
  assert.doesNotMatch(judge(c, tally(c, [600, 600])).text, /NOT FAIR/);
});

test('too few rounds to report even a side that wins them all are an error, not a pass', () => {
  const c = named('duel magic');
  for (const wins of [[0, 0], [5, 0]]) assert.throws(() => judge(c, tally(c, wins).set(null, 50)), /too few to judge/);
});

test('every round of a case has a winner among its sides, or nobody, and a seed gives the same ones again', () => {
  for (const c of [named('teams 3, fighters 4'), named('main styles')]) {
    const won = play(c, 1013, 2);
    assert.equal(won.length, 2);
    for (const s of won) assert.ok(s === null || c.sides.includes(s), c.name + ': ' + s);
    assert.deepEqual(play(c, 1013, 2), won);
  }
});

test('the options: every case by default, and a bad one is refused', () => {
  const { jobs, ...rest } = parseArgs([]);
  assert.ok(jobs >= 1);
  assert.deepEqual(rest, { name: '', rounds: null, seed: 1, list: false });
  assert.deepEqual(parseArgs(['--case', 'duel', '--rounds', '48', '--seed', '7', '--jobs', '2', '--list']), { name: 'duel', rounds: 48, seed: 7, jobs: 2, list: true });
  for (const argv of [['--rounds', '0'], ['--rounds', '1.5'], ['--seed', 'x'], ['--jobs', '-1'], ['--case'], ['--case', '--list'], ['--fast'], ['extra']]) {
    assert.throws(() => parseArgs(argv), Error, argv.join(' '));
  }
});

// The planted change goes in as the mutation runner's do, by load-main.mjs in each worker
test('the script exits 1 when a fighter wins more than chance explains, 0 when none does, and 2 when it cannot judge', () => {
  const old = 'function update(dt, real = dt) {\n', at = readFileSync(new URL('../wallpaper/main.js', import.meta.url), 'utf8').indexOf(old);
  assert.ok(at >= 0, 'main.js no longer has ' + old);
  const run = (args, env) => spawnSync(process.execPath, [script, '--case', 'duel all styles', '--jobs', '2', ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  // No hit takes all the health at once, so #1 is never knocked out
  const unfair = run(['--rounds', '48'], { STICKMAN_MUTANT: JSON.stringify({ file: 'main.js', at, old, new: old + '  fighters[0].hp = 100;\n' }) });
  assert.match(unfair.stdout, /^ {2}#1 +48 +100\.0% {2}NOT FAIR$/m, unfair.stderr);
  assert.match(unfair.stdout, /^1 cases, 1 not fair \(duel all styles\)/m);
  assert.equal(unfair.status, 1);
  const fair = run(['--rounds', '48']);
  assert.match(fair.stdout, /^1 cases, 0 not fair/m, fair.stderr);
  assert.equal(fair.status, 0);
  for (const args of [['--rounds', '3'], ['--rounds', 'x'], ['--case', 'nothing']]) {
    const { status, stderr } = run(args);
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, /too few to judge|takes a whole number|no case matches/);
  }
});
