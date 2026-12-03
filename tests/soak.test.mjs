// The fast subset of the soak test (#629), in npm run check: the cases FAST names, one seed,
// a minute of fight each, with the stressor on. A failure names the case, seed and step; replay it
// with node scripts/soak.mjs --case "<case>" --seed <n>. The full matrix runs nightly
// (scripts/soak.mjs, .github/workflows/soak.yml).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe, FAST, INVARIANTS, STYLES, RULES, SIZES } from './soak.mjs';

const cases = matrix();

for (const name of FAST.cases) {
  test('soak: ' + name + ' keeps every physical rule for ' + FAST.seconds + ' s (#629)', () => {
    const c = cases.find((d) => d.name === name);
    assert.ok(c, 'no case ' + name + ' in the matrix');
    const fails = soak(c, { seed: 1, seconds: FAST.seconds });
    assert.deepEqual(fails.slice(0, 10).map((f) => describe(c, 1, f)), []);
  });
}

test('the soak matrix covers every setting the issue names (#629)', () => {
  const has = (pred) => cases.some(pred);
  for (const n of [2, 8, 16]) assert.ok(has((c) => c.count === n), n + ' fighters');
  for (const v of [true, false]) {
    assert.ok(has((c) => c.platforms === v), 'Floating platforms ' + v);
    assert.ok(has((c) => c.items === v), 'Items ' + v);
  }
  for (const s of STYLES) assert.ok(has((c) => Array.isArray(c.styles) && c.styles.length === 1 && c.styles[0] === s), s + ' alone');
  assert.ok(has((c) => c.styles === 'all'), 'every style');
  for (const k of [50, 100, 200]) assert.ok(has((c) => c.scale === k), 'figure size ' + k);
  for (const s of Object.keys(SIZES)) assert.ok(has((c) => c.size === s), s);
  for (const r of RULES) assert.ok(has((c) => c.rules === r), r);
  for (const ch of ['resize', 'settings']) assert.ok(has((c) => c.change === ch), ch + ' mid-fight');
  assert.equal(new Set(cases.map((c) => c.name)).size, cases.length, 'two cases share a name');
});

test('every soak rule has a name and says what it checks (#629)', () => {
  for (const inv of INVARIANTS) {
    assert.match(inv.id, /^[a-z-]+$/);
    assert.ok(inv.about && inv.about.length > 20, inv.id + ' says nothing');
  }
  assert.equal(new Set(INVARIANTS.map((i) => i.id)).size, INVARIANTS.length);
});
