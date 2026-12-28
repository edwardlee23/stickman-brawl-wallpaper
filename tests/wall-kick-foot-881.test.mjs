// A wall run's flying kick lands where its foot is drawn (issue #881). While the body eased round off
// the wall, the kick struck with the foot where the finished turn would have it, up to 95 from the
// drawn one and often on the other side of the body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Every wall-run kick that hits in a fight, as it does (it lands at the end of the step, #993): how far the drawn foot is from where it hits, and
// whether it sends its target away from the kicker
function kicks(search, properties, seed, secs) {
  const { game, window } = loadMain({ search, properties, seed,
    expose: "const struck = Fighter.prototype.strike; Fighter.prototype.strike = function (...a) { window.__hit(this, ...a); return struck.apply(this, a); };" });
  const off = [];
  window.__hit = (by, e, zone, H, o, dir) => {
    if (by.move.id !== 'wallrun' || !by.V) return;
    const side = e.bodyPoint().x - by.W.hip.x;
    off.push({ foot: Math.hypot(H.x - by.V.fF.x, H.y - by.V.fF.y), back: side * o.launch.vx < 0 || side * dir < 0 });
  };
  for (let i = 0; i < 60 * secs; i++) game.update(1 / 60);
  return off;
}

test('a wall-run kick hits with the foot where it is drawn, while the body still turns too (#881)', () => {
  const on = { value: true }, big = { figurescale: { value: 200 }, platforms: on };
  const off = [...kicks('?count=6&mode=ffa', {}, 1, 240), ...kicks('?count=8&mode=ffa', big, 1, 240)];
  assert.ok(off.length > 15, off.length + ' kicks landed');
  const far = Math.max(...off.map(k => k.foot));
  assert.ok(far < 3, 'a kick landed ' + far.toFixed(0) + ' from the drawn foot');
  // A target hit behind the turning body flew back through the kicker (#907)
  assert.equal(off.filter(k => k.back).length, 0, 'of ' + off.length + ' kicks, sent toward the kicker');
});
