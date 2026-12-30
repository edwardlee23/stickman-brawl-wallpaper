// Breaks the soak test, the benchmark and the picture check let through (issue #757): a fighter at
// NaN passed every soak rule, since each compares with > and NaN is never greater; the soak's
// stressor never tried the belt throw on an enemy in the air; and the knockout-replay picture
// passed --check with no replay in it. The benchmark's arguments are in bench-args.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source } from './load-main.mjs';
import { matrix, soak, load, hotspots, INVARIANTS } from './soak.mjs';
import { exposeFighters, fixedClock, pageQuery, FPS } from '../scripts/record-demo.mjs';
import { startEvent, firstEvent, startFrameAt, setUpPage, watchClip, shortfall } from '../scripts/record-settings.mjs';
import { SHOTS } from '../scripts/settings-shots.mjs';

const BASE = matrix().find(c => c.name === '8f ledges items all 100% landscape normal ffa steady');

for (const field of ['x', 'vx']) {
  test('the soak reports a fighter whose ' + field + ' becomes NaN, at the step it does (#757)', () => {
    const HEAD = 'function update(dt, real = dt) {\n';
    assert.ok(source.includes(HEAD), 'main.js no longer has ' + HEAD);
    const patch = src => src.replace(HEAD, () => HEAD + '  if ((window.__n = (window.__n || 0) + 1) === 300) fighters[0].' + field + ' = NaN;\n');
    const fails = soak(BASE, { seed: 1, seconds: 6, patch });
    assert.ok(fails.length, 'a fighter at NaN passed every rule');
    assert.equal(fails[0].id, 'finite');
    assert.equal(fails[0].step, 300);
    assert.match(fails[0].what, new RegExp('\\b' + field + ' NaN'));
  });
}

test('the finite rule reads the height, depth, speeds and joints too, a ragdoll\'s included (#757)', () => {
  const rule = INVARIANTS.find(r => r.id === 'finite');
  assert.ok(rule, 'no rule named finite');
  const ok = () => ({ id: 1, state: 'idle', hp: 100, x: 1, z: 2, alt: 0, vx: 0, va: 0, vz: 0, W: { hip: { x: 1, y: 2 } }, rag: null });
  const says = f => rule.check({ fighters: [f], game: { items: [], props: [], shots: [], fx: [] } });
  assert.deepEqual(says(ok()), []);
  assert.deepEqual(says({ ...ok(), W: null }), [], 'a fighter no step has posed yet has no joints');
  for (const k of ['hp', 'x', 'z', 'alt', 'vx', 'va', 'vz']) {
    for (const bad of [NaN, Infinity, undefined]) assert.equal(says({ ...ok(), [k]: bad }).length, 1, k + ' ' + bad);
  }
  assert.equal(says({ ...ok(), W: { hip: { x: 1, y: NaN } } }).length, 1);
  assert.equal(says({ ...ok(), rag: { pts: { hip: { x: NaN, y: 2 } } } }).length, 1);
});

test('the stressor tries every grab there is on an enemy in the air (#757)', () => {
  const c = matrix().find(d => d.count === 2 && !d.platforms);
  const ids = load(c, 1).game.MOVES.filter(m => m.grab && !m.holds).map(m => m.id);   // A clinch takes only one that stands (#1117)
  assert.ok(ids.includes('uwatenage'));
  const tried = new Set();
  // Its random numbers: one that has the grabber act, then one that picks the grab, over its range
  for (let k = 0; k < 20; k++) {
    const { game } = load(c, 1), [a, e] = game.fighters;
    Object.assign(a, { x: 600, z: 50, alt: 0, va: 0, vx: 0, facing: 1, state: 'idle' });
    Object.assign(e, { x: 615, z: 50, alt: 20, va: 0, vx: 0, facing: -1, state: 'air' });
    a.W = a.joints(); e.W = e.joints();
    const rolls = [0.1, (k + 0.5) / 20];
    const what = hotspots(game, () => rolls.shift() ?? 0.99);
    const m = /^grab (\w+) by .* in the air$/.exec(what);
    assert.ok(m, 'no grab in the air: ' + what);
    tried.add(m[1]);
  }
  assert.deepEqual([...tried].sort(), [...ids].sort());   // A copy: ids is an array of the sandbox's
});

// The page the recorder opens for shot, in the tests' sandbox: its clock, seed and settings
function page(shot, patch = s => s) {
  const { window } = loadMain({
    search: pageQuery(shot.query + '&sound=0', shot.seed), random: null,
    // The clock puts its requestAnimationFrame on the window, which is the global in a browser
    prelude: fixedClock() + '\nglobalThis.requestAnimationFrame = cb => window.requestAnimationFrame(cb);',
    globals: { performance: { now: () => 0 } }, patch: src => exposeFighters(patch(src)),
  });
  setUpPage([shot.props || {}, false, FPS], window);
  return window;
}

test('--check reports the knockout-replay picture when no replay plays in it (#757)', () => {
  const shot = SHOTS.find(s => s.name === 'knockout-replay');
  const clip = patch => {
    const at = firstEvent([startEvent(shot), FPS * 180], page(shot, patch));
    assert.ok(at > 0, 'no knockout in 180 s');
    const win = page(shot, patch);
    for (let i = 0, n = startFrameAt(shot, at); i < n; i++) win.__step();
    return shortfall(shot.shows, watchClip([shot.secs * FPS, []], win));
  };
  assert.deepEqual(clip(), []);
  const START = 'function startReplay() {\n';
  assert.ok(source.includes(START), 'replay.js no longer has ' + START);
  assert.deepEqual(clip(src => src.replace(START, () => START + '  return;\n')), ['no replay']);
});

test('the clip watcher notes a replay that starts in the clip, not one playing before it (#757)', () => {
  const run = phases => {
    const sb = { items: [], fx: [], replay: { phase: phases[0] } };
    let n = 0;
    return watchClip([phases.length - 1, []], { __stickmanBrawl: sb, __fighters: () => [], __step() { sb.replay = { phase: phases[++n] }; } }).replay;
  };
  assert.equal(run([null, 'tail', 'play', 'play']), true);
  assert.equal(run([null, 'tail', 'tail']), false);
  assert.equal(run(['play', 'play', null]), false);
});
