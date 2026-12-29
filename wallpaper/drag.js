// Drag to throw (optional, issue #1063): the pointer takes hold of a fighter, drags it and throws it.
// A press on a fighter puts it in the state 'grabbed', in which it only hangs from the pointer: hang() is
// its step, called from Fighter.act(). A move of the pointer only keeps where it is, and the body follows in
// the fight's own steps, at HAND_MOST at most. So a pointer that moves during a hit stop, in slow motion or
// at 300% Speed pulls no harder than any other, and a body let go of flies on at the speed it had.
// Every end of a hold goes through letGo(). A release may never arrive, as Wallpaper Engine passes the
// mouse on only while the desktop is in front, so a hold ends by itself after HOLD_SECS too. Nothing here
// takes health, so no throw decides a round. Knocked-out bodies are left alone: a ragdoll has no
// state or hip to hold it by, and would need a second way of hanging.
import { cfg } from './config.js';
import { clamp, approach, mid } from './util.js';
import { L, HANG, clonePose, lerpPose } from './skeleton.js';
import { SW, SH, worldW, groundY, maxAlt, worldAt, fighters } from './world.js';
import { FLOOR, placeOn } from './platforms.js';
import { impact, shatterIce } from './fx.js';
import { hitOnPath } from './reach.js';
import { roundOver } from './rounds.js';

const GRAB_R = 24;        // How near to a joint of a body a press takes hold of it: no point of a bone is farther than 17
const HOLD_SECS = 5;      // The longest hold, in real seconds
const PULL = 20;          // The body closes this many times its distance to the pointer a second
const HAND_MOST = 1100;   // The fastest a body is dragged, and so thrown: about as fast as the fight's own launches
const THROW_LEAST = 250;  // A body let go of slower than this is dropped, not thrown
const HANG_TURN = 8;      // Radians a second a body turns at to hang along its movement
const FLUNG_DEPTH = 30;   // How far in depth from its own a thrown body knocks others over: the pointer cannot aim in depth
const FLUNG_LEAST = 250;  // A body slower than this knocks nobody over

let hold = null;    // { f, id, at, left }: the fighter held, the pointer's id and place in the world, the real seconds left
let flung = [];     // { f, starts, met }: each body thrown and still flying from it (f.starts), and whom it has knocked over

// A press: takes hold of the nearest living fighter in sight, if one is close enough. Returns whether it did.
// One waiting for its turn (Ladder, Tournament) is no part of the fight, and one whose health a throw has
// taken is knocked out as it lands (#784)
function takeHold(e) {
  if (!cfg.dragThrow || hold || roundOver) return false;
  const at = worldAt(e);
  let best = null, near = GRAB_R;
  for (const f of fighters) {
    if (!f.W || !f.alive || f.hp <= 0 || f.invis || f.state === 'wait') continue;
    const d = Math.min(...Object.values(f.V ?? f.W).map(j => Math.hypot(j.x - at.x, j.y - at.y)));   // As it is drawn
    if (d <= near) { near = d; best = f; }
  }
  if (!best) return false;
  hold = { f: best, id: e.pointerId, at, left: HOLD_SECS };
  pickUp(best);
  return true;
}
// f leaves whatever it was doing and hangs by its hip from where that was, turned as it was, and whoever was
// after it looks for someone else
function pickUp(f) {
  if (f.state === 'frozen') shatterIce(f.bodyPoint());   // As a hit does (issue #354)
  const { hip } = f.W, rot = Math.atan2(Math.sin(f.rot), Math.cos(f.rot));   // The short way back upright
  f.clearMove();
  f.setState('grabbed');
  f.th = null; f.subFrom = null; f.juggle = 0; f.rot = rot;
  f.vx = f.va = f.vz = 0;
  holdHip(f, hip);
  for (const e of fighters) if (e.target === f) e.retarget = 0;
}
// Puts f with its hip at hip, inside the walls and never down through its ledge
function holdHip(f, hip) {
  const base = f.surfaceAlt();
  f.holdAt(hip);
  f.x = placeOn(FLOOR, f.x); f.alt = clamp(f.alt, base, Math.max(base, maxAlt(f.z)));
  f.retake();
}
// The pointer moved. No button down: its release went elsewhere. The browser goes on sending the moves of a
// mouse dragged out of the window
function dragTo(e) {
  if (!hold || e.pointerId !== hold.id) return;
  if (e.buttons === 0 || e.clientX < 0 || e.clientX > SW || e.clientY < 0 || e.clientY > SH) letGo();
  else hold.at = worldAt(e);
}
// The pointer was released, cancelled or left the window
function endDrag(e) {
  if (hold && e.pointerId === hold.id) letGo();
}
// Ends the hold, if there is one: the body flies or drops on from where it hangs. A round that started
// meanwhile has other fighters, and the one held is gone
function letGo() {
  const f = hold?.f;
  hold = null;
  if (!f || !fighters.includes(f)) return;
  if (Math.hypot(f.vx, f.va) >= THROW_LEAST) {
    f.launch(f.vx, f.va);
    flung.push({ f, starts: f.starts, met: new Set() });
  } else {   // Dropped onto its feet
    const { hip } = f.joints();
    f.setState('air');
    holdHip(f, hip);
  }
}
// Ends a hold whose round is over or gone, or whose time is up: real is the real time that has passed
function stepHold(real) {
  if (hold && (roundOver || !fighters.includes(hold.f) || (hold.left -= real) <= 0)) letGo();
}

// A step of the body held: its chest goes after the pointer, inside the walls, over the surface under it and
// under the top. It is held by its hip as a launched body is, so letting go moves nothing
function hang(f, dt) {
  const J = f.joints(), chest = mid(J.sh, J.hip), { x, alt } = f;
  // No nearer to a wall than the head reaches from the chest, whichever way the body turns
  const dx = clamp(hold.at.x, L.torso, worldW - L.torso) - chest.x, dy = hold.at.y - chest.y;
  const v = Math.min(PULL, HAND_MOST / (Math.hypot(dx, dy) || 1));
  f.x = placeOn(FLOOR, x + dx * v * dt);
  f.alt = clamp(alt - dy * v * dt, f.catchAlt(groundY(f.z) - alt), maxAlt(f.z));
  f.vx = (f.x - x) / dt; f.va = (f.alt - alt) / dt;
  // The legs trail behind the movement, and the arms fly up as it goes down
  const lean = f.vx * f.facing / HAND_MOST, drop = Math.max(0, -f.va) / HAND_MOST, p = clonePose(HANG);
  f.rot = approach(f.rot, lean, HANG_TURN * dt);
  for (const k of ['aF', 'aB', 'lF', 'lB']) p[k] -= lean;
  p.aF += drop * 2; p.aB -= drop * 2;
  lerpPose(f.pose, p, Math.min(1, dt * 12), f.pose);
  // With its feet on the surface, place() lifts the body off it. That lift is made its altitude, so that it
  // rises with the pointer at once, and stands still while the pointer pulls it down. Not past the top, which
  // would take it down again the next step: a ledge in a low world has just room for a body
  const lift = Math.min(groundY(f.z) - 14 - f.joints().hip.y, maxAlt(f.z)) - f.alt;
  if (lift > 0) { f.alt += lift; if (f.va < 0) f.va = Math.min(0, f.va + lift / dt); }
}

// A thrown body knocks over whom it flies into, once each, friend or foe, as a click blast does: no health is lost
function flungHits() {
  flung = flung.filter(o => fighters.includes(o.f) && o.f.starts === o.starts);
  for (const { f, met } of flung) {
    for (const e of fighters) {
      if (Math.hypot(f.vx, f.va) < FLUNG_LEAST) break;
      if (e === f || met.has(e) || !e.hittable || !e.W || Math.abs(e.z - f.z) > FLUNG_DEPTH || !hitOnPath(f.W.sh, f.W.hip, e.W, 6)) continue;
      met.add(e);
      const at = e.bodyPoint();
      impact(at.x, at.y, false);
      e.blow(f.vx * 0.7, 180);
      f.vx *= 0.6;
    }
  }
}

export { takeHold, dragTo, endDrag, letGo, stepHold, hang, flungHits };
