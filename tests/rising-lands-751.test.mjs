// The rising uppercut ends as its fighter starts to fall (va < 0). At large figure sizes the side
// ledges sit at the jump ceiling, so an uppercut started under one lands on it with va 0 and never
// falls: the fighter slid along the ledge in the strike pose until it ran off the end (issue #751,
// as #460 was for the slam and #245 for the plain jump). A landed uppercut must end there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// A fighter on the floor under the middle of a side ledge starts a rising uppercut at a target 20
// ahead. Returns the fighter, the ledge, and the times it was first on the ledge and the move ended
function rise(scale, width, height) {
  const properties = { platforms: { value: true }, figurescale: { value: scale } };
  const { game } = loadMain({ seed: 460, width, height, properties });
  const [a, e] = game.fighters, p = game.platforms[0], x = (p.x0 + p.x1) / 2;
  const held = { z: 60, alt: 0, va: 0, vx: 0, vz: 0, st: 0, cool: 999, hp: 1000, retarget: 999 };
  Object.assign(e, held, { x: x + 20, state: 'block', dur: 999, target: a });
  Object.assign(a, held, { x, state: 'idle', facing: 1, target: e });
  a.W = a.joints(); e.W = e.joints();
  a.startMove(game.SUPER.find(m => m.type === 'rising'));
  let landed = null;
  for (let t = DT; t < 2; t += DT) {
    game.update(DT);
    if (landed === null && a.alt > 0 && !a.aloft()) landed = t;
    if (a.state !== 'attack') return { a, p, landed, ended: t };
  }
  return { a, p, landed, ended: Infinity };
}

for (const [scale, width, height] of [[174, 1280, 720], [174, 2560, 1080], [200, 1280, 720], [200, 2560, 1080]]) {
  test(`a rising uppercut that lands on a side ledge ends there, at ${scale}% in ${width}x${height} (#751)`, () => {
    const { a, p, landed, ended } = rise(scale, width, height);
    assert.ok(landed !== null, 'it never landed on the ledge');
    assert.ok(ended - landed <= 0.1, `it ended ${(ended - landed).toFixed(2)} s after it landed`);
    assert.equal(a.state, 'idle');
    assert.ok(!a.aloft() && a.alt > 0 && a.x > p.x0 && a.x < p.x1, `not standing on the ledge: x ${a.x}, altitude ${a.alt}`);
  });
}

test('at 100% a rising uppercut under a side ledge still ends in the air as it starts to fall (#751)', () => {
  const { a, landed } = rise(100, 1280, 720);
  assert.equal(landed, null);
  assert.equal(a.state, 'air');
  assert.ok(a.va < 0 && a.va > -40, 'ended at va ' + a.va);
});
