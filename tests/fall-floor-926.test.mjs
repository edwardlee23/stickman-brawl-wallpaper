// A fall turns the body about its feet, so a leg or an arm up in a kick swung under the floor, up to 21
// deep out of a handstand (issue #926). Runs the modules in a sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const { game: G } = loadMain({ random: 0.5, look: false, properties: { platforms: { value: true } } });
const [a, b] = G.fighters, L = G.platforms[0];

for (const ledge of [false, true]) test('a body knocked down out of any strike falls onto ' + (ledge ? 'its ledge' : 'the floor') + ', not into it (#926)', () => {
  let falls = 0;
  for (const m of G.MOVES.filter((n) => !n.grab)) for (const from of [1, -1]) {
    const at = m.id + ' knocked down ' + (from > 0 ? 'from behind' : 'from the front');
    const alt = ledge ? G.groundY(60) - L.y : 0;
    const away = () => Object.assign(b, { x: 40, z: 0, alt: 0, va: 0, vx: 0, cool: 99, retarget: 99, state: 'idle' });
    a.clearMove(); a.ease = a.drawn = null; a.rot = 0;
    for (let i = 0; i < 20; i++) { away(); Object.assign(a, { x: (L.x0 + L.x1) / 2, z: 60, alt, va: 0, vx: 0, vz: 0, facing: 1, cool: 99, retarget: 99, target: null, state: 'idle' }); G.update(DT); }
    a.startMove(m, true);
    while (a.state === 'attack' && a.st < m.wind + m.act * 0.6) { away(); G.update(DT); }
    a.knockDown(from, 0.3);
    let hip = a.W.hip;
    while (a.state === 'fall' || (a.state === 'down' && a.st < 0.1)) {
      away(); G.update(DT); falls++;
      const top = G.groundY(a.z) - a.surfaceAlt();   // One knocked down out of a jump (#1092) has nothing at its own height
      if (a.state === 'fall') for (const k in a.W) assert.ok(a.W[k].y - top <= 2, at + ': ' + k + ' ' + (a.W[k].y - top).toFixed(1) + ' under the surface');
      const d = Math.hypot(a.W.hip.x - hip.x, a.W.hip.y - hip.y);
      assert.ok(d <= 16, at + ': the hip moved ' + d.toFixed(1) + ' in one step of ' + a.state);
      hip = a.W.hip;
    }
  }
  assert.ok(falls > 200, 'only ' + falls + ' steps of falling');
});
