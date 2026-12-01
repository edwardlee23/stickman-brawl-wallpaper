// Items resting on a floating ledge do not count toward the cap of two items on the field
// (issue #591): only fighters on that ledge pick one up, so two of them could keep any new
// item from dropping for the rest of the round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

test('two items resting on ledges do not stop a third from dropping', () => {
  const { game } = loadMain({ seed: 7, properties: { platforms: { value: true }, items: { value: true } } });
  assert.ok(game.platforms.length >= 2, 'platforms: ' + game.platforms.length);
  const z = 50;
  for (const p of game.platforms.slice(0, 2)) game.spawnItem('heart', (p.x0 + p.x1) / 2, z, game.groundY(z) - p.y).rest = true;
  for (const it of game.items) assert.ok(it.rest && it.alt > 0, 'resting on a ledge');
  // Keep everyone fighting on the floor at full health, so no round ends and nobody leaves the floor
  let most = 0;
  for (let t = 0; t < 20; t += 1 / 60) {
    for (const f of game.fighters) { f.hp = f.maxHp; f.alt = 0; f.vy = 0; }
    game.update(1 / 60);
    most = Math.max(most, game.items.length);
  }
  assert.ok(most >= 3, 'most items on the field at once: ' + most);
});
