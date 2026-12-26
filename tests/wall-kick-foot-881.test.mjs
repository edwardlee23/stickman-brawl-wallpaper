// A wall run's flying kick lands where its foot is drawn (issue #881). While the body eased round off
// the wall, the kick struck with the foot where the finished turn would have it, up to 95 from the
// drawn one and often on the other side of the body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Every wall-run kick that lands in a fight: how far the drawn foot is from where it hits
function kicks(search, properties, seed, secs) {
  const { game, window } = loadMain({ search, properties, seed,
    expose: "const took = Fighter.prototype.takeHit; Fighter.prototype.takeHit = function (...a) { window.__hit(...a); return took.apply(this, a); };" });
  const off = [];
  window.__hit = (by, m, zone, H) => { if (m.id === 'wallrun' && by.V) off.push(Math.hypot(H.x - by.V.fF.x, H.y - by.V.fF.y)); };
  for (let i = 0; i < 60 * secs; i++) game.update(1 / 60);
  return off;
}

test('a wall-run kick hits with the foot where it is drawn, while the body still turns too (#881)', () => {
  const on = { value: true }, big = { figurescale: { value: 200 }, platforms: on };
  const off = [...kicks('?count=6&mode=ffa', {}, 1, 240), ...kicks('?count=8&mode=ffa', big, 1, 240)];
  assert.ok(off.length > 15, off.length + ' kicks landed');
  assert.ok(Math.max(...off) < 3, 'a kick landed ' + Math.max(...off).toFixed(0) + ' from the drawn foot');
});
