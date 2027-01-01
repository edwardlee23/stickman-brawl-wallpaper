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
import { clamp, approach } from './util.js';
import { L, HANG, clonePose, lerpPose } from './skeleton.js';
import { SW, SH, worldW, groundY, maxAlt, worldAt, fighters } from './world.js';
import { FLOOR, placeOn, catchAlt } from './platforms.js';
import { impact, shatterIce } from './fx.js';
import { hitOnPath } from './reach.js';
import { roundOver } from './rounds.js';
import { keepDrawn } from './entrance.js';
import { snapJoints } from './ease.js';

const GRAB_R = 24;        // How near to a joint of a body a press takes hold of it: no point of a bone is farther than 17
const HOLD_SECS = 5;      // The longest hold, in real seconds
const PULL = 20;          // The body closes this many times its distance to the pointer a second
const HAND_MOST = 1100;   // The fastest a body is dragged, and so thrown: about as fast as the fight's own launches
const THROW_LEAST = 250;  // A body let go of slower than this is dropped, not thrown
const HANG_TURN = 8;      // Radians a second a body turns at to hang along its movement
const FLUNG_DEPTH = 30;   // How far in depth from its own a thrown body knocks others over: the pointer cannot aim in depth
const FLUNG_LEAST = 250;  // A body slower than this knocks nobody over

// { f, id, at, grip, buttons, left }: the fighter held, the pointer's id and place in the world, where its hip hangs
// from there (null until the pointer first moves), whether the pointer has told of a button down, the real seconds left
let hold = null;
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
  hold = { f: best, id: e.pointerId, at, grip: null, buttons: e.buttons > 0, left: HOLD_SECS };
  pickUp(best);
  return true;
}
// f leaves whatever it was doing and hangs by its hip from where that was, turned as it was. Whoever is
// after it looks for someone else (outOfReach in fighter.js)
function pickUp(f) {
  if (f.state === 'frozen') shatterIce(f.bodyPoint());   // As a hit does (issue #354)
  // In its entrance it is taken where it is drawn, off the place the game has it at: with no ease from there (#1157)
  const coming = f.entrance && f.V, hip = coming ? keepDrawn(f) : f.W.hip;
  const rot = Math.atan2(Math.sin(f.rot), Math.cos(f.rot));   // The short way back upright
  f.clearMove();
  f.setState('grabbed');
  f.th = null; f.juggle = 0; f.rot = rot;
  f.vx = f.va = f.vz = 0;
  if (coming) { f.x = hip.x; snapJoints(f); }
  holdHip(f, hip);
}
// Puts f with its hip at hip, inside the walls and never down through its ledge
function holdHip(f, hip) {
  const base = f.surfaceAlt();
  f.holdAt(hip);
  f.x = placeOn(FLOOR, f.x); f.alt = clamp(f.alt, base, Math.max(base, maxAlt(f.z)));
  f.retake();
}
// The pointer moved. No button down any more: its release went elsewhere. A host that never tells of a button says
// nothing by it (#1085). The browser goes on sending the moves of a mouse dragged out of the window
function dragTo(e) {
  if (!hold || e.pointerId !== hold.id) return;
  if ((hold.buttons && e.buttons === 0) || e.clientX < 0 || e.clientX > SW || e.clientY < 0 || e.clientY > SH) { letGo(); return; }
  hold.buttons ||= e.buttons > 0;
  if (!hold.grip) { const { hip } = hold.f.joints(); hold.grip = { x: hip.x - hold.at.x, y: hip.y - hold.at.y }; }
  hold.at = worldAt(e);
}
// The pointer was released, cancelled or left the window
function endDrag(e) {
  if (hold && e.pointerId === hold.id) letGo();
}
// Ends the hold, if there is one: the body flies or drops on from where it hangs
function letGo() {
  const f = hold?.f;
  hold = null;
  if (f?.state !== 'grabbed') return;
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

// The part of speed v that a pull at speed most explains: none against it, and no more than it
const pulledAt = (v, most) => clamp(v, Math.min(0, most), Math.max(0, most));

// A step of the body held: it follows the pointer from where it was taken, inside the walls, over the surface under
// it and under the top. It is held by its hip as a launched body is, so letting go moves nothing. The hip keeps its
// place from the pointer, not the chest: it alone stays put while the body turns upright and starts to hang, so a
// pointer that has not moved pulls at nothing and throws nothing (#1087)
function hang(f, dt) {
  const { hip } = f.joints(), { x, alt } = f, { at, grip } = hold;
  const to = grip ? { x: at.x + grip.x, y: at.y + grip.y } : hip;
  // Clear of the walls by the length of the torso, so that the head stays inside them as the body swings
  const dx = clamp(to.x, L.torso, worldW - L.torso) - x, dy = to.y - hip.y;
  const v = Math.min(PULL, HAND_MOST / Math.hypot(dx, dy));
  f.x = placeOn(FLOOR, x + dx * v * dt);
  f.alt = clamp(alt - dy * v * dt, catchAlt(f.x, f.z, groundY(f.z) - alt), maxAlt(f.z));
  f.vx = (f.x - x) / dt; f.va = (f.alt - alt) / dt;
  // The legs trail behind the movement, and the arms fly up as it goes down
  const lean = f.vx * f.facing / HAND_MOST, drop = Math.max(0, -f.va / HAND_MOST), p = clonePose(HANG);
  f.rot = approach(f.rot, lean, HANG_TURN * dt);
  for (const k of ['aF', 'aB', 'lF', 'lB']) p[k] -= lean;
  p.aF += drop * 2; p.aB -= drop * 2;
  lerpPose(f.pose, p, dt * 12, f.pose);
  // With its feet on the surface, place() lifts the body off it. That lift is made its altitude, so that it
  // rises with the pointer at once. Not past the top, which would take it down again the next step: a ledge in
  // a low world has just room for a body
  const lift = Math.max(0, Math.min(groundY(f.z) - 14 - f.joints().hip.y, maxAlt(f.z)) - f.alt);
  f.alt += lift;
  // Walls and surfaces move the body too, but only what the pointer pulls it at is speed to throw it with
  f.vx = pulledAt(f.vx, (to.x - x) * v); f.va = pulledAt((f.alt - alt) / dt, -dy * v);
}

// A thrown body knocks over whom it flies into, once each, friend or foe, as a click blast does: no health is lost
function flungHits() {
  flung = flung.filter(o => fighters.includes(o.f) && o.f.starts === o.starts);
  for (const { f, met } of flung) {
    for (const e of fighters) {
      if (Math.hypot(f.vx, f.va) < FLUNG_LEAST) break;
      if (e === f || met.has(e) || !e.hittable || Math.abs(e.z - f.z) > FLUNG_DEPTH || !hitOnPath(f.W.sh, f.W.hip, e.W, 6)) continue;
      met.add(e);
      const at = e.bodyPoint();
      impact(at.x, at.y, false);
      e.blow(f.vx * 0.7, 180);
      f.vx *= 0.6;
    }
  }
}

export { takeHold, dragTo, endDrag, letGo, stepHold, hang, flungHits };
