// A fighter knocked out while standing or lying on a ledge starts its ragdoll from those joints,
// with its feet on the top, under the line a point lands on (issue #641). Each point resting
// there must count as on the top, as a point under the floor does, so no foot or hand hangs
// through the ledge once the body rests. Checked at figure sizes 50%, 100% and 200%, on a
// landscape and a portrait screen, standing and lying, across each ledge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 60;
const LEDGE_SINK = 8;   // TOL.ledgeSink in tests/soak.mjs: the lying pose rests a hand 6.6 below the top

function load([width, height], scale) {
  const { game } = loadMain({
    width, height, random: mulberry32(641), look: false,
    properties: { platforms: { value: true }, figurescale: { value: scale } },
  });
  return game;
}

for (const scale of [50, 100, 200]) for (const [shape, size] of [['landscape', [1280, 720]], ['portrait', [720, 1280]]]) {
  test('a body knocked out standing or lying on a ledge rests on its top, at ' + scale + '% ' + shape + ' (#641)', () => {
    const bad = [];
    const ledges = load(size, scale).platforms.length;
    assert.ok(ledges >= 2, 'the ledges are there');
    for (let i = 0; i < ledges; i++) for (const s of [0.25, 0.5, 0.75]) for (const state of ['hit', 'down']) for (const vx of [-40, 0, 40]) {
      const game = load(size, scale);
      const [a, ...rest] = game.fighters;
      const p = game.platforms[i], z = 50;
      const x = p.x0 + (p.x1 - p.x0) * s;
      // Everyone else stays out of the way, flinching on the floor at the far side
      for (const [j, f] of rest.entries()) Object.assign(f, { x: (x < size[0] / 2 ? size[0] - 40 : 40) - j * 3, z, alt: 0, va: 0, vx: 0, vz: 0, dur: 999, cool: 999, hp: 1000 });
      for (const f of rest) { f.clearMove(); f.setState('hit'); f.dur = 999; }
      a.clearMove(); a.setState(state);
      Object.assign(a, { x, z, alt: game.groundY(z) - p.y, va: 0, vx: 0, vz: 0, dur: 999, cool: 999, hp: 0 });
      a.W = a.joints();
      a.ko(vx, -40);
      for (let t = 0; t < 16; t += DT) {
        for (const f of rest) { f.st = 0; f.cool = 999; }
        game.update(DT);
      }
      const pts = Object.entries(a.rag.pts);
      if (!pts.some(([k, o]) => o.x > p.x0 && o.x < p.x1 && Math.abs(o.y + (k === 'head' ? game.L.head : 1.5) - p.y) < 3)) continue;   // Rolled off
      for (const [k, o] of pts) {
        const r = k === 'head' ? game.L.head : 0;
        if (o.x > p.x0 && o.x < p.x1 && o.y + r - p.y > LEDGE_SINK) {
          bad.push('ledge ' + i + ' x ' + x.toFixed(0) + ' ' + state + ' vx ' + vx + ': ' + k + ' ' + (o.y + r - p.y).toFixed(1) + ' under the top');
        }
      }
    }
    assert.deepEqual(bad, []);
  });
}
