// The soak test's stressor acts as the fight could: in a Boss round (issue #936) it makes none of the
// boss's challengers hit or throw another of them (issue #950).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak } from './soak.mjs';

test('the stressor makes no challenger of a boss hurt another (#950)', () => {
  const c = matrix().find((d) => d.name === '8f ledges items all 100% landscape boss ffa steady');
  let hits = 0, seen = null;
  const watch = ({ fighters }) => {
    if (fighters === seen) return;
    seen = fighters;
    for (const f of fighters) {
      const lose = f.loseHp;
      f.loseHp = function (n, by) {
        assert.ok(this.boss || by.boss, '#' + by.id + ' hurt #' + this.id);
        hits++;
        lose.call(this, n, by);
      };
    }
  };
  // On from fight to fight until enough hits are seen, eight at most
  for (let seed = 7; seed < 15 && hits <= 60; seed++) assert.deepEqual(soak(c, { seed, seconds: 40, trace: watch }), [], 'seed ' + seed);
  assert.ok(hits > 60, 'only ' + hits + ' hits in eight fights');
});
