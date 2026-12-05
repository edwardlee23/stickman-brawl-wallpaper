// Runs main.js in a sandbox with a stubbed canvas and window, then checks that a body knocked
// out upward from the floor under a floating ledge rises into it without being snapped to the
// ledge's end by ragCorners and flung across the screen (issue #527), and that one that comes to
// rest on the top leaves no knee or foot hanging under it (issue #647).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function load() {
  // A seeded generator (an LCG), set before main.js runs, so every run is the same
  const { game } = loadMain({ search: '?count=4&mode=ffa', look: false, properties: { platforms: { value: true } } });
  // Everyone but the fighter under test stays out of the way, flinching on the floor at the far right
  for (const [i, f] of game.fighters.entries()) {
    Object.assign(f, { x: 1200 - i * 5, z: 60, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 999 });
  }
  return { game, a: game.fighters[0] };
}

test('a body knocked out upward under a ledge does not jump to the ledge end', () => {
  const bad = [];
  const ledges = load().game.platforms.length;
  assert.ok(ledges > 0, 'no platforms');
  for (let i = 0; i < ledges; i++) for (const s of [0.02, 0.1, 0.3, 0.5, 0.7, 0.86, 0.98]) {
    for (const vy of [-566, -750, -950]) for (const vx of [-400, 0, 400]) {
      const { game, a } = load();
      const p = game.platforms[i];
      Object.assign(a, { x: p.x0 + (p.x1 - p.x0) * s, z: 60, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999 });
      a.W = a.joints(); a.hp = 0; a.ko(vx, vy);
      let worst = 0, prev = { ...a.rag.pts.hip };
      for (let t = 0; t < 3; t += 1 / 60) {
        game.update(1 / 60);
        const h = a.rag.pts.hip;
        worst = Math.max(worst, Math.hypot(h.x - prev.x, h.y - prev.y));
        prev = { x: h.x, y: h.y };
      }
      if (worst > 15) bad.push(`ledge ${i} x ${(p.x0 + (p.x1 - p.x0) * s).toFixed(0)} vx ${vx} vy ${vy}: hip moved ${worst.toFixed(1)} px in one step`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a body that rises through a ledge and rests on its top hangs no point under it', () => {
  const bad = [];
  let rested = 0;
  const ledges = load().game.platforms.length;
  for (let i = 0; i < ledges; i++) for (const s of [0.02, 0.1, 0.5, 0.9, 0.98]) {
    for (const vy of [-566, -650, -750]) for (const vx of [-200, 0, 200]) {
      const { game, a } = load();
      const p = game.platforms[i];
      Object.assign(a, { x: p.x0 + (p.x1 - p.x0) * s, z: 60, alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999 });
      a.W = a.joints(); a.hp = 0; a.ko(vx, vy);
      for (let t = 0; t < 5; t += 1 / 60) game.update(1 / 60);
      if (a.rag.v >= 5) continue;                 // Still moving: not resting anywhere yet
      const L = game.L, pts = Object.entries(a.rag.pts);
      for (const q of game.platforms) {
        // Resting on this ledge: a point lies on its top inside its span
        if (!pts.some(([k, o]) => o.x > q.x0 && o.x < q.x1 && Math.abs(o.y + (k === 'head' ? L.head : 1.5) - q.y) <= 3)) continue;
        rested++;
        for (const [k, o] of pts) {
          const d = o.y + (k === 'head' ? L.head : 0) - q.y;
          if (o.x > q.x0 + 1 && o.x < q.x1 - 1 && d > 8 && d < 40) bad.push(`ledge ${i} x ${a.x.toFixed(0)} vx ${vx} vy ${vy}: ${k} ${d.toFixed(1)} under the top`);
        }
      }
    }
  }
  assert.ok(rested > 0, 'no body came to rest on a ledge');
  assert.deepEqual(bad, []);
});
