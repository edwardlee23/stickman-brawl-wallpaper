// The stickman: the Fighter class, its states, moves and hits (issue #620)
import { cfg } from './config.js';
import { clamp, approach, ease, easeOut, sgn, fxRand, rand, pick, mid } from './util.js';
import {
  L, LEAN_REACH, KEYS, GUARD, clonePose, lerpPose, FLINCH, BLOCK, DOWN, CROUCH, VICTORIES, TAUNTS,
  FLAIR, AIR, TUMBLE, SPLAT, CHARGE, FIRE, RISE, DIVE, SLAM_UP, SLAM_DN, FLYKICK, RUN, CALL, SEAL,
  WARD, fk, walkPose
} from './skeleton.js';
import {
  MOVES, SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS, BLAST_GAP, CLONES_RUSH, FOLLOW,
  MOVE_BY, ELEMENT
} from './moves.js';
import {
  worldW, DEPTH, G, groundY, maxAlt, LANDED, HIT_STATES, SETTLE, SUB_STATES, isEnemy, fighters,
  shots, shake, setShake, hitStop, victoryOf, BREATH, setLastKO, stats
} from './world.js';
import {
  FLOOR, isFloor, platformAt, ledgeOf, surfaceOf, surfaceUnder, topY, platformAlt, inAir, span,
  fits, placeOn, stopAtEnds, atWall, ceilingOver, inLedge, ragOnLedge, jumpAt
} from './platforms.js';
import {
  spawnSparks, shatterIce, addFx, crack, impact, clash, CLASH_DIST, PARRY_CHANCE, PARRY_STAGGER,
  RING_VA, BELT_THROW, RISE_LOW, FLINCH_RISE, MEET_CHANCE, slideDrag, reelSlide, STANDOFF_RATE,
  STANDOFF_DZ, RUSH_SPEED, puff, dust, debris, quake
} from './fx.js';
import { sfx } from './sound.js';
import { RAG_H, makeRag, stepRag } from './ragdoll.js';
import {
  segDist, lineEnd, shotPath, hitTest, WARN_PAD, REACH, fkOf, poseJoint, reachOf, inBand, reachable,
  inReach, aheadX
} from './reach.js';
import { pickTarget, altSeen, pickMove, favored } from './ai.js';
import { musicDelay, musicTempo } from './music.js';
import { roundOver, setRoundTime } from './rounds.js';
import { shotLife, fanComing } from './shots.js';
import { staffTip, STAFF_HITS, martialOn, withStaff, staffForms, seekItem, u_boomerang } from './items.js';
import { props, breakProp, propOnPath, avoidProps } from './props.js';
import { colorOf } from './render.js';
import { bgHash } from './background.js';

// ---------- Stickman ----------
const TMP = clonePose(GUARD);
// Attacks a dodge steps aside from in depth instead of backing off (#416)
const SIDESTEP = new Set(['beam', 'blast', 'fireball', 'ice', 'shuriken', 'clones']);
// Attacks made right after appearing next to a target (teleport, substitution). Each lands from
// where appearBehind puts the fighter, 28 px away; the back kick, which reaches from 34, does not (#531).
const TELEPORT_FOLLOW = ['hook', 'roundhouse', 'uppercut', 'elbow', 'rising', 'barrage', 'clones'];
// Combos: a strike that lands and leaves its target reeling may run straight on into the next
// strike of a chain, cancelling the rest of its recovery. Each strike lists what it can lead on
// to; the uppercut, back kick and axe kick end a chain, as they launch or knock down.
const COMBO_NEXT = {
  jab: ['jab', 'cross', 'hook', 'lowkick'],
  cross: ['hook', 'uppercut', 'lowkick', 'roundhouse'],
  hook: ['uppercut', 'cross', 'elbow', 'roundhouse'],
  elbow: ['knee', 'uppercut', 'hook'],
  knee: ['elbow', 'uppercut'],
  lowkick: ['roundhouse', 'cross', 'sidekick'],
  teep: ['roundhouse', 'sidekick', 'backkick'],
  roundhouse: ['backkick', 'axekick', 'cross'],
  sidekick: ['backkick', 'axekick'],
  tsuppari: ['harite', 'tsuppari', 'oshidashi'],
  harite: ['tsuppari', 'oshidashi'],
  tachiai: ['tsuppari', 'harite', 'oshidashi'],
};
const COMBO_MAX = 4;        // Strikes at most in one combo
const COMBO_CHANCE = 0.7;   // Chance that a strike which lands leads on to the next
const INIT_PHASE = { beam: 'charge', blast: 0, barrage: 0, rising: 0, dive: 'jump', slam: 'up', teleport: 'out', wallrun: 'run',
  fireball: 'charge', lightning: 'cast', ice: 'cast', shield: 'up',
  shuriken: 'cast', clones: 'split', smoke: 'out', substitute: 'in' };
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
// ---------- State changes (#628) ----------
// Every change of a fighter's state goes through Fighter.setState, which starts the new state as
// STATE_ENTER says, and every end of a move goes through Fighter.clearMove, which resets what
// MOVE_FIELDS lists. Each field set for one state or move is reset in one place here, so it does
// not carry into the next: an afterimage trail, a dash or its speed (#30, #169, #246, #342, #502,
// #586), a special's look cut short (#3, #120, #170, #353), a turn of the body (#347, #389).
// tests/soak.mjs (state-fields) checks after every step of its fights that none is left over,
// and tests/state-table.test.mjs that it notices each entry here taken away.
//
// The fields a move sets for its look and its motion, back to these when the move ends, whatever
// ends it: its own end (endMove), a hit, a knockdown, a throw, a clash or a parry cutting it
// short, the next strike of a combo or a follow-up starting, or any other change of state. A hit
// that sets a tumbling body tumbling on keeps its spin (takeHit, #347, #389)
const MOVE_FIELDS = { move: null, md: null, spin: false, hover: false, ghost: false, invis: false, alpha: 1, rot: 0, aura: 0, trailOn: false };
// Kept when a move runs to its end: its glow fades out over half a second (update()) instead of
// going out at once; a move cut short drops it at once
const MOVE_END_KEEPS = new Set(['aura']);
// A dash and its afterimages run on the feet and in the air (a jump keeps the dash it starts
// from); entering any other state ends them (#169, #342, #586), stopping the dash's speed first
// where the state keeps the speed it had (startMove, warn)
const DASH_ENDS = { dash: 0, trailOn: false };
// The states that cut a dodge short: the rest of it (evade) counts down only while idle, and would
// hold the fighter rooted once it is back on its feet (#752). A fall off a ledge ends it in updIdle
const DODGE_ENDS = new Set(['hit', 'frozen', 'launched', 'thrown', 'fall', 'splat', 'down', 'ko']);
// What entering each state sets. On purpose, some fields carry on:
// - launched: launch() turns the afterimages on after entering it, for a launch that is not quiet
// - ko: the afterimages stay on through the knockout's flight, slow motion included (update())
// - a hold hit on a tumbling body keeps it launched, with its spin and trail (takeHit, #535)
// - a combo's next strike keeps its reeling target in its flinch, stretched (chainOn, #465)
// - hit stop (freeze) pauses the fight without changing any state
const STATE_ENTER = {
  // Upright, as a body thawing from ice spun in a tumble (#389); landing ends an air dash's
  // afterimages (onLand)
  idle: { rot: 0, trailOn: false },
  air: { rot: 0 },
  attack: DASH_ENDS, block: DASH_ENDS, hit: DASH_ENDS, frozen: DASH_ENDS, launched: DASH_ENDS,
  thrown: DASH_ENDS, fall: DASH_ENDS,
  splat: { trailOn: false },          // A wall stops the tumble's afterimages
  down: { trailOn: false },           // So does a landing that does not bounce
  getup: {},
  ko: { dash: 0, trailOn: true },
  wait: {},
};
class Fighter {
  constructor(id, x, z, team, hue) {
    Object.assign(this, { id, x, z, team, hue });
    this.maxHp = 100;                     // Full health; a king has double
    this.hp = 100; this.facing = 1; this.vx = 0; this.vz = 0; this.alt = 0; this.va = 0;
    this.setState('idle'); this.dur = 0; this.time = rand(0, 10);
    this.pose = clonePose(GUARD); this.from = null; this.move = null; this.md = null; this.nextMove = null;
    this.main = null;                     // Its main style with Signature styles on (dealStyles)
    this.target = null; this.retarget = 0; this.cool = rand(0.4, 1.4); this.evade = 0; this.dash = 0;
    this.rot = 0; this.rotV = 0; this.fallSign = -1; this.walk = 0; this.spin = false; this.hover = false;
    this.flash = 0; this.hitDone = false; this.prevHP = null; this.juggle = 0; this.dashed = false; this.dj = false;
    this.combo = 0; this.chain = null;    // Strikes landed in the running combo, and the target it runs on at
    this.th = null; this.rag = null; this.hipH = 44; this.W = null; this.downDur = 1; this.koPending = false;
    this.settle = null;                   // The hip a landing settles from (settled(), #630)
    this.rise = null;                     // The low pose a flinch rises from (takeHit)
    this.aura = 0; this.alpha = 1; this.invis = false; this.ghost = false;
    this.trail = []; this.trailOn = false; this.trailT = 0;
    this.smear = [];   // Where a strike's lead limb was over its last SMEAR_AGE seconds (updSmear)
    this.subFrom = null; this.subT = 0;   // A substitution readied against this attacker, for subT seconds
    this.reachT = 0;                      // Seconds the queued move has been out of reach
    this.standoff = 0; this.standoffD = 0; this.circle = 1;   // Spacing: seconds left, distance held, way round in depth
    this.V = null; this.resetLook();      // The drawn joints, and the spring offset they are drawn with
  }
  // Every change of state goes through here (#628): it ends a move left running, and starts the
  // new state as STATE_ENTER says
  setState(next) {
    if (this.move && next !== 'attack') this.clearMove();
    this.rise = null;
    Object.assign(this, STATE_ENTER[next]);
    if (DODGE_ENDS.has(next)) this.evade = 0;
    this.state = next; this.st = 0;
  }
  get alive() { return this.state !== 'ko'; }
  get hittable() {
    if (this.invis) return false;
    // A fighter fading in behind its attacker from a substitution is not there to strike until it
    // has faded in (u_substitute): a strike crossing the spot it appeared at would flinch it there
    // in the same step, moving its body 60 or so in one step with no log to show for it (#643)
    if (this.state === 'attack' && this.move && this.move.type === 'substitute' && this.alpha < 1) return false;
    if (this.state === 'launched' || this.state === 'splat') return this.juggle < 4;
    return HIT_STATES.has(this.state);
  }
  drawFacing() { return this.spin ? -this.facing : this.facing; }

  // Puts the drawn pose back on the game pose, at rest, with no lag
  resetLook() {
    const d = {}, v = {}, v0 = {}, lag = {};
    for (const k of KEYS) { d[k] = 0; v[k] = 0; v0[k] = 0; }
    for (const k in LAG_PARENT) lag[k] = { x: 0, y: 0, vx: 0, vy: 0 };
    this.look = { d, v, p0: clonePose(this.pose), v0, lag, par: null, bvx: this.vx, bva: this.va, carry: 0 };
    this.flair = { w: 0, k: 0, n: this.flair ? this.flair.n : 0 };   // A taunt's weight, kind and count
  }
  // Moves the spring offset and the lag on by dt. A frozen or ragdoll body is drawn as it is.
  stepLook(dt) {
    if (this.state === 'frozen' || this.rag) { this.resetLook(); return; }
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
    return p;
  }
  // Standing still: true while its target lies on the floor or gets up, and it waits
  taunting() {
    const t = this.target;
    return this.state === 'idle' && this.alive && !roundOver && !this.aloft() && Math.abs(this.vx) < 30 &&
      !!t && t.alive && (t.state === 'down' || t.state === 'getup');
  }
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
    return this.settled(this.place(J), this.lookPose());
  }

  // The joints of a body that has just landed lying from a tumble, in place of its lying joints
  // J (in pose), eased from how it tumbled to how it lies over SETTLE seconds: the landing turns
  // it onto its side, sets the lying pose and slides it along the floor at once, which moved the
  // hip up to a body length in one step (#630). Its pose, its turn and its hip ease from the
  // tumble's to the lying ones, and it is lifted onto its surface as a tumbling body is, kept
  // inside the side walls, and its hip and head over its ledge. Only the joints the step keeps,
  // and draws, settle: the rest of the fight (the walls, the ledges, a getup) works from the lying ones
  settled(J, pose = this.pose) {
    const from = this.settle && this.state === 'down' && this.st < SETTLE ? this.settle : null;
    if (!from) return J;
    const u = this.st / SETTLE, K = fk(lerpPose(from.pose, pose, u, {}));
    const a = this.rot + from.turn * (1 - u), c = Math.cos(a), s = Math.sin(a), fac = this.drawFacing();
    const hx = from.x + (J.hip.x - from.x) * u, hy = from.y + (J.hip.y - from.y) * u, S = {};
    for (const k in K) {
      const lx = K[k].x - K.hip.x, ly = K[k].y - K.hip.y;
      S[k] = { x: hx + fac * (lx * c - ly * s), y: hy + lx * s + ly * c };
    }
    // Lifted as place() lifts a tumbling body, never higher than the body lies, and moved inside
    // the walls as inWalls() keeps a lying body: a tumbling body can lean past one (#632)
    const fy = groundY(this.z) - this.surfaceAlt();
    let lift = 0, lo = -Infinity, hi = Infinity;
    for (const k in S) {
      lift = Math.max(lift, S[k].y - Math.max(fy - (k === 'head' ? L.head : 1.5), J[k].y));
      const m = k === 'head' ? L.head : 4;
      lo = Math.max(lo, m - S[k].x); hi = Math.min(hi, worldW - m - S[k].x);
    }
    const ledge = ledgeOf(this);
    if (!isFloor(ledge)) {
      const [x0, x1] = span(ledge);
      for (const k of ['hip', 'head']) {
        // A joint lying at the ledge's very end can be a hair past it: held over the ledge too
        if (J[k].x < x0 - 1 || J[k].x > x1 + 1) continue;
        const l = Math.max(lo, Math.min(x0, J[k].x) - S[k].x), h = Math.min(hi, Math.max(x1, J[k].x) - S[k].x);
        if (l <= h) { lo = l; hi = h; }
      }
    }
    const dx = lo <= hi ? clamp(0, lo, hi) : (lo + hi) / 2;
    for (const k in S) { S[k].x += dx; S[k].y -= lift; }
    return S;
  }

  joints(pose = this.pose) {
    const J = fk(pose);
    if (pose === this.pose) this.hipH = -J.hip.y;
    return this.place(J);
  }
  // Joints J in local coordinates, placed in the world: facing, spin, the body's turn, and the
  // anchor the state holds it by
  place(J) {
    const fac = this.drawFacing();
    let px = 0, py = 0, ax = this.x, ay = groundY(this.z) - this.alt;
    if (this.state === 'thrown') { px = J.hip.x; py = J.hip.y; ax = this.th.hx; ay = this.th.hy; }
    else if (this.state === 'launched' || this.state === 'splat' || (this.state === 'frozen' && this.iceHip)) { px = J.hip.x; py = J.hip.y; ay -= 14; }
    else if (!this.aloft()) ay -= Math.abs(Math.sin(this.rot)) * 5;
    const c = Math.cos(this.rot), s = Math.sin(this.rot), W = {};
    for (const k in J) {
      const lx = J[k].x - px, ly = J[k].y - py;
      W[k] = { x: ax + fac * (lx * c - ly * s), y: ay + lx * s + ly * c };
    }
    // Splatted, tumbling or getting up, the body is held by its hip or turned on its side, so a
    // limb can reach below the floor line; it is lifted onto it, as the ragdoll a knockout makes
    // of it would be, so the limbs do not sink into the floor and a knockout does not jump (#496).
    // So is a body frozen in the ice so held, and a wall runner turned sideways as its climb starts (#534)
    if (this.state === 'launched' || this.state === 'splat' || this.state === 'getup' || (this.state === 'frozen' && this.iceHip) ||
        (this.state === 'attack' && this.md && this.md.ph === 'climb' && this.move && this.move.type === 'wallrun')) {
      const fy = groundY(this.z) - this.surfaceAlt();
      let lift = 0;
      for (const k in W) lift = Math.max(lift, W[k].y - (fy - (k === 'head' ? L.head : 1.5)));
      if (lift > 0) for (const k in W) W[k].y -= lift;
    }
    return W;
  }

  update(dt) {
    this.st += dt; this.time += dt;
    if (this.settle && (this.state !== 'down' || this.st >= SETTLE)) this.settle = null;
    if (this.flash > 0) this.flash -= dt;
    this.aura = Math.max(0, this.aura - dt * 2);
    if (this.subFrom && (this.subT -= dt) <= 0) this.subFrom = null;
    switch (this.state) {
      case 'idle': this.updIdle(dt); break;
      case 'air': this.updAir(dt); break;
      case 'attack': this.updAttack(dt); break;
      case 'hit': {
        const u = clamp((this.st / this.dur - 0.3) / 0.7, 0, 1);
        lerpPose(FLINCH, GUARD, ease(u), this.pose);
        if (this.rise && this.st < FLINCH_RISE) lerpPose(this.rise, this.pose, this.st / FLINCH_RISE, this.pose);
        if (this.st >= this.dur) this.setState(this.aloft() ? 'air' : 'idle');
        break;
      }
      case 'block':
        lerpPose(this.pose, BLOCK, Math.min(1, dt * 20), this.pose);
        if (this.st >= this.dur) this.setState('idle');
        break;
      case 'fall': {
        const u = Math.min(1, this.st / this.dur);
        this.rot = this.fallSign * Math.PI / 2 * u * u;
        lerpPose(this.from, DOWN, ease(u), this.pose);
        // A fighter reaped or taken down in mid-air (by a grabber on a ledge beside it) lands
        // before the fall ends, so the quake is on the surface it lands on, not in the air (#585)
        if (u >= 1 && !this.aloft()) {
          quake(this.x, groundY(this.z) - this.alt, 50, groundY(this.z));
          this.setState('down'); this.downDur = rand(0.7, 1.4);
          if (this.hp <= 0) this.koPending = true;
        }
        break;
      }
      case 'down':
        if (this.st >= this.downDur) this.setState('getup');
        break;
      case 'frozen':
        // Held in its pose inside the ice; it still falls if frozen in the air
        if (this.st >= this.dur) {
          // It breaks out upright: a spin kept through the ice (#389) ends with it. Thawed in the
          // air it goes straight to 'air': 'idle' would spend a step only switching to it (#691)
          this.setState(this.aloft() ? 'air' : 'idle'); this.cool = rand(0.1, 0.3);
          spawnSparks(this.x, groundY(this.z) - this.alt - 40, ELEMENT.ice, 10);
          sfx('freeze', this.x, 0.5);
        }
        break;
      case 'getup': {
        // Comic kip-up: spring straight back up
        const u = Math.min(1, this.st / 0.45);
        this.rot = this.fallSign * Math.PI / 2 * (1 - ease(u));
        if (u < 0.5) lerpPose(DOWN, CROUCH, ease(u * 2), this.pose);
        else lerpPose(CROUCH, GUARD, ease((u - 0.5) * 2), this.pose);
        // The juggle count starts over now, not at the next updIdle(): a fighter updated later in
        // this step may launch it first (#433)
        if (u >= 1) { this.setState('idle'); this.cool = rand(0.2, 0.6); this.juggle = 0; }
        break;
      }
      case 'thrown': {
        const th = this.th, u = Math.min(1, this.st / th.dur), e = ease(u);
        th.hx = th.hx0 + (th.hx1 - th.hx0) * e;
        th.hy = th.hy0 + (th.hy1 - th.hy0) * e - Math.sin(Math.PI * u) * th.arc;
        this.rot = 1.5 * Math.PI * e;
        lerpPose(this.from, DOWN, Math.min(1, u * 1.5), this.pose);
        if (u >= 1) {
          quake(th.hx, groundY(this.z) - this.alt, 90, groundY(this.z));
          impact(th.hx, groundY(this.z) - this.alt - 6, true);
          this.rot = -Math.PI / 2; this.fallSign = -1;
          this.x = placeOn(FLOOR, th.hx1 + this.facing * th.lie);
          this.th = null; this.setState('down'); this.downDur = rand(0.9, 1.5);
          if (this.hp <= 0) this.koPending = true;
        }
        return;
      }
      case 'launched': this.updLaunched(dt); return;
      case 'splat':
        lerpPose(this.pose, SPLAT, Math.min(1, dt * 20), this.pose);
        this.offWall();
        if (this.st > 0.4) this.launch(-this.splatSide * 90, 0, true);
        return;
      case 'ko': {
        const r = this.rag;
        r.age += dt;
        // Afterimages follow the flight only: stacked on a body at rest they would undo its dimming
        if (this.trailOn && r.age > 0.2 &&
            (r.age >= 5 || Math.hypot(r.pts.hip.x - r.pts.hip.px, r.pts.hip.y - r.pts.hip.py) < 120 * RAG_H)) this.trailOn = false;
        // A body simulates for 5 s, and on for up to 15 s while it still moves (sliding off a platform, say)
        if (r.age < 5 || (r.age < 15 && r.v > 5)) {
          r.acc = Math.min(r.acc + dt, RAG_H * 12);
          while (r.acc >= RAG_H) { stepRag(r, groundY(this.z)); r.acc -= RAG_H; }
        }
        return;
      }
    }
    if (this.state !== 'idle' && this.state !== 'attack' && this.state !== 'air') {
      this.vx = approach(this.vx, 0, slideDrag() * dt);
      this.vz = approach(this.vz, 0, 300 * dt);
    }
    const feet = groundY(this.z) - this.alt;
    this.x = placeOn(FLOOR, this.x + this.vx * dt);
    this.z = clamp(this.z + this.vz * dt, 0, DEPTH);
    const base = this.platformBase(feet);
    if (this.hover) {
      this.alt = clamp(this.alt + this.va * dt, base, maxAlt(this.z));   // Stops on a platform top it comes down on
    } else if (this.alt > base || this.va > 0) {
      this.va -= G * dt;
      this.alt += this.va * dt;
      // At the top of the screen, start falling instead of hanging there while still rising
      const top = maxAlt(this.z);
      if (this.alt > top) {
        this.alt = top; this.va = Math.min(this.va, 0);
        // At large figure sizes the side ledges sit at this height: topping out over one lands
        // on it (issue #245)
        if (platformAt(this.x, groundY(this.z) - top)) { this.va = 0; this.onLand(); }
      } else if (this.alt <= base) { this.alt = base; this.va = 0; this.onLand(); }
    }
  }
  // The altitude of the surface under a fighter whose feet were at the screen height feet before
  // this step; one standing on a platform keeps its feet on it as its depth changes
  platformBase(feet) {
    const h = platformAlt(this.x, this.z, feet);
    if (h > 0 && this.va <= 0 && !this.hover && platformAt(this.x, feet)) {
      this.alt = h;
      // Came down within half a unit of the top, or drifted over it while hanging at the jump
      // ceiling with va 0: at large figure sizes the side ledges sit there (issue #245), and
      // with its feet on the top nothing else lands it (#433)
      if (this.va < 0 || this.state === 'air') { this.va = 0; this.onLand(); }
    }
    return h;
  }

  onLand() {
    // As updIdle does. Not only for 'air': a fighter that lands flinching can slide off its
    // ledge and fall in 'air' again without passing through idle (#691)
    this.dashed = false; this.dj = false;
    spawnSparks(this.x, groundY(this.z) - this.alt, 'rgba(200,200,200,0.6)', 5, true);
    dust(this.x, groundY(this.z) - this.alt, 4);
    if (this.state === 'air') this.setState('idle');
    // A wall run ends on landing after its leap; its run goes on, as from the middle ledge it
    // drops to a side ledge or the floor on the way to the wall (#346)
    else if (this.state === 'attack' && this.move.type === 'wallrun' && this.md.ph !== 'run') this.endMove();
  }

  updIdle(dt) {
    const tp = Object.assign(TMP, GUARD);
    if (this.aloft()) { this.evade = 0; this.setState('air'); return; }   // A fall ends a dodge (#752)
    // Back on its feet by any path (getup, a thaw, a hold hit, a special's landing): the
    // juggle count and the air dash and double jump start over
    this.juggle = 0; this.dashed = false; this.dj = false;
    this.retarget -= dt; this.cool -= dt * musicTempo();
    let t = this.target;
    if (!t || !t.alive || this.retarget <= 0) { t = this.target = pickTarget(this); this.retarget = rand(1.2, 3); }
    // A sidestep in depth (#416) slows to a stop in about a third of a second
    if (this.evade > 0) { this.evade -= dt; this.vx = approach(this.vx, 0, 500 * dt); this.vz = approach(this.vz, 0, 700 * dt); }
    if (this.dash > 0) {
      this.dash -= dt;
      if (this.dash <= 0) {
        this.trailOn = false;
        // A rush stops where it was aimed, in reach, instead of sliding on past the target, and
        // walks on in depth from there (#494)
        if (this.rushing) { this.vx = 0; this.vz = t ? clamp((t.z - this.z) * 4, -45, 45) : 0; }
      }
    }
    if (!t) {
      this.vx = approach(this.vx, 0, 300 * dt); this.vz = approach(this.vz, 0, 200 * dt);
      if (roundOver) {
        VICTORIES[victoryOf(this)](tp, this.time);
        this.aura = 0.6;
      }
    } else {
      if (!this.nextMove) this.nextMove = pickMove(this, t);
      this.nextMove = withStaff(this, this.nextMove);
      const m = this.nextMove, dx = t.x - this.x, dist = Math.abs(dx), dz = t.z - this.z;
      if (dist > 1) this.facing = sgn(dx);
      // Spacing: now and then, waiting with the target in reach of a martial-arts strike, back
      // off to hold it just out of reach, circling in depth, then rush in and strike (standoff).
      // Not with a throw queued, which closes in to grab, nor at a height the strike cannot reach,
      // as a target on a ledge overhead (#536). Asked as reachable, the height once walked in:
      // the standoff circles in depth before its rush, and two fighters on one ledge at different
      // depths are level (#350); the strike itself starts only once inReach holds at the height
      // the hit measures (#626)
      if (this.standoff <= 0 && this.cool > 0 && t.hittable && !m.type && !m.grab && dist <= m.range[1] + 40 &&
        reachable(this, m, t) && rand(0, 1) < dt * STANDOFF_RATE) {
        this.standoff = rand(0.6, 1.4); this.standoffD = m.range[1] + rand(35, 70);
        this.circle = rand(0, 1) < 0.5 ? 1 : -1; stats.standoffs++;
      }
      if (this.standoff > 0 && (!t.hittable || m.type || m.grab)) this.standoff = 0;
      let dir;
      if (!t.hittable) dir = dist < 60 ? -1 : dist > 90 ? 1 : 0;
      else if (this.standoff > 0) {
        dir = dist < this.standoffD - 8 ? -1 : dist > this.standoffD + 8 ? 1 : Math.sin(this.time * 2.3 + this.id) * 0.35;
        this.standoff -= dt;
        if (this.standoff <= 0) this.rush(m, dist);
      }
      else if (dist > m.range[1] - 2) dir = 1;
      else if (dist < m.range[0] + 2) dir = -1;
      else dir = Math.sin(this.time * 2.3 + this.id) * 0.35;   // Footwork shuffle
      // Replace a queued move that cannot be reached: backed against a wall there is no room
      // to back off into, and a target that keeps its distance is never caught.
      // While the target cannot be hit, footwork keeps clear of it whatever the move, so neither counts.
      // Standing on a ledge, its end is a wall too: backing off it would step off into a fall (#418)
      const ledge = this.standingLedge(), [back0, back1] = span(ledge), bm = ledge ? 16 : 2;
      const pinned = t.hittable && dir < 0 && (this.facing > 0 ? this.x <= back0 + bm : this.x >= back1 - bm);
      // A special that cannot reach the target from here, as a bolt at a target under a ledge
      // (#421), is waited out for as long, then replaced too (#459)
      const unfit = m.type && !reachable(this, m, t);
      this.reachT = t.hittable && (dist < m.range[0] || dist > m.range[1] || unfit) ? this.reachT + dt : 0;
      if (this.standoff > 0) this.reachT = 0;   // Out of reach on purpose
      if (pinned || this.reachT > 1.5) { this.nextMove = pickMove(this, t, dist); this.reachT = 0; }
      if (pinned) { dir = 0; this.standoff = 0; }   // A wall stops it anyway; a ledge end does not
      if (this.evade <= 0 && this.dash <= 0) {
        this.vx = approach(this.vx, dir * this.facing * 110, 600 * dt);
        // Circling while spacing: round the target in depth, turning back at STANDOFF_DZ from its
        // depth or at the front and back of the floor. Not on a ledge, where it keeps to the
        // target's depth as it does closing in (below). A step in depth does not step off a ledge:
        // the feet stay on its top as the depth changes (platformBase, #588)
        if (this.standoff > 0 && !ledge) {
          if ((this.z - t.z) * this.circle > STANDOFF_DZ || this.z + this.circle * 6 < 0 || this.z + this.circle * 6 > DEPTH) this.circle = -this.circle;
          this.vz = approach(this.vz, this.circle * 40, 300 * dt);
        } else this.vz = approach(this.vz, clamp(dz * 4, -45, 45), 300 * dt);
        // Dash when far away
        if (dir > 0 && dist > 200 && rand(0, 1) < dt * 0.9) {
          this.vx = this.facing * 520; this.dash = 0.22; this.trailOn = true; this.rushing = false;
          dust(this.x, groundY(this.z) - this.alt, 3, -this.facing);
        }
        seekItem(this, dt);
      }
      // Not while dodging or dashing either, which would turn the dodge into a walk back (#381)
      avoidProps(this, dt);   // Round a prop in the way (#625)
      // A dodge's back-step stops at its ledge's ends: a ledge end is a wall too (#418, #688)
      if (this.evade > 0) this.keepOnLedge(this.standingLedge(), dt);
      if (this.evade <= 0 && this.dash <= 0 && this.chaseSurface(t, dt)) return;
      // Jump at random; jump more often when the opponent is airborne. Its height is seen from
      // this depth, so a target on the same ledge is level whatever its depth (#386)
      if (rand(0, 1) < dt * (altSeen(this, t) - this.alt > 60 ? 1.2 : 0.22)) {
        this.va = rand(480, 640); this.alt += 1; this.vx = this.facing * rand(100, 260);
        this.setState('air'); this.cool = rand(0.1, 0.35);
        return;
      }
      // In reach from here (#626), and close to the target's depth, so a step in depth does not take it out
      if (this.cool <= 0 && this.standoff <= 0 && t.hittable && inReach(this, m, t) && Math.abs(dz) < 9) {
        // Walking to an item turns the fighter away; every move starts facing the target
        if (dist > 1) this.facing = sgn(dx);
        this.startMove(m);
        return;
      }
    }
    const sp = this.vx * this.facing;
    this.walk += dt * sp * 0.11;
    walkPose(tp, this.walk, sp);
    const b = Math.sin(this.time * 7 + this.id);
    tp.kF += b * 0.07; tp.kB += b * 0.07; tp.t += b * 0.02;
    lerpPose(this.pose, tp, Math.min(1, dt * 14), this.pose);
  }

  // The end of a standoff: a short dash that stops in the middle of move m's reach, from dist
  // away, ready to strike at once. The circling can leave it up to STANDOFF_DZ off the target's
  // depth, more than a strike allows, so the dash closes that too (#494)
  rush(m, dist) {
    this.cool = 0;
    const gap = dist - (m.range[0] + m.range[1]) / 2;
    if (gap <= 0 || this.evade > 0) return;
    this.vx = this.facing * RUSH_SPEED; this.dash = Math.min(0.22, gap / RUSH_SPEED); this.trailOn = true;
    this.rushing = true;
    const t = this.target;
    if (t) this.vz = clamp((t.z - this.z) / this.dash, -150, 150);
    dust(this.x, groundY(this.z) - this.alt, 3, -this.facing);
  }

  updAir(dt) {
    lerpPose(this.pose, AIR, Math.min(1, dt * 10), this.pose);
    this.cool -= dt * musicTempo();   // Music speeds the wait up as on the ground (#264)
    let t = this.target;
    if (!t || !t.alive) t = this.target = pickTarget(this);
    if (this.dash > 0) { this.dash -= dt; if (this.dash <= 0) this.trailOn = false; return; }
    if (!t) return;
    const dx = t.x - this.x;
    if (Math.abs(dx) > 1) this.facing = sgn(dx);
    this.vx = approach(this.vx, this.facing * 90, 200 * dt);
    if (this.cool > 0) return;
    const r = rand(0, 1);
    if (!this.dashed && r < 0.3 && Math.abs(dx) > 80) {
      // Air dash
      this.dashed = true; this.vx = this.facing * 560; this.va = Math.max(this.va, 60);
      this.dash = 0.25; this.trailOn = true; this.cool = rand(0.1, 0.3); this.rushing = false;
    } else if (!this.dj && r < 0.45 && altSeen(this, t) > this.alt - 20) {
      // Double jump, at a target not below; its height is seen from this depth, as above (#386)
      this.dj = true; this.va = 560; this.cool = rand(0.1, 0.3);
      addFx({ type: 'ring', x: this.x, y: groundY(this.z) - this.alt, r0: 3, r1: 22, dur: 0.2, w: 1.5, flat: true });
    } else {
      const m = pickMove(this, t);
      // As on the ground, no move starts at a target that cannot be hit (#338), nor at one out of
      // the move's reach: its range, its depth (16 for a shot, which flies at the thrower's) and
      // what else its reach model asks (#670)
      if (m && m.type && m.air && t.hittable && inReach(this, m, t)) this.startMove(m);
      else this.cool = rand(0.15, 0.4);
    }
  }

  // With platforms: a target standing on another surface (the floor or another platform) is
  // reached by walking off this one, or by jumping up onto the target's. Sets the walking
  // speed toward it; returns true when it starts a jump.
  chaseSurface(t, dt) {
    const feet = groundY(this.z) - this.alt;
    const mine = platformAt(this.x, feet), theirs = ledgeOf(t);
    if ((t.alt > 0 && !theirs) || mine === theirs) return false;
    let goal = t.x;
    const [t0, t1] = span(theirs), [m0, m1] = span(mine);
    if (theirs && topY(theirs) < feet - 1) {
      // The target is higher: get under its platform, then jump high enough to clear its top.
      // A drifting ledge is jumped at where it will be at the top of the jump (#625)
      const [a0, a1, ay] = jumpAt(theirs, feet);
      if (this.x > a0 - 30 && this.x < a1 + 30 && ay < feet - 1 && rand(0, 1) < dt * 4) {
        this.va = Math.sqrt(2 * G * (feet - ay + 30)); this.alt += 1;
        this.vx = sgn(t.x - this.x) * 120; this.setState('air');
        return true;
      }
      goal = placeOn(theirs, t.x, 10);
    } else if (mine && t.x > m0 - 20 && t.x < m1 + 20) {
      // The target is lower, right under this platform: walk off its nearer edge
      goal = t.x - m0 < m1 - t.x ? m0 - 25 : m1 + 25;
    }
    // Faster than the footwork above slows it, so the footwork cannot hold it in place
    if (Math.abs(goal - this.x) > 2) this.vx = approach(this.vx, sgn(goal - this.x) * 130, 1200 * dt);
    return false;
  }
  // In the air: above the floor or, with platforms, above the top it would stand on
  aloft() {
    return inAir(this);
  }
  // The altitude of the surface it stands on or would land on: the floor or a platform top
  surfaceAlt() {
    return platformAlt(this.x, this.z, groundY(this.z) - this.alt);
  }

  // chained: the move runs on from a strike that landed, as the next strike of a combo
  startMove(m, surprise, chained) {
    if (!chained) this.combo = 0;
    this.chain = null;
    // A move ends a dash, as a block does (#169), so the dash speed and afterimages do not
    // carry a shield, a smoke escape or the move's own pose along (#342); the move before it ends
    if (this.dash > 0) this.vx = 0;
    if (this.move) this.clearMove();
    this.setState('attack'); this.move = m; this.nextMove = null; this.reachT = 0;
    this.hitDone = false; this.prevHP = null; this.from = clonePose(this.pose);
    this.md = { ph: INIT_PHASE[m.type], next: 0.05, fired: 0 };
    stats.att[m.id] = (stats.att[m.id] || 0) + 1;
    if (m.staff && this.held) this.held.n--;
    if (!m.type && !surprise) this.warn(m.range[1] + 15, !!m.grab);
  }

  // Nearby opponents may block, back off to dodge, raise a shield (magic), vanish in smoke or
  // ready a substitution for this attacker's hit (ninjutsu). Throws cannot be blocked,
  // shielded or substituted, but smoke escapes them. An attack that comes round the guard
  // (unguardable, the shadow clones) offers no block or shield, which could not stop it.
  // Every attack is dodged at the same rate (12%): where a block or shield cannot be had,
  // its share of the roll brings no reaction (#385).
  // With paths (segments {O, E}: a beam's line, the flight of shots), only an enemy whose body
  // comes within WARN_PAD of one reacts (issue #382): a beam or shot aimed high passes over the rest.
  warn(reach, grab, unguardable, paths) {
    // Who the attack can reach comes from its reach (#626): as deep as it hits (#263), within its
    // height band (a strike or throw, the shadow clones, #382), its target alone when it strikes
    // only that (the clones, #415), and near enough to its line or flight (#343, #382)
    const R = reachOf(this.move);
    for (const e of fighters) {
      if (!isEnemy(this, e) || e.state !== 'idle') continue;
      if (Math.abs(e.x - this.x) > reach || Math.abs(e.z - this.z) > R.depth) continue;
      if (sgn(e.x - this.x) !== this.facing) continue;
      if (!inBand(R, e.alt - this.alt) || (R.only && e !== this.target)) continue;
      if (paths && e.W && !paths.some(p => R.parts.some(k => segDist(e.W[k].x, e.W[k].y, p.O, p.E) < WARN_PAD))) continue;
      // A projectile is thrown as it warns and needs time to fly; a block, shield, smoke
      // escape or substitution lasts that much longer, so it is still up when the shot arrives
      // A beam warns BEAM_WARN before it fires, so the same goes for the time until it fires
      const fly = this.move.speed ? Math.abs(e.x - this.x) / this.move.speed : this.move.type === 'beam' ? BEAM_WARN : 0;
      const r = rand(0, 1), guard = !grab && !unguardable;
      if (guard && r < 0.25) {
        // A block ends a dash, so its speed and afterimages do not carry the blocker on (#169)
        if (e.dash > 0) e.vx = 0;
        e.setState('block'); e.dur = (this.move.wind || 0.3) + (this.move.act || 0.4) + rand(0.05, 0.2) + fly;
        e.facing = sgn(this.x - e.x);
      } else if (r >= 0.25 && r < 0.37) {
        e.evade = 0.3; e.vx = sgn(e.x - this.x) * rand(160, 230);
        // A dodge ends a dash as a block does: no afterimages on the back-step, and the end of a
        // standoff rush does not stop the back-step or the sidestep short (#586)
        e.dash = 0; e.trailOn = false;
        // A back-step does not leave a beam's line, a shot's flight or the clones' rush, which
        // come on along the attacker's depth: step aside in depth instead, about 43 out of it,
        // away from the attacker's depth unless the floor ends there, and stay aside until the
        // attack has passed, as a smoke escape stays hidden (#416)
        if (SIDESTEP.has(this.move.type)) {
          let side = e.z !== this.z ? sgn(e.z - this.z) : e.z < DEPTH / 2 ? 1 : -1;
          if (e.z + side * 45 < 0 || e.z + side * 45 > DEPTH) side = -side;
          e.vz = side * rand(235, 255);
          e.evade += fly + (this.move.type === 'beam' ? BEAM_FIRE : 0)
            + (this.move.type === 'blast' ? (BLAST_SHOTS - 1) * BLAST_GAP : 0)
            + (this.move.type === 'clones' ? CLONES_RUSH : 0);
        }
      } else if (guard && r < 0.47 && cfg.styles.magic) {
        e.facing = sgn(this.x - e.x);
        e.startMove(MOVE_BY.shield, true);
        e.md.from = this; e.md.hold = SHIELD_UP + fly;
      } else if (r >= 0.47 && r < 0.55 && cfg.styles.ninjutsu) {
        e.startMove(MOVE_BY.smoke, true);
        // A beam keeps hitting along its line once it fires (fly covers the wait), so stay hidden until it stops
        // A blast warns with its first shot and fires the rest after it, so stay hidden until the last arrives
        // The shadow clones warn as they rush in and strike after it, so stay hidden past the strike (#414)
        e.md.from = this.x; e.md.hold = SMOKE_OUT + fly + (this.move.type === 'beam' ? BEAM_FIRE : 0)
          + (this.move.type === 'blast' ? (BLAST_SHOTS - 1) * BLAST_GAP : 0)
          + (this.move.type === 'clones' ? CLONES_RUSH : 0);
      } else if (!grab && r >= 0.55 && r < 0.63 && cfg.styles.ninjutsu) {
        e.subFrom = this; e.subT = (this.move.wind || 0.3) + (this.move.act || 0.4) + 0.3 + fly;
      } else if (guard && !this.move.type && r >= 0.63 && r < 0.63 + MEET_CHANCE) {
        // Meets the strike with one of its own, thrown with the same kind of limb (fist, foot,
        // elbow or knee) so the two can clash: a strike of a style that is on, quick enough
        // to be out as soon as the other, reaching across the gap the two lunges close and not
        // from too near. Each as it is thrown: with a staff held, a staff swing, with the
        // swing's own limb, reach and wind-up (#689)
        const d = Math.abs(e.x - this.x), kind = this.move.hit[0];
        const fits = MOVES.filter(n => martialOn(n.style) && !n.grab).flatMap(n => staffForms(e, n))
          .filter(n => n.hit[0] === kind && n.wind <= this.move.wind + 0.02 && d >= n.range[0] && d <= n.range[1] + 20);
        if (fits.length) { e.facing = sgn(this.x - e.x); e.target = this; e.startMove(pick(favored(e, fits)), true); }
      }
    }
  }

  // Advances the running cycle of a wall run; each footfall plays a step.
  runStep(dt) {
    const before = Math.floor(this.walk / Math.PI);
    this.walk += dt * 26;
    if (Math.floor(this.walk / Math.PI) !== before) sfx('step', this.x, 0.4);
  }

  endMove() {
    this.poofClones();
    if (this.move && !this.move.type && !this.hitDone) { stats.whiff++; sfx('whiff', this.x); }
    this.clearMove(true);
    this.setState(this.aloft() ? 'air' : 'idle'); this.vz = 0;
    this.cool = rand(0.15, 0.7) * musicDelay();
  }

  updAttack(dt) {
    const m = this.move;
    if (m.type) {
      // A special holds its depth as a strike does, instead of gliding on at the walking speed
      // (#246); the dive and the wall run steer their depth themselves
      if (m.type !== 'dive' && m.type !== 'wallrun') this.vz = approach(this.vz, 0, 300 * dt);
      this['u_' + m.type](dt); return;
    }
    const st = this.st, T1 = m.wind, T2 = T1 + m.act, T3 = T2 + m.rec;
    // Once the impact has carried through, a combo cuts the recovery short with its next strike
    if (this.chain && st >= T2 + m.rec * FOLLOW && this.chainOn()) return;
    if (st < T1) lerpPose(this.from, m.W, ease(st / T1), this.pose);
    else if (st < T2) lerpPose(m.W, m.A, easeOut(Math.min(1, (st - T1) / (m.act * 0.5))), this.pose);
    else if (st < T2 + m.rec * FOLLOW) lerpPose(m.A, m.F, easeOut((st - T2) / (m.rec * FOLLOW)), this.pose);
    else if (st < T3) lerpPose(m.F, GUARD, ease((st - T2 - m.rec * FOLLOW) / (m.rec * (1 - FOLLOW))), this.pose);
    else { this.endMove(); return; }
    this.spin = !!m.spin && st >= T1 && st < T2 + m.rec * 0.5;
    // The stomp's foot comes down halfway through its active time: the floor shakes and dust flies (#622)
    if (m.stomp && !this.md.stomped && st >= T1 + m.act * 0.5) {
      this.md.stomped = true;
      if (!this.aloft() && this.W) {
        const x = this.W.fF.x, y = groundY(this.z) - this.alt;
        dust(x, y, 5, 0, 1.2); sfx('boom', x, 0.35);
        setShake(Math.max(shake, 5));
      }
    }
    if (st < T2) this.vx = this.facing * m.lunge * 1.4 / T2;
    else this.vx = approach(this.vx, 0, 500 * dt);
    this.vz = approach(this.vz, 0, 300 * dt);
    // The lunge stops at its ledge's ends, as the casts' leftover speed does (#383, #505), or it
    // carries the fighter off the end in mid-strike (#629)
    this.keepOnLedge(this.standingLedge(), dt);
  }

  // Nearest enemy in front (for moves like rapid punches and the rising uppercut that don't use skeleton hit detection)
  // within reach in front, and within R's depth and height band (its band, or else its alt)
  frontEnemy(reach, R = REACH.barrage) {
    const band = { alt: R.band ?? R.alt };
    let best = null, bd = Infinity;
    for (const e of fighters) {
      if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > R.depth) continue;
      const d = (e.x - this.x) * this.facing;
      if (d < -6 || d > reach || !inBand(band, e.alt - this.alt)) continue;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  // The first enemy the point sweeping from P0 to P1 hits, within R's depth and height band
  sweepHit(P0, P1, pad = 0, R = REACH.strike) {
    for (const e of fighters) {
      if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > R.depth || !inBand(R, e.alt - this.alt) || !e.W) continue;
      const zone = hitTest(P0, P1, e.W, pad);
      if (zone) return [e, zone];
    }
    return null;
  }
  // Steer the flight toward the target (comic homing); turn is the max turn rate in radians per second
  homeTo(t, speed, turn, dt, from) {
    if (!t || !t.alive || !t.W) return;
    const me = from || (this.W ? mid(this.W.hip, this.W.fF) : { x: this.x, y: groundY(this.z) - this.alt });
    const c = mid(t.W.sh, t.W.hip);
    const want = Math.atan2(c.y - me.y, c.x - me.x);
    let cur = Math.atan2(-this.va, this.vx);
    let d = want - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    cur += clamp(d, -turn * dt, turn * dt);
    this.vx = Math.cos(cur) * speed; this.va = -Math.sin(cur) * speed;
    this.vz = clamp((t.z - this.z) * 6, -120, 120);
  }
  bodyPoint() { return this.W ? mid(this.W.sh, this.W.hip) : { x: this.x, y: groundY(this.z) - this.alt - 50 }; }

  // ---- Specials ----
  // The beam's line at aim: from the hands (O) to where it ends (E), at the screen edge, the
  // floor (ground) or the first platform top it comes down onto; d is its unit direction
  beamLine(aim) {
    const O = mid(this.W.hF, this.W.hB);
    const d = { x: this.facing * Math.cos(aim), y: Math.sin(aim) };
    const { E, ground } = lineEnd(O, d, this.z);
    return { O, E, d, ground };
  }
  // The beam's aim from the hands (H) at t's body, as it is set when the charge ends
  beamAim(t, H = mid(this.W.hF, this.W.hB)) {
    if (!t || !t.W) return 0;
    const c = mid(t.W.sh, t.W.hip);
    return clamp(Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1), -0.7, 0.9);
  }
  u_beam(dt) {
    const md = this.md, m = this.move, t = this.target;
    // Standing on a platform it does not hover, and its recoil and leftover walking speed stop
    // at the platform's ends instead of carrying it past them into mid-air (issue #344)
    const ledge = this.standingLedge();
    if (this.alt > 0 && !ledge) { this.hover = true; this.va = 0; }
    this.vx = approach(this.vx, 0, 800 * dt);
    if (md.ph === 'charge') {
      this.aura = 1;
      lerpPose(this.pose, CHARGE, Math.min(1, dt * 10), this.pose);
      if (!md.chargeSfx) { md.chargeSfx = true; sfx('charge', this.x); }
      if (t && t.alive) this.facing = sgn(t.x - this.x);
      // It warns BEAM_WARN before it fires, along the line it would fire on now: the beam hits
      // as it fires, so a dodge needs that long to step out of its depth (#416)
      if (this.st >= 0.75 - BEAM_WARN && !md.warned) {
        md.warned = true;
        // Only opponents along the beam, up to where it ends, react to it (issue #343). Those far
        // above or below its line do not either (#382)
        const line = this.beamLine(this.beamAim(t));
        this.warn(Math.abs(line.E.x - this.x) + WARN_PAD, false, false, [line]);
      }
      if (this.st >= 0.75) {
        md.ph = 'fire'; md.t0 = this.st; sfx('fire', this.x, 1.5); md.hit = new Set();
        md.aim = this.beamAim(t);
        addFx({ type: 'flash', dur: 0.15 });
        setShake(Math.max(shake, 7));
      }
    } else if (md.ph === 'fire') {
      this.aura = 1;
      const p = Object.assign(TMP, FIRE);
      p.aF = 1.57 - md.aim; p.aB = 1.52 - md.aim;
      lerpPose(this.pose, p, Math.min(1, dt * 25), this.pose);
      const ft = this.st - md.t0;
      const R = REACH.beam;
      md.w = Math.min(1, ft / 0.08) * (R.width + Math.sin(this.time * 70) * 1.8) * (ft > 0.5 ? Math.max(0, 1 - (ft - 0.5) / 0.15) : 1);
      const { O, E, d, ground } = this.beamLine(md.aim);
      md.O = O; md.E = E; md.ground = ground;
      this.vx = -this.facing * R.recoil;
      setShake(Math.max(shake, 3));
      if (ground && !md.cracked) { md.cracked = true; quake(md.E.x, md.E.y, 110, groundY(this.z)); }
      if (fxRand(0, 1) < 0.5 * dt * 60) spawnSparks(md.E.x, md.E.y, '#ffffff', 2, false, 1.5);   // Per second, as the fire trail (#593)
      for (const e of fighters) {
        if (!isEnemy(this, e) || md.hit.has(e) || !e.hittable || Math.abs(e.z - this.z) > R.depth || !e.W) continue;
        const dd = Math.min(...R.parts.map(k => segDist(e.W[k].x, e.W[k].y, md.O, md.E)));
        if (dd < md.w + R.margin) {
          md.hit.add(e);
          e.takeHit(this, m, 'body', e.bodyPoint(), { launch: { vx: d.x * 780, va: -d.y * 780 + 220 }, big: true });
        }
      }
      // It breaks every prop along it (#625)
      for (let ph; props.length && (ph = propOnPath(md.O, md.E, this.z, md.w)); ) breakProp(ph.p, this.facing);
      if (ft >= BEAM_FIRE) { md.ph = 'rec'; md.t0 = this.st; md.w = 0; }
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 8), this.pose);
      if (this.st - md.t0 > 0.3) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  // A caster in the air hovers through its cast. One standing on a platform does not, and the
  // ledge returned lets the move stop its leftover walking speed at the platform's ends instead
  // of carrying it past them into mid-air (issue #383, as the beam does for #344)
  castFooting() {
    const ledge = this.standingLedge();
    if (this.alt > 0 && !ledge) { this.hover = true; this.va = 0; }
    return ledge;
  }
  // The platform this fighter stands on, or null. A move that does not hover its fighter in the
  // air uses it to stop at the platform's ends too: shield, lightning, boomerang, barrage (#505)
  standingLedge() {
    return ledgeOf(this);
  }
  keepOnLedge(ledge, dt) {
    this.vx = stopAtEnds(ledge, this.x, this.vx, dt);
  }

  u_blast(dt) {
    const md = this.md, t = this.target, N = BLAST_SHOTS, gap = BLAST_GAP, R = REACH.blast;
    const ledge = this.castFooting();
    if (t && t.alive) this.facing = sgn(t.x - this.x);
    this.vx = approach(this.vx, 0, 600 * dt);
    const k = Math.floor(this.st / gap);
    if (k < N) {
      // Each shot from the hand of its aim, the two taking turns. The arm is out as its shot leaves:
      // the pose is the aim's in the step a shot fires, so the shot leaves from where the hand is
      // drawn, as the reach model takes it; eased out from the guard, the first shot left about 15
      // ahead of the hand (#626)
      const [pose, hand] = R.aims[k % 2], fire = k >= md.fired && this.W;
      lerpPose(this.pose, pose, fire ? 1 : Math.min(1, dt * 30), this.pose);
      this.aura = 0.6;
      if (fire) {
        md.fired = k + 1;
        const H = poseJoint(this, pose, hand);
        let a = 0;
        if (t && t.W) { const c = mid(t.W.sh, t.W.hip); a = Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1); }
        a = clamp(a + rand(-R.spread, R.spread), -1, 1.1);
        const sp = this.move.speed;
        // The shots of one blast share a fan token, so a shield takes the whole volley as one hit
        if (!md.fan) md.fan = {};
        shots.push({ x: H.x, y: H.y, vx: this.facing * Math.cos(a) * sp, vy: Math.sin(a) * sp, z: this.z, owner: this, m: this.move, dmg: this.move.dmg, life: shotLife(Math.cos(a) * sp), col: colorOf(this), fan: md.fan }); sfx('fire', H.x, 0.5);
        spawnSparks(H.x, H.y, '#ffffff', 3);
        // The first shot warns: a guard raised then lasts until it can arrive. The rest aim
        // at the target again, each turned up to the spread either way, so the warning covers
        // the first shot's path turned by up to twice the spread either way (#382)
        if (k === 0) {
          const paths = [-2, -1, 0, 1, 2].map(i => {
            const O = { x: H.x, y: H.y }, b = a + i * R.spread;
            return { O, E: lineEnd(O, { x: this.facing * Math.cos(b), y: Math.sin(b) }, this.z).E };
          });
          this.warn(9999, false, false, paths);
        }
      }
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 10), this.pose);
      if (this.st > N * gap + 0.25) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  u_barrage(dt) {
    const md = this.md, m = this.move, ledge = this.standingLedge();
    if (this.st < 0.95) {
      const k = Math.floor(this.st / 0.045) % 2;
      lerpPose(this.pose, k ? MOVE_BY.cross.A : MOVE_BY.jab.A, Math.min(1, dt * 40), this.pose);
      this.ghost = true; this.vx = this.facing * 25;
      if (this.st >= md.next) {
        md.next += 0.08;
        const e = this.frontEnemy(REACH.barrage.reach, REACH.barrage);
        if (e) {
          const pt = e.bodyPoint();
          e.takeHit(this, m, 'body', pt, { dmg: m.dmg, hold: true });
          spawnSparks(pt.x, pt.y, '#ffe28a', 4);
        }
      }
    } else if (!md.fin) {
      md.fin = true; this.ghost = false;
      this.pose = clonePose(MOVE_BY.cross.A);
      const e = this.frontEnemy(REACH.barrage.fin, REACH.barrage);
      if (e) e.takeHit(this, m, 'head', e.bodyPoint(), { dmg: m.finDmg, launch: { vx: this.facing * 720, va: 260 }, big: true });
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 8), this.pose);
      if (this.st > 1.3) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  u_rising(dt) {
    const md = this.md, m = this.move, R = REACH.rising;
    if (md.ph === 0) {
      lerpPose(this.pose, MOVE_BY.uppercut.W, Math.min(1, dt * 20), this.pose);
      // The crouch before the leap stops the walking speed at its ledge's ends, as the casts do
      // (#505), or it carries the fighter off the end before it jumps (#688)
      this.keepOnLedge(this.standingLedge(), dt);
      if (this.st > R.delay) {
        md.ph = 1; this.va = R.jump; this.alt = Math.max(this.alt, 1); this.vx = this.facing * R.drift; this.trailOn = true;
      }
    } else {
      lerpPose(this.pose, RISE, Math.min(1, dt * 25), this.pose);
      this.aura = 0.7;
      if (!this.hitDone) {
        const e = this.frontEnemy(R.reach, R);
        if (e) {
          this.hitDone = true;
          e.takeHit(this, m, 'head', this.W.hF, { launch: { vx: this.facing * 160, va: 860 }, big: true });
        }
      }
      // A jump that landed has va 0 for good: at large figure sizes on a side ledge at the jump
      // ceiling, where it slid on in this pose off the ledge's end (#751, as #460 for the slam)
      if (this.va < 0 || (this.va === 0 && !this.aloft())) this.endMove();
    }
  }

  u_dive(dt) {
    const md = this.md, m = this.move, t = this.target, R = REACH.dive;
    this.trailOn = md.ph !== 'rec';
    if (md.ph === 'jump') {
      if (!md.jumped) {
        md.jumped = true;
        md.base = this.surfaceAlt();   // The cap below is measured from here, the floor or a ledge (#315)
        if (!this.aloft()) {
          this.va = R.jump; this.alt += 1;
          this.vx = this.facing * Math.min(R.drift, (t ? Math.abs(t.x - this.x) : 100) * R.carry);
        }
      }
      lerpPose(this.pose, AIR, Math.min(1, dt * 12), this.pose);
      if (this.va < R.turn || this.alt - md.base > R.cap) {
        md.ph = 'dive'; this.hover = true; md.prev = null;
        let a = 0.8;
        if (t) {
          const tx = t.x, ty = groundY(t.z) - t.alt - R.aimUp, my = groundY(this.z) - this.alt;
          if (Math.abs(tx - this.x) > 1) this.facing = sgn(tx - this.x);
          a = clamp(Math.atan2(ty - my, Math.abs(tx - this.x)), R.minA, R.maxA);
        }
        md.a = a;
        this.vx = this.facing * Math.cos(a) * R.speed; this.va = -Math.sin(a) * R.speed;
      }
    } else if (md.ph === 'dive') {
      const p = Object.assign(TMP, DIVE);
      p.lF = Math.PI / 2 - md.a + 0.15;
      lerpPose(this.pose, p, Math.min(1, dt * 25), this.pose);
      this.aura = 0.5;
      // With its target gone there is nothing to steer at: fall like any airborne fighter
      if (!t || !t.alive) { this.endMove(); return; }
      this.homeTo(t, R.speed, R.turnRate, dt);
      // Steering upward means the dive has missed (#215): stop climbing and fall like any airborne fighter
      if (this.va > 0) { this.va = 0; this.endMove(); return; }
      if (this.vx !== 0) this.facing = sgn(this.vx);
      md.a = clamp(Math.atan2(-this.va, Math.abs(this.vx)), 0, 1.4);
      if (this.W) {
        const H = this.W.fF, P0 = md.prev || H;
        md.prev = { x: H.x, y: H.y };
        const r = this.sweepHit(P0, H, R.pad, R);
        if (r) {
          const [e, zone] = r;
          // In the air means above the surface it stands on: a target on a ledge is launched up (#417)
          e.takeHit(this, m, zone, H, { launch: { vx: this.facing * 680, va: e.alt - e.surfaceAlt() > 30 ? -650 : 300 }, big: true });
          this.hover = false; this.va = 400; this.vx = -this.facing * 160;
          this.hitDone = true; this.endMove();
          return;
        }
      }
      // Out of time in the air: fall from here instead of snapping to the floor
      if (this.aloft() && this.st > 2.5) { this.endMove(); return; }
      if (!this.aloft()) {
        this.alt = this.surfaceAlt(); this.va = 0; this.hover = false; this.vx = 0; this.vz = 0;
        quake(this.x, groundY(this.z) - this.alt, 70, groundY(this.z));
        md.ph = 'rec'; md.t0 = this.st;
      }
    } else {
      lerpPose(this.pose, CROUCH, Math.min(1, dt * 15), this.pose);
      if (this.st - md.t0 > 0.3) this.endMove();
    }
  }

  u_slam(dt) {
    const md = this.md, m = this.move, t = this.target, R = REACH.slam;
    if (md.ph === 'up') {
      if (!md.jumped) {
        md.jumped = true; md.wasAir = this.aloft();
        if (!md.wasAir) {
          this.va = R.jump; this.alt += 1;
          this.vx = this.facing * clamp((t ? Math.abs(t.x - this.x) : 0) * R.carry, 0, R.maxVx);
        }
      }
      lerpPose(this.pose, SLAM_UP, Math.min(1, dt * 12), this.pose);
      this.aura = 0.8;
      // A jump that landed has va 0 for good: at large figure sizes on a side ledge at the jump
      // ceiling, or on the floor of a small screen before 0.25 s (issue #460)
      if ((this.va < 0 && this.st > R.up) || (this.va === 0 && !this.aloft() && this.st > R.airDelay) ||
          (md.wasAir && this.st > R.airDelay)) {
        md.ph = 'down'; this.hover = true; this.va = -R.fall; this.vx *= R.keep; this.trailOn = true;
      }
    } else if (md.ph === 'down') {
      lerpPose(this.pose, SLAM_DN, Math.min(1, dt * 25), this.pose);
      if (!this.aloft()) {
        this.alt = this.surfaceAlt(); this.va = 0; this.hover = false; this.vx = 0; this.trailOn = false;
        const gx = this.x, gy = groundY(this.z) - this.alt;
        // Landed on a platform: the shockwave runs along its top, and the floor below is out of reach
        const ledge = ledgeOf(this);
        quake(gx, gy, 160, groundY(this.z));
        setShake(Math.max(shake, 13)); hitStop(0.08);
        for (const e of fighters) {
          const h = ledge ? topY(ledge) - (groundY(e.z) - e.alt) : e.alt;   // Height above the slammed surface
          if (!isEnemy(this, e) || !e.hittable || h > R.height || h < -1 || Math.abs(e.z - this.z) > R.depth) continue;
          // Landed on the floor: one on or over a platform has the platform between it and the
          // shockwave, as the floor is out of reach from a ledge (issue #262)
          if (!ledge && e.surfaceAlt() > 0) continue;
          // Landed on a platform: only one over its span is on it, not one on another ledge at the
          // same height across a gap, or in the air past its end (issue #308)
          if (ledge && !fits(ledge, e.x)) continue;
          const d = Math.abs(e.x - gx);
          if (d > R.radius) continue;
          // The shockwave spreads both ways: each target is hit from the impact's side, not the slammer's front
          e.takeHit({ facing: sgn(e.x - gx), owner: this }, m, 'leg', { x: e.x, y: groundY(e.z) - 10 },
            { dmg: m.dmg * (1 - d / 200), launch: { vx: sgn(e.x - gx) * 330, va: 540 } });
        }
        md.ph = 'rec'; md.t0 = this.st;
      }
    } else {
      lerpPose(this.pose, CROUCH, Math.min(1, dt * 15), this.pose);
      if (this.st - md.t0 > 0.35) this.endMove();
    }
  }

  u_teleport(dt) {
    const md = this.md, t = this.target;
    if (!t || !t.alive) {
      // Unseen or fading when the target went down: come back where it vanished, with the ring a teleport ends with (#260)
      if (this.invis || this.alpha < 1) {
        this.trail.length = 0;
        addFx({ type: 'ring', x: this.x, y: groundY(this.z) - this.alt - 45, r0: 2, r1: 40, dur: 0.2, w: 2 });
      }
      this.endMove(); return;
    }
    // Fading out and unseen, the fighter stays where it vanished: the walking speed stops at its
    // ledge's ends, or it slides off the end and falls while it fades (#688)
    if (md.ph === 'out' || md.ph === 'gone') this.keepOnLedge(this.standingLedge(), dt);
    if (md.ph === 'out') {
      this.alpha = Math.max(0, 1 - this.st / 0.12); this.trailOn = true;
      if (this.st >= 0.12) {
        md.ph = 'gone'; this.invis = true;
        addFx({ type: 'ring', x: this.x, y: groundY(this.z) - this.alt - 45, r0: 30, r1: 2, dur: 0.15, w: 1.5 });
      }
    } else if (this.st >= 0.24) {
      this.invis = false; this.alpha = 1; this.trailOn = false; this.trail.length = 0;
      this.appearBehind(t);
      addFx({ type: 'ring', x: this.x, y: groundY(this.z) - this.alt - 45, r0: 2, r1: 40, dur: 0.2, w: 2 });
      this.followUp();
    }
  }
  // Moves right behind t, facing it; with its back to a wall there is no room behind, so in front.
  // On a ledge, with its back to the drop, behind is in mid-air, so in front too (#309).
  appearBehind(t) {
    const s = surfaceOf(t);
    let x = t.x - t.facing * 28;
    if (!fits(s, x)) x = t.x + t.facing * 28;
    this.x = placeOn(s, x);
    this.z = t.z; this.alt = t.alt; this.va = 0;
    this.facing = this.x !== t.x ? sgn(t.x - this.x) : -t.facing;
  }
  // Attacks right after appearing, with a move from the styles that are turned on
  followUp() {
    // Not at a target knocked down while it was unseen: as everywhere else (#338), no move starts
    // at a target that cannot be hit, and it picks a move again instead (#419)
    if (!this.target || !this.target.hittable) { this.endMove(); return; }
    const ids = TELEPORT_FOLLOW.filter(id => cfg.styles[MOVE_BY[id].style]);
    // Through withStaff, as parries, meets and combos are: a held staff swings it (#504), with a
    // swing that reaches the target from where the fighter appeared (#582)
    const moves = (ids.length ? ids : TELEPORT_FOLLOW).map(id => MOVE_BY[id]);
    this.startMove(withStaff(this, pick(favored(this, moves)), Math.abs(this.target.x - this.x)), true);
  }

  // ---- Ninjutsu ----
  u_shuriken(dt) {
    const md = this.md, t = this.target;
    const ledge = this.castFooting();
    if (t && t.alive) this.facing = sgn(t.x - this.x);
    this.vx = approach(this.vx, 0, 700 * dt);
    if (md.ph === 'cast') {
      lerpPose(this.pose, REACH.shuriken.aims[0][0], Math.min(1, dt * 20), this.pose);
      if (this.st >= 0.16 && this.W) {
        // A fan of three stars, spread a little above and below the aim. They share one
        // fan token, so a shield takes the whole fan as one hit.
        md.ph = 'throw'; md.t0 = this.st;
        const fan = {}, paths = [], R = REACH.shuriken;
        for (const [, hand, off] of R.aims) {
          const s = this.castShot(this.W[hand], 'star', this.move.speed, R.spread, off);
          s.fan = fan; paths.push(shotPath(s));
        }
        sfx('toss', this.x);
        this.warn(9999, false, false, paths);
      }
    } else {
      lerpPose(this.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), this.pose);
      if (this.st - md.t0 > 0.3) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  u_clones(dt) {
    const md = this.md, m = this.move, t = this.target;
    // Lost the target before the strike lands: stop. Once it has landed (a knockout included),
    // the clones still vanish in their smoke.
    if ((!t || !t.alive) && !md.hit) { this.endMove(); return; }
    // The clones stand at the caster's altitude, so on a ledge they keep within its ends (#345)
    const s = surfaceOf(this), place = x => placeOn(s, x);
    if (md.ph === 'split') {
      if (!md.clones) {
        // Two faded copies step out to either side
        md.clones = [{ x: this.x, off: -40, alt: 0, fac: 1, a: 0 }, { x: this.x, off: 40, alt: 0, fac: 1, a: 0 }];
        for (const c of md.clones) puff(place(this.x + c.off), groundY(this.z) - this.alt - 40, 0.8);
        sfx('poof', this.x);
      }
      lerpPose(this.pose, SEAL, Math.min(1, dt * 20), this.pose);
      for (const c of md.clones) { c.x = place(this.x + c.off); c.a = Math.min(1, this.st / 0.15); }
      this.vx = approach(this.vx, 0, 700 * dt);
      // The split slows the walking speed, and stops it at its ledge's ends as the rush does (#688)
      this.keepOnLedge(this.standingLedge(), dt);
      if (this.st >= 0.25) {
        md.ph = 'rush'; md.t0 = this.st;
        for (const c of md.clones) c.from = c.x;
        this.warn(Math.abs(t.x - this.x) + 30, false, true);
      }
    } else if (md.ph === 'rush') {
      // The real fighter runs in from the front; one clone circles behind the target, one leaps over it
      this.facing = sgn(t.x - this.x) || this.facing;
      const gap = t.x - this.x - this.facing * REACH.clones.stop;
      // Fast enough that a rush from the top of the range, 220 px, ends within the strike's 60 (#538)
      this.vx = clamp(gap * 12, -520, 520);
      // It rushes along its own surface, as the clones keep to it (#345): not off a ledge's end
      this.keepOnLedge(this.standingLedge(), dt);
      this.runStep(dt);
      const p = Object.assign(TMP, RUN);
      p.lF += Math.sin(this.walk) * 0.7; p.lB -= Math.sin(this.walk) * 0.7;
      lerpPose(this.pose, p, Math.min(1, dt * 20), this.pose);
      const u = ease(Math.min(1, (this.st - md.t0) / 0.3));
      const goals = [[t.x + this.facing * 26, 0, -1], [t.x - this.facing * 6, 34, 1]];
      md.clones.forEach((c, i) => {
        const [gx, ga, gf] = goals[i];
        c.x = c.from + (place(gx) - c.from) * u; c.alt = ga * Math.sin(Math.PI / 2 * u);
        c.fac = u > 0.5 ? gf : 1;
      });
      if (this.st - md.t0 >= CLONES_RUSH) { md.ph = 'strike'; md.t0 = this.st; this.vx = 0; }
    } else if (md.ph === 'strike') {
      lerpPose(this.pose, MOVE_BY.cross.A, Math.min(1, dt * 30), this.pose);
      if (!md.hit) {
        md.hit = true;
        const R = REACH.clones, near = t.hittable && Math.abs(t.x - this.x) < R.reach && Math.abs(t.z - this.z) <= R.depth && inBand(R, t.alt - this.alt);
        if (near) {
          // Both clones land a hit, then the real fighter's launches the target. A substitution
          // readied against this fighter takes the first hit, and the rest go to the log: fading in
          // behind this fighter, the target is not hittable (#643), so the loop stops there.
          let log = false;
          for (const c of md.clones) {
            if (!t.hittable) break;
            const pt = t.bodyPoint();
            if (t.takeHit({ facing: c.fac * this.facing, owner: this }, m, 'body', pt, { dmg: m.dmg, hold: true }) === 'sub') log = true;
          }
          if (!log && t.hittable) t.takeHit(this, m, 'head', t.bodyPoint(), { dmg: m.dmg * 1.6, launch: { vx: this.facing * 520, va: 360 }, big: true });
        } else sfx('whiff', this.x);
      }
      if (this.st - md.t0 > 0.2) {
        md.ph = 'vanish'; md.t0 = this.st;
        for (const c of md.clones) puff(c.x, groundY(this.z) - this.alt - c.alt - 40, 0.8);
        sfx('poof', this.x, 0.7);
      }
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 10), this.pose);
      md.clones = null;
      if (this.st - md.t0 > 0.15) this.endMove();
    }
  }

  u_smoke(dt) {
    const md = this.md;
    if (md.ph === 'out') {
      if (!md.puffed) {
        md.puffed = true; this.invis = true;
        puff(this.x, groundY(this.z) - this.alt - 40, 1);
        sfx('poof', this.x);
      }
      this.vx = 0;
      if (this.st >= (md.hold || SMOKE_OUT)) {
        // Reappear a short way off, away from the attacker; at a wall, the other way. On a ledge,
        // past its end is in mid-air, so the other way too, and never past its ends (#345).
        const s = surfaceOf(this);
        const away = md.from === undefined ? -this.facing : sgn(this.x - md.from);
        let x = this.x + away * rand(70, 110);
        if (!fits(s, x)) x = this.x - away * rand(70, 110);
        this.x = placeOn(s, x);
        this.invis = false;
        if (md.from !== undefined && Math.abs(md.from - this.x) > 1) this.facing = sgn(md.from - this.x);
        puff(this.x, groundY(this.z) - this.alt - 40, 0.7);
        this.endMove();
      }
    }
  }

  u_substitute(dt) {
    // Fades in behind the attacker, then strikes
    this.alpha = Math.min(1, this.st / 0.12);
    lerpPose(this.pose, GUARD, Math.min(1, dt * 20), this.pose);
    if (this.st >= 0.15) { this.alpha = 1; this.followUp(); }
  }

  // A readied substitution: a log takes the hit, and the fighter appears behind the attacker.
  substitute(att) {
    const gy = groundY(this.z) - this.alt;   // Where its feet are: on a ledge or in the air too (#258)
    addFx({ type: 'log', x: this.x, y: gy, dir: -this.facing, dur: 1.2 });
    puff(this.x, gy - 40, 1);
    sfx('poof', this.x);
    this.subFrom = null; stats.subs++;
    this.clearMove();
    this.setState('idle'); this.vx = 0; this.vz = 0;
    this.appearBehind(att);
    // The attack that follows goes for the attacker, whoever this fighter was after before
    this.target = att; this.retarget = rand(1.2, 3);
    puff(this.x, groundY(this.z) - this.alt - 40, 0.6);
    this.startMove(MOVE_BY.substitute, true);
    // Hidden until u_substitute fades it in: render() may draw it before its next update (#310)
    this.alpha = 0;
    this.retake();
  }

  u_wallrun(dt) {
    const md = this.md, m = this.move, t = this.target;
    if (md.ph === 'run') {
      if (md.dir === undefined) md.dir = this.x < worldW / 2 ? -1 : 1;
      this.facing = md.dir; this.vx = md.dir * 450; this.trailOn = true;
      this.runStep(dt);
      const p = Object.assign(TMP, RUN);
      p.lF += Math.sin(this.walk) * 0.7; p.lB -= Math.sin(this.walk) * 0.7;
      lerpPose(this.pose, p, Math.min(1, dt * 20), this.pose);
      // At the wall once the feet are, or the head and shoulders a run leans forward: those are
      // held inside the wall (#632), which at large figure sizes keeps the feet from reaching it
      const J = this.joints(), lead = md.dir > 0 ? Math.max(J.head.x, J.sh.x) - worldW : -Math.min(J.head.x, J.sh.x);
      if ((md.dir < 0 && this.x <= 16) || (md.dir > 0 && this.x >= worldW - 16) || lead > -1) {
        md.ph = 'climb'; md.t0 = this.st; md.dur = rand(0.35, 0.75);
        // A ledge between the wall and a target below its top would catch a leap that comes down
        // over it, so the climb stops with the feet 10 below the lowest such top and the leap
        // flies under it (#422)
        md.under = -Infinity;
        if (t && t.alive) {
          const tFeet = groundY(t.z) - t.alt;
          md.under = ceilingOver(tFeet, this.x, t.x) + 10;
        }
        this.vx = 0; this.hover = true; this.va = 440; this.alt = Math.max(this.alt, 1);
        this.rot = -Math.PI / 2;                       // Body turns sideways, feet on the wall, running upward
      }
      // A guard: a wall run is picked within 320 of a wall, which 450 a second reaches in under a
      // second, so the run ends here only if something holds it back from the wall (#691)
      if (this.st > 2.5) this.endMove();
    } else if (md.ph === 'climb') {
      this.runStep(dt);
      const p = Object.assign(TMP, RUN);
      p.lF += Math.sin(this.walk) * 0.7; p.lB -= Math.sin(this.walk) * 0.7;
      lerpPose(this.pose, p, Math.min(1, dt * 20), this.pose);
      if (fxRand(0, 1) < 0.3 * dt * 60) spawnSparks(this.x, groundY(this.z) - this.alt, 'rgba(200,200,200,0.6)', 1, false);   // Per second (#593)
      if (this.st - md.t0 > md.dur || this.alt >= maxAlt(this.z) || groundY(this.z) - this.alt <= md.under) {
        md.ph = 'leap'; this.rot = 0; this.hover = false; md.prev = null;
        this.facing = -md.dir;
        this.hover = true; md.t0 = this.st;
        this.va = 0; this.vx = this.facing * 700;
        // Kick off the wall aimed at the target, not level: turning at 3 rad/s, a level leap
        // flies past a target near the wall and lands behind it (#530). At most 1.5 rad off
        // level, so it still leaves the wall
        this.homeTo(t, 700, 1.5, 1);
        this.pose = clonePose(FLYKICK);
      }
    } else {
      lerpPose(this.pose, FLYKICK, Math.min(1, dt * 20), this.pose);
      this.aura = 0.5;
      // With its target gone there is nothing to steer at: fall like any airborne fighter
      if (!t || !t.alive) { this.endMove(); return; }
      // Steered by the kicking foot, which leads the body by most of a leg: aimed from the leg's
      // middle, a leap that comes down steeply on a target near the wall put the foot past it (#530)
      this.homeTo(t, 700, 3, dt, this.W && this.W.fF);
      // Steering upward at a target that cannot be hit means the leap has missed (#261, as #215
      // for the dive): stop climbing and fall like any airborne fighter.
      if (this.va > 0 && !t.hittable) {
        this.va = 0; this.hover = false; this.vz = 0; this.endMove(); return;
      }
      // So does one at the top of the screen, except at a target standing on a ledge: at large
      // figure sizes the side ledges sit at or near the jump ceiling, and a target on one has its
      // body above it, in reach of a kick that flies level along the ceiling (#498)
      if (this.va > 0 && this.alt >= maxAlt(this.z) - 1) {
        if (t.aloft() || t.alt <= 0) { this.va = 0; this.hover = false; this.vz = 0; this.endMove(); return; }
        this.va = 0;
      }
      if (Math.abs(this.vx) > 1) this.facing = sgn(this.vx);
      // End on landing, hitting the other wall, or flying too long
      if (!this.aloft() || this.st - md.t0 > 1.6 ||
          (this.st - md.t0 > 0.2 && atWall(this.x))) {
        this.hover = false; this.vz = 0;
        this.endMove();
        return;
      }
      if (!this.hitDone && this.W) {
        const H = this.W.fF, P0 = md.prev || H;
        md.prev = { x: H.x, y: H.y };
        const r = this.sweepHit(P0, H, 8, REACH.wallrun);
        if (r) {
          const [e, zone] = r;
          e.takeHit(this, m, zone, H, { dmg: 12, launch: { vx: this.facing * 720, va: 320 }, big: true });
          this.hitDone = true; this.hover = false; this.vz = 0; this.va = 320; this.vx = -this.facing * 120;
          this.endMove();
        }
      }
    }
  }

  // ---- Spells ----
  // Throws a projectile of the given kind from point H, aimed at the target's body,
  // turned by offset radians plus a random spread. Returns the shot.
  castShot(H, kind, speed, spread, offset = 0) {
    const t = this.target;
    let a = 0;
    if (t && t.W) { const c = mid(t.W.sh, t.W.hip); a = Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1); }
    a = clamp(a + offset + rand(-spread, spread), -1, 1.1);
    const s = { x: H.x, y: H.y, vx: this.facing * Math.cos(a) * speed, vy: Math.sin(a) * speed, z: this.z,
      owner: this, m: this.move, life: shotLife(Math.cos(a) * speed), col: ELEMENT[kind], kind, dmg: this.move.dmg };
    shots.push(s);
    return s;
  }

  u_fireball(dt) {
    const md = this.md, t = this.target;
    const ledge = this.castFooting();
    if (t && t.alive) this.facing = sgn(t.x - this.x);
    this.vx = approach(this.vx, 0, 700 * dt);
    if (md.ph === 'charge') {
      this.aura = 0.8;
      const R = REACH.fireball, [pose, hand] = R.aims[0];
      lerpPose(this.pose, pose, Math.min(1, dt * 12), this.pose);
      if (!md.chargeSfx) { md.chargeSfx = true; sfx('charge', this.x, 0.6); }
      if (this.st >= 0.4 && this.W) {
        md.ph = 'throw'; md.t0 = this.st;
        const s = this.castShot(hand ? this.W[hand] : mid(this.W.hF, this.W.hB), 'fire', this.move.speed, R.spread);
        sfx('fire', this.x);
        this.warn(9999, false, false, [shotPath(s)]);
      }
    } else {
      lerpPose(this.pose, FIRE, Math.min(1, dt * 20), this.pose);
      if (this.st - md.t0 > 0.35) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  u_ice(dt) {
    const md = this.md, t = this.target;
    const ledge = this.castFooting();
    if (t && t.alive) this.facing = sgn(t.x - this.x);
    this.vx = approach(this.vx, 0, 700 * dt);
    if (md.ph === 'cast') {
      const R = REACH.ice, [pose, hand] = R.aims[0];
      lerpPose(this.pose, pose, Math.min(1, dt * 18), this.pose);
      if (this.st >= 0.2 && this.W) {
        md.ph = 'throw'; md.t0 = this.st;
        const s = this.castShot(this.W[hand], 'ice', this.move.speed, R.spread);
        sfx('freeze', this.x, 0.7);
        this.warn(9999, false, false, [shotPath(s)]);
      }
    } else {
      lerpPose(this.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), this.pose);
      if (this.st - md.t0 > 0.3) this.endMove();
    }
    this.keepOnLedge(ledge, dt);
  }

  // The bolt ends at the floor or at the first platform top over it, which stops it (issue #174)
  boltEnd() {
    const md = this.md;
    // The highest top over it: the surface under a point above the top of the screen
    const s = surfaceUnder(md.x, md.z, -Infinity);
    md.ledge = isFloor(s) ? null : s; md.gy = topY(s, md.z);
  }
  u_lightning(dt) {
    const md = this.md, m = this.move, t = this.target, ledge = this.standingLedge(), R = REACH.lightning;
    this.vx = approach(this.vx, 0, 700 * dt);
    this.keepOnLedge(ledge, dt);
    if (md.ph === 'cast') {
      lerpPose(this.pose, CALL, Math.min(1, dt * 14), this.pose);
      this.aura = 0.6;
      if (this.st >= R.mark) {
        if (!t || !t.alive) { this.endMove(); return; }
        // Mark where the target will be when the bolt falls there, lead seconds later (#669, #750)
        md.ph = 'mark'; md.x = aheadX(t, R.lead); md.z = t.z;
        this.boltEnd();
        md.mark = addFx({ type: 'mark', x: md.x, y: md.gy, z: md.z, dur: 0.6, col: ELEMENT.bolt }); md.markX = md.x;
      }
    } else if (md.ph === 'mark') {
      lerpPose(this.pose, CALL, Math.min(1, dt * 14), this.pose);
      this.aura = 0.8;
      if (this.st >= R.strike) {
        md.ph = 'rec'; md.t0 = this.st;
        // Found again as it falls: platforms turned off or a resize since the mark move it (issue #390).
        // It falls as far from where it was aimed as a drifting ledge (#673) or a resize (#753)
        // carried the mark
        if (md.mark) md.x += md.mark.x - md.markX;
        this.boltEnd();
        const gy = md.gy, pts = [];
        for (let y = 0, x = md.x; y < gy; y += rand(18, 32)) { pts.push([x, y]); x = md.x + rand(-12, 12); }
        pts.push([md.x, gy]);
        addFx({ type: 'bolt', pts, dur: 0.25, col: ELEMENT.bolt });
        addFx({ type: 'flash', dur: 0.12 });
        crack(md.x, gy, 'ground', 40);
        spawnSparks(md.x, gy, ELEMENT.bolt, 14, true, 1.5);
        sfx('zap', md.x, 1.3);
        setShake(Math.max(shake, 8));
        for (const e of fighters) {
          if (!isEnemy(this, e) || !e.hittable || !e.W || Math.abs(e.x - md.x) > R.radius || Math.abs(e.z - md.z) > R.depth) continue;
          if (md.ledge && groundY(e.z) - e.alt > gy + 0.5) continue;   // Under the platform that stopped it
          e.takeHit(this, m, 'head', e.bodyPoint(),
            { launch: { vx: (e.x >= md.x ? 1 : -1) * 150, va: 420 }, big: true, unblockable: true });
        }
      }
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 8), this.pose);
      if (this.st - md.t0 > 0.3) this.endMove();
    }
  }

  u_shield(dt) {
    // Faces the attacker it was raised against, which need not be its own target
    const md = this.md, t = md.from && md.from.alive ? md.from : this.target, ledge = this.standingLedge();
    this.vx = approach(this.vx, 0, 700 * dt);
    this.keepOnLedge(ledge, dt);
    if (md.ph === 'up') {
      if (t && t.alive && Math.abs(t.x - this.x) > 1) this.facing = sgn(t.x - this.x);
      lerpPose(this.pose, WARD, Math.min(1, dt * 20), this.pose);
      if (!md.upSfx) { md.upSfx = true; sfx('shield', this.x, 0.6); }
      if (this.st >= (md.hold || SHIELD_UP)) { md.ph = 'rec'; md.t0 = this.st; }
    } else {
      lerpPose(this.pose, GUARD, Math.min(1, dt * 10), this.pose);
      // A broken shield stays until the rest of the fan that broke it has come (a blast fires for a while)
      if (this.st - md.t0 > 0.2 && !fanComing(md.fan, this)) this.endMove();
    }
  }
  shieldUp() { return this.state === 'attack' && this.move && this.move.type === 'shield' && this.md.ph === 'up'; }

  checkHit() {
    if (this.state !== 'attack' || this.hitDone || this.move.type) return;
    const m = this.move, T1 = m.wind;
    if (this.st > T1 + m.act * 0.85 || (m.grab && this.st < T1)) { this.prevHP = null; return; }
    // In the wind-up the strike's point is only followed, so its first sweep starts where the
    // wind-up left it: from where its first step carried it, a body close in was passed unhit (#626)
    if (this.st < T1) { this.prevHP = this.W ? this.hitPoints(m).map(p => ({ x: p.x, y: p.y })) : null; return; }
    if (m.grab) {
      if (this.st < T1 + m.act * 0.35) return;
      let best = null, bd = Infinity;
      for (const e of fighters) {
        if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > REACH.grab.depth || !inBand(REACH.grab, e.alt - this.alt)) continue;
        const dx = e.x - this.x, d = Math.abs(dx);
        if (d < m.reach && (sgn(dx) === this.facing || d < 8) && d < bd) { bd = d; best = e; }
      }
      if (best) { this.hitDone = true; this.applyGrab(best); }
      return;
    }
    const pts = this.hitPoints(m);
    const prev = this.prevHP || pts, H = pts[0], P0 = prev[0];
    this.prevHP = pts.map(p => ({ x: p.x, y: p.y }));
    let r = null, at = H;
    for (let i = 0; i < pts.length && !r; i++) { r = this.sweepHit(prev[i], pts[i]); at = pts[i]; }
    const c = this.clashWith(P0, H, r && r[0]);
    if (c) { clash(this, c[0], H, c[1]); return; }
    if (r) {
      this.hitDone = true;
      const e = r[0];
      if (e.takeHit(this, m, r[1], at) === 'sub' || !LANDED.has(e.state)) return;
      this.combo++;
      // Only a target still reeling on its feet can be caught by the next strike
      if (e.state === 'hit' && this.combo < COMBO_MAX && COMBO_NEXT[(m.bare || m).id] && !this.aloft() && rand(0, 1) < COMBO_CHANCE) this.chain = e;
    }
  }

  // The points strike m hits with: its fist, foot, elbow or knee. A staff strikes with its whole
  // length, from the tip back to the hand, not with its tip alone: in the hook the forearm points
  // up and the tip passes over the head (#582)
  hitPoints(m) {
    return m.staff ? STAFF_HITS.map(k => staffTip(this.W, m.hit, k)) : [this.W[m.hit]];
  }

  // An enemy striking back at this one whose fist or foot (or staff tip) is within CLASH_DIST
  // of this strike's point as it moved from P0 to H, or struck, the enemy it is landing on, as
  // [enemy, its point]: the two strikes meet
  clashWith(P0, H, struck) {
    for (const e of fighters) {
      const n = e.move;
      if (!isEnemy(this, e) || e.state !== 'attack' || !n || n.type || n.grab || e.hitDone || !e.W) continue;
      if (e.st < n.wind || e.st > n.wind + n.act * 0.85 || e.facing !== -this.facing) continue;
      if (Math.abs(e.z - this.z) > REACH.strike.depth || !inBand(REACH.strike, e.alt - this.alt)) continue;
      // Measured against this step's sweep of the point, P0 to H: fists closing at speed pass
      // each other between two steps
      const E = n.staff ? staffTip(e.W, n.hit) : e.W[n.hit];
      // or the enemy this strike is about to land on strikes back with the same kind of limb
      if (segDist(E.x, E.y, P0, H) < CLASH_DIST || (e === struck && n.hit[0] === this.move.hit[0])) return [e, E];
    }
    return null;
  }

  // A block made in time turns att's strike aside at H: no damage, the attacker thrown off
  // balance, and this fighter strikes straight back with a martial-arts strike that reaches it
  parry(att, H) {
    stats.parries++;
    addFx({ type: 'ring', x: H.x, y: H.y, r0: 3, r1: 30, dur: 0.2, w: 2.5 });
    spawnSparks(H.x, H.y, '#ffffff', 10);
    sfx('block', H.x, 1.4); hitStop(0.06);
    att.clearMove(); att.chain = null; att.combo = 0;
    att.setState('hit'); att.dur = PARRY_STAGGER; att.vx = -att.facing * 90;
    this.setState('idle');
    const dist = Math.abs(att.x - this.x);
    // The staggered attacker slides back and leans away, so a counter reaches past where it will
    // be when the strike lands, halfway through its active time, by a margin of 10 (#583). Each
    // as it is thrown: with a staff held, a staff swing with its own reach, short of its far end
    // by more where the swing leans over a leaning target (lean, #689)
    const fits = MOVES.filter(n => martialOn(n.style) && !n.grab).flatMap(n => staffForms(this, n))
      .filter(n => dist >= n.range[0] && dist + reelSlide(90, n.wind + n.act * 0.5) + 10 + (n.lean || 0) <= n.range[1]);
    if (!fits.length) return;
    if (dist > 1) this.facing = sgn(att.x - this.x);
    this.target = att; stats.counters++;
    // A surprise: the staggered attacker gets no warning to block it
    this.startMove(pick(favored(this, fits)), true);
  }

  // Starts the next strike of a combo at this.chain, from those of this strike's chain whose
  // style is on and that reach the target; false when none can be thrown, which ends the combo
  chainOn() {
    const e = this.chain, m = this.move;
    this.chain = null;
    if (!e.alive || !e.hittable || Math.abs(e.z - this.z) > REACH.strike.depth || !inBand(REACH.strike, e.alt - this.alt)) return false;
    const dx = e.x - this.x, dist = Math.abs(dx);
    // A reeling target slides on, slowing at 520 a second each second (update()), so a strike is
    // aimed at where it will be when the strike lands, halfway through its active time
    const away = e.vx * sgn(dx), slide = T => reelSlide(away, T);
    // Each candidate as it would be thrown: with a staff held, a staff strike with its own reach
    const next = COMBO_NEXT[(m.bare || m).id].filter(id => martialOn(MOVE_BY[id].style)).map(id => withStaff(this, MOVE_BY[id]));
    const fits = next.filter(n => {
      const T = n.wind + n.act * 0.5, d = dist + slide(T);
      // In the far half of the reach, short of its very end: thrown from closer, the fist or foot
      // sweeps past the target's body between two frames, and at its farthest it can fall short
      const span = n.range[1] - n.range[0];
      return d >= n.range[0] + span * 0.5 && d <= n.range[1] - span * 0.1;
    });
    if (!fits.length) return false;
    if (dist > 1) this.facing = sgn(e.x - this.x);
    this.target = e; stats.combos++;
    const n = pick(favored(this, fits));
    // The combo keeps its target reeling until the next strike lands, or it would be back on
    // guard and walk out of reach of a slower strike. Its time in the flinch is stretched with
    // it, so its pose (st / dur) holds where it was and recovers on from there (#465)
    const keep = n.wind + n.act * 0.5 + 0.05;
    if (e.state === 'hit' && e.st < e.dur && e.dur - e.st < keep) {
      const p = e.st / e.dur;
      e.dur = keep / (1 - p); e.st = p * e.dur;
    } else e.dur = Math.max(e.dur, e.st + keep);
    this.startMove(n, false, true);
    return true;
  }

  applyGrab(e) {
    const m = this.move, af = this.facing;
    if (e.state === 'frozen') shatterIce(e.bodyPoint());   // A throw shatters the ice as a hit does (#389)
    e.loseHp(m.dmg * rand(0.9, 1.1)); e.flash = 0.12; e.clearMove();
    e.va = 0; e.vx = 0;   // A victim grabbed while rising must not keep floating up once down
    stats.hits[m.id] = (stats.hits[m.id] || 0) + 1; stats.throws++;
    spawnSparks(e.W.sh.x, e.W.sh.y, '#ffe28a', 6);
    if (m.grab === 'over') {
      // The hip lands on the highest surface under it at or below the thrower's feet: its
      // platform, say, with the body pulled back to lie on it, or the floor (issue #165). A
      // landing just past a platform's end is moved out until the arc clears its corner.
      const feet = groundY(this.z) - this.alt, hx0 = e.W.hip.x, hy0 = e.W.hip.y;
      // The body lies from the hip by the lying pose's hip height, not the one at the grab:
      // a crouched victim's hip is lower than once it lies down (issue #216)
      const lie = -fk(DOWN).hip.y;
      let hx1 = clamp(this.x - af * 68, 40, worldW - 40), land, hy1, arc, to;
      for (let n = 0; n < 80; n++) {
        let q = surfaceUnder(hx1, e.z, feet);
        // The feet half a unit in from the ledge's end: laid at the end itself, the body's x found
        // from the hip again on landing can round to just past it, over the floor (#634)
        if (!isFloor(q)) hx1 = placeOn(q, hx1 - af * lie, 0.5) + af * lie;
        // A ledge shorter than the hip is from the feet (a side ledge at large figure sizes on a
        // portrait screen) holds no lying hip: the body lands on the surface below, beside the
        // ledge, with its feet just past the end in front or its hip just past the end behind,
        // whichever is nearer and inside the walls (issue #633)
        if (!isFloor(q) && !fits(q, hx1)) {
          const [a, b] = span(q), front = af > 0 ? b : a, back = af > 0 ? a : b;
          const ok = [front + af * (lie + 4), back - af * 4].filter(x => x >= 40 && x <= worldW - 40);
          if (ok.length) {
            hx1 = ok.reduce((m, x) => (Math.abs(x - hx1) < Math.abs(m - hx1) ? x : m));
            q = surfaceUnder(hx1, e.z, feet);
            if (!isFloor(q)) hx1 = placeOn(q, hx1 - af * lie, 0.5) + af * lie;
          }
        }
        land = groundY(e.z) - topY(q, e.z); to = q;
        hy1 = groundY(e.z) - land - 5;
        // The arc over the thrower's head, lower on a short screen: the health bar can be
        // about 70 above the spinning hip, and stays on screen
        arc = clamp(Math.min(hy0, hy1) - 72, 0, 150);
        // A ledge above the thrower's feet is one it stands under: the arc is kept low enough that
        // the hip passes under its top, or it would rise up through the ledge and come back down
        // through it from above (issue #528)
        for (let k = 1; k < 40; k++) {
          const u = k / 40, x = hx0 + (hx1 - hx0) * ease(u), y = hy0 + (hy1 - hy0) * ease(u);
          const c = ceilingOver(feet, x);
          if (c > -Infinity) arc = Math.min(arc, Math.max(0, (y - c - 10) / Math.sin(Math.PI * u)));
        }
        let hits = false;
        for (let k = 1; k <= 40 && !hits; k++) {
          const u = k / 40, x = hx0 + (hx1 - hx0) * ease(u), y = hy0 + (hy1 - hy0) * ease(u) - Math.sin(Math.PI * u) * arc;
          if (inLedge(x, y, feet)) hits = true;
        }
        const nx = clamp(hx1 - af * 2, 40, worldW - 40);
        // The search ends on a landing this pass laid out, feet on its surface: at the wall, with
        // the feet at a ledge's end (the next pass would only pull them back), or out of passes,
        // the arc still hitting (#634)
        if (!hits || nx === hx1 || n === 79 || !isFloor(q) && !fits(q, nx - af * lie, 0.5)) break;
        hx1 = nx;
      }
      e.facing = -af; e.setState('thrown'); e.from = clonePose(e.pose); e.alt = land;
      // on: the ledge it lands on, which carries the landing with it as it drifts (#625)
      e.th = { hx0, hy0, hx1, hy1, hx: hx0, hy: hy0, dur: 0.75, arc, lie, on: isFloor(to) ? null : to };
    } else if (m.grab === 'belt') {
      // Lifted by the belt and swung on out in front, low: out toward the wall or off its ledge,
      // as a shove's ring-out (#622)
      e.launch(af * BELT_THROW.vx, BELT_THROW.va);
    } else {
      e.knockDown(af, m.grab === 'takedown' ? 0.25 : 0.3);
    }
  }

  // Shadow clones still out when their technique stops early (the caster hit, the target gone)
  // vanish in a puff each, as they do at its end (#259)
  poofClones() {
    const md = this.md;
    if (!md || !md.clones || !this.move || this.move.type !== 'clones') return;
    if (md.ph !== 'vanish') for (const c of md.clones) puff(c.x, groundY(this.z) - this.alt - c.alt - 40, 0.8);   // Vanishing ones have puffed
    md.clones = null;
  }

  // Drops the current move and every visual state a special leaves behind (afterimage fists,
  // fade, invisibility, aura, trail, body rotation), as MOVE_FIELDS lists them. ran: the move ran
  // to its end (endMove), which keeps what MOVE_END_KEEPS lists
  clearMove(ran) {
    this.poofClones();
    for (const k in MOVE_FIELDS) if (!ran || !MOVE_END_KEEPS.has(k)) this[k] = MOVE_FIELDS[k];
  }

  // Every loss of health goes through here: it restarts the round's time-out, which ends only a
  // round in which nobody is hurt (issue #744)
  loseHp(n) { this.hp -= n; setRoundTime(0); }

  // att is the attacker, or a stand-in with its facing: { facing, owner } for a projectile, a clone or a shockwave.
  // Returns 'sub' when a readied substitution took the hit instead.
  takeHit(att, m, zone, H, o = {}) {
    const dir = att.facing, src = att.owner || att;
    if (this.subFrom === src && src.alive && !this.invis && SUB_STATES.has(this.state)) {
      spawnSparks(H.x, H.y, '#ffe28a', 6); sfx('hit', H.x);
      this.substitute(src);
      return 'sub';
    }
    // A star of a fan whose first star broke this shield is stopped too: the fan is one hit
    const fanBroke = o.fan && this.state === 'attack' && this.move && this.move.type === 'shield' && this.md.fan === o.fan;
    if (!o.unblockable && fanBroke && this.facing === -dir) {
      spawnSparks(H.x, H.y, colorOf(this), 6); sfx('shield', H.x, 0.4);
      return;
    }
    if (!o.unblockable && this.shieldUp() && this.facing === -dir) {
      // The shield takes the hit in full and breaks
      this.md.ph = 'rec'; this.md.t0 = this.st; this.md.fan = o.fan;
      addFx({ type: 'ring', x: H.x, y: H.y, r0: 6, r1: 40, dur: 0.25, w: 2.5, col: colorOf(this) });
      spawnSparks(H.x, H.y, colorOf(this), 12); stats.shielded++; sfx('shield', H.x);
      this.vx = dir * 60;
      return;
    }
    if (!o.unblockable && this.state === 'block' && this.facing === -dir) {
      // A martial-arts strike blocked in time is parried, from the attacker itself (not a shot)
      if (!m.type && att === src && att.state === 'attack' && att.move === m && rand(0, 1) < PARRY_CHANCE) { this.parry(att, H); return; }
      this.loseHp((o.dmg ?? m.dmg) * 0.15);
      this.vx = dir * (o.launch ? Math.abs(o.launch.vx) * 0.5 : (m.push || 30) * 1.2 + 60);
      spawnSparks(H.x, H.y, '#9fd4ff', 8); stats.blocked++; sfx('block', H.x);
      if (this.hp <= 0) this.ko(dir * 300, -250);
      return;
    }
    const dmg = (o.dmg ?? m.dmg) * (zone === 'head' ? 1.35 : zone === 'leg' ? 0.8 : 1) * rand(0.85, 1.15) * 0.85;
    this.loseHp(dmg); this.flash = 0.1;
    // Any hit shatters the ice; another ice shard does not freeze again, so nobody is frozen in a loop
    const wasFrozen = this.state === 'frozen';
    if (wasFrozen) shatterIce(H);
    // A hit that launches or freezes a tumbling fighter keeps its spin; only a special's own
    // rotation is dropped (#347, #389). A wall runner turned sideways in its climb keeps its turn
    // too, and is held by its hip from where it was, so it does not stand upright in one frame (#631)
    const climb = this.state === 'attack' && this.move && this.move.type === 'wallrun' && this.md.ph === 'climb';
    const spin = this.move && !climb ? 0 : this.rot, tumbling = this.state === 'launched', trail = this.trailOn;
    const J0 = climb ? this.joints() : null;
    const keep = () => { if (J0) this.holdAt(J0.hip); };
    // A body frozen in the air in a move (a dive, a leap) is held by its hip in the ice as well,
    // from where it was: its feet, in no stance, stood the move's pose on them as it came down,
    // and the next hit moved its hip up to 20 in one frame (#626)
    const Jair = !climb && this.state === 'attack' && this.aloft() ? this.joints() : null;
    this.clearMove();
    stats.hits[m.id] = (stats.hits[m.id] || 0) + 1;
    let Lv = o.launch;
    // A tumbling body is launched again even at the floor, where a hard landing bounces it: the
    // flinch would stand it on its feet in one frame (#629)
    if (!Lv && !o.hold && (this.aloft() || tumbling || rand(0, 1) < (m.kd || 0) * 2 + (dmg >= 8 ? 0.3 : 0))) {
      Lv = { vx: dir * ((m.push || 30) * 4 + 200), va: m.down ? -400 : m.up ? 620 : m.ring ? RING_VA : 200 + rand(0, 240) };
    }
    const big = o.big || (Lv && Math.hypot(Lv.vx, Lv.va) > 650);
    impact(H.x, H.y, big);
    if (this.hp <= 0) {
      const v = Lv || { vx: dir * 520, va: 380 };
      hitStop(0.16); setShake(Math.max(shake, 12));
      addFx({ type: 'focus', x: H.x, y: H.y, dur: 0.4 });
      this.ko(v.vx * 1.4, -v.va * 1.3 - 150);
      return;
    }
    if (o.freeze && !wasFrozen) {
      // A body tumbling or splatted, held by its hip, is held by it in the ice too, so it does not jump (#534)
      this.iceHip = this.state === 'launched' || this.state === 'splat' || climb || !!Jair;
      this.setState('frozen'); this.dur = o.freeze;
      this.vx = 0; this.vz = 0; this.va = Math.min(this.va, 0); this.rot = spin; keep();
      if (Jair) this.holdAt(Jair.hip);
      return;
    }
    if (Lv) { this.launch(Lv.vx, Lv.va); this.rot = spin; keep(); return; }
    // A hold hit (the barrage's punches, a shadow clone's strike) on a tumbling fighter holds it
    // up in the air as it does a standing one, but keeps it tumbling with its spin, so the body
    // does not snap upright in one frame (#535)
    if (o.hold && tumbling) {
      this.rot = spin; this.trailOn = trail; this.vx = dir * 20; this.va = Math.max(this.va, 90);
      return;
    }
    // One on a fighter splatted against a wall leaves it pinned there, and one that shatters the
    // ice round a body held in it by its hip sets it tumbling from there, so neither body is
    // stood by its feet and jumps in one frame (#584). A plain hit that does not launch shatters
    // that ice the same way (#629), and leaves a splatted body pinned as a hold hit does: stood
    // by its feet, a body that hit the wall tumbling in the same step jumped (#622)
    if (this.state === 'splat') { this.rot = spin; return; }
    if ((wasFrozen && this.iceHip) || climb) {
      this.launch(dir * 20, Math.max(this.va, 90), true); this.rot = spin; keep();
      return;
    }
    // A body hit in a low pose (a dive's landing, a crouch) rises into the flinch over FLINCH_RISE s,
    // not in one frame, where its hip came up by 20 or more (#622)
    const low = !this.aloft() && -fk(this.pose).hip.y < -fkOf(FLINCH).hip.y - RISE_LOW ? clonePose(this.pose) : null;
    this.setState('hit'); this.rise = low;
    if (o.hold) {
      this.dur = 0.22; this.vx = dir * 20;
      if (this.aloft()) this.va = Math.max(this.va, 90);
      return;
    }
    this.dur = 0.16 + dmg * 0.025;
    this.vx = dir * ((m.push || 30) + dmg * 2) * 2.2;
    // A hard push slides the feet back over the floor, kicking up dust
    if (!this.aloft() && Math.abs(this.vx) > 150) dust(this.x, groundY(this.z) - this.alt, 3, dir, 0.8);
  }

  // Moves the body so its hip is at H, as it was before a change of state that holds it another
  // way (by its feet, by its hip); the floor lift of place() can take part of a move up, so it
  // settles in a few passes
  holdAt(H) {
    for (let i = 0; i < 3; i++) {
      const J = this.joints();
      this.x += H.x - J.hip.x; this.alt -= H.y - J.hip.y;
    }
    this.retake();
  }

  // Takes the joints the step keeps and draws (W, V) again where the body now is. The step takes
  // them before the hits land, so a hit that moves its target (a substitution behind the attacker,
  // the ice holding a body by its hip, which lifts it onto the ledge beside it) left them where the
  // body had been for a step: on the floor under the ledge it now stood on, or a foot sunk into
  // that ledge (#718). A body not yet placed (no W) or a ragdoll has nothing to take again
  retake() {
    if (!this.W || this.rag) return;
    this.W = this.settled(this.joints());
    this.V = this.viewJoints();
  }

  launch(vx, va, quiet) {
    this.setState('launched'); this.vx = vx; this.va = va;
    this.alt = Math.max(this.alt, 2);
    if (!quiet) { this.juggle++; stats.launches++; }
    this.rotV = sgn(vx) * this.facing * -rand(7, 13);
    this.trailOn = !quiet;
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
    const off = d => !fits(ledge, this.x + d);
    if (ledge && off(d)) {
      this.facing = -this.facing;
      const d2 = shift();
      if (off(d2)) this.facing = -this.facing; else d = d2;
    }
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
    if (this.state === 'thrown') { this.th.hx += d; return; }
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
    // little as can be, or null when that end would put the body in a side wall
    const fromEnd = s => {
      const P = poses(s), [J] = P, d = (J.head.x > this.x ? x0 : x1) - this.x;
      for (const N of P) if (N.hip.x + d < x0 || N.hip.x + d > x1) return null;
      for (const k in J) {
        const m = k === 'head' ? L.head : 4;
        if (J[k].x + d < m || J[k].x + d > worldW - m) return null;
      }
      return d;
    };
    // Getting up, it is already turning upright the way it lay, so it only slides
    const turn = this.state !== 'getup';
    for (const f of [need, fromEnd]) {
      const d = f(fs);
      if (d === 0) return;
      const d2 = turn ? f(-fs) : null;
      if (d2 !== null && (d === null || Math.abs(d2) < Math.abs(d))) {
        this.fallSign = -fs; this.rot = -rot; this.x += d2;
        return;
      }
      if (d !== null) { this.x += d; return; }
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
  // through it; a body lying or getting up falls again, already lying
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
      if (past(this.x + d) && P.every(J => past(J.hip.x + d)) && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, s };
    }
    // No room past either end inside the walls: x only leaves the ledge, past the nearer end
    if (!best) best = { d: ends[0] > 0 ? x1 + 1 - this.x : x0 - 1 - this.x, s: fs };
    if (best.s !== fs) { this.fallSign = -fs; this.rot = -rot; }
    this.x += best.d;
    if (this.state !== 'fall') {
      this.from = clonePose(this.pose);
      this.setState('fall'); this.dur = 0.2; this.st = this.dur;
    }
  }

  updLaunched(dt) {
    const feet = groundY(this.z) - this.alt;
    this.va -= G * dt;
    this.x += this.vx * dt; this.alt += this.va * dt; this.rot += this.rotV * dt;
    // Depth speed slows as in a flinch, so a knockback does not carry the walking depth
    // speed across the floor for the whole flight (issue #502)
    this.vz = approach(this.vz, 0, 300 * dt);
    this.z = clamp(this.z + this.vz * dt, 0, DEPTH);
    lerpPose(this.pose, TUMBLE, Math.min(1, dt * 8), this.pose);
    const top = maxAlt(this.z);
    if (!fits(FLOOR, this.x)) {
      const side = this.x < worldW / 2 ? -1 : 1;
      this.x = placeOn(FLOOR, this.x);
      if (Math.abs(this.vx) > 380) {
        // Wall hit: the wall cracks and the fighter sticks to it briefly.
        // This step may also have crossed the floor, and the ground check below is skipped.
        this.alt = Math.max(this.alt, 0);
        const wy = groundY(this.z) - this.alt - 14;
        crack(side < 0 ? 0 : worldW, wy, 'wall', 70);
        debris(side < 0 ? 0 : worldW, wy, 10, -side, groundY(this.z));
        addFx({ type: 'ring', x: side < 0 ? 0 : worldW, y: wy, r0: 4, r1: 60, dur: 0.3, w: 3 });
        setShake(Math.max(shake, 10)); hitStop(0.07);
        this.setState('splat'); this.vx = 0; this.va = 0; this.splatSide = side;
        // Back first and upright, facing away from the wall, so the whole body stays on screen
        // and a knockout here leaves a ragdoll already inside the walls (issue #223)
        this.facing = -side; this.rot = 0; stats.splats++;
        this.offWall(SPLAT); this.offWall();
        if (this.hp <= 0) this.koPending = true;
        return;
      }
      this.vx = -this.vx * 0.5;
    }
    if (this.alt > top) {
      this.alt = top;
      if (this.va > 0) { this.va = -this.va * 0.4; setShake(Math.max(shake, 5)); }
    }
    let base = platformAlt(this.x, this.z, feet);
    // A ledge shorter than the lying hip is from the feet (a side ledge at large figure sizes on a
    // portrait screen) does not catch a tumbling body: lying on it, the body slides off an end at
    // once (offLedge, #633), and with a side wall beside the other end that took the hip across the
    // whole ledge in one step, past a body length (#625). It falls past to the floor instead.
    if (base > 0) { const [a, b] = span(surfaceUnder(this.x, this.z, feet)); if (b - a < -fk(DOWN).hip.y) base = 0; }
    if (this.alt <= base && this.va < 0) {
      this.alt = base;
      const gy = groundY(this.z) - base;
      if (this.va < -450) {
        // Slam into the ground and bounce
        this.va = -this.va * 0.42; this.vx *= 0.6; this.rotV *= 0.7;
        quake(this.x, gy, 80, groundY(this.z));
      } else {
        const r = ((this.rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const fs = r < Math.PI ? 1 : -1;
        // Where its hip tumbled, how it was turned and its pose, which it settles from onto the
        // floor (settled(), #630)
        this.settle = this.W ? { x: this.W.hip.x, y: this.W.hip.y, turn: r - (fs > 0 ? 1 : 3) * Math.PI / 2, pose: clonePose(this.pose) } : null;
        this.fallSign = fs; this.rot = fs * Math.PI / 2; this.pose = clonePose(DOWN);
        // Sliding on landing, stays on the platform it landed on rather than slide off its end lying down
        this.x = placeOn(ledgeOf(this), this.x - fs * this.facing * 44);
        this.vx = 0; this.va = 0; this.setState('down'); this.downDur = rand(0.6, 1.2);
        spawnSparks(this.x, gy, 'rgba(200,200,200,0.6)', 8, true);
        if (this.hp <= 0) this.koPending = true;
      }
    }
  }

  knockDown(dir, dur) {
    this.clearMove(); this.setState('fall'); this.dur = dur; this.from = clonePose(this.pose);
    this.fallSign = this.facing === -dir ? -1 : 1;     // Facing the attacker means falling backward
  }

  ko(vx, vy) {
    this.clearMove(); this.setState('ko');
    this.rag = makeRag(this.W, vx, vy); ragOnLedge(this.rag, this); stats.ko++; sfx('ko', this.x);
    this.resetLook();
    setLastKO(this);
  }
}
// The boomerang move is defined with the items (items.js)
Fighter.prototype.u_boomerang = u_boomerang;

export { COMBO_NEXT, COMBO_MAX, LOOK, LAG, Fighter };
