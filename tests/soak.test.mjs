// The fast subset of the soak test (#629), in npm run check: the cases FAST names, one seed,
// a minute of fight each, with the stressor on. A failure names the case, seed and step; replay it
// with node scripts/soak.mjs --case "<case>" --seed <n> --seconds <s>. The full matrix runs nightly
// (scripts/soak.mjs, .github/workflows/soak.yml).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe, hipStep, FAST, INVARIANTS, STYLES, RULES, SIZES } from './soak.mjs';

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
    assert.ok(has((c) => c.props === v), 'Props ' + v);
    assert.ok(has((c) => c.moving === v), 'Moving platforms ' + v);
    assert.ok(has((c) => c.signature === v), 'Signature styles ' + v);
    assert.ok(has((c) => c.drag === v), 'Drag to throw ' + v);
  }
  for (const w of ['off', 'rain', 'snow', 'random']) assert.ok(has((c) => c.weather === w), 'Weather ' + w);
  for (const s of STYLES) assert.ok(has((c) => Array.isArray(c.styles) && c.styles.length === 1 && c.styles[0] === s), s + ' alone');
  assert.ok(has((c) => c.styles === 'all'), 'every style');
  for (const k of [50, 100, 200]) assert.ok(has((c) => c.scale === k), 'figure size ' + k);
  for (const s of Object.keys(SIZES)) assert.ok(has((c) => c.size === s), s);
  for (const m of ['ffa', 'teams', 'teams3', 'teams4']) assert.ok(has((c) => c.mode === m), 'Mode ' + m);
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

test('a substitution taken while walking is not a jump of the body (#626)', () => {
  // Walking at 110, the body is 1.8 on from where it was when the log takes the hit there, and it
  // appears behind its attacker, 30 away, then flinches from the next star of the same fan
  const p = { state: 'idle', move: null, x: 100, vx: 110, va: 0, J: { hip: { x: 100, y: 200 } } };
  const f = { state: 'hit', move: null, vx: -20, va: 0, W: { hip: { x: 130, y: 200 } } };
  assert.equal(hipStep(f, p, [{ type: 'log', x: 101.8 }]), null);
  // Without the log it is a jump
  assert.ok(hipStep(f, p, []) > 20);
  // and a log left elsewhere this step is someone else's
  assert.ok(hipStep(f, p, [{ type: 'log', x: 160 }]) > 20);
});

test('a flinch right after the ice broke by itself is judged by the jump rule, not the flinch rule (#626)', () => {
  const rule = INVARIANTS.find((r) => r.id === 'flinch-jump');
  // Frozen upside down, held by its hip; the ice breaks and stands it up, then a hit lands
  const p = { state: 'frozen', move: null, x: 100, vx: 0, va: 0, J: { hip: { x: 100, y: 300 } } };
  const f = { id: 0, state: 'hit', move: null, vx: -20, va: 0, W: { hip: { x: 100, y: 267 } } };
  const view = (q) => ({ fighters: [f], prev: new Map([[f, q]]), still: false, fresh: [] });
  assert.equal(rule.check(view({ ...p, iceOut: true })).length, 0);
  // The same move under a hit on a body still in its ice is a flinch that jumps
  assert.equal(rule.check(view({ ...p, iceOut: false })).length, 1);
});
