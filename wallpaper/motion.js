// The drawn body (livelier motion; its turns, #815): what is added to a fighter's game pose on its
// way to the screen. Drawing only: the fight reads the game's own joints
import { clamp, approach, ease } from './util.js';
import { L, KEYS, GUARD, TAUNTS, FLAIR, clonePose, armTo, fk } from './skeleton.js';
import { BREATH } from './world.js';
import { bgHash } from './background.js';
import { eased } from './ease.js';
import { stepContact, contactPose } from './contact.js';
import { wayOf, stepEntrance, entranceFacing, entrancePose, movedJoints } from './entrance.js';

// The drawn body is the game pose plus a damped offset per pose key (livelier motion, layer 1):
// the offset is kicked by the pose's acceleration times g and springs back at w rad/s with
// damping ratio z, so a pose that stops sharply overshoots a little and settles. Drawing only:
// hits, grabs and items read the game pose, so the fight is unchanged. The acceleration is
// clamped to amax rad/s/s, so a pose set in one frame (a landing, a flinch) kicks the offset
// by a bounded amount instead of by the whole snap.
const LOOK = { w: 40, z: 0.5, g: 0.35, amax: 400 };
const LOOK_STEP = 1 / 240;   // Longest spring sub-step, so a slow frame rate stays stable
// The lag of the drawn head and hands (layer 4): a spring at w rad/s with damping ratio z per
// point, at most max px from where the pose puts it, driven by at most amax px/s/s, and the
// joint each point hangs from
const LAG = { w: 22, z: 0.45, max: { head: 3, hand: 5 }, amax: 3000 };
const LAG_PARENT = { head: 'sh', hF: 'eF', hB: 'eB' };
// The pose keys of the limb that leads each joint a strike can land with
const LEAD_LIMB = { hF: ['aF', 'eF'], hB: ['aB', 'eB'], eF: ['aF'], eB: ['aB'], fF: ['lF', 'kF'], fB: ['lB', 'kB'], kF: ['lF'], kB: ['lB'] };
// Seconds the drawn body takes to turn round, from facing one way to facing the other (#815)
const TURN_VIEW = 0.1;

// How a fighter of each main style stands and waits (#1167): what it does to GUARD, which the game keeps. At time
// t, hip: the hip's height; feet: how far behind and ahead of it the back and the front foot stand; lean: the torso's;
// back, front: each hand, ahead of the shoulder and below it. Both feet stay where they are on the floor while the
// body moves over them; lift takes the front one off it. squat turns the back knee out behind, as in a squat seen from ahead
const wave = (t, secs) => Math.sin(t * Math.PI * 2 / secs);
const STANCES = {
  // Both fists at the chin, weaving
  boxing(t) { const s = wave(t, 1.1); return { hip: 36 - Math.abs(s) * 2, feet: [-13 - s * 2, 14 - s * 2], lean: 0.24 + s * 0.05, back: [11, -3], front: [14, -6] }; },
  // Tall, hands high, the front foot tapping
  muaythai(t) { const s = Math.max(0, wave(t, 0.9)); return { hip: 42.5, feet: [-5, 9], lean: -0.06, back: [13, -17], front: [20, -19], lift: 3 + s * 7 }; },
  // Side on and bouncing on long legs, the front arm low
  taekwondo(t) { const s = Math.abs(wave(t, 0.8)); return { hip: 36 + s * 3, feet: [-20, 17], lean: -0.3, back: [16, -4], front: [22, 23] }; },
  // Nearly upright, both hands out for the jacket
  judo(t) { const s = wave(t, 1.7); return { hip: 38, feet: [-12 - s, 13 - s], lean: 0.16, back: [28 + s, 9], front: [30, -12 + s] }; },
  // Bent double, hands at the height of the knees
  wrestling(t) { const s = wave(t, 1.4); return { hip: 31 + s, feet: [-19, 15], lean: 0.95, back: [15, 22 + s * 2], front: [25, 15 - s * 2] }; },
  // A wide squat, arms spread
  sumo(t) { const s = wave(t, 2.4); return { hip: 27 + s, feet: [-25, 25], lean: 0.14, back: [-30, 13 - s * 2], front: [30, 13 + s * 2], squat: true }; },
  // Swaying low over a leg stretched far behind, one arm across the face
  capoeira(t) { const s = wave(t, 1.8); return { hip: 26 - s * 2, feet: [-32 - s * 3, 14 - s * 3], lean: 0.52 + s * 0.1, back: [14, -6], front: [-16 - s * 8, 23] }; },
  // One hand held open in front, the other behind
  super(t) { const s = wave(t, 2); return { hip: 38, feet: [-19, 17], lean: -0.05, back: [-8, 20], front: [33, 1 + s] }; },
  // Upright with a hand raised, as if a flame stood on it
  magic(t) { const s = wave(t, 2.6); return { hip: 43.5, feet: [-4, 4], lean: -0.08, back: [-4, 31], front: [15, -28 + s * 2] }; },
  // Crouched, one hand near the floor and one drawn back
  ninjutsu(t) { const s = wave(t, 2.2); return { hip: 22 + s, feet: [-15, 20], lean: 0.62, back: [-31, -11 - s], front: [18, 24] }; },
};
// A stance is taken up at this rate a second, and left in STANCE_OUT seconds, or sooner for a strike: that is drawn
// where the fight has it. A taunt takes its place at the taunt's own pace. It goes as the fighter runs, from
// STANCE_WALK to STANCE_RUN in px/s: a walk keeps it, a dash does not
const STANCE_IN = 9, STANCE_OUT = 0.1, TAUNT_IN = 0.25, STANCE_WALK = 120, STANCE_RUN = 250;
// Bends leg k ('F' or 'B') of pose p so that its foot is x ahead of the hip and y below it, which it must reach, the
// knee to the front or, out, behind
function legTo(p, k, x, y, out) {
  const bend = 2 * Math.acos(Math.hypot(x, y) / (L.thigh + L.shin)) * (out ? -1 : 1);   // Both halves are as long
  p['k' + k] = -bend; p['l' + k] = Math.atan2(x, y) + bend / 2;
}
function stancePose(style, t) {
  const { hip, feet, lean, back, front, lift = 0, squat } = STANCES[style](t), p = { t: lean };
  legTo(p, 'B', feet[0], hip, squat); legTo(p, 'F', feet[1], hip - lift);
  armTo(p, 'B', ...back); armTo(p, 'F', ...front);
  return p;
}

// What Fighter extends: the drawn pose and joints of a body
class DrawnBody {
  // Puts the drawn pose back on the game pose, at rest, with no lag. Not its facing: a turn cut short by
  // ice or a knockout goes on from where it is (#962)
  resetLook() {
    const d = {}, v = {}, v0 = {}, lag = {};
    for (const k of KEYS) { d[k] = 0; v[k] = 0; v0[k] = 0; }
    for (const k in LAG_PARENT) lag[k] = { x: 0, y: 0, vx: 0, vy: 0 };
    this.look = { d, v, p0: clonePose(this.pose), v0, lag, par: null, bvx: this.vx, bva: this.va, carry: 0 };
    this.flair = { w: 0, k: 0, n: this.flair ? this.flair.n : 0 };   // A taunt's weight, kind and count
    this.stance ??= { of: null, w: 0, t: this.id };   // The style it stands in, how far, and its own clock: ice stops it
  }
  // Moves the spring offset and the lag on by dt. A frozen or ragdoll body is drawn as it is, but for its turn.
  stepLook(dt) {
    stepEntrance(this, dt); stepContact(this, dt);
    if (this.state === 'frozen' || this.rag) { this.resetLook(); this.stepFace(dt); this.stepGear(dt); return; }
    // A taunt eases in while the fighter stands waiting for its target to get up, and out once
    // it moves; each one is picked from the fighter and how many it has made, not fightRand.
    // Out of idle it is gone at once: a strike, block or flinch is drawn as the fight sees it (#499)
    const fl = this.flair, want = this.taunting();
    if (want && fl.w === 0) { fl.n++; fl.k = Math.floor(bgHash(this.id * 31 + fl.n * 7) * TAUNTS.length); }
    fl.w = this.state === 'idle' ? approach(fl.w, want ? 1 : 0, dt * 4) : 0;
    // A step shorter than a sub-step (a test's or a caller's short update()) is
    // carried into the next one: speeds taken over a sliver would kick the springs wildly
    const look = this.look;
    look.carry += dt;
    if (look.carry < LOOK_STEP) return;
    dt = look.carry; look.carry = 0;
    this.stepFace(dt); this.stepGear(dt); this.stepStance(dt);
    const { d, v, p0, v0 } = look, { w, z, g, amax } = LOOK;
    const n = Math.ceil(dt / LOOK_STEP), h = dt / n;
    // The point a strike lands with leads it, so it is drawn where it hits: until the strike is
    // over, a striking hand has no lag and its limb no offset (a staff would magnify either)
    const m = this.state === 'attack' ? this.move : null, lead = m && !m.type && this.st < m.wind + m.act ? m.hit : null;
    const still = LEAD_LIMB[lead] || [];
    for (const k of KEYS) {
      const vel = (this.pose[k] - p0[k]) / dt, acc = clamp((vel - v0[k]) / dt, -amax, amax);
      p0[k] = this.pose[k]; v0[k] = vel;
      if (still.includes(k)) { d[k] = 0; v[k] = 0; continue; }
      for (let i = 0; i < n; i++) {
        v[k] += (-w * w * d[k] - 2 * z * w * v[k] - g * acc) * h;
        d[k] += v[k] * h;
      }
    }
    // The lag (layer 4), in the fighter's own frame: x forward, y down. It is driven by the
    // acceleration of the joint each point hangs from and by the body's change of speed (not
    // of place, so a teleport moves nothing), then clamped.
    const J = fk(this.lookPose()), par = look.par || {};
    const bx = (this.vx - look.bvx) / dt * this.drawFacing(), by = -(this.va - look.bva) / dt;
    look.bvx = this.vx; look.bva = this.va;
    for (const k in LAG_PARENT) {
      const P = J[LAG_PARENT[k]], q = par[k] || { x: P.x, y: P.y, vx: 0, vy: 0 };
      const vx = (P.x - q.x) / dt, vy = (P.y - q.y) / dt;
      let ax = (vx - q.vx) / dt + bx, ay = (vy - q.vy) / dt + by;
      const a = Math.hypot(ax, ay);
      if (a > LAG.amax) { ax *= LAG.amax / a; ay *= LAG.amax / a; }
      par[k] = { x: P.x, y: P.y, vx, vy };
      if (k === lead) { Object.assign(look.lag[k], { x: 0, y: 0, vx: 0, vy: 0 }); continue; }
      const o = look.lag[k], max = k === 'head' ? LAG.max.head : LAG.max.hand, lw = LAG.w, lz = LAG.z;
      for (let i = 0; i < n; i++) {
        o.vx += (-lw * lw * o.x - 2 * lz * lw * o.vx - ax) * h;
        o.vy += (-lw * lw * o.y - 2 * lz * lw * o.vy - ay) * h;
        o.x += o.vx * h; o.y += o.vy * h;
        const r = Math.hypot(o.x, o.y);
        if (r > max) { o.x *= max / r; o.y *= max / r; o.vx *= 0.5; o.vy *= 0.5; }
      }
    }
    look.par = par;
  }
  // The game pose plus the spring offset
  lookPose() {
    const p = {};
    for (const k of KEYS) p[k] = this.pose[k] + this.look.d[k];
    this.addFlair(p);
    return entrancePose(this, contactPose(this, this.addStance(p)));
  }
  // Takes up the stance of its main style while it stands or walks with someone to fight, and leaves it for
  // whatever else it does. A new main style waits for the old one's stance to be left
  stepStance(dt) {
    const s = this.stance, m = this.state === 'attack' && !this.move.type ? this.move : null, taunts = this.taunting();
    if (!s.w) s.of = this.main;
    s.t += dt;
    const stands = this.state === 'idle' && this.target && !taunts && s.of && s.of === this.main;
    const want = stands ? clamp((STANCE_RUN - Math.abs(this.vx)) / (STANCE_RUN - STANCE_WALK), 0, 1) : 0;
    const left = m ? m.wind - this.st : Infinity;
    if (want > s.w) s.w += (want - s.w) * (1 - Math.exp(-STANCE_IN * dt));
    else s.w = left > 0 ? approach(s.w, want, dt * Math.max(1 / (taunts ? TAUNT_IN : STANCE_OUT), s.w / left)) : 0;
  }
  // Adds k of what its stance does to GUARD to pose p, in place: a step, a breath or a flinch goes on in it
  addStance(p, k = 1) {
    const { of, w, t } = this.stance;
    if (!w) return p;
    const S = stancePose(of, t);
    for (const key of KEYS) p[key] += (S[key] - GUARD[key]) * w * k;
    return p;
  }
  // Turns the drawn body toward the way the game's body faces, over TURN_VIEW seconds and through
  // edge on: placed by its facing alone, it was mirrored in one step (#815). face runs from -1 to
  // 1; null, for a body new or just teleported, is the way it faces. Out of sight it follows at once,
  // and where an ease turns the game's body round (ease.js) it goes with that, closing at its own pace what
  // it was ahead by as the ease began (#962): a wall run's kick can land before that ease is through, where
  // its foot is drawn (#881). A strike's turn is through as its active time starts, and in that time it follows at once, so the strike is drawn
  // where it hits. A spinning one turns the game's body there, so the drawn one starts ahead of it (#897)
  stepFace(dt) {
    let want = this.drawFacing();
    const e = this.ease;
    if (e && this.drawn && (e.over || e.fac !== want)) {
      this.face = clamp(this.drawn.fac + approach(e.ahead, 0, e.t * 2 / TURN_VIEW), -1, 1);
      return;
    }
    want = entranceFacing(this) ?? want;
    if (this.invis || this.face === null) { this.face = want; return; }
    const m = this.state === 'attack' ? this.move : null;
    const left = m && !m.type && this.st < m.wind + m.act ? m.wind - this.st : Infinity;
    if (left > 0 && left <= TURN_VIEW && m.spin) want = -this.facing;
    this.face = left <= 0 ? want : approach(this.face, want, dt * Math.max(2 / TURN_VIEW, Math.abs(want - this.face) / left));
  }
  viewFacing() { return (this.face ??= this.drawFacing()); }
  // The way the head gear looks follows the drawn body's at a turn's pace: where an ease holds a body as
  // the same one turned the other way, its facing changes in one step while the head stays put (#898)
  stepGear(dt) {
    this.gear = this.invis ? this.viewFacing() : approach(this.viewGear(), this.viewFacing(), dt * 2 / TURN_VIEW);
  }
  viewGear() { return (this.gear ??= this.viewFacing()); }
  // What the drawn pose p adds to the game pose, which hits never see: a slow breath while
  // standing (the chest rising, the arms lifting with it) and the taunt eased in over it
  addFlair(p) {
    if (this.state === 'idle' || this.state === 'wait') {
      const still = 1 - Math.min(1, Math.abs(this.vx) / 60), b = Math.sin(this.time * BREATH + this.id * 1.7) * still;
      p.t -= 0.03 * b; p.aF += 0.05 * b; p.aB += 0.05 * b;
    }
    const w = this.state === 'idle' ? this.flair.w : 0;
    if (w > 0) {
      TAUNTS[this.flair.k](FLAIR, this.time);
      const u = ease(w);
      for (const k of KEYS) p[k] += (FLAIR[k] + this.look.d[k] - p[k]) * u;
    }
  }
  // The drawn joints: the game pose plus the spring offset, the head and hands moved by their
  // lag and swung back onto their segment's length round the joint they hang from, placed as
  // joints() places the game joints
  viewJoints() {
    const J = fk(this.lookPose());
    for (const k in LAG_PARENT) {
      const o = this.look.lag[k];
      if (!o.x && !o.y) continue;
      const P = J[LAG_PARENT[k]], r = Math.hypot(J[k].x - P.x, J[k].y - P.y);
      const qx = J[k].x + o.x - P.x, qy = J[k].y + o.y - P.y, s = r / (Math.hypot(qx, qy) || 1);
      J[k] = { x: P.x + qx * s, y: P.y + qy * s };
    }
    // An eased hip keeps its distance from the game's, held as the game holds it
    const V = eased(this, this.place(J, this.ease ? this.drawFacing() : this.viewFacing()), this.lookPose(), this.viewFacing());
    // The game's body is moved in from a wall by its own pose, which has yet to lean as far as the contact's (#1164)
    const lean = this.contact && !this.rag ? this.wallLean(V) : 0;
    if (lean) for (const k in V) V[k].x += lean;
    return movedJoints(this, V);
  }
  // How faded it is drawn, with all that goes with it: by its move, and by the entrance it makes (#1147)
  get shown() { return this.alpha * wayOf(this.entrance).alpha; }
}

export { LOOK, LAG, TURN_VIEW, DrawnBody };
