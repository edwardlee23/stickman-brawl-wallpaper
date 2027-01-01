// The entrances (#1147) under the soak test's stressor, a new round every 50 steps: no drawn body jumps, drops
// through a ledge, goes over the top of the screen or stays out past a side wall
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe } from './soak.mjs';

// Rounds that start one after another, so that the stressor's hits, grabs, ice and launches and the pointer's
// holds fall into the entrances. Nobody may jump, come down through a ledge or go over the top of the screen
for (const pick of [
  { count: 8, signature: true }, { count: 16, platforms: false, items: false }, { count: 8, drag: true }, { scale: 200, size: 'portrait', platforms: true },
  { scale: 50, size: 'landscape', platforms: true }, { count: 8, platforms: true, items: true, moving: true, styles: 'all', scale: 100, signature: false, drag: false, props: false },
]) {
  const c = matrix().find((o) => Object.entries(pick).every(([k, val]) => o[k] === val) && !o.change && o.rules === 'normal' && o.mode === 'ffa');
  test('round after round, no drawn body jumps or goes where none may: ' + c.name, () => {
    const out = [], past = new WeakMap(), cuts = new Set();
    const trace = ({ game, S, fighters }, i) => {
      for (const f of fighters) {
        const e = f.entrance;
        if (!e || !f.V || f.rag) continue;
        if (e.cut) cuts.add(f.state);
        const top = f.V.head.y - game.L.head;
        if (!e.cut && top < 0) out.push('#' + f.id + ' ' + e.kind + ' over the top by ' + -top);
        const feet = Math.max(f.V.fF.y, f.V.fB.y);
        if (e.kind === 'drop' || e.kind === 'stomp') for (const p of game.platforms) {
          if (!e.cut && f.alt === 0 && f.V.hip.x > p.x0 && f.V.hip.x < p.x1 && feet < p.y && feet < game.groundY(f.z) - 60) out.push('#' + f.id + ' drops from over a ledge');
        }
        const n = f.V.hip.x < 0 || f.V.hip.x > game.worldW ? (past.get(f) || 0) + 1 : 0;
        past.set(f, n);
        if (n > 28) out.push('#' + f.id + ' ' + e.kind + ' past the wall for ' + n + ' steps');
      }
      if (i % 50 === 0) game.newRound();
    };
    for (const seed of [1, 2, 3]) out.push(...soak(c, { seed, seconds: 40, stressRate: 8, only: ['drawn-snap', 'finite'], trace }).map((f) => describe(c, seed, f)));
    assert.deepEqual(out.slice(0, 8), []);
    assert.ok(cuts.size > 2, 'the entrances were cut short only by ' + [...cuts]);
  });
}
