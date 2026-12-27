// A wall run at a fighter on the same side ledge lands its kick wherever on the ledge that fighter stands
// (issue #937). At 175% and 200% the ledge's top is at the jump ceiling, so the leap flies level along it
// with the feet at the height of the top. That counted as a landing as soon as the ledge was under the
// feet, 3 to 5 steps in, and the kicker slid on past its target without a kick. Only a leap that comes
// down onto a surface lands on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Whether a wall run by a fighter at frac from of side ledge side, counted from its wall, hits one held
// standing at frac to of it
function hits(seed, scale, side, from, to) {
  const { game } = loadMain({ search: '?count=2&mode=ffa', seed, width: 1920, height: 1080,
    properties: { figurescale: { value: scale }, platforms: { value: true } } });
  const [a, b] = game.fighters, p = game.platforms[side], z = 60;
  const stand = (f, u) => {
    const d = u * (p.x1 - p.x0);
    Object.assign(f, { x: side ? p.x1 - d : p.x0 + d, z, alt: game.groundY(z) - p.y, vx: 0, va: 0, evade: 0, cool: 9, nextMove: null });
    f.setState('idle');
  };
  game.update(1 / 60);
  stand(a, from); stand(b, to);
  a.target = b; b.target = a;
  const hp = b.hp;
  a.startMove(game.MOVE_BY.wallrun);
  for (let i = 0; i < 240 && a.move && a.move.type === 'wallrun' && b.state === 'idle'; i++) {
    stand(b, to);
    game.update(1 / 60);
  }
  return b.hp < hp;
}

for (const scale of [165, 175, 200]) {
  test('at figure size ' + scale + '% a wall run hits a fighter anywhere on the same side ledge (#937)', () => {
    for (const to of [0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) {
      let n = 0;
      for (const side of [0, 1]) for (const from of [0.02, 0.45]) for (const seed of [1, 2, 3]) n += hits(seed, scale, side, from, to);
      assert.ok(n >= 7, n + ' of 12 wall runs hit a target at ' + to * 100 + '% of the ledge');
    }
  });
}
