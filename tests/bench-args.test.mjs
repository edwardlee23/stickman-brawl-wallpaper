// scripts/bench.mjs (issue #621): its arguments, the timing wrapper it serves main.js with, and
// the numbers it prints. The browser runs themselves need Playwright and are not run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, instrument, summarize, RES, COUNTS } from '../scripts/bench.mjs';
import { loadMain, source } from './load-main.mjs';

test('the whole matrix by default, and each option narrows or changes it', () => {
  assert.deepEqual(parseArgs([]), { res: Object.keys(RES), count: COUNTS, seeds: [1], seconds: 10, gpu: false, profile: false, json: null, main: null, weather: null });
  const o = parseArgs(['--res', '4k', '--count', '2,16', '--seeds', '2-4', '--seconds', '3', '--gpu', '--profile']);
  assert.deepEqual([o.res, o.count, o.seeds, o.seconds, o.gpu, o.profile], [['4k'], [2, 16], [2, 3, 4], 3, true, true]);
  assert.equal(parseArgs(['--weather', 'snow']).weather, 'snow');
});

test('a bad value or an unknown argument is refused', () => {
  for (const argv of [['--res', '8k'], ['--count', '1'], ['--count', '17'], ['--seeds', '3-1'], ['--seconds', '0'], ['--fast'], ['--res'], ['--weather', 'hail']]) {
    assert.throws(() => parseArgs(argv), undefined, argv.join(' '));
  }
});

test('the timed main.js runs the same fight and adds up the time of update and render', () => {
  const run = patch => {
    let next = null, t = 0;
    const { game, context } = loadMain({
      search: '?count=4&seed=9', random: null, patch,
      prelude: 'var __benchNow = () => 0; var __bench = { update: 0, render: 0 };',
      globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
    });
    let n = 0;
    context.__benchNow = () => n++;
    for (let i = 0; i < 120; i++) next(t += 1000 / 60);
    return { at: JSON.stringify(game.fighters.map(f => [f.x, f.hp])), bench: context.__bench };
  };
  const plain = run(), timed = run(instrument);
  assert.deepEqual(timed.at, plain.at);
  assert.ok(timed.bench.update > 0 && timed.bench.render > 0, 'update and render were not timed');
  assert.ok(instrument(source).includes('function update__('));
});

test('median and p95 of the frame times, and the shares of update, render and paint', () => {
  const rows = Array.from({ length: 20 }, (_, i) => [i + 1, 0.25 * (i + 1), 0.25 * (i + 1), 0.5 * (i + 1)]);
  const s = summarize(rows);
  assert.equal(s.frames, 20);
  assert.equal(s.median, 11);
  assert.equal(s.p95, 20);
  assert.equal(s.update, 0.25); assert.equal(s.render, 0.25); assert.equal(s.paint, 0.5);
});
