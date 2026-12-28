// scripts/bench.mjs (issue #621): its arguments, the timing wrapper it serves main.js with, and
// the numbers it prints. The browser runs themselves need Playwright and are not run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, instrument, summarize, RES, COUNTS } from '../scripts/bench.mjs';
import { loadMain, source } from './load-main.mjs';

test('the whole matrix by default, and each option narrows or changes it', () => {
  assert.deepEqual(parseArgs([]), { res: Object.keys(RES), count: COUNTS, seeds: [1], seconds: 10, gpu: false, profile: false, json: null, main: null, weather: null, theme: null });
  const o = parseArgs(['--res', '4k', '--count', '2,16', '--seeds', '2-4', '--seconds', '3', '--gpu', '--profile']);
  assert.deepEqual([o.res, o.count, o.seeds, o.seconds, o.gpu, o.profile], [['4k'], [2, 16], [2, 3, 4], 3, true, true]);
  assert.equal(parseArgs(['--weather', 'snow']).weather, 'snow');
  assert.equal(parseArgs(['--theme', 'arena']).theme, 'arena');
});

test('a bad value or an unknown argument is refused', () => {
  for (const argv of [['--res', '8k'], ['--count', '1'], ['--count', '17'], ['--seeds', '3-1'], ['--seconds', '0'], ['--fast'], ['--res'], ['--weather', 'hail'], ['--theme', 'beach']]) {
    assert.throws(() => parseArgs(argv), undefined, argv.join(' '));
  }
});

test('a seed ?seed= does not take, a flag given twice, a run of no frame and a name every object has are refused (#757)', () => {
  // main.js takes a 32-bit seed: a larger one ran another seed's fight under its label
  assert.deepEqual(parseArgs(['--seeds', '4294967295']).seeds, [4294967295]);
  for (const v of ['4294967296', '4294967297', '4294967295-4294967297']) assert.throws(() => parseArgs(['--seeds', v]), /--seeds takes .* from 0 to 4294967295/, v);
  for (const [a, v, w] of [['--count', '2', '16'], ['--res', '4k', '1080p'], ['--seeds', '1', '2'], ['--seconds', '1', '2'],
    ['--json', 'a.json', 'b.json'], ['--main', 'a', 'b'], ['--weather', 'rain', 'snow'], ['--theme', 'arena', 'rooftop']]) {
    assert.throws(() => parseArgs([a, v, a, w]), new RegExp(a + ' is given twice'), a);
  }
  for (const a of ['--gpu', '--profile']) assert.throws(() => parseArgs([a, a]), new RegExp(a + ' is given twice'), a);
  // 0.001 s is no frame at 60 a second, and its table was NaN
  for (const v of ['0.001', 'Infinity', 'NaN', '-1', 'abc']) assert.throws(() => parseArgs(['--seconds', v]), /--seconds takes/, v);
  assert.equal(parseArgs(['--seconds', '0.05']).seconds, 0.05);
  for (const v of ['toString', '4k,constructor']) assert.throws(() => parseArgs(['--res', v]), /Bad value: (toString|constructor)/, v);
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
