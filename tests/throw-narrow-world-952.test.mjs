// A side ledge at a large Figure size on an ultrawide screen turned upright is shorter than a lying
// body, and the world so narrow that no place beside it is inside the walls and clear of the other side
// ledge (issue #952). A throw then slammed its victim down on air, and a body knocked down on the ledge
// was slid onto the other side ledge and back, step after step. Runs the modules in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, Z = 60;

function load(scale, width = 1440, height = 3440) {
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', seed: 952, width, height, expose: 'window.__fx = fx;',
    properties: { platforms: { value: true }, figurescale: { value: scale } } });
  const [a, b] = game.fighters;
  assert.equal(game.platforms.length, 2);
  // Every place on the two side ledges, facing both ways
  const spots = game.platforms.flatMap(p => [1, -1].flatMap(facing =>
    Array.from({ length: Math.floor(p.x1 - Math.max(14, p.x0)) }, (_, i) => ({ p, facing, x: Math.max(14, p.x0) + 0.5 + i }))));
  const stand = (f, x, p, facing) => {
    f.clearMove(); f.ease = f.drawn = null;
    Object.assign(f, { x, z: Z, alt: p ? game.groundY(Z) - p.y : 0, va: 0, vx: 0, vz: 0, facing, rot: 0, hp: 1000, cool: 99, retarget: 99 });
    f.setState('idle'); f.W = f.joints();
  };
  return { game, window, a, b, spots, stand };
}

// 185% is about the largest size with side ledges in an upright ultrawide window (#1038).
// 600x1400 at 175%: the one place inside the walls beside the left ledge is over the right one
for (const [scale, width, height] of [[165], [175], [185], [175, 600, 1400]]) {
  const at = scale + '%' + (width ? ' in ' + width + 'x' + height : '');
  test('a throw off a short side ledge lands on a surface at ' + at + ' (#952)', () => {
    const { game, window, a, b, spots, stand } = load(scale, width, height);
    for (const { p, facing, x } of spots) {
      stand(a, x, p, facing); stand(b, x + facing * 22, p, -facing);
      a.move = game.MOVE_BY.seoinage; a.applyGrab(b); a.clearMove();
      const hx = b.th.hx1, y = b.th.hy1 + 5, where = 'thrower at ' + x.toFixed(1) + ' facing ' + facing + ': ';
      const on = (x, y) => Math.abs(y - game.groundY(Z)) < 0.6 || game.platforms.some(q => x >= q.x0 && x <= q.x1 && Math.abs(q.y - y) < 0.6);
      assert.ok(hx >= 40 && hx <= game.worldW - 40, where + 'the hip lands at ' + hx.toFixed(1) + ' of ' + game.worldW.toFixed(1));
      assert.ok(on(hx, y), where + 'the hip lands on air at ' + hx.toFixed(1) + ', ' + y.toFixed(1));
      window.__fx.length = 0;
      for (let i = 0; i < 60 && b.state === 'thrown'; i++) b.update(DT);
      assert.equal(b.state, 'down');
      const c = window.__fx.find(o => o.type === 'crack' && o.kind === 'ground');
      assert.ok(c && on(c.x, c.y), where + 'the crack is on air');
    }
  });
}

for (const scale of [165, 175, 185]) test('a body knocked down on a short side ledge falls off it, not over to the other at ' + scale + '% (#952)', () => {
  const count = load(scale).spots.length;
  let world;
  for (let k = 0; k < count; k++) for (const dir of [1, -1]) for (const lying of [false, true]) {
    if (k % 15 === 0 && dir > 0 && !lying) world = load(scale);   // Anew before its round is over: a round puts in new fighters
    const { game, a, b, spots, stand } = world, { p, facing, x } = spots[k];
    const far = game.platforms[1].x0 - game.platforms[0].x1;   // The gap between the two
    stand(a, game.worldW / 2, null, 1); a.setState('hit'); a.dur = 99;
    stand(b, x, p, facing);
    b.knockDown(dir, 0.25);
    if (lying) { b.st = b.dur; }
    const where = (lying ? 'lying, ' : '') + 'knocked ' + dir + ' at ' + x.toFixed(1) + ' facing ' + facing + ': ';
    for (let i = 0; i < 60; i++) {
      const was = b.x;
      game.update(DT);
      // The walls move one laid down across a wall further
      if (!lying) assert.ok(Math.abs(b.x - was) < far, where + 'step ' + i + ' took it from ' + was.toFixed(1) + ' to ' + b.x.toFixed(1));
    }
    assert.ok(game.fighters.includes(b), where + 'its round is over');
    assert.equal(b.alt, 0, where + 'it is still up after 1 s');
  }
});
