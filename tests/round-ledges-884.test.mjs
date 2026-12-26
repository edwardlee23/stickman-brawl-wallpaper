// The first frames of a round draw the ledges where they stand (issue #884). A new round puts each
// drifted ledge back in its place, and until the next step it was drawn on the way there, up to 32
// units off, beside the fighters on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const on = { value: true };
test('a ledge put back as a round starts is drawn there, with the prop on it, before the next step too (#884)', () => {
  let moved = 0, glided = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { game, window } = loadMain({ seed, search: '?count=3&mode=ffa', properties: { platforms: on, movingplatforms: on, props: on },
      expose: `const at = () => JSON.stringify([platforms.map(p => [p.x0, p.x1, p.y]), props.map(q => [q.x, q.y])]);
        window.__in = { takeBefore, renderBetween, at }; drawScene = () => { window.__drawn = at(); };` });
    const I = window.__in, step = () => { I.takeBefore(); game.update(1 / 60); for (const f of game.fighters) f.V1 = f.V; };
    for (let i = 0; i < 200; i++) step();
    const was = I.at();
    I.renderBetween(0.5);
    if (window.__drawn !== was) glided++;   // Within a round they are drawn on the way
    game.newRound();
    if (I.at() !== was) moved++;
    for (const u of [0.25, 0.75]) { I.renderBetween(u); assert.equal(window.__drawn, I.at(), 'seed ' + seed + ' at ' + u); }
  }
  assert.ok(moved >= 5 && glided >= 5, moved + ' rounds put a ledge back, ' + glided + ' drew one on its way');
});
