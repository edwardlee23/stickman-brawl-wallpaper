// Ragdoll: the verlet body a knockout turns a fighter into (issue #620)
import { clamp } from './util.js';
import { L } from './skeleton.js';
import { worldW } from './world.js';
import { ragPlatform, ragCorners, ragFree } from './platforms.js';

// ---------- ragdoll ----------
// Each bone with the skeleton's length, one to a joint after the one it hangs from; the last holds the neck straight
const BONES = [['hip', 'sh', L.torso], ['sh', 'head', L.neck + L.head], ['sh', 'eB', L.uarm], ['eB', 'hB', L.farm],
  ['sh', 'eF', L.uarm], ['eF', 'hF', L.farm], ['hip', 'kB', L.thigh], ['kB', 'fB', L.shin],
  ['hip', 'kF', L.thigh], ['kF', 'fF', L.shin], ['hip', 'head', L.torso + L.neck + L.head]];
const RAG_H = 1 / 120;
const DRAW_IN = 0.1;  // Seconds the drawn body takes to come onto its ragdoll: as long as a drawn turn (TURN_VIEW, motion.js)
const UNFOLD = 10;   // Steps a body knocked out as it turns round takes to unfold: about as long as the turn (EASE_ELSE, ease.js)
const UPPER = { head: 1, sh: 1, eB: 0.9, hB: 0.9, eF: 0.9, hF: 0.9, hip: 0.6, kB: 0.35, kF: 0.35, fB: 0.2, fF: 0.2 };
function makeRag(J, vx, vy) {
  const pts = {};
  for (const k in J) {
    const f = UPPER[k];
    pts[k] = { x: J[k].x, y: J[k].y, px: J[k].x - vx * f * RAG_H, py: J[k].y - vy * f * RAG_H };
  }
  return { pts, bones: BONES.map((b) => [...b]), acc: 0, age: 0, unfold: unfolding(J) };
}
// A body turning round is seen partly from ahead: its joints are nearer to its hip along x than
// the bones are long, down to all on one line. A ragdoll made then unfolds to the skeleton's
// lengths over UNFOLD steps, each bone at its height out to the side it leans to, and in from a side
// wall it would reach past (#829). As { J, to, left }: the joints it starts from, how far each has
// to go along x, and the steps left. Null for joints that have the lengths already.
function unfolding(J) {
  const at = {}, to = { hip: 0 };
  let short = false, lo = -Infinity, hi = Infinity;
  for (const [a, b, len] of BONES) {
    const dx = J[b].x - J[a].x, dy = J[b].y - J[a].y;
    if (Math.abs(Math.hypot(dx, dy) - len) > 0.01) short = true;
    if (b in to) continue;                       // The neck's bone, with its head placed already
    to[b] = to[a] + (dx < 0 ? -1 : 1) * Math.sqrt(Math.max(0, len * len - dy * dy)) - dx;
  }
  if (!short) return null;
  for (const k in J) {
    const m = k === 'head' ? L.head : 4, x = J[k].x + to[k];
    at[k] = { x: J[k].x, y: J[k].y };
    lo = Math.max(lo, m - x); hi = Math.min(hi, worldW - m - x);
  }
  for (const k in to) to[k] += clamp(0, lo, hi);
  return { J: at, to, left: UNFOLD };
}
// One step of it: each point is moved on its way with the place it had, so it gains no speed, and
// each bone is as long as it is between the joints that far on their way
function unfoldStep(r) {
  const { J, to } = r.unfold, u = 1 - --r.unfold.left / UNFOLD;
  for (const k in to) { const m = to[k] / UNFOLD; r.pts[k].x += m; r.pts[k].px += m; }
  BONES.forEach(([a, b, len], i) => {
    r.bones[i][2] = u < 1 ? Math.hypot(J[b].x - J[a].x + (to[b] - to[a]) * u, J[b].y - J[a].y) : len;
  });
  if (u >= 1) r.unfold = null;
}
// Has ragdoll r drawn from the joints V its body was drawn at, coming onto its points over DRAW_IN: a body
// knocked out in the middle of a drawn turn was mirrored at once (#962). Only the picture starts there: the
// points break props and land on ledges, so they start from the game's joints, as the fight sees none of V
function drawFrom(r, V) {
  r.from = {};
  for (const k in V) r.from[k] = { x: V[k].x - r.pts[k].x, y: V[k].y - r.pts[k].y };
}
// The points a ragdoll is drawn at: each off by what is left of where it was drawn from, and moved on by
// the share of a step its clock has run past the last one, at the speed of that step (issue #495). A step of the fight is exactly two
// ragdoll steps since #619, so in the wallpaper nothing is ever left on that clock and these are
// the points as they are; in slow motion and at a low Speed, renderBetween() (main.js) draws the
// body on the way between steps.
function ragView(r) {
  const a = r.acc / RAG_H, left = r.from ? Math.max(0, 1 - r.age / DRAW_IN) : 0, p = r.pts, v = r.view || (r.view = {});
  for (const k in p) {
    const o = p[k], q = v[k] || (v[k] = { x: 0, y: 0 });
    q.x = o.x + (o.x - o.px) * a; q.y = o.y + (o.y - o.py) * a;
    if (left) { q.x += r.from[k].x * left; q.y += r.from[k].y * left; }
  }
  return v;
}
function stepRag(r, gy) {
  const p = r.pts;
  if (r.unfold) unfoldStep(r);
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

// Pushes the points of r within R of x, y away from it, harder the closer they are, and up (a click, a bomb)
function pushRag(r, x, y, R) {
  for (const o of Object.values(r.pts)) {
    const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1;
    if (d >= R) continue;
    const v = 300 + 600 * (1 - d / R);
    o.px = o.x - dx / d * v * RAG_H; o.py = o.y - (dy / d * v - 250) * RAG_H;
  }
  r.age = Math.min(r.age, 3.5);   // A body at rest simulates again
}

export { RAG_H, pushRag, makeRag, drawFrom, ragView, stepRag };
