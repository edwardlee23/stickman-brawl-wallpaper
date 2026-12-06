// Moving platforms (#625): what lands on a drifting ledge goes with it, as a crack in it does. A
// broken prop's planks, debris chips, the substitution's log, a flame, a lightning mark and dust on
// a drifting ledge's top stay on the top, not hovering where it was or sunk into it (#673).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__m = { fx, planks, debris, dust, addFx, DEBRIS_G, get worldW() { return worldW; } };';

// A ledge that drifts on axis, wide enough to land things on, with the fighters kept off it
function onMover(axis) {
  for (let seed = 1; seed <= 40; seed++) {
    const { game, window } = loadMain({
      search: '?count=2&mode=ffa', width: 1280, height: 720, seed, expose: EXPOSE, look: false,
      properties: { platforms: { value: true }, movingplatforms: { value: true } },
    });
    const p = game.platforms.find(q => q.drift && q.drift.axis === axis && q.x1 - q.x0 > 150);
    if (!p) continue;
    for (const [i, f] of game.fighters.entries()) {
      Object.assign(f, { x: game.worldW - 20 - i * 3, z: 0, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1e6, cool: 999 });
    }
    return { game, M: window.__m, p };
  }
  assert.fail('no seed drifts a ledge on ' + axis);
}
// Where chip b of effect o is drawn at the time t: it stops where it lands, at b.tl
function chipAt(M, o, b, t) {
  const s = Math.min(t, b.tl);
  return { x: Math.min(Math.max(o.x + b.vx * s, 0), M.worldW) + (b.dx || 0), y: o.y + b.vy * s + M.DEBRIS_G * s * s + (b.dy || 0) };
}
const onTop = (p, x, y) => x >= p.x0 - 1e-6 && x <= p.x1 + 1e-6 && Math.abs(y - p.y) <= 1;

for (const axis of ['x', 'y']) {
  test('planks, chips, a log, a flame, a mark and dust on a ledge drifting on ' + axis + ' stay on its top (#673)', () => {
    const { game, M, p } = onMover(axis);
    const mid = (p.x0 + p.x1) / 2, fy = game.groundY(60);
    M.planks(mid, p.y - 14, 6, 0, fy);
    M.debris(mid, p.y - 2, 6, 0, fy);
    const chips = M.fx.slice(-2);
    M.dust(mid - 30, p.y, 5, 0, 0.8);
    const point = [M.fx[M.fx.length - 1],
      M.addFx({ type: 'log', x: mid - 40, y: p.y, dir: 1, dur: 1.2 }),
      M.addFx({ type: 'flame', x: mid + 40, y: p.y, dur: 0.7 }),
      M.addFx({ type: 'mark', x: mid + 20, y: p.y, dur: 0.6, col: '#fff' })];
    // The chips that come to rest on the top, by the effect and its chip's index
    const landing = [];
    for (const o of chips) o.bits.forEach((b, i) => { const r = chipAt(M, o, b, b.tl); if (onTop(p, r.x, r.y)) landing.push([o, i]); });
    assert.ok(landing.length >= 2, 'too few chips land on the ledge');
    const rel = point.map(o => o.x - p.x0);
    const start = { x0: p.x0, y: p.y };
    let checked = 0;
    for (let t = 0; t < 1.5; t += DT) {
      game.update(DT);
      point.forEach((o, k) => {
        if (!M.fx.includes(o)) return;
        assert.ok(Math.abs(o.y - p.y) <= 1, 'a ' + o.type + ' is ' + (o.y - p.y).toFixed(1) + ' off the top');
        assert.ok(Math.abs(o.x - p.x0 - rel[k]) <= 1, 'a ' + o.type + ' slid ' + (o.x - p.x0 - rel[k]).toFixed(1) + ' along the ledge');
        checked++;
      });
      for (const [o, i] of landing) {
        if (!M.fx.includes(o) || o.t < o.bits[i].tl) continue;
        const r = chipAt(M, o, o.bits[i], o.t);
        assert.ok(onTop(p, r.x, r.y), 'a ' + o.type + ' chip at rest at ' + r.x.toFixed(1) + ', ' + (r.y - p.y).toFixed(1) + ' off the top of the ledge at ' + p.x0.toFixed(1) + ' to ' + p.x1.toFixed(1));
        checked++;
      }
    }
    assert.ok(Math.abs(p.x0 - start.x0) + Math.abs(p.y - start.y) > 5, 'the ledge hardly drifted');
    assert.ok(checked > 100);
  });
}
