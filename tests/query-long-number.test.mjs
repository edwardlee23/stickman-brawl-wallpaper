// A number in the query string too long for a double (Number() gives Infinity) is clamped to
// the panel's range like any other, as the README says, instead of keeping the default: 400
// nines gave 6 fighters while 99 gave 16 (issue #543).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const big = '9'.repeat(400);

test('a very long number in the query is clamped to the top of the range (#543)', () => {
  const { cfg } = loadMain({ search: '?count=' + big + '&speed=' + big + '&volume=' + big }).game;
  assert.equal(cfg.count, 16);
  assert.equal(cfg.speed, 3);
  assert.equal(cfg.volume, 1);
});

test('a very long negative number in the query is clamped to the bottom of the range (#543)', () => {
  const { cfg } = loadMain({ search: '?count=-' + big + '&speed=-' + big + '&volume=-' + big }).game;
  assert.equal(cfg.count, 2);
  assert.equal(cfg.speed, 0.25);
  assert.equal(cfg.volume, 0);
});
