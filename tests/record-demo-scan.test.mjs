// Pins the demo recorder's --scan counting and its fixed clock (issue #395): a scan counts
// move starts, not frames, and only attacks; the page is given the seed as ?seed= (#619), so
// the seed named in a commit message records that fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fixedClock, countMoveStyles, pageQuery } from '../scripts/record-demo.mjs';

test('a scan counts each move start once, and only attacks (#395)', () => {
  const kick = { style: 'taekwondo' }, bolt = { style: 'magic' }, jab = { style: 'boxing' };
  // Frame by frame: fighter 0 holds one kick for four frames; fighter 1 has a jab
  // queued while idle, then casts one bolt over two frames
  const script = [
    [null, null], [null, null], [['attack', kick], ['idle', jab]], [['attack', kick], ['idle', jab]],
    [['attack', kick], ['idle', jab]], [['attack', kick], null], [null, null],
    [null, ['attack', bolt]], [null, ['attack', bolt]], [null, null],
  ];
  let i = -1;
  const advance = ms => { assert.equal(ms, 50); i++; };
  const fighters = () => script[i].map(s => (s ? { state: s[0], move: s[1] } : { state: 'idle', move: null }));
  const counts = countMoveStyles(advance, fighters, script.length, 20);
  assert.equal(i, 9, 'advanced once per frame');
  assert.deepEqual(counts, { taekwondo: 1, magic: 1 });
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 2);
});

// The recorder passes its seed to the page as ?seed=, which main.js seeds its fight with (#619)
test('the recorder passes its seed to the page as ?seed= (#395, #619)', () => {
  assert.equal(pageQuery('?count=6&mode=ffa&sound=0', 28), '?count=6&mode=ffa&sound=0&seed=28');
  assert.equal(pageQuery('', 4294967295), '?seed=4294967295');
  assert.notEqual(pageQuery('?count=2', 28), pageQuery('?count=2', 29));
});

test('the fixed clock leaves Math.random alone: main.js does not use it (#619)', () => {
  const context = vm.createContext({ performance: {} });
  context.window = context;
  const before = vm.runInContext('Math.random', context);
  vm.runInContext(fixedClock(), context);
  assert.equal(vm.runInContext('Math.random', context), before);
});

test('the seeded clock only moves when the recorder advances it (#395)', () => {
  const context = vm.createContext({ performance: {} });
  context.window = context;
  vm.runInContext(fixedClock(), context);
  const seen = [];
  context.requestAnimationFrame(t => seen.push(t));
  assert.equal(context.performance.now(), 1000);
  context.__advance(50);
  assert.deepEqual(seen, [1050]);
  assert.equal(context.performance.now(), 1050);
});
