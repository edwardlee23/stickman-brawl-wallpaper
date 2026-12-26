// A body thrown under a low ledge stays out of the floor (issue #908): the arc is low there (#528), and
// turning about its hip the body went up to 39 through the floor at 200% Figure size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

test('a thrown body does not go through the surface it is thrown to, however low its arc (#908)', () => {
  let throws = 0, low = 0;
  for (const seed of [1, 2]) {
    const off = Object.fromEntries(['boxing', 'muaythai', 'taekwondo', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'].map(s => ['style' + s, { value: false }]));
    const { game } = loadMain({ seed, search: '?count=6&mode=ffa', properties: { figurescale: { value: 200 }, platforms: { value: true }, ...off } });
    const seen = new Set();
    for (let i = 0; i < 60 * 240; i++) {
      game.update(1 / 60);
      for (const f of game.fighters) {
        if (f.state !== 'thrown') continue;
        if (!seen.has(f.th)) { seen.add(f.th); throws++; if (f.th.arc < 20) low++; }
        const y = game.groundY(f.z) - f.alt;
        for (const k in f.W) {
          const d = f.W[k].y + (k === 'head' ? 8 : 0) - y;
          // The step that lets go has its joints from before, and the next ones ease from there
          if (f.st > 0 && !f.ease) assert.ok(d < 3, 'seed ' + seed + ' step ' + i + ': ' + k + ' ' + d.toFixed(0) + ' under its surface');
        }
      }
    }
  }
  assert.ok(throws >= 10 && low >= 3, throws + ' throws, ' + low + ' with a low arc');
});
