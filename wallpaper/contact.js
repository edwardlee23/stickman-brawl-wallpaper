// The contact of a strike (issue #1164). A strike lands early on its way, and the hit stop holds the picture
// there, so the body that struck is drawn in the pose the strike was made for (A in moves.js) from that
// step on, and goes back into the game's own over the next few. Drawing only: nothing here changes a field
// the fight reads or draws a random number, so a seed gives the same rounds with it as without.
//
// f.contact is all there is of it: the pose, and how much of it is left, 1 until the hit stop ends, as no
// step runs in one. The pose is blended over the game's wherever a drawn pose is made (motion.js, ease.js).
//
// The one who was hit shakes while the stop lasts (issue #1165): sideways on its feet, which stay where they are, up
// and down in the air. f.jolt says how hard, for the one step a hit is fresh. No step runs in a stop, so the shake goes by
// how much of it is gone, and is laid over the joints of the frame alone (renderBetween() in main.js)
import { cfg } from './config.js';
import { clamp } from './util.js';
import { L, clonePose, lerpPose, limbTo, fk } from './skeleton.js';
import { worldW, groundY } from './world.js';
import { TOP_H, UNDER_H, ceilingOver } from './platforms.js';

const CONTACT_BACK = 0.08;   // Seconds of the way back into the game's pose
// A fist or foot this far past the line of the body it hits is stopped there; nearer, it is seen to touch it
const CONTACT_PAST = 6;
// The limbs a strike can be stopped with by bending them: the joint each hangs from, and its two pose keys.
// An elbow or a knee has no bend to give, and is at most one bone past
const STOPPED_LIMB = { hF: ['sh', 'aF', 'eF'], hB: ['sh', 'aB', 'eB'], fF: ['hip', 'lF', 'kF'], fB: ['hip', 'lB', 'kB'] };
const BODY_LINES = [['sh', 'hip'], ['sh', 'head'], ['hip', 'kF'], ['hip', 'kB'], ['kF', 'fF'], ['kB', 'fB']];

// How far a hit shakes a body at first, in world units: by the health it takes, up to JOLT_MOST, which a knockout has; the
// share of it with Reduce motion on, which is for the screen, not for one body (the owner's choice, #1165); and its swings a second
const JOLT = 2, JOLT_DMG = 0.4, JOLT_MOST = 7, JOLT_CALM = 0.6, JOLT_RATE = 22;
const FOOTED = 3;   // A body this near to the surface under it stands on it

// How far along the way from R to P, 0 to 1, it first meets the body with joints J; 1 where it does not
function meets(R, P, J) {
  const dx = P.x - R.x, dy = P.y - R.y;
  let first = 1;
  for (const [a, b] of BODY_LINES) {
    const A = J[a], ex = J[b].x - A.x, ey = J[b].y - A.y, den = dx * ey - dy * ex;
    if (!den) continue;   // Side by side
    const u = ((A.x - R.x) * ey - (A.y - R.y) * ex) / den, v = ((A.x - R.x) * dy - (A.y - R.y) * dx) / den;
    if (u >= 0 && v >= 0 && v <= 1) first = Math.min(first, u);
  }
  return first;
}
// Pose A of a strike with the joint hit, which puts the striker's joints at J, its fist or foot stopped at the
// body with joints at: the limb bends, and the rest of the pose stays as it was drawn. face: the way it is drawn to face
function stoppedAt(A, hit, J, at, face) {
  const p = clonePose(A), limb = STOPPED_LIMB[hit];
  if (!limb) return p;
  const R = J[limb[0]], P = J[hit], u = meets(R, P, at);
  if ((1 - u) * Math.hypot(P.x - R.x, P.y - R.y) <= CONTACT_PAST) return p;
  // A body stands on its lowest joint. Where that was the one stopped, a stomping foot say, it comes down by sink
  for (let i = 0, sink = 0; i < 3; i++) {
    limbTo(p, limb[1], limb[2], (P.x - R.x) * u * face, (P.y - R.y) * u - sink);
    sink = fk(p).hip.y - fk(A).hip.y;
  }
  return p;
}

// Moves f's contact on by dt
function stepContact(f, dt) {
  if (f.contact && (f.contact.left -= dt / CONTACT_BACK) <= 0) f.contact = null;
}
// Pose p of f, as its contact holds it: changed in place
function contactPose(f, p) {
  return f.contact ? lerpPose(p, f.contact.pose, f.contact.left, p) : p;
}

// How hard a hit that takes dmg health shakes the one it lands on
const joltOf = dmg => Math.min(JOLT_MOST, JOLT + JOLT_DMG * dmg);
// The drawn joints V of f, shaken: t seconds into a hit stop of which the share left is still to go
function shaken(f, V, left, t) {
  const head = { ...V, top: { x: V.head.x, y: V.head.y - L.head }, chin: { x: V.head.x, y: V.head.y + L.head } };
  const xs = Object.values(head).map(p => p.x), ys = Object.values(head).map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), high = Math.min(...ys), low = Math.max(...ys);
  const d = f.jolt * (cfg.reduceMotion ? JOLT_CALM : 1) * left * Math.cos(2 * Math.PI * JOLT_RATE * t);
  const room = groundY(f.z) - f.surfaceAlt() - low, S = {};
  if (room < FOOTED) {
    // Its lowest point stays put, and from halfway up it moves in full, as far as the walls let it
    const dx = clamp(d, Math.min(0, -x0), Math.max(0, worldW - x1)), half = (low - high) / 2;
    for (const k in V) S[k] = { x: V[k].x + dx * Math.min(1, (low - V[k].y) / half), y: V[k].y };
  } else {
    const roof = Math.max(0, ceilingOver(low, x0, x1) + TOP_H + UNDER_H);
    const dy = clamp(d, Math.min(0, roof - high), room);
    for (const k in V) S[k] = { x: V[k].x, y: V[k].y + dy };
  }
  return S;
}

export { JOLT_MOST, joltOf, shaken, stoppedAt, stepContact, contactPose };
