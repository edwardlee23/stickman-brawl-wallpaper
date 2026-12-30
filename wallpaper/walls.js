// The walls and ledge ends round a fighter (issue #1084): what keeps its body inside the side walls,
// and over the ledge it stands or lies on, or takes it off a ledge too short to hold it. A class the
// fighter extends (hits.js says why)
import { clamp } from './util.js';
import { L, LEAN_REACH, clonePose, DOWN } from './skeleton.js';
import { worldW, groundY } from './world.js';
import { FLOOR, ledgeOf, span, fits, placeOn, stopAtEnds, ceilingOver, driftReach } from './platforms.js';
import { DrawnBody } from './motion.js';

class WalledBody extends DrawnBody {
  // Stops its walk or lunge at the ends of ledge, the one it stands on
  keepOnLedge(ledge, dt) {
    this.vx = stopAtEnds(ledge, this.x, this.vx, dt);
  }

  // Moves a splatted fighter out from its wall until no joint of the given pose is closer than
  // 4 to it, where a ragdoll's points stop, so a knockout during the splat leaves the body where it was
  offWall(pose = this.pose) {
    const now = this.pose;
    this.pose = pose;
    const J = this.joints(), side = this.splatSide;
    this.pose = now;
    let d = 0;
    for (const k in J) d = Math.max(d, side < 0 ? 4 - J[k].x : J[k].x - (worldW - 4));
    if (d > 0) this.x -= side * d;
  }

  // Moves a fighter falling, lying or getting up out from the side walls until every joint is at
  // least 4 inside them, where a ragdoll's points stop, and the head its radius, so it is drawn
  // whole and a knockout there leaves the body where it lay (issue #244)
  // A body lying on a ledge that this would push off its end lies the other way round instead,
  // pointing away from the near wall: on a narrow screen the gap between a side ledge and the
  // wall is shorter than a lying body, which would otherwise fall to the floor lying (issue #384)
  // A body falling beside a ledge can be pushed over the ledge's end with its feet at the top:
  // alongLedge() found no ledge under x before the push, so it runs again (issue #653)
  inWalls(again = true) {
    this.alongLedge();
    const shift = () => {
      const J = this.joints();
      let lo = 0, hi = 0;
      for (const k in J) {
        const m = k === 'head' ? L.head : 4;
        lo = Math.max(lo, m - J[k].x); hi = Math.max(hi, J[k].x - (worldW - m));
      }
      return lo - hi;
    };
    let d = shift();
    const ledge = d ? ledgeOf(this) : null;
    // Turned, it always fits: a ledge that alongLedge() leaves a body on is at least as long as the lying hip
    // is from the feet, 44, so the world is at least 200 wide, with room toward the middle for a lying body
    if (ledge && !fits(ledge, this.x + d)) { this.facing = -this.facing; d = shift(); }
    this.x += d;
    if (again && d && !ledge && ledgeOf(this)) this.inWalls(false);
  }

  // How far x must move for the head's centre and the shoulders of joints J to be inside the
  // side walls. The head may lean out to its centre, as a body pressed to a wall does
  wallLean(J = this.joints()) {
    let lo = 0, hi = 0;
    for (const k of ['head', 'sh']) { lo = Math.max(lo, -J[k].x); hi = Math.max(hi, J[k].x - worldW); }
    return lo - hi;
  }

  // Moves a body standing, leaping, striking, thrown, tumbling or frozen out from a side wall
  // until its head's centre and its shoulders are inside it: only x is held inside the walls, so
  // at one a lean, a kick, a throw or a tumble put the whole head past it (issue #632). A thrown
  // body is drawn along the throw's path, so that moves instead; one on a ledge stays on it
  headInWalls() {
    const ax = this.state === 'thrown' ? this.th.hx : this.x;
    if (ax > LEAN_REACH && ax < worldW - LEAN_REACH) return;
    const d = this.wallLean();
    if (!d) return;
    if (this.state === 'thrown') this.th.hx += d;
    else this.moveIn(d);
  }

  // The spin turns the body round at once as the strike starts, and beside a side wall the turned
  // body's head would be past it. Winding up it moves share of the way in to where the turned body
  // has room, so that it is there as the spin starts instead of pushed in by then (#918)
  spinRoom(m, share) {
    if (this.x > LEAN_REACH && this.x < worldW - LEAN_REACH) return;
    const now = this.pose;
    this.spin = true;
    let d = 0;
    for (const pose of [m.W, m.A]) { this.pose = pose; const lean = this.wallLean(); if (Math.abs(lean) > Math.abs(d)) d = lean; }
    this.pose = now; this.spin = false;
    if (d) this.moveIn(d * share);
  }
  // On a ledge, a hand the strike puts down on it (a cartwheel's, a handstand's) comes down on it too, not
  // past its end: the body moves share of the way in. The hands are down halfway through the wind-up,
  // so it is there by then, and stays while the lunge carries it on (#923)
  handRoom(m, share) {
    const ledge = this.standingLedge();
    if (!ledge) return;
    const [x0, x1] = span(ledge), { pose, spin } = this, top = groundY(this.z) - this.alt;
    if (this.x - x0 > LEAN_REACH && x1 - this.x > LEAN_REACH) return;
    this.spin = !!m.spin;
    let d = 0;
    for (const p of [m.V || m.W, m.W, m.A, m.F]) {
      this.pose = p;
      const J = this.joints();
      for (const k of ['hF', 'hB']) {
        const over = J[k].y > top - 6 ? clamp(J[k].x, x0, x1) - J[k].x : 0;
        if (Math.abs(over) > Math.abs(d)) d = over;
      }
    }
    this.pose = pose; this.spin = spin;
    if (d) this.moveIn(d * share);
  }
  // Moves the body d from a side wall or a ledge's end; one on a ledge stays on it
  moveIn(d) {
    const ledge = this.aloft() ? null : ledgeOf(this);
    this.x = ledge ? placeOn(ledge, this.x + d) : this.x + d;
  }

  // Keeps a body falling, lying or getting up on a ledge lying along it: a lying body reaches
  // about 90 from x, so near a ledge's end its hip and head would hang past the end in mid-air
  // (issue #529). Taken from the lying pose it is falling into, so it turns before it tips: it
  // falls the other way round when that keeps the hip and head over the ledge, or else lies the
  // way that needs the shorter slide along the ledge and slides that far
  alongLedge() {
    const ledge = ledgeOf(this);
    if (!ledge) return;
    const [x0, x1] = span(ledge), rot = this.rot, fs = this.fallSign;
    // The joints lying the way s says, in the lying pose and in the pose now (getting up, the
    // head leans past x as it stands)
    const poses = s => {
      this.rot = s * Math.PI / 2;
      const J = this.joints(DOWN);
      this.rot = s === fs ? rot : -rot;
      const N = this.joints();
      this.rot = rot;
      return [J, N];
    };
    // The slide that brings the hip and head over the ledge lying the way s says, or null when
    // the ledge is too short for that or x would leave it. Too short is when the two poses
    // together reach wider than the ledge: a slide that brings one end in would push the other
    // out, and the next step would slide it back (issue #635)
    const need = s => {
      let lo = -Infinity, hi = -Infinity;
      for (const J of poses(s)) for (const j of [J.hip, J.head]) { lo = Math.max(lo, x0 - j.x); hi = Math.max(hi, j.x - x1); }
      if (lo > -hi) return null;
      const d = lo > 0 ? lo : hi > 0 ? -hi : 0, x = this.x + d;
      return x < x0 || x > x1 ? null : d;
    };
    // On a portrait screen a side ledge is shorter than a lying body: it lies from the ledge's
    // end along the whole ledge, with the hip over it and the head past the other end as
    // little as can be, or null when that end would put the body in a side wall, here or, for a
    // body not lying yet, anywhere the ledge may drift while it lies: carried there, it would turn
    // head for feet in one step (issue #790)
    const lies = this.state === 'getup' || (this.state === 'down' && this.st > 0);
    const [left, right] = lies ? [0, 0] : driftReach(ledge);
    const fromEnd = s => {
      const P = poses(s), [J] = P, d = (J.head.x > this.x ? x0 : x1) - this.x;
      for (const N of P) if (N.hip.x + d < x0 || N.hip.x + d > x1) return null;
      for (const k in J) {
        const m = k === 'head' ? L.head : 4;
        if (J[k].x + d + left < m || J[k].x + d + right > worldW - m) return null;
      }
      return d;
    };
    // x + (x0 - x) can round to a hair past x0, off the ledge in mid-air, so a slide to an end is
    // put on the ledge (placeOn, #775)
    // Getting up, it is already turning upright the way it lay, so it only slides
    const turn = this.state !== 'getup';
    for (const f of [need, fromEnd]) {
      const d = f(fs);
      if (d === 0) return;
      const d2 = turn ? f(-fs) : null;
      if (d2 !== null && (d === null || Math.abs(d2) < Math.abs(d))) {
        this.fallSign = -fs; this.rot = -rot; this.x = placeOn(ledge, this.x + d2);
        return;
      }
      if (d !== null) { this.x = placeOn(ledge, this.x + d); return; }
    }
    // A ledge as long as the lying hip is from the feet can still hold it, once the body is
    // lying: a step where neither fits yet (turning as it falls, a resize) leaves it be (#529)
    const [J] = poses(fs);
    if (x1 - x0 >= Math.abs(J.hip.x - this.x)) return;
    this.offLedge(x0, x1, poses, turn);
  }

  // On a ledge shorter than a lying body's hip is from its feet (a side ledge at large figure
  // sizes on a portrait screen) no way of lying along it keeps the hip over it (issue #633): the
  // body slides off the end and falls lying to the surface below. It goes past the nearer end
  // where it fits inside the walls lying away from the ledge, so its hip does not come down
  // through it; a body lying or getting up falls again, already lying. In a world so narrow that such
  // a slide would take it over the other side ledge, which slid it back in the next step, or past
  // it, it only leaves the ledge (#952)
  offLedge(x0, x1, poses, turn) {
    const fs = this.fallSign, rot = this.rot;
    const ends = this.x - x0 < x1 - this.x ? [-1, 1] : [1, -1];
    let best = null;
    for (const side of ends) for (const s of turn ? [fs, -fs] : [fs]) {
      const P = poses(s);
      // The least slide that takes x, the hip, shoulders and head past this end, lying away from
      // the ledge, and the most the walls allow
      let d = side > 0 ? x1 + 1 - this.x : x0 - 1 - this.x, lim = side > 0 ? Infinity : -Infinity;
      for (const J of P) for (const k in J) {
        const m = k === 'head' ? L.head : 4;
        if (k === 'hip' || k === 'sh' || k === 'head') d = side > 0 ? Math.max(d, x1 + 1 - J[k].x) : Math.min(d, x0 - 1 - J[k].x);
        lim = side > 0 ? Math.min(lim, worldW - m - J[k].x) : Math.max(lim, m - J[k].x);
      }
      // Short of room at the wall, it slides only as far as the walls let it, if that still takes
      // x and the hip past the end: its head may then come down beside the ledge's other end
      if (side > 0 ? d > lim : d < lim) d = lim;
      const past = x => (side > 0 ? x > x1 + 0.5 : x < x0 - 0.5);
      const clear = ceilingOver(Infinity, side > 0 ? x1 : x0, this.x + d) === -Infinity;   // No ledge on the way, at any height
      if (clear && past(this.x + d) && P.every(J => past(J.hip.x + d)) && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, s };
    }
    // No room past either end inside the walls: x only leaves the ledge, past the nearer end that
    // is not at a side wall, which would hold x on the ledge (#952). One of the two never is: a world narrow
    // enough for both to be at a wall has no ledges (layoutPlatforms)
    if (!best) {
      const out = ends.map(side => (side > 0 ? x1 + 1 : x0 - 1));
      best = { d: out.find(x => fits(FLOOR, x)) - this.x, s: fs };
      // One already lying is as wide as the world, and the walls push it back over the ledge: just under
      // the top, it falls on past it, and is not held there step after step (#952)
      this.alt -= 1;
    }
    if (best.s !== fs) { this.fallSign = -fs; this.rot = -rot; }
    this.x += best.d;
    if (this.state !== 'fall') {
      this.from = clonePose(this.pose);
      this.setState('fall'); this.dur = 0.2; this.st = this.dur;
    }
  }
}

export { WalledBody };
