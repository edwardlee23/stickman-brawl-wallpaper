// Who wins (#1013): plays rounds without drawing and tells whether every fighter, team and main style
// has a fair chance, and the boss and the king the one they are tuned for. Six rules that were not fair (#793, #982, #993, #996, #997, #998) were each found by
// a script written for the occasion; the soak test and npm run check look at physical rules only. The
// weekly workflow .github/workflows/balance.yml runs this.
//
//   node scripts/balance.mjs                        every case
//   node scripts/balance.mjs --case "<name>"        the cases whose name holds that
//   node scripts/balance.mjs --rounds 6000          more rounds a case, which see a smaller lead
//   node scripts/balance.mjs --seed 5001            other rounds: the first seed (1)
//   node scripts/balance.mjs --jobs 4               worker threads (one a processor)
//   node scripts/balance.mjs --list                 the cases, one a line
//
// Exits 1 when a share of the wins is not fair, and 2 on a bad argument or a run that cannot judge.
//
// The statistics. A case counts who won each round: by fighter number, by team, by main style, or whether
// the one in the middle did. Of n rounds won, a fair side's wins are binomial, with the chance that is
// its fair share (1/k with k sides), since each round draws its numbers from a sequence of its own. The limits of a case are the counts beyond which a fair side comes
// with a chance of FALSE_ALARM / 2 / SHARES at each end. SHARES counts the shares of every case, also when
// only some run, so all of them together raise a false alarm once in 1 / FALSE_ALARM runs at most
// (Bonferroni) and a case run alone is judged as in the full run. The seeds are fixed, so a run changes
// only when the fight does: a pass does not turn into a failure on another day.
//
// The numbers and the teams are fair by symmetry, so they are held to exactly 1/k. The main styles are
// not: their weights (SIGNATURE in wallpaper/ai.js) were tuned by such runs, and can only bring them near
// each other, not level. They may be BAND from even, and fail only beyond what chance adds to that.
//
// Under Boss and King one fighter stands against all the others, and its health (KING_HP and BOSS_HP in
// wallpaper/rounds.js) is tuned for a share of its rounds: half for the boss, a third for the king (#1088).
// Only its own share is judged, against that one. One formula sets the health for 2 to 16 fighters, so
// it comes near the share with each number of them, not to it: a side may be MIDDLE_BAND from it. A boss
// that wins stays and is weaker in the next round, so its rounds hang together, but a win makes the next
// one less likely: the count strays from its mean less than a binomial one, and the limits are wide enough.
//
// What a run cannot see: each table names the share a side must have for the run to report it 9 times
// in 10. A smaller lead may pass, so a pass says "no lead larger than this", not "even".
//
// The places at the start are not a case of their own. They are not even: at the edge a fighter has
// enemies on one side only. That every fighter gets each of them equally often (#998) is what the
// free-for-all cases check, by fighter number.
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { loadMain } from '../tests/load-main.mjs';

const FALSE_ALARM = 0.01, BAND = 0.15, MIDDLE_BAND = 0.1;
// The rounds of one seed, a job of one worker: every team is the larger one equally often in them (#996)
const SEED_ROUNDS = 24;
// A round of 10 fighters takes about 70 s of the fight. One that goes on for an hour never ends
const ROUND_LIMIT = 3600, DT = 1 / 60;

const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const TEAMS = ['RED', 'BLUE', 'YELLOW', 'GREEN'];
const v = value => ({ value });
const numbers = n => Array.from({ length: n }, (_, i) => '#' + (i + 1));

// name; sides: the ones judged; side(f): what a win of fighter f counts for, one of the sides or another
// name; fair: the share of the wins each side should have; band: how far from it, as a part of it, a side
// may be; props: the settings
const ffa = (count, rounds, props = {}) => ({ name: 'free-for-all ' + count, rounds, sides: numbers(count), side: f => '#' + (f.id + 1), fair: 1 / count, band: 0,
  props: { gamemode: v('ffa'), fightercount: v(count), ...props } });
const duel = (style, rounds) => ({ ...ffa(2, rounds, Object.fromEntries(STYLES.map(s => ['style' + s, v(!style || s === style)]))), name: 'duel ' + (style ?? 'all styles') });
const teams = (n, count, rounds) => ({ name: 'teams ' + n + ', fighters ' + count, rounds, sides: TEAMS.slice(0, n), side: f => TEAMS[f.team], fair: 1 / n, band: 0,
  props: { gamemode: v(n === 2 ? 'teams' : 'teams' + n), fightercount: v(count) } });
// rule: 'boss' or 'king', which is also the name of its fighter's mark
const middle = (rule, count, rounds, fair) => ({ ...ffa(count, rounds, { roundrules: v(rule) }), name: rule + ', fighters ' + count,
  sides: [rule], side: f => (f[rule] ? rule : 'others'), fair, band: MIDDLE_BAND });
export const CASES = [
  { ...ffa(STYLES.length, 3000, { signaturestyles: v(true) }), name: 'main styles', sides: STYLES, side: f => f.main, band: BAND },
  duel(null, 3000), duel('super', 3000), duel('magic', 3000), duel('ninjutsu', 3000),
  teams(2, 6, 960), teams(2, 5, 960), teams(3, 6, 960), teams(3, 4, 960), teams(4, 8, 960), teams(4, 6, 960),
  ffa(3, 3000), ffa(6, 1200),
  middle('boss', 8, 1920, 1 / 2), middle('king', 6, 3000, 1 / 3),
];
const SHARES = CASES.reduce((n, c) => n + c.sides.length, 0);

// ---------- Statistics ----------
// The chance of k or more of n rounds, each won with chance p
export function atLeast(k, n, p) {
  if (k <= 0) return 1;
  let log = 0, sum = 0;   // log: the logarithm of n over i, since the number itself overflows
  for (let i = 1; i <= n; i++) {
    log += Math.log((n - i + 1) / i);
    if (i >= k) sum += Math.exp(log + i * Math.log(p) + (n - i) * Math.log1p(-p));
  }
  return sum;
}
// The smallest whole number in lo to hi for which ok holds, which holds for every larger one too
function first(lo, hi, ok) {
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) hi = mid; else lo = mid + 1; }
  return lo;
}
// Of n rounds won, for a side at most band from its fair share: the fewest and the most wins that chance
// explains, and the share of the wins it needs to be reported 9 times in 10
export function limits(n, fair, band = 0) {
  const tail = FALSE_ALARM / 2 / SHARES;
  const max = first(0, n + 1, w => atLeast(w, n, (1 + band) * fair) < tail) - 1;
  const min = first(0, n, w => 1 - atLeast(w + 1, n, (1 - band) * fair) >= tail);
  const seen = first(0, 1000, m => m === 1000 || atLeast(max + 1, n, m / 1000) >= 0.9) / 1000;
  return { min, max, seen };
}
// A case's table, and whether each side's wins are within the limits. tally: the wins by side, with the
// rounds nobody won under null
export function judge(c, tally) {
  const wins = c.sides.map(s => tally.get(s) ?? 0), none = tally.get(null) ?? 0, n = [...tally.values()].reduce((a, b) => a + b, 0) - none;
  const { min, max, seen } = limits(n, c.fair, c.band);
  // Too few rounds to tell a side that wins them all from a fair one: a pass would say nothing
  if (max >= n) throw new Error(c.name + ': ' + n + ' rounds won are too few to judge');
  const pct = w => (100 * w / n).toFixed(1) + '%';
  const rows = c.sides.map((s, i) => '  ' + s.padEnd(10) + String(wins[i]).padStart(6) + pct(wins[i]).padStart(8) + (wins[i] < min || wins[i] > max ? '  NOT FAIR' : ''));
  const text = c.name + ': ' + n + ' rounds won, ' + none + ' by nobody. Fair is ' + pct(n * c.fair) + ', chance explains ' + pct(min) + ' to ' + pct(max) +
    ' (sees ' + pct(seen * n) + ' 9 times in 10)\n' + rows.join('\n');
  return { fair: wins.every(w => w >= min && w <= max), text };
}

// ---------- The rounds ----------
// Plays rounds of case c from a seed; returns the side that won each, or null for a draw or a time-out
export function play(c, seed, rounds) {
  const { game } = loadMain({ search: '?seed=' + seed, random: null, look: false, properties: c.props }), won = [];
  while (won.length < rounds) {
    const list = game.fighters;
    let steps = 0;
    // A round that times out puts new fighters in place without a winner
    while (!game.roundOver && game.fighters === list) {
      if (++steps * DT > ROUND_LIMIT) throw new Error(c.name + ', seed ' + seed + ': round ' + (won.length + 1) + ' does not end');
      game.update(DT);
    }
    const winner = game.roundOver ? list.find(f => f.alive && f.hp > 0) : null;
    won.push(winner ? c.side(winner) : null);
    if (game.roundOver) game.newRound(true);   // Without the 4.5 s of its banner
  }
  return won;
}
// The jobs of case c, one for a worker each: its rounds SEED_ROUNDS at a time, each from a seed of its own
export function jobsOf(c, seed) {
  const index = CASES.findIndex(o => o.name === c.name);
  return Array.from({ length: Math.ceil(c.rounds / SEED_ROUNDS) }, (_, i) => ({ index, seed: seed + i, rounds: Math.min(SEED_ROUNDS, c.rounds - i * SEED_ROUNDS) }));
}
// Plays case c in worker threads; returns the wins by side, with the rounds nobody won under null
async function tallyOf(c, seed, threads) {
  const jobs = jobsOf(c, seed), tally = new Map();
  let at = 0;   // The jobs handed out
  const run = worker => new Promise((resolve, reject) => {
    const next = () => {
      if (at === jobs.length) return resolve();
      worker.postMessage(jobs[at++]);
    };
    worker.on('error', reject);
    worker.on('message', won => {
      for (const s of won) tally.set(s, (tally.get(s) ?? 0) + 1);
      next();
    });
    next();
  });
  const workers = Array.from({ length: Math.min(threads, jobs.length) }, () => new Worker(new URL(import.meta.url)));
  try { await Promise.all(workers.map(run)); } finally { for (const w of workers) w.terminate(); }
  return tally;
}

// The options of argv; a bad number, a flag missing its value or an unknown argument throws
export function parseArgs(argv) {
  const opt = { name: '', rounds: null, seed: 1, jobs: availableParallelism(), list: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') { opt.list = true; continue; }
    if (!['--case', '--rounds', '--seed', '--jobs'].includes(a)) throw new Error('Unknown argument: ' + a);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(a + ' needs a value');
    if (a === '--case') { opt.name = value; continue; }
    if (!/^[1-9]\d{0,8}$/.test(value)) throw new Error(a + ' takes a whole number from 1, not ' + JSON.stringify(value));
    opt[a.slice(2)] = +value;
  }
  return opt;
}

async function main() {
  const opt = parseArgs(process.argv.slice(2)), cases = CASES.filter(c => c.name.includes(opt.name)).map(c => ({ ...c, rounds: opt.rounds ?? c.rounds }));
  if (!cases.length) throw new Error('no case matches ' + JSON.stringify(opt.name) + '; --list prints them');
  if (opt.list) { for (const c of cases) console.log(c.name); return 0; }
  const t0 = performance.now(), unfair = [];
  for (const c of cases) {
    const { fair, text } = judge(c, await tallyOf(c, opt.seed, opt.jobs));
    console.log(text + '\n');
    if (!fair) unfair.push(c.name);
  }
  console.log(cases.length + ' cases, ' + unfair.length + ' not fair' + (unfair.length ? ' (' + unfair.join('; ') + ')' : '') + ', in ' + ((performance.now() - t0) / 1000).toFixed(0) + ' s');
  return unfair.length ? 1 : 0;
}

if (!isMainThread) parentPort?.on('message', ({ index, seed, rounds }) => parentPort.postMessage(play(CASES[index], seed, rounds)));
// import.meta.url is the real path, links resolved; argv[1] is the path as typed (#594)
else if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, err => { console.error(err.message); process.exitCode = 2; });
}
