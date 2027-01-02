// Surfaces: the floor, the walls and the floating platforms, moving ones included (issue #620)
import { cfg } from './config.js';
import { clamp, rand } from './util.js';
import { L, DOWN, fk } from './skeleton.js';
import { ctx, worldW, floorTop, G, groundY, FIG_TOP, fighters, fx } from './world.js';
import { DEBRIS_G } from './fx.js';
import { items } from './items.js';
import { props } from './props.js';
import { lineInk } from './render.js';
import { endEntrances } from './entrance.js';

// ---------- Surfaces ----------
// What a point stands on, and where that surface ends (issue #627). The floor and each floating
// ledge are surfaces. The floor's top is at groundY(z), so it depends on depth, and it spans the
// side walls, WALL to worldW - WALL; a ledge's top is at one screen height y at every depth, and
// it spans x0..x1 (FLOOR, or null, stands for the floor wherever a surface is taken). Standing,
// landing and placing go through the functions in this section, for fighters, specials, items,
// ragdolls, debris, cracks, puffs and shadows alike: no code outside it reads a ledge's ends or
// height, the list of ledges, or the wall margin, so a rule fixed here holds for every move.
//
// Optional thin floating ledges (setting "Floating platforms", off by default). A platform is
// a span x0..x1 at the screen height y; a fighter stands on it with its feet at y whatever its
// depth, so its altitude there is groundY(z) - y. No top is higher on screen than FIG_TOP, so
// heads stay on screen. At large figure sizes the two side ledges sit lower, down to about 30 above
// the back of the floor at 200% (FIG_TOP, with floorTop near 140), so they always fit; the higher
// middle one is left out when it does not. add() keeps a ledge at least 25 above the back of the
// floor, a margin no figure size from 50 to 200% comes down to. The middle one also needs a world
// at least 700 wide, so a narrow world has only the two side ledges, whether a large figure size
// or the screen's shape (5:4, portrait) makes it narrow. A world under about 122 wide has none: its
// side ledges would end too near the wall for a body to lean there (#1038).
const WALL = 14;                 // How close to a side wall a fighter's x comes
const FLOOR = { floor: true };   // The floor, as a surface
const isFloor = s => !s || s.floor;
let platforms = [];
function layoutPlatforms() {
  endEntrances();   // Else one that drops in could come down through a ledge laid out under it (#1147)
  const old = platforms;
  platforms = [];
  // A body at rest simulates again, so it falls if its platform moved or went away
  for (const f of fighters) if (f.rag) f.rag.age = Math.min(f.rag.age, 3.5);
  for (const it of items) if (it.alt > 0) it.rest = false;   // An item on a platform falls again too
  if (cfg.platforms) {
    // bx0, bx1, by: where the ledge is laid out; ox, oy: how far it has drifted from there (#625); was: its top before the step (#820)
    const add = (a, b, y) => { if (y >= FIG_TOP && y <= floorTop - 25) platforms.push({ x0: worldW * a, x1: worldW * b, y, bx0: worldW * a, bx1: worldW * b, by: y, was: y, ox: 0, oy: 0, drift: null }); };
    const low = Math.max(FIG_TOP, floorTop - 60);
    // Left out where a body at its inner end that leans to the wall, in a throw say, would have its
    // whole head past the wall: a ledge nobody can bend on is no place to fight (#1038)
    if (worldW * 0.32 >= L.torso + L.neck) { add(0.1, 0.32, low); add(0.68, 0.9, low); }
    if (worldW >= 700) add(0.4, 0.6, floorTop - 125);
  }
  // A drifting ledge drifts on over the new layout, from where its drift has it now, and one that
  // stopped away from its place stays there (#756); ledges turned on with Moving platforms on
  // start drifting (#625)
  platforms.forEach((p, i) => { if (old[i]) redrift(p, old[i]); });
  if (cfg.moving && !platforms.some(p => p.drift)) pickDrifts();
  // A throw onto a ledge goes on to that ledge as it is laid out now, which carries its landing (#885);
  // relandThrows() then looks at where it lands
  for (const f of fighters) if (f.th && f.th.on) f.th.on = platforms[old.indexOf(f.th.on)] ?? null;
  // A crack in a ledge that moved or went away would be drawn on air, so it goes with the ledge
  // (issue #541). A drifting ledge laid out again where it was comes back off by float error
  // (redrift), so a ledge within a millionth of a unit of the old one has not moved (#675).
  const same = (a, b) => Math.abs(a - b) <= 1e-6;
  const gone = old.filter(p => !platforms.some(q => same(q.x0, p.x0) && same(q.x1, p.x1) && same(q.y, p.y)));
  for (let i = fx.length - 1; i >= 0; i--) {
    const o = fx[i], on = (ps, tol) => ps.some(p => onTopOf(p, o.x, o.y, tol));
    if (o.type === 'crack' && o.kind === 'ground' && on(gone, 0.5)) fx.splice(i, 1);
    // What else lay on a ledge goes too, unless one is still under it (#961)
    else if (LIES.has(o.type) && on(old, 1) && !on(platforms, 1)) fx.splice(i, 1);
  }
}
// Whether the point x, y is on the top of ledge p, give or take tol
const onTopOf = (p, x, y, tol) => x >= p.x0 && x <= p.x1 && Math.abs(y - p.y) <= tol;
// After a new layout, once a resize has moved the effects: no chip or plank is left to rest on air
// (#961). One bound for its floor or for a ledge still there goes on as it was; of the others, what
// had landed goes, and what is still falling falls on from where it is to the surface below. A
// lightning mark is drawn on the surface now under it, where its bolt will fall (boltEnd).
function settleFx() {
  for (const o of fx) {
    if (o.type === 'mark') o.y = topY(surfaceUnder(o.x, o.z, -Infinity), o.z);
    if (o.type !== 'debris' && o.type !== 'planks') continue;
    const held = (x, y) => y >= o.fy - 1 || platforms.some(p => onTopOf(p, x, y, 1));
    // The chips changed are copied, as a knockout replay's record may share them (carryLedge)
    o.bits = o.bits.filter(b => o.t < b.tl || chipRests(o, b, held)).map(b => (chipRests(o, b, held) ? b
      : { ...b, tl: chipLand(o.x + (b.dx || 0), o.y + (b.dy || 0), b.vx, b.vy, o.fy, o.t) }));
  }
}
// After a new layout, once a resize has moved the bodies: each throw under way lands on its ledge if that
// is still under its landing place, else on the highest surface there now that is no higher (#905). The
// body is kept whole on a ledge as applyGrab() lays it; one too short for it lets it go on to the floor
function relandThrows() {
  for (const f of fighters) {
    const th = f.th;
    if (!th) continue;
    let s = th.on && fits(th.on, th.hx1) ? th.on : surfaceUnder(th.hx1, f.z, groundY(f.z) - f.alt);
    if (!isFloor(s)) {
      const lie = f.facing * th.lie, x = placeOn(s, th.hx1 + lie, 0.5) - lie;
      if (fits(s, x)) th.hx1 = x; else s = FLOOR;
    }
    th.on = isFloor(s) ? null : s;
    f.alt = groundY(f.z) - topY(s, f.z); th.hy1 = topY(s, f.z) - 5;
  }
}
// The platform whose top is at the screen height feet (within half a unit) under x, or null
function platformAt(x, feet) {
  for (const p of platforms) if (x >= p.x0 && x <= p.x1 && Math.abs(p.y - feet) <= 0.5) return p;
  return null;
}
// The ledge whose top b (a fighter or an item: x, z and alt) stands on, or null on the floor or in the air
function ledgeOf(b) {
  return b.alt > 0 ? platformAt(b.x, groundY(b.z) - b.alt) : null;
}
// The surface b stands on: its ledge, or else the floor
function surfaceOf(b) {
  return ledgeOf(b) || FLOOR;
}
// The surface a point at x and depth z, with its feet at the screen height feet, stands on or
// would land on: the highest ledge top under x at or below feet (within half a unit), or the floor
function surfaceUnder(x, z, feet) {
  let s = FLOOR, h = 0;
  for (const p of platforms) {
    if (x >= p.x0 && x <= p.x1 && p.y >= feet - 0.5 && groundY(z) - p.y > h) { h = groundY(z) - p.y; s = p; }
  }
  return s;
}
// The screen height of surface s's top at depth z
function topY(s, z) {
  return isFloor(s) ? groundY(z) : s.y;
}
// Altitude at depth z of the surface under x for feet at the screen height feet (surfaceUnder):
// a ledge top's, or 0 for the floor
function platformAlt(x, z, feet) {
  return groundY(z) - topY(surfaceUnder(x, z, feet), z);
}
// The same for a body held by its hip, tumbling or dragged. A ledge shorter than the lying hip is from
// the feet (a side ledge at large figure sizes on a portrait screen) does not catch it: lying on it, the
// body slides off an end at once (offLedge, #633), and with a side wall beside the other end that took
// the hip across the whole ledge in one step, past a body length (#625). It falls past to the floor instead.
function catchAlt(x, z, feet) {
  const base = platformAlt(x, z, feet);
  if (base > 0) { const [a, b] = span(surfaceUnder(x, z, feet)); if (b - a < -fk(DOWN).hip.y) return 0; }
  return base;
}
// Whether b is in the air: above the floor or, with ledges, above the top it would stand on
function inAir(b) {
  return platforms.length ? b.alt > platformAlt(b.x, b.z, groundY(b.z) - b.alt) + 0.5 : b.alt > 0;
}
// The stretch of surface s a fighter's x can be on, inside the walls
function span(s) {
  return isFloor(s) ? [WALL, worldW - WALL] : [Math.max(WALL, s.x0), Math.min(worldW - WALL, s.x1)];
}
// Whether x is on surface s, at least m in from its ends; off the end of a ledge is in mid-air,
// off the floor's is in a wall
function fits(s, x, m = 0) {
  const [a, b] = span(s);
  return x >= a + m && x <= b - m;
}
// x brought onto surface s, at least m in from its ends
function placeOn(s, x, m = 0) {
  const [a, b] = span(s);
  return clamp(x, a + m, b - m);
}
// Speed vx of something at x on ledge s held so that this step ends on the ledge, not past its
// end in mid-air (#344, #383, #505); on the floor it is left as it is, the walls stop it
function stopAtEnds(s, x, vx, dt) {
  return isFloor(s) ? vx : clamp(vx, (s.x0 - x) / dt, (s.x1 - x) / dt);
}
// Whether x is at a side wall
function atWall(x) {
  return x <= WALL || x >= worldW - WALL;
}
// The lowest ledge top above the screen height feet (by more than half a unit) over x, or over
// the stretch between xa and xb: the first one a body there going up meets. -Infinity when none.
function ceilingOver(feet, xa, xb) {
  let y = -Infinity;
  for (const p of platforms) {
    const over = xb === undefined ? xa >= p.x0 && xa <= p.x1 : p.x1 > Math.min(xa, xb) && p.x0 < Math.max(xa, xb);
    if (over && p.y < feet - 0.5) y = Math.max(y, p.y);
  }
  return y;
}
// How much room there is from the height feet up to the ledges over it, for what is half wide to either side of x. One beside it counts
// too, slope higher for each unit it is off, so that what moves along gets lower on its way there and not all at once (#1137)
function roomUnder(feet, x, half, slope) {
  return Math.min(...platforms.filter(p => p.y < feet - 0.5)
    .map(p => feet - p.y + slope * Math.max(0, p.x0 - x - half, x - p.x1 - half)));
}
// Whether the point x, y is inside a ledge at or below the screen height feet: less than 40 under
// its top, where a body thrown onto it would come down through it (#528)
function inLedge(x, y, feet) {
  return platforms.some(p => p.y >= feet - 0.5 && x >= p.x0 && x <= p.x1 && y > p.y && y < p.y + 40);
}
// Where the segment from A to B first crosses a platform top going down, as { x, y }, or null.
// Shots and beams coming down stop at a platform, as lightning and landing fighters do; from
// below they pass up through it, as fighters jump up through it (issue #217). With a margin m,
// each platform counts as m longer at both ends (shorter for a negative m), for a reach model
// that takes a line grazing an end as stopped there, or as passing it (#626). For a shot in flight
// (flying), whose step starts after the ledges moved, a top that came up past A in this step counts
// too, met at A: the shot was over it, and flew on through it (#820).
function firstHitDown(A, B, m = 0, flying = false) {
  if (!(B.y > A.y)) return null;
  let best = null, bt = Infinity;
  for (const p of platforms) {
    if (A.y > (flying ? Math.max(p.y, p.was) : p.y) || B.y < p.y) continue;
    const t = Math.max(0, (p.y - A.y) / (B.y - A.y)), x = A.x + (B.x - A.x) * t;
    if (x >= p.x0 - m && x <= p.x1 + m && t < bt) { bt = t; best = { x, y: p.y }; }
  }
  return best;
}
// Whether a ledge lies between A and B, two points (x, y) on the screen at the feet of a thing or a body: one stands
// on it or is over it, the other is under it, and the line between them passes through it, not past its ends
function ledgeBetween(A, B) {
  const [hi, lo] = A.y < B.y ? [A, B] : [B, A];
  return platforms.some(p => {
    if (hi.y > p.y + 0.5 || lo.y <= p.y + 0.5) return false;
    const x = hi.x + (lo.x - hi.x) * Math.max(0, (p.y - hi.y) / (lo.y - hi.y));
    return x >= p.x0 && x <= p.x1;
  });
}
// When a chip flung from x, y lands: y + vy t + G t^2 = h at the later root, on the first platform
// top it comes down onto with its x (kept inside the walls, as drawn) over that platform, or else
// on the floor at fy. A chip off a ledge end falls past it to the floor (issue #500). A chip that
// starts below a ledge top goes up past it and lands when it comes back down to it (issue #540).
// now: how long it has been flying, for one whose ledge went (settleFx): a top it has fallen past is
// behind it.
function chipLand(x, y, vx, vy, fy, now = 0) {
  const down = h => (-vy + Math.sqrt(vy * vy + 4 * DEBRIS_G * (h - y))) / (2 * DEBRIS_G);
  let tl = down(fy);
  for (const p of platforms) {
    if (p.y >= fy || vy * vy + 4 * DEBRIS_G * (p.y - y) < 0) continue;   // Below the floor, or above its peak
    const t = down(p.y), px = clamp(x + vx * t, 0, worldW);
    if (t >= now && t < tl && px >= p.x0 && px <= p.x1) tl = t;
  }
  return tl;
}
// A ragdoll point that crossed a platform top from above this step lands on it, as on the floor,
// unless the platform is skip, the one letting the body go (ragFree)
function ragPlatform(o, k, skip) {
  for (const p of platforms) {
    if (p === skip) continue;
    const top = p.y - (k === 'head' ? L.head : 1.5);
    if (o.x >= p.x0 && o.x <= p.x1 && o.sy <= top + 0.5 && o.y > top) {
      const vy = o.y - o.py, vx = o.x - o.px;
      o.y = top; o.py = top + vy * 0.3; o.px = o.x - vx * 0.75;
    }
  }
}
// A ragdoll made from body b, standing or lying on a ledge, starts with each point inside the
// ledge that rests just under the line a point lands on put on that line, as the floor puts a
// point under it. The joints have the feet on the top, 1.5 under the line, and the lying pose
// rests a hand 6.6 below the top, so ragPlatform, which lands only a point that comes down
// onto the line from above, would let them fall through until a bone held them (issue #641).
// A point deeper in the ledge is left to pass up through it (#217, #527).
function ragOnLedge(r, b) {
  const s = ledgeOf(b);
  if (!s) return;
  for (const k in r.pts) {
    const o = r.pts[k], top = s.y - (k === 'head' ? L.head : 1.5);
    if (o.x >= s.x0 && o.x <= s.x1 && o.y > top && o.y <= top + 9) { o.py -= o.y - top; o.y = top; }
  }
}
// Where the bone from A to B goes down through the top of ledge q, more than 3 in from its ends
// and to more than 4 under it, as { U, D, x }: its upper and lower points and where it crosses.
// Null when it does not
function ragBoneThrough(A, B, q) {
  const [U, D] = A.y < B.y ? [A, B] : [B, A];
  if (U.y > q.y || D.y <= q.y + 4) return null;
  const x = U.x + (D.x - U.x) * (q.y - U.y) / (D.y - U.y);
  return x > q.x0 + 3 && x < q.x1 - 3 ? { U, D, x } : null;
}
// A ragdoll that has stopped rising with a bone through a ledge is held there from both sides: the
// top holds the points over it, and the rest hangs under it (issue #802). Once a bone has been
// through for 0.1 s it is freed, the way most of the body already is. With its middle under the
// top, the ledge lets the whole body go (r.free) until no point is left over the top. With its
// middle over it, r.stuck has ragCorners bring the bones out. A body that has come to rest with
// most of its points under a top and one on it, as a hip caught on the ledge's very corner with no
// bone more than 3 in, is held there as well, and is let go the same way (#828). Called once a step.
function ragFree(r) {
  const P = Object.values(r.pts);
  // Under it from the step's start: one that only crosses the top in this step would land on it after all (#1141)
  if (r.free && (!platforms.includes(r.free) || P.every(o => Math.min(o.sy, o.y) > r.free.y) || P.every(o => o.y <= r.free.y))) r.free = null;
  r.stuck = null;
  let x = 0, y = 0, vy = 0;
  for (const o of P) { x += o.x / P.length; y += o.y / P.length; vy += (o.y - o.py) / P.length; }
  const caught = q => P.filter(o => o.y > q.y).length > P.length / 2 && Object.entries(r.pts).some(([k, o]) =>
    o.x > q.x0 && o.x < q.x1 && Math.abs(o.y - q.y + (k === 'head' ? L.head : 1.5)) <= 3);
  let q = platforms.find(q => r.bones.some(([a, b]) => ragBoneThrough(r.pts[a], r.pts[b], q)));
  if (!q && (q = platforms.find(caught)) && !(r.at && Math.hypot(x - r.at.x, y - r.at.y) < 3)) {
    r.at = { x, y }; r.held = 0;                 // At rest while its middle stays here: a point on a corner can shake
  }
  r.held = q && vy > -0.5 ? (r.held || 0) + 1 : 0;
  if (r.held < 12 || r.free) return;
  if (y > q.y) r.free = q; else r.stuck = q;
}
// A ragdoll lying on a platform does not hang through it. A bone across a platform's end, with
// its end on the platform side on or above the top, is pushed off the corner. While any point
// of the body rests on the top, a point under the platform with a bone up to the top, or one
// that swings in under it from past an end, is put back out past the nearer end. Without this a
// body tipping off an end could swing in under the platform with its legs still on top.
function ragCorners(r) {
  const P = r.pts;
  for (const q of platforms) {
    if (q === r.free) continue;
    const top = q.y - 1.5;
    const inside = o => o.x > q.x0 && o.x < q.x1;
    // It keeps its speed, but for one back in under the ledge: that would bring it in again each step (#920)
    const out = o => {
      const x = o.x - q.x0 < q.x1 - o.x ? q.x0 - 0.5 : q.x1 + 0.5;
      o.px = (o.x - o.px) * (x - o.x) < 0 ? x : o.px + x - o.x; o.x = x;
    };
    let on = false;
    for (const k in P) if (inside(P[k]) && P[k].y <= q.y - (k === 'head' ? L.head : 1.5) + 0.5) on = true;
    for (const [a, b] of r.bones) {
      const A = P[a], B = P[b];
      if (inside(A) && inside(B)) {
        const [U, D] = A.y < B.y ? [A, B] : [B, A];
        if (U.y <= top + 0.5 && D.y > top + 0.5 && D.sy <= top + 0.5 && D.y - D.py > -2) out(D);
        continue;
      }
      for (const cx of [q.x0, q.x1]) {
        if ((A.x - cx) * (B.x - cx) >= 0) continue;              // Not across this end
        const s = (cx - A.x) / (B.x - A.x), y = A.y + (B.y - A.y) * s;
        if (y <= top) continue;                                   // Over the corner
        // A bone that already crossed this end under the top before the step came up from
        // below or swung in beside it, not down onto the corner (issue #527)
        const t = (cx - A.sx) / (B.sx - A.sx);
        if (t > 0 && t < 1 && A.sy + (B.sy - A.sy) * t > top + 2) continue;
        const inner = (A.x - cx) * (q.x0 + q.x1 - 2 * cx) > 0 ? A : B;
        if (inner.y > top + 0.5) continue;                        // Under the platform, clear of it
        // A point coming out past the end from under the platform, as a body that rose up through
        // it does, is not on the corner either (issue #527)
        const outer = inner === A ? B : A;
        if (outer.sx > q.x0 && outer.sx < q.x1 && outer.sy > top + 0.5) continue;
        // Push the bone off the corner along its normal, the shortest way: a steep bone hanging
        // past the end moves sideways, not up by the whole depth it reaches below the top
        const l = Math.hypot(B.x - A.x, B.y - A.y) || 1e-6, nx = -(B.y - A.y) / l, ny = (B.x - A.x) / l;
        const m = (top - y) * ny / ((1 - s) * (1 - s) + s * s), mx = nx * m, my = ny * m;
        A.x += mx * (1 - s); A.y += my * (1 - s); B.x += mx * s; B.y += my * s;
      }
    }
    // A bone held through the top goes out past the nearer end or up onto the top, whichever is
    // less far, a little each pass
    if (q === r.stuck) for (const [a, b] of r.bones) {
      const t = ragBoneThrough(P[a], P[b], q);
      if (!t) continue;
      const { U, D, x } = t, end = x - q.x0 < q.x1 - x ? q.x0 - x : q.x1 - x, up = D.y - top;
      if (Math.abs(end) < up) { const m = clamp(end, -1, 1); for (const o of [U, D]) { o.x += m; o.px += m; } }
      else { const m = Math.min(up, 1); D.y -= m; D.py -= m; }
    }
    // By where the step found it: the floor's friction moves px of a foot lying on it (#1079)
    if (on) for (const k in P) {
      const o = P[k];
      if (inside(o) && o.y > top + 0.5 && (o.sx <= q.x0 || o.sx >= q.x1)) out(o);
    }
    // A body that rose up through the platform and came to rest on the top can leave a knee, a
    // foot or its hip under it, which ragPlatform never lands, as they did not come down onto the
    // line from above. Once such a point stops rising, with a bone to a point lying on the line,
    // it is lifted toward the line a little each pass, so the body folds up onto the top instead
    // of hanging through it (issue #647). So is one whose bone runs to a point held up just over
    // the line by points lying on it, as a shoulder between a lying head and hip is, with the arm
    // hanging from it through the top
    if (on) {
      const line = k => q.y - (k === 'head' ? L.head : 1.5);
      const lies = k => inside(P[k]) && Math.abs(P[k].y - line(k)) <= 0.5;
      const rests = new Set(Object.keys(P).filter(lies));
      for (const [a, b] of r.bones) for (const [k, n] of [[a, b], [b, a]]) {
        if (rests.has(n) && !rests.has(k) && inside(P[k]) && P[k].y <= line(k) + 0.5) rests.add(k);
      }
      for (const [a, b] of r.bones) for (const [k, n] of [[a, b], [b, a]]) {
        const o = P[k];
        if (rests.has(n) && inside(o) && o.y > line(k) + 0.5 && o.y - o.py > -0.5) { const m = Math.min(o.y - line(k), 1); o.y -= m; o.py -= m; }
      }
    }
  }
}
// How a ledge is drawn: a bright top over a dim underside, whose ends are a little in from the top's
const TOP_H = 2.5, UNDER_H = 4, UNDER_IN = 3;
// What a crack in the ground at x, y may cover, as { left, right, top, bottom }: the ledge
// there as it is drawn, or the floor from its back edge down (a side wall is the screen's edge, so x is free
// there). Null on air (#989)
function crackRoom(x, y) {
  const p = platformAt(x, y);
  if (p) return { left: p.x0 + UNDER_IN, right: p.x1 - UNDER_IN, top: p.y, bottom: p.y + TOP_H + UNDER_H };
  return y >= floorTop - 0.5 ? { left: -Infinity, right: Infinity, top: floorTop, bottom: Infinity } : null;
}
function drawPlatforms() {
  const top = lineInk(0.85), under = lineInk(0.15);
  for (const p of platforms) {
    ctx.fillStyle = top; ctx.globalAlpha = 0.85; ctx.fillRect(p.x0, p.y, p.x1 - p.x0, TOP_H);
    ctx.fillStyle = under; ctx.globalAlpha = 0.15; ctx.fillRect(p.x0 + UNDER_IN, p.y + TOP_H, p.x1 - p.x0 - 2 * UNDER_IN, UNDER_H);
  }
  ctx.globalAlpha = 1;
}
// The ledges, for the debug hook
function ledges() {
  return platforms;
}

// Moving platforms (issue #625, part 2 of 3).
// With "Moving platforms" on (and Floating platforms), each round some ledges drift slowly up and
// down or side to side, each on a slow sine between two offsets from where it is laid out. A
// ledge drifts only as far as leaves it between FIG_TOP and 25 above the back of the floor (the
// heights a ledge is laid out at), DRIFT_GAP from the next ledge's end (each of two ledges takes
// half the gap between them, so two never meet, a body on one is never carried under or into
// another, and a body thrown down beside a ledge's end lies on the floor between, not on the next), and 16 in from a side wall past WALL, so nothing standing on it is pushed into a wall or
// off screen. A body longer than its ledge can reach past the ledge's end toward the wall: it lies
// down only a way that leaves it clear of the walls all along the drift (alongLedge, #790). It drifts at most DRIFT_SPEED, under half a unit a step, the margin within which a
// body coming down lands on a top (platformAt, surfaceUnder), so a ledge rising to meet a falling
// body still catches it. At the start of each step (driftLedges) a drifting ledge moves, and
// carries with it whatever stands or lies on its top: fighters on their feet, lying or getting
// up, a ragdoll at rest on it, items, props, a crack in it, the effects on its top (#673), and a
// thrown body bound to land on it.
// The fighters jump at a drifting ledge where it will be at the top of the jump (chaseSurface).
// With the setting off no ledge has a drift: nothing moves and no random number is drawn.
const DRIFT_SPEED = 18;   // The fastest a ledge drifts, in units a second
const DRIFT_MAX = 36;     // The farthest a ledge drifts either way from where it is laid out
const DRIFT_GAP = 60;     // The least gap a drift leaves between the ends of two ledges: room for a body lying between
const DRIFT_MIN = 12;     // The least room, end to end, worth drifting in
let ledgeClock = 0;       // Seconds of drift this round
// The offsets (from where it is laid out) ledge p can drift between on axis ('x' or 'y'), as
// [lo, hi] with lo <= 0 <= hi: a ledge laid out nearer than the margins does not drift nearer
function driftRoom(p, axis) {
  let lo, hi;
  if (axis === 'y') { lo = FIG_TOP - p.by; hi = floorTop - 25 - p.by; }
  else {
    let a = WALL + 16, b = worldW - WALL - 16;
    for (const q of platforms) {
      if (q.bx1 <= p.bx0) a = Math.max(a, (q.bx1 + p.bx0 + DRIFT_GAP) / 2);
      else if (q.bx0 >= p.bx1) b = Math.min(b, (q.bx0 + p.bx1 - DRIFT_GAP) / 2);
    }
    lo = a - p.bx0; hi = b - p.bx1;
  }
  return [clamp(lo, -DRIFT_MAX, 0), clamp(hi, 0, DRIFT_MAX)];
}
// The axes ledge p has room to drift on
const driftAxes = p => ['x', 'y'].filter(a => { const [lo, hi] = driftRoom(p, a); return hi - lo >= DRIFT_MIN; });
// Ledge p's offset on its drift's axis at the time t
function driftAt(d, t) {
  return (d.lo + d.hi) / 2 + (d.hi - d.lo) / 2 * Math.sin(2 * Math.PI * (t - d.t0) / d.period + d.phase);
}
// Sets ledge p drifting on axis from where it is now, the way dir (1 or -1) first, over a period
// of about per seconds, lengthened so it never passes DRIFT_SPEED
function setDrift(p, axis, per, dir) {
  const [lo, hi] = driftRoom(p, axis), half = (hi - lo) / 2, cur = axis === 'x' ? p.ox : p.oy;
  const a = Math.asin(clamp((cur - (lo + hi) / 2) / half, -1, 1));
  p.drift = { axis, lo, hi, period: Math.max(per, 2 * Math.PI * half / DRIFT_SPEED), t0: ledgeClock, phase: dir > 0 ? a : Math.PI - a };
}
// Ledge p, laid out again (a resize, Floating platforms sent again), takes over from q, the one it
// replaces: q's drift, if any, over p's own room, put where that drift has it now, and q's offset
// on an axis it does not drift on, as far as p's room there goes. Moving platforms turned off
// leaves a ledge such an offset with no drift, and turned on again it may drift on the other
// axis (#756).
function redrift(p, q) {
  const d = q.drift, axes = driftAxes(p);
  const offset = (axis, was) => {
    const [lo, hi] = driftRoom(p, axis);
    if (!d || d.axis !== axis || !axes.includes(axis)) return clamp(was, lo, hi);
    p.drift = { ...d, lo, hi, period: Math.max(d.period, Math.PI * (hi - lo) / DRIFT_SPEED) };
    return driftAt(p.drift, ledgeClock);
  };
  p.ox = offset('x', q.ox); p.oy = offset('y', q.oy);
  // Nothing changed: exactly where it was, not off by the float error of adding the steps up again,
  // which would take the ledge from under a fighter held at its very end
  if (p.bx0 === q.bx0 && p.bx1 === q.bx1 && p.by === q.by && p.ox === q.ox && p.oy === q.oy) { p.x0 = q.x0; p.x1 = q.x1; p.y = q.y; return; }
  p.x0 += p.ox; p.x1 += p.ox; p.y += p.oy;
}
// Picks which ledges drift this round, and how: each one with room drifts more often than not,
// and at least one does. Draws from fightRand only with the setting on.
function pickDrifts() {
  for (const p of platforms) p.drift = null;
  if (!cfg.moving || !platforms.length) return;
  const go = p => { const axes = driftAxes(p); setDrift(p, axes[Math.floor(rand(0, axes.length))], rand(7, 11), rand(0, 1) < 0.5 ? 1 : -1); };
  for (const p of platforms) if (driftAxes(p).length && rand(0, 1) < 0.6) go(p);
  const can = platforms.filter(p => driftAxes(p).length);
  if (can.length && !platforms.some(p => p.drift)) go(can[Math.floor(rand(0, can.length))]);
}
// Every ledge back where it is laid out, drifting no more, as a round starts
function resetDrift() {
  ledgeClock = 0;
  for (const p of platforms) {
    p.drift = null;
    if (p.ox || p.oy) { p.x0 = p.bx0; p.x1 = p.bx1; p.y = p.by; p.ox = p.oy = 0; }
  }
}
// Where ledge p will be secs from now, as { x0, x1, y }: where it is, if it does not drift
function ledgeAhead(p, secs) {
  if (!p.drift) return p;
  const d = driftAt(p.drift, ledgeClock + secs) - (p.drift.axis === 'x' ? p.ox : p.oy);
  return p.drift.axis === 'x' ? { x0: p.x0 + d, x1: p.x1 + d, y: p.y } : { x0: p.x0, x1: p.x1, y: p.y + d };
}
// How far ledge p's drift may still carry it along x from where it is, to the left and to the
// right, as [a, b] with a <= 0 <= b: [0, 0] for one that does not drift sideways
function driftReach(p) {
  const d = p.drift;
  return d && d.axis === 'x' ? [Math.min(0, d.lo - p.ox), Math.max(0, d.hi - p.ox)] : [0, 0];
}
// Where ledge s will be at the top of a jump from the screen height feet that clears its top by
// 30, as [x0, x1, y]: its stretch inside the walls (span) and its top. A ledge that does not drift
// is where it is.
function jumpAt(s, feet) {
  const at = s.drift ? ledgeAhead(s, Math.sqrt(2 * Math.max(0, feet - s.y + 30) / G)) : s;
  return [Math.max(WALL, at.x0), Math.min(worldW - WALL, at.x1), at.y];
}
// The setting changed: turned on, the ledges start drifting from where they are; turned off,
// they stop there until the next round lays them out again
function driftSetting() {
  if (!cfg.moving) for (const p of platforms) p.drift = null;
  else if (!platforms.some(p => p.drift)) pickDrifts();
}
// keep(o, a, b, c) for each drifting ledge and each prop on one, so they are drawn on the way
// between steps as the fighters are (takeBefore)
function driftKeep(keep) {
  for (const p of platforms) {
    if (!p.drift) continue;
    keep(p, 'x0', 'x1', 'y');
    for (const q of props) if (q.s === p) keep(q, 'x', 'y');
  }
}
// Where the ledges are, for a knockout replay's record, once one has drifted (else null); and
// putting them where such a record has them, which returns where they were (null: left as they are)
function ledgeSnap() {
  return platforms.some(p => p.ox || p.oy) ? platforms.map(p => [p.x0, p.x1, p.y]) : null;
}
function ledgePut(s) {
  if (!s || s.length !== platforms.length) return null;
  const was = platforms.map(p => [p.x0, p.x1, p.y]);
  platforms.forEach((p, k) => { [p.x0, p.x1, p.y] = s[k]; });
  return was;
}
// Each drifting ledge moves on by this step's share of its drift, carrying what is on it
function driftLedges(dt) {
  ledgeClock += dt;
  for (const p of platforms) {
    p.was = p.y;   // Its top before this step, for the shots (firstHitDown, #820)
    if (!p.drift) continue;
    const x = p.drift.axis === 'x', d = driftAt(p.drift, ledgeClock) - (x ? p.ox : p.oy);
    if (d) carryLedge(p, x ? d : 0, x ? 0 : d);
  }
}
// Moves ledge p by dx, dy and whatever is on its top with it. A ragdoll lying across its end
// down to the floor is not carried whole: it simulates again, to slide or fall as the ledge goes.
// The end takes along each point of it that hangs past the end and that the ledge would come out over:
// ragCorners puts out only a point that moves in under the ledge, so a leg was left under it (#1079).
function carryLedge(p, dx, dy) {
  const on = (x, y, r) => x >= p.x0 && x <= p.x1 && Math.abs(y - (p.y - r)) <= 1;
  const riders = [], rags = [], hung = [];
  for (const f of fighters) {
    if (f.state === 'wait') continue;
    if (f.rag) {
      const P = f.rag.pts, line = k => (k === 'head' ? L.head : 1.5);
      if (!Object.keys(P).some(k => on(P[k].x, P[k].y, line(k)))) continue;
      if (Object.keys(P).some(k => P[k].y >= groundY(f.z) - line(k) - 2)) {
        f.rag.age = Math.min(f.rag.age, 3.5);
        hung.push(...Object.values(P).filter(o => o.y > p.y && (o.x <= p.x0 || o.x >= p.x1)));
      } else rags.push(f.rag);
    } else if (f.state === 'thrown' ? f.th && f.th.on === p : f.alt > 0 && !f.aloft() && ledgeOf(f) === p) riders.push(f);
  }
  const its = items.filter(it => it.rest && it.alt > 0 && ledgeOf(it) === p);
  const marks = fx.filter(o => o.type === 'crack' && o.kind === 'ground' && on(o.x, o.y, 0));
  // So do the other effects on its top: the substitution's log, a flame, a lightning mark, dust,
  // and each chip or plank that comes to rest on it, landed or still flying (#673)
  const flat = fx.filter(o => ON_TOP.has(o.type) && on(o.x, o.y, 0));
  const chips = [];
  for (const o of fx) {
    if (o.type !== 'debris' && o.type !== 'planks') continue;
    const k = o.bits.map(b => chipRests(o, b, on));
    if (k.includes(true)) chips.push([o, k]);
  }
  p.x0 += dx; p.x1 += dx; p.y += dy; p.ox += dx; p.oy += dy;
  for (const f of riders) {
    if (f.state === 'thrown') { f.th.hx1 += dx; f.th.hy1 += dy; } else f.x += dx;
    f.alt -= dy;
    if (f.drawn) { f.drawn.x += dx; f.drawn.y += dy; }   // An ease that starts now starts from there
  }
  for (const r of rags) {
    for (const k in r.pts) { const o = r.pts[k]; o.x += dx; o.px += dx; o.y += dy; o.py += dy; if (o.sx !== undefined) { o.sx += dx; o.sy += dy; } }
  }
  for (const o of hung) if (o.x > p.x0 && o.x < p.x1) { o.x += dx; o.px += dx; }
  for (const it of its) { it.x += dx; it.alt -= dy; }
  for (const q of props) if (q.s === p) { q.x += dx; q.y += dy; }
  // A crack's lines may be shared with a knockout replay's record, so they are copied
  for (const o of marks) { o.x += dx; o.y += dy; o.lines = o.lines.map(l => l.map(([x, y]) => [x + dx, y + dy])); }
  for (const o of flat) { o.x += dx; o.y += dy; }
  // A chip carried is drawn moved by its dx, dy; the chips are copied, as a crack's lines are
  for (const [o, k] of chips) o.bits = o.bits.map((b, i) => (k[i] ? { ...b, dx: (b.dx || 0) + dx, dy: (b.dy || 0) + dy } : b));
}
// Effects drawn standing on a surface's top at their x, y, which a drifting ledge carries (#673)
const ON_TOP = new Set(['log', 'flame', 'mark', 'dust', 'wind', 'spike']);
// Those that go with a ledge taken away: a lightning mark moves to the surface below (settleFx)
const LIES = new Set(['log', 'flame', 'dust', 'wind', 'spike']);
// Whether chip b of effect o comes to rest where on(x, y, 0) says: where it lands, at the time b.tl,
// moved by any drift that carried it
function chipRests(o, b, on) {
  const t = b.tl;
  return on(clamp(o.x + b.vx * t, 0, worldW) + (b.dx || 0), o.y + b.vy * t + DEBRIS_G * t * t + (b.dy || 0), 0);
}

export {
  WALL, FLOOR, isFloor, layoutPlatforms, relandThrows, settleFx, platformAt, ledgeOf, surfaceOf, surfaceUnder, topY,
  TOP_H, UNDER_H, platformAlt, catchAlt, inAir, span, fits, placeOn, stopAtEnds, atWall, ceilingOver, roomUnder, inLedge, firstHitDown, ledgeBetween,
  chipLand, ragPlatform, ragOnLedge, ragCorners, ragFree, crackRoom, drawPlatforms, ledges, pickDrifts,
  resetDrift, driftReach, jumpAt, driftSetting, driftKeep, ledgeSnap, ledgePut, driftLedges
};
