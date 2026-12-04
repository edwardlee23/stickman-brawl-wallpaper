// Runs main.js in a sandbox with a stubbed canvas and window, then checks that an
// over-the-shoulder throw whose search for a landing ends with its arc still cutting a ledge
// lands the body with its feet on the surface under them, not 2 past a ledge's end lying on
// air (issue #634). At 200% figure size the hip starts near the top of the screen, so the arc
// is flat and a throw from a high ledge onto a lower one cuts the high ledge's corner whatever
// the search tries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load(scale = 200) {
  const { game } = loadMain({ search: '?count=4&mode=ffa', seed: 634, properties: { platforms: { value: true }, figurescale: { value: scale } } });
  // Everyone else stays out of the way, flinching on the floor at the far right
  for (const [i, f] of game.fighters.entries()) {
    Object.assign(f, { x: 900 - i * 5, z: 60, alt: 0, va: 0, vx: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 999 });
  }
  return { game, a: game.fighters[0], e: game.fighters[1] };
}

// Whether the throw's hip path, as applyGrab lays it out, passes just under a ledge top at or
// below the thrower's feet: its search ended with the arc still hitting
function arcHits(game, th, feet) {
  const ease = (u) => u * u * (3 - 2 * u);
  for (let k = 1; k <= 40; k++) {
    const u = k / 40, x = th.hx0 + (th.hx1 - th.hx0) * ease(u), y = th.hy0 + (th.hy1 - th.hy0) * ease(u) - Math.sin(Math.PI * u) * th.arc;
    if (game.platforms.some((p) => p.y >= feet - 0.5 && x >= p.x0 && x <= p.x1 && y > p.y && y < p.y + 40)) return true;
  }
  return false;
}

// A high ledge to throw from, and a lower one reaching nearly to the left wall under its left
// end; mirrored, the same at the right wall
for (const mirror of [false, true]) {
  test(`a throw from a high ledge whose arc cuts its corner lands the feet on the ledge below (#634)${mirror ? ', mirrored' : ''}`, () => {
    const { game, a, e } = load();
    const z = 60, g = game.groundY(z), worldW = game.worldW;
    const flip = (p) => (mirror ? { x0: worldW - p.x1, x1: worldW - p.x0, y: p.y } : p);
    const U = flip({ x0: 108.7, x1: 289.1, y: g - 300 }), L = flip({ x0: 36.8, x1: 226.6, y: g - 172 });
    game.platforms.length = 0; game.platforms.push(U, L);
    let hitting = 0;
    for (const dir of [1, -1]) {
      for (let x = U.x0; x <= U.x1; x += 2) {
        const alt = g - U.y;
        Object.assign(a, { x, z, alt, va: 0, vx: 0, vz: 0, facing: dir, state: 'attack', hp: 1000, rot: 0 });
        Object.assign(e, { x: x + dir * 22, z, alt, va: 0, vx: 0, vz: 0, facing: -dir, state: 'idle', hp: 1000, rot: 0 });
        a.pose = { ...e.pose }; a.W = a.joints(); e.W = e.joints();
        a.move = game.MOVES.find((m) => m.id === 'seoinage');
        a.applyGrab(e);
        assert.equal(e.state, 'thrown');
        if (arcHits(game, e.th, U.y)) hitting++;
        for (let t = 0; t < 1.3 && e.state === 'thrown'; t += 1 / 60) e.update(1 / 60);
        const at = `thrower at x ${x.toFixed(1)} facing ${dir}`;
        assert.equal(e.state, 'down', at);
        const gap = e.alt - e.surfaceAlt();
        assert.ok(gap <= 0.5, `${at}: the body lies at x ${e.x.toFixed(1)}, ${gap.toFixed(1)} above the surface under it`);
      }
    }
    // The geometry does what it is for: some throws end their search with the arc still hitting
    assert.ok(hitting > 0, 'no throw ended its search with the arc still hitting');
  });
}

// Laid with its feet at the very end of a ledge, the body's x found from the hip again on
// landing can round to just past the end, over the floor; a ledge's ends are fractions after a
// resize, so some throws onto them come down that way (#634)
test('a throw that lays the feet at a ledge end lands them on the ledge, whatever its x rounds to (#634)', () => {
  const t = load(100);
  const z = 60, g = t.game.groundY(z);
  for (let k = 0; k < 200; k++) {
    const x0 = 61 + k / 199.3, p = { x0, x1: x0 + 134.4, y: g - 120 };
    t.game.platforms.length = 0; t.game.platforms.push(p);
    for (const dir of [1, -1]) {
      // The hip lands 68 behind the thrower, and the feet past the end it throws toward
      const x = dir > 0 ? x0 + 89.3 : p.x1 - 89.3, alt = g - p.y;
      Object.assign(t.a, { x, z, alt, va: 0, vx: 0, vz: 0, facing: dir, state: 'attack', hp: 1000, rot: 0 });
      Object.assign(t.e, { x: x + dir * 22, z, alt, va: 0, vx: 0, vz: 0, facing: -dir, state: 'idle', hp: 1000, rot: 0 });
      t.a.pose = { ...t.e.pose }; t.a.W = t.a.joints(); t.e.W = t.e.joints();
      t.a.move = t.game.MOVES.find((m) => m.id === 'seoinage');
      t.a.applyGrab(t.e);
      for (let s = 0; s < 1.3 && t.e.state === 'thrown'; s += 1 / 60) t.e.update(1 / 60);
      const at = `ledge from x ${x0} facing ${dir}`;
      assert.equal(t.e.state, 'down', at);
      assert.ok(t.e.x >= p.x0 && t.e.x <= p.x1, `${at}: the body lies at x ${t.e.x}, off the ledge ${p.x0}-${p.x1}`);
      assert.ok(t.e.alt - t.e.surfaceAlt() <= 0.5, `${at}: ${(t.e.alt - t.e.surfaceAlt()).toFixed(1)} above the surface under it`);
    }
  }
});
