// The one ease of the game's joints (issue #846). A change of state often holds a body another way (by
// its feet, by its hip, lying) or turns it, so its joints would jump in one step. Each step keeps how it
// left the body: its hip, its turn, its facing, its pose. Where the body then changes state, phase or
// facing, or comes over another surface, and its joints jump farther than its speed carries them, they ease
// from there instead, over the seconds EASE gives. No change has to ask for it or say how the body was
// turned; one that is meant to be seen at once (a teleport, a resize) calls snapJoints().
// Only the joints the step keeps, and draws, are eased (f.W, f.V): strikes and hits read those, while the
// walls, the ledges, a getup and a wall run's leap work from the body's own (joints())
import { clamp, sgn, wrap } from './util.js';
import { L, KEYS, TUMBLE, clonePose, lerpPose, turnedPose, fk } from './skeleton.js';
import { worldW, groundY, LYING } from './world.js';
import { isFloor, ledges, ledgeOf, surfaceUnder, span } from './platforms.js';
import { contactPose } from './contact.js';
import { entrancePose } from './entrance.js';

// Seconds an ease takes into a state: down, a landing from a tumble onto the side it lies on (#630), and
// fall, which a ledge's end can turn to the other side in the air;
// hit, a flinch, from a crouch or a lean (#622); any other change is a turn or a new hold (#803), and
// one to the other facing goes as fast as the drawn body turns round (TURN_VIEW in motion.js, #815)
const EASE = { down: 0.15, fall: 0.15, hit: 0.1 }, EASE_ELSE = 0.08, EASE_ROUND = 0.1;
// A hip, head or shoulder moved farther than this in a step, past the body's speed, is a jump: a pose
// eased at its own pace moves one 14 at most. A body that comes to lie, or over another surface, is slid
// or lifted, which its hip shows sooner (#630, #818); a hit in the middle of a step moves nothing (#819)
const JUMP = 16, SLIDE = 8, STILL = 1;
// A foot is looked at in a flinch only, which sets its pose at once: a leg up in a kick was put down in one
// step (#963). A leg swings farther in a step at its own pace than the rest of a body
const FOOT = 30;
// A hip moved a body length is a body put elsewhere, unless it lies: it is slid that far along a ledge as it lands
const FAR = 99;
// A body turned farther than this from upright (radians) that faces the other way is seen as the same
// body turned the other way, as is any that comes to lie; one nearer upright turns round through edge on
const TILT = 0.5;

// What a jump is looked for at a change of: the state's start, the move (a staff strike turned into
// the bare one as Items goes off, #925), a special's phase, the way the body
// faces, the side it falls to, the end of a spin and the surface under it. Not a spin's start: it is the strike's own wind-up, which makes room for it beside a wall (spinRoom())
function changed(f, was, over) {
  return was.starts !== f.starts || was.move !== f.move || was.ph !== (f.md ? f.md.ph : undefined) || was.facing !== f.facing || was.side !== f.fallSign || (was.spin && !f.spin) ||
    (over !== was.over && (isFloor(was.over) || ledges().includes(was.over)));   // Or its ledge was laid out anew
}
// How far up its speed carried f in dt: nowhere while it is on a surface, which stops a slam that turned
// down and landed in one step with the speed of its fall still on it (#938)
const rise = (f, dt) => (f.aloft() ? f.va * dt : 0);
// Whether f's own joints J jumped from where the last step left them; c, that it changed. A lying body is
// slid at once with no change too, along its ledge or in from a wall: its hip shows it, while its head
// comes down fast at its own pace. One that turned round is looked at from the side it faced as well: the
// drawn body turns at its own pace (#815), so a lean or a tilt that turns over with the facing leaves J
// about where it was and swings the drawn body to the wrong side (#962)
function jumped(f, J, was, c, over) {
  const dt = f.time - was.time, up = rise(f, dt), slid = LYING.has(f.state) || over !== was.over;
  const far = (K, k) => Math.hypot(K[k].x - was.J[k].x - f.vx * dt, K[k].y - was.J[k].y + up);
  if (!c) return LYING.has(f.state) && far(J, 'hip') > JUMP;
  const moved = (K) => far(K, 'hip') > (!dt ? STILL : slid ? SLIDE : JUMP) || Math.max(far(K, 'head'), far(K, 'sh')) > (dt ? JUMP : STILL);
  const foot = f.state === 'hit' && Math.max(far(J, 'fF'), far(J, 'fB')) > FOOT;
  const side = was.spin ? -was.facing : was.facing;
  return foot || moved(J) || (side !== f.drawFacing() && moved(f.place(fk(f.pose), side)));
}

// The joints of f, whose own are J in pose, with the share v of ease e still to go: its hip keeps its
// distance from J's, so the body goes on at its own speed meanwhile. face is the way the drawn body is
// seen to face, which follows the ease where that turns it (stepFace()); an entrance under way and a strike's contact hold
// their pose, the one the ease set out from too. Sets in at how it is held
function shape(f, J, pose, e, v, face, at = {}) {
  const P = lerpPose(pose, face === undefined ? e.pose : entrancePose(f, contactPose(f, f.addStance(clonePose(e.pose), e.over ? -1 : 1))), v, {}), K = fk(P), now = f.drawFacing();
  const a = f.rot + e.a * v, c = Math.cos(a), s = Math.sin(a), fac = face ?? now + (e.fac - now) * v;
  // Inside the walls: a body flying at one stops there while the rest of the distance is still to go
  const hx = clamp(J.hip.x + e.x * v, 0, worldW), hy = J.hip.y + e.y * v, S = {};
  for (const k in K) {
    const lx = K[k].x - K.hip.x, ly = K[k].y - K.hip.y;
    S[k] = { x: hx + fac * (lx * c - ly * s), y: hy + lx * s + ly * c };
  }
  Object.assign(at, { a, fac, pose: P });
  return S;
}
// How far eased joints S must move to be where the body's own, J, may be: up onto its surface as place()
// lifts them, never higher than J, and for a lying body in from the side walls as inWalls() keeps it
// and its hip and head over its ledge
function outside(f, S, J) {
  const fy = groundY(f.z) - f.surfaceAlt();
  let lift = 0, lo = -Infinity, hi = Infinity;
  for (const k in S) {
    const m = k === 'head' ? L.head : 4;
    lift = Math.max(lift, S[k].y - Math.max(fy - (k === 'head' ? L.head : 1.5), J[k].y));
    lo = Math.max(lo, m - S[k].x); hi = Math.min(hi, worldW - m - S[k].x);
  }
  if (!LYING.has(f.state)) return { lift, dx: 0 };
  const ledge = ledgeOf(f);
  if (ledge) {
    const [x0, x1] = span(ledge);
    for (const k of ['hip', 'head']) {
      // A joint lying at the ledge's very end can be a hair past it: held over the ledge too
      if (J[k].x < x0 - 1 || J[k].x > x1 + 1) continue;
      const l = Math.max(lo, Math.min(x0, J[k].x) - S[k].x), h = Math.min(hi, Math.max(x1, J[k].x) - S[k].x);
      if (l <= h) { lo = l; hi = h; }
    }
  }
  return { lift, dx: lo <= hi ? clamp(0, lo, hi) : (lo + hi) / 2 };
}
// What is left to move by need now of a body that was had outside as its ease started: that much, less as
// the ease goes on, is let be, so coming inside is eased too
const rest = (need, had) => (need > 0 ? Math.max(0, need - Math.max(0, had)) : Math.min(0, need - Math.min(0, had)));

function startEase(f, J, was) {
  const dt = f.time - was.time, now = f.drawFacing(), pose = clonePose(was.pose);
  let { a, fac } = was;
  // Every key of a pose is an angle, so the same body seen facing the other way has each one, and its
  // turn, the other way (#803)
  const over = fac * now < 0 && (LYING.has(f.state) || Math.abs(wrap(a)) > TILT);
  if (over) { a = -a; fac = -fac; for (const k of KEYS) pose[k] = -pose[k]; if (f.contact) f.contact.pose = mirrored(f.contact.pose); }
  // The short way round for the torso, whose pose turns it as well: a handstand is a turn of the pose alone
  // (t near 2.75 in moves.js). By the turn alone, one that landed on its side swung 250 degrees round, legs
  // down through the ledge, which held its hip up until the last step dropped it, head and all (#984).
  // The limbs go round with the turn, so they stay bent as the two poses bend them
  const lean = pose.t - f.pose.t;
  a = wrap(a - f.rot + lean) - lean;
  // ahead: how far the way the drawn body is seen to face, partway through a turn of its own, is from the
  // game's (#962)
  const e = f.ease = { t: 0, ahead: ((f.face ?? was.fac) - was.fac) * (over ? -1 : 1), secs: EASE[f.state] || (fac * now < 0 ? EASE_ROUND : EASE_ELSE), x: was.x + f.vx * dt - J.hip.x, y: was.y - rise(f, dt) - J.hip.y,
    a, fac, pose, over };
  const o = outside(f, shape(f, J, f.pose, e, 1), J);
  // A ledge it comes up through is easy to be under for a while; the floor is not
  e.lift = isFloor(surfaceUnder(f.x, f.z, groundY(f.z) - f.alt)) ? 0 : o.lift; e.dx = o.dx;
}
// The joints J of f in pose, eased. The drawn body passes face: it turns round at its own pace (#815)
function eased(f, J, pose, face, at) {
  const e = f.ease;
  if (!e) return J;
  const v = 1 - e.t / e.secs, S = shape(f, J, pose, e, v, face, at), o = outside(f, S, J);
  const lift = rest(o.lift, e.lift * v), dx = rest(o.dx, e.dx * v);
  for (const k in S) { S[k].x += dx; S[k].y -= lift; }
  // The head and shoulders never pass a wall, nor does any joint of a lying body (#630)
  let lean = f.wallLean(S);
  if (LYING.has(f.state)) for (const k in S) lean = S[k].x < 0 ? Math.max(lean, -S[k].x) : S[k].x > worldW ? Math.min(lean, worldW - S[k].x) : lean;
  if (lean) for (const k in S) S[k].x += lean;
  return S;
}
// The joints the step keeps for f, and how it leaves the body. Called once a step, once the body is where
// the step leaves it, and again when a hit moves the body after that
function takeJoints(f) {
  const J = f.joints(), was = f.drawn, over = surfaceUnder(f.x, f.z, groundY(f.z) - f.alt);
  let starts = f.starts;
  if (f.invis) { snapJoints(f); return J; }
  if (was) {
    const c = changed(f, was, over), j = jumped(f, J, was, c, over);
    if (j && !LYING.has(f.state) && Math.hypot(J.hip.x - was.J.hip.x, J.hip.y - was.J.hip.y) > FAR) f.ease = null;
    else if (j || (c && f.ease)) startEase(f, J, was);
    // A state started late in the step sets its pose in its first step of its own: looked at again then
    else if (f.st === 0) starts = was.starts;
  }
  const at = { a: f.rot, fac: f.drawFacing(), pose: f.pose }, S = eased(f, J, f.pose, undefined, at);
  f.drawn = { x: S.hip.x, y: S.hip.y, a: at.a, fac: at.fac, pose: clonePose(at.pose), J,
    time: f.time, starts, move: f.move, ph: f.md ? f.md.ph : undefined, facing: f.facing, side: f.fallSign, spin: f.spin, over };
  return S;
}
// Moves f's ease on by dt
function stepEase(f, dt) {
  if (f.ease && (f.ease.t += dt) >= f.ease.secs) f.ease = null;
}
// The next joints of f are its own at once
function snapJoints(f) {
  f.ease = f.drawn = f.contact = null;
}
// Pose p as the same body seen facing the other way has it: every key is an angle
const mirrored = p => Object.fromEntries(KEYS.map(k => [k, -p[k]]));
// Has f face the other way, seen as the same body as before: every key of a pose is an angle, so each one and the turn
// are the other way too (#803). So is what is kept of how it was drawn, or it would be seen to turn round
function turnOver(f) {
  const e = f.ease, d = f.drawn;
  f.facing = -f.facing; f.rot = -f.rot; f.pose = mirrored(f.pose);
  if (f.contact) f.contact.pose = mirrored(f.contact.pose);
  if (f.face) f.face = -f.face;
  if (e) f.ease = { ...e, a: -e.a, fac: -e.fac, ahead: -e.ahead, pose: mirrored(e.pose) };
  if (d) f.drawn = { ...d, a: -d.a, fac: -d.fac, facing: -d.facing, pose: mirrored(d.pose) };
}
// Has f's pose lean less by lean, which its turn takes on, and so the one of a strike's contact: with that left as it
// was the body was drawn to lean twice (#1192)
function tipInto(f, lean) {
  f.pose = turnedPose(f.pose, lean);
  if (f.contact) f.contact.pose = turnedPose(f.contact.pose, lean);
}
// For a launch (Fighter.tumbleOn), which holds a body by its hip: called before it, returns what to call after it. A
// turned body keeps its turn, and tumbles about where its hip was (#819), as one in the air does (#850). One tipped
// over by its pose has that lean made its turn, or it would stand up into the tumble's own pose, and it spins on
// the way it is tipped, not back up past its feet (#1107). One upright on its feet is left alone
function keepTumble(f) {
  const { rot, tilt, tipped, borne } = f, base = Math.max(f.surfaceAlt(), 2);
  const hip = f.W && (rot || borne) ? f.joints().hip : null;
  return () => {
    if (!hip) { f.rot = 0; return; }   // One not drawn yet
    const lean = tipped && !rot ? f.pose.t - TUMBLE.t : 0;
    f.rot = rot + lean; tipInto(f, lean);
    if (tipped) f.rotV = sgn(tilt) * Math.abs(f.rotV);
    f.x = hip.x;
    f.alt = Math.max(base, groundY(f.z) - 14 - hip.y);   // A body lying on a ledge stays over it
    f.retake();
  };
}

export { EASE_ELSE, eased, takeJoints, stepEase, snapJoints, turnOver, tipInto, keepTumble };
