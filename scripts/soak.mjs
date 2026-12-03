// Runs the soak test of tests/soak.mjs over its full matrix (#629): every case, seeds 1 to 3,
// two minutes of fight each, and prints each failure with its case, seed and step so it can be
// replayed. npm run check runs a fast subset of it (tests/soak.test.mjs); the nightly workflow
// .github/workflows/soak.yml runs this.
//
//   node scripts/soak.mjs                              the full matrix
//   node scripts/soak.mjs --seconds 30 --seeds 1-5     shorter fights, more seeds
//   node scripts/soak.mjs --case "16f ledges" --seed 4 the cases whose name holds the text, one seed
//   node scripts/soak.mjs --known                      check the breaks KNOWN lists as filed too
//   node scripts/soak.mjs --known landing,wall         only these of them
//   node scripts/soak.mjs --stress 0                   the stressor's actions a second (3; 0 for a plain fight)
//   node scripts/soak.mjs --list                       the cases, one a line
//
// Exits 1 when any case breaks a rule.
import { matrix, soak, describe, KNOWN } from '../tests/soak.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i < 0 ? def : args[i + 1];
};
const range = (s) => {
  const [a, b = a] = String(s).split('-').map(Number);
  if (!(a >= 1 && b >= a)) throw new Error('bad seed range ' + s);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
};

const seconds = Number(opt('seconds', 120));
const seeds = range(opt('seed', opt('seeds', '1-3')));
const filter = opt('case', '');
const stressRate = Number(opt('stress', 3));
const cases = matrix().filter((c) => c.name.includes(filter));
if (args.includes('--list')) {
  for (const c of cases) console.log(c.name);
  process.exit(0);
}
if (args.includes('--known')) {
  const named = opt('known', '');
  const only = named && !named.startsWith('--') ? named.split(',') : Object.keys(KNOWN);
  for (const k of only) {
    if (!(k in KNOWN)) throw new Error('no known break ' + k + '; there are ' + Object.keys(KNOWN).join(', '));
    KNOWN[k] = null;
  }
}
if (!cases.length) throw new Error('no case matches ' + JSON.stringify(filter));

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
process.exit(broken ? 1 : 0);
