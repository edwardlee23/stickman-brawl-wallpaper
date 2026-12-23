// Runs the soak test of tests/soak.mjs over its full matrix (#629): every case, seeds 1 to 3,
// two minutes of fight each, and prints each failure with its case, seed and step so it can be
// replayed. npm run check runs a fast subset of it (tests/soak.test.mjs); the nightly workflow
// .github/workflows/soak.yml runs this.
//
//   node scripts/soak.mjs                              the full matrix
//   node scripts/soak.mjs --seconds 30 --seeds 1-5     shorter fights, more seeds
//   node scripts/soak.mjs --case "<name>" --seed 4    the case of that exact name, one seed
//   node scripts/soak.mjs --case "16f ledges"          no case has that name: every case whose name holds it
//   node scripts/soak.mjs --stress 0                   the stressor's actions a second (3; 0 for a plain fight)
//   node scripts/soak.mjs --list                       the cases, one a line
//
// Exits 1 when any case breaks a rule, and 2 on a bad number, a time too short for one step (#856)
// or an unknown argument (#686).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matrix, soak, describe, DT } from '../tests/soak.mjs';

const range = (s) => {
  const m = /^(\d+)(?:-(\d+))?$/.exec(s);
  if (!m || +m[1] < 1 || +(m[2] ?? m[1]) < +m[1]) throw new Error('--seed takes a seed from 1 or a range such as 1-3, not ' + JSON.stringify(s));
  return Array.from({ length: +(m[2] ?? m[1]) - +m[1] + 1 }, (_, i) => +m[1] + i);
};
const number = (name, v, min, above) => {
  const n = /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
  if (!(above ? n > min : n >= min)) throw new Error('--' + name + ' takes a number ' + (above ? 'above ' : 'from ') + min + ', not ' + JSON.stringify(v));
  return n;
};

// The options of argv; a bad number, a flag missing its value or an unknown argument throws (#686)
export function parseArgs(argv) {
  const opt = { seconds: 120, seeds: [1, 2, 3], name: '', stressRate: 3, list: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') { opt.list = true; continue; }
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) throw new Error(a + ' needs a value');
    if (a === '--seconds') {
      opt.seconds = number('seconds', v, 0, true);
      // soak() rounds the time to whole steps: a run of none would report that no rule broke (#856)
      if (Math.round(opt.seconds / DT) < 1) throw new Error('--seconds takes a number long enough for one step of 1/60 s, not ' + JSON.stringify(v));
    } else if (a === '--seed' || a === '--seeds') opt.seeds = range(v);
    else if (a === '--case') opt.name = v;
    else if (a === '--stress') opt.stressRate = number('stress', v, 0, false);
    else throw new Error('Unknown argument: ' + a);
  }
  return opt;
}

// The cases --case names: the one of that exact name, or, when no case has it, every case whose
// name holds it (#686). An empty name is every case
export function pickCases(cases, name) {
  if (!name) return cases;
  const exact = cases.filter((c) => c.name === name);
  if (exact.length) return exact;
  const some = cases.filter((c) => c.name.includes(name));
  if (!some.length) throw new Error('no case matches ' + JSON.stringify(name) + '; --list prints them');
  return some;
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const cases = pickCases(matrix(), opt.name);
  if (opt.list) {
    for (const c of cases) console.log(c.name);
    return 0;
  }
  const { seconds, seeds, stressRate } = opt;
  let broken = 0;
  const t0 = performance.now();
  for (const c of cases) {
    for (const seed of seeds) {
      const fails = soak(c, { seed, seconds, stressRate });
      if (!fails.length) continue;
      broken++;
      for (const f of fails.slice(0, 5)) console.log(describe(c, seed, f));
      if (fails.length > 5) console.log('  ... and ' + (fails.length - 5) + ' more in this run');
    }
  }
  const runs = cases.length * seeds.length;
  console.log(`${runs} runs (${cases.length} cases x ${seeds.length} seeds, ${seconds} s each), ${broken} broke a rule, in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
  return broken ? 1 : 0;
}

// import.meta.url is the real path, links resolved; argv[1] is the path as typed (#594)
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let code;
  try {
    code = main();
  } catch (err) {
    console.error(err.message);
    code = 2;
  }
  process.exit(code);
}
