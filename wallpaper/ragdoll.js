// Ragdoll: the verlet body a knockout turns a fighter into (issue #620)
import { L } from './skeleton.js';
import { worldW } from './world.js';
import { ragPlatform, ragCorners, ragFree } from './platforms.js';

// ---------- ragdoll ----------
const BONES = [['hip', 'sh'], ['sh', 'head'], ['sh', 'eB'], ['eB', 'hB'], ['sh', 'eF'], ['eF', 'hF'],
  ['hip', 'kB'], ['kB', 'fB'], ['hip', 'kF'], ['kF', 'fF'], ['hip', 'head']];
const RAG_H = 1 / 120;
const UPPER = { head: 1, sh: 1, eB: 0.9, hB: 0.9, eF: 0.9, hF: 0.9, hip: 0.6, kB: 0.35, kF: 0.35, fB: 0.2, fF: 0.2 };
function makeRag(J, vx, vy) {
  const pts = {};
  for (const k in J) {
    const f = UPPER[k];
    pts[k] = { x: J[k].x, y: J[k].y, px: J[k].x - vx * f * RAG_H, py: J[k].y - vy * f * RAG_H };
  }
  const bones = BONES.map(([a, b]) => [a, b, Math.hypot(J[a].x - J[b].x, J[a].y - J[b].y)]);
  return { pts, bones, acc: 0, age: 0 };
}
// The points a ragdoll is drawn at: each moved on by the share of a step its clock has run
// past the last one, at the speed of that step (issue #495). A step of the fight is exactly two
// ragdoll steps since #619, so in the wallpaper nothing is ever left on that clock and these are
// the points as they are; in slow motion and at a low Speed, renderBetween() (main.js) draws the
// body on the way between steps.
function ragView(r) {
  const a = r.acc / RAG_H, p = r.pts, v = r.view || (r.view = {});
  for (const k in p) {
    const o = p[k], q = v[k] || (v[k] = { x: 0, y: 0 });
    q.x = o.x + (o.x - o.px) * a; q.y = o.y + (o.y - o.py) * a;
  }
  return v;
}
function stepRag(r, gy) {
  const p = r.pts;
  for (const k in p) {
    const o = p[k];
    const vx = (o.x - o.px) * 0.998, vy = (o.y - o.py) * 0.998;
    o.px = o.x; o.py = o.y;
    o.sx = o.x; o.sy = o.y;                      // Place before this step, for platforms
    o.x += vx; o.y += vy + 900 * RAG_H * RAG_H;
  }
  ragFree(r);
  for (let it = 0; it < 6; it++) {
    for (const [a, b, len] of r.bones) {
      const A = p[a], B = p[b];
      let dx = B.x - A.x, dy = B.y - A.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const k = (d - len) / d * 0.5;
      dx *= k; dy *= k;
      A.x += dx; A.y += dy; B.x -= dx; B.y -= dy;
    }
    for (const k in p) {
      const o = p[k];
      const fl = gy - (k === 'head' ? L.head : 1.5);
      if (o.y > fl) {
        const vy = o.y - o.py, vx = o.x - o.px;
        o.y = fl; o.py = fl + vy * 0.3; o.px = o.x - vx * 0.75;
      }
      ragPlatform(o, k, r.free);
      // The head is drawn as a circle round its point, so it stops its radius short (issue #265)
      const m = k === 'head' ? L.head : 4;
      if (o.y < m) { const vy = o.y - o.py; o.y = m; o.py = m + vy * 0.5; }
      if (o.x < m || o.x > worldW - m) {
        const vx = o.x - o.px, w = o.x < m ? m : worldW - m;
        o.x = w; o.px = w + vx * 0.5;          // Bounce off the wall
      }
    }
    ragCorners(r);
  }
  // The fastest point's speed, so a body still moving is not stopped
  let v = 0;
  for (const k in p) v = Math.max(v, Math.abs(p[k].x - p[k].px) + Math.abs(p[k].y - p[k].py));
  r.v = v / RAG_H;
}

export { RAG_H, makeRag, ragView, stepRag };
