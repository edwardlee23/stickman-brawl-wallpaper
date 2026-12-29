// The stickman: the Fighter class, its states, strikes and hits (issue #620). The specials
// are in specials.js (issue #743)
import { cfg } from './config.js';
import { clamp, approach, ease, easeOut, sgn, rand, pick, mid } from './util.js';
import {
  L, LEAN_REACH, GUARD, clonePose, lerpPose, FLINCH, BLOCK, DOWN, CROUCH, VICTORIES,
  AIR, TUMBLE, SPLAT, fk, walkPose
} from './skeleton.js';
import {
  MOVES, SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS, BLAST_GAP, CLONES_RUSH, FOLLOW,
  MOVE_BY, ELEMENT
} from './moves.js';
import {
  worldW, DEPTH, G, groundY, maxAlt, LANDED, HIT_STATES, SUB_STATES, isEnemy,
  fighters, shots, shake, setShake, hitStop, victoryOf, setLastKO, stats
} from './world.js';
import {
  FLOOR, isFloor, platformAt, ledgeOf, surfaceOf, surfaceUnder, topY, platformAlt, inAir, span,
  fits, placeOn, stopAtEnds, ceilingOver, inLedge, ragOnLedge, driftReach, jumpAt
} from './platforms.js';
import {
  spawnSparks, shatterIce, addFx, crack, impact, clash, CLASH_DIST, PARRY_CHANCE, PARRY_STAGGER,
  RING_VA, BELT_THROW, MEET_CHANCE, slideDrag, reelSlide, STANDOFF_RATE,
  STANDOFF_DZ, RUSH_SPEED, puff, dust, debris, quake
} from './fx.js';
import { sfx } from './sound.js';
import { RAG_H, makeRag, drawFrom, stepRag } from './ragdoll.js';
import {
  segDist, hitOnPath, WARN_PAD, REACH, reachOf, inBand, reachable, inReach, afterDash
} from './reach.js';
import { pickTarget, letAct, altSeen, pickMove, favored } from './ai.js';
import { musicDelay, musicTempo } from './music.js';
import { roundOver, setRoundTime } from './rounds.js';
import { shotLife } from './shots.js';
import { toolOf, toolPoints, martialOn, withStaff, staffForms, seekItem } from './items.js';
import { avoidProps } from './props.js';
import { colorOf } from './render.js';
import { DrawnBody } from './motion.js';
import { INIT_PHASE, SPECIAL_RUN } from './specials.js';
import { takeJoints, stepEase, snapJoints, keepTumble } from './ease.js';
import { hang } from './drag.js';

// ---------- Stickman ----------
// From pose a to pose b, through via halfway where a move has one
function lerpVia(a, via, b, u, out) {
  if (!via) return lerpPose(a, b, u, out);
  return u < 0.5 ? lerpPose(a, via, u * 2, out) : lerpPose(via, b, u * 2 - 1, out);
}
const TMP = clonePose(GUARD);
// Attacks a dodge steps aside from in depth instead of backing off (#416)
const SIDESTEP = new Set(['beam', 'blast', 'fireball', 'ice', 'shuriken', 'clones']);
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
  cabecada: ['rasteira', 'armada'],
  armada: ['meialua', 'rasteira', 'aubatido'],
};
const COMBO_MAX = 4;        // Strikes at most in one combo
const COMBO_CHANCE = 0.7;   // Chance that a strike which lands leads on to the next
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
// The states that cut a dodge short, so the rest of it (evade) does not hold the fighter rooted once
// it is back on its feet (#752). A fall off a ledge ends it in updIdle; a jump, a block or a move of
// its own leaves it on, and its time runs on meanwhile (update(), #786)
const DODGE_ENDS = new Set(['hit', 'frozen', 'launched', 'thrown', 'grabbed', 'fall', 'splat', 'down', 'ko']);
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
  thrown: DASH_ENDS, grabbed: DASH_ENDS, fall: DASH_ENDS,
  splat: { trailOn: false },          // A wall stops the tumble's afterimages
  down: { trailOn: false },           // So does a landing that does not bounce
  getup: {},
  ko: { dash: 0, trailOn: true },
  wait: {},
};
// The share of plain hits a boss takes on its feet without a flinch (issue #936)
const BOSS_POISE = 0.8;
// How much sooner than others a boss strikes again; how many of the others go for it at once, and how far off
// the rest wait
const BOSS_PACE = 2, RAID_AT_ONCE = 2, RAID_RING = 110;
class Fighter extends DrawnBody {
  constructor(id, x, z, team, hue) {
    super();
    Object.assign(this, { id, x, z, team, hue });
    this.maxHp = 100;                     // Full health; a king has double, a boss more
    this.might = 1; this.hurtBy = null;   // How much harder it hits than others (a boss), and who took health from it last
    this.hp = 100; this.facing = 1; this.vx = 0; this.vz = 0; this.alt = 0; this.va = 0;
    this.starts = 0;                      // States it has started: a hit in a flinch starts another
    this.setState('idle'); this.dur = 0; this.time = rand(0, 10);
    this.pose = clonePose(GUARD); this.from = null; this.move = null; this.md = null; this.nextMove = null;
    this.main = null;                     // Its main style with Signature styles on (dealStyles)
    this.target = null; this.retarget = 0; this.cool = rand(0.4, 1.4); this.evade = 0; this.dash = 0;
    this.rot = 0; this.rotV = 0; this.fallSign = -1; this.walk = 0; this.spin = false; this.hover = false;
    this.flash = 0; this.hitDone = false; this.prevHP = null; this.juggle = 0; this.dashed = false; this.dj = false;
    this.struck = [];                     // What its special hit in this step, until it lands (strike)
    this.combo = 0; this.chain = null;    // Strikes landed in the running combo, and the target it runs on at
    this.th = null; this.rag = null; this.hipH = 44; this.W = null; this.downDur = 1; this.koPending = false;
    this.ease = null; this.drawn = null;  // The ease of its joints under way, and how the last step left it (ease.js)
    this.aura = 0; this.alpha = 1; this.invis = false; this.ghost = false;
    this.trail = []; this.trailOn = false; this.trailT = 0;
    this.smear = [];   // Where a strike's lead limb was over its last SMEAR_AGE seconds (updSmear)
    this.subFrom = null; this.subT = 0;   // A substitution readied against this attacker, for subT seconds
    this.reachT = 0;                      // Seconds the queued move has been out of reach
    this.seek = null;                     // The height a wall run leaps from, as it is looked for (seekLeap)
    this.standoff = 0; this.standoffD = 0; this.circle = 1;   // Spacing: seconds left, distance held, way round in depth
    this.V = null; this.resetLook(); this.face = this.gear = null;   // The drawn joints, and the offsets they are drawn with
  }
  // Every change of state goes through here (#628): it ends a move left running, and starts the
  // new state as STATE_ENTER says
  setState(next) {
    if (this.move && next !== 'attack') this.clearMove();
    this.starts++;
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

  // Standing still: true while its target lies on the floor or gets up, and it waits
  taunting() {
    const t = this.target;
    return this.state === 'idle' && this.alive && !roundOver && !this.aloft() && Math.abs(this.vx) < 30 &&
      !!t && t.alive && (t.state === 'down' || t.state === 'getup');
  }
  joints(pose = this.pose) {
    const J = fk(pose);
    if (pose === this.pose) this.hipH = -J.hip.y;
    return this.place(J);
  }
  // Joints J in local coordinates, placed in the world: facing, spin, the body's turn, and the
  // anchor the state holds it by
  place(J, fac = this.drawFacing()) {
    let px = 0, py = 0, ax = this.x, ay = groundY(this.z) - this.alt;
    if (this.state === 'thrown') { px = J.hip.x; py = J.hip.y; ax = this.th.hx; ay = this.th.hy; }
    else if (this.state === 'launched' || this.state === 'splat' || this.state === 'grabbed' || (this.state === 'frozen' && this.iceHip)) { px = J.hip.x; py = J.hip.y; ay -= 14; }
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
    // A throw under a ledge has a low arc, and turns the body with its head to the floor (#908). A fall turns
    // it about its feet, so a leg up in a kick would swing under the floor (#926)
    if (this.state === 'launched' || this.state === 'splat' || this.state === 'grabbed' || this.state === 'getup' || this.state === 'thrown' || this.state === 'fall' || (this.state === 'frozen' && this.iceHip) ||
        (this.state === 'attack' && this.md && this.md.ph === 'climb' && this.move && this.move.type === 'wallrun')) {
      const fy = groundY(this.z) - (this.state === 'thrown' ? this.alt : this.surfaceAlt());
      let low = -Infinity;
      for (const k in W) low = Math.max(low, W[k].y - (fy - (k === 'head' ? L.head : 1.5)));
      if (low > 0) for (const k in W) W[k].y -= low;
    }
    return W;
  }

  // A fighter's step. With hold, it stays where it is: true when the caller has to move it with travel()
  // once the others have chosen what to do as well, and what its special struck waits for the caller
  // too (update(), main.js)
  update(dt, hold = false) {
    const moves = this.act(dt);
    if (moves && !hold) this.travel(dt);
    if (!hold) for (const h of this.struck.splice(0)) this.landHit(h);
    return moves && hold;
  }
  // The first half: what it does, and where a tumble, a throw or a ragdoll takes it. Returns
  // whether the second, travel(), is still to move it
  act(dt) {
    this.st += dt; this.time += dt;
    stepEase(this, dt);
    if (this.flash > 0) this.flash -= dt;
    this.aura = Math.max(0, this.aura - dt * 2);
    if (this.subFrom && (this.subT -= dt) <= 0) this.subFrom = null;
    // A dodge's time runs on through a jump, a block or a move, and ends when the attack has passed
    // (#786); updIdle counts it down in idle, where it slows the fighter too
    if (this.evade > 0 && this.state !== 'idle') this.evade -= dt;
    switch (this.state) {
      case 'idle': this.updIdle(dt); break;
      case 'air': this.updAir(dt); break;
      case 'attack': this.updAttack(dt); break;
      case 'hit': {
        const u = clamp((this.st / this.dur - 0.3) / 0.7, 0, 1);
        lerpPose(FLINCH, GUARD, ease(u), this.pose);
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
        if (u >= 1) { this.setState('idle'); this.cool = rand(0.2, 0.6); this.juggle = 0; letAct(this); }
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
        return false;
      }
      case 'launched': this.updLaunched(dt); return false;
      case 'grabbed': hang(this, dt); return false;
      case 'splat':
        lerpPose(this.pose, SPLAT, Math.min(1, dt * 20), this.pose);
        this.offWall();
        if (this.st > 0.4) this.launch(-this.splatSide * 90, 0, true);
        return false;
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
        return false;
      }
    }
    if (this.state !== 'idle' && this.state !== 'attack' && this.state !== 'air') {
      this.vx = approach(this.vx, 0, slideDrag() * dt);
      this.vz = approach(this.vz, 0, 300 * dt);
    }
    return true;
  }
  // The second half: moves it at the speed act() left it
  travel(dt) {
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
    this.retarget -= dt; this.cool -= dt * musicTempo() * (this.boss ? BOSS_PACE : 1);
    let t = this.target;
    if (!t || !t.alive || this.retarget <= 0) { t = this.target = pickTarget(this); this.retarget = rand(1.2, 3); }
    // A sidestep in depth (#416) slows to a stop in about a third of a second
    if (this.evade > 0) { this.evade -= dt; this.vx = approach(this.vx, 0, 500 * dt); this.vz = approach(this.vz, 0, 700 * dt); }
    if (this.dash > 0) {
      this.dash -= dt;
      if (this.dash <= 0) {
        this.trailOn = false;
        this.vx = afterDash(this.vx, this.rushing);
        // A rush stops where it was aimed, in reach, and walks on in depth from there (#494)
        if (this.rushing) this.vz = t ? clamp((t.z - this.z) * 4, -45, 45) : 0;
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
      const waits = this.waitsTurn(t);
      if (!t.hittable) dir = dist < 60 ? -1 : dist > 90 ? 1 : 0;
      else if (waits) dir = dist < RAID_RING - 15 ? -1 : dist > RAID_RING + this.id * 6 ? 1 : Math.sin(this.time * 2.3 + this.id) * 0.35;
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
      if (this.standoff > 0 || waits) this.reachT = 0;   // Out of reach on purpose
      if (pinned || this.reachT > 1.5) { this.nextMove = pickMove(this, t, dist); this.reachT = 0; }
      if (pinned) {
        this.standoff = 0;
        // A wall stops it anyway; a ledge end does not. On a ledge too short for any move it has, it
        // walks on off the end, or two fighters with only spells would stand there for good (#906)
        if (!ledge || dist >= this.nextMove.range[0]) dir = 0;
      }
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
      if (this.cool <= 0 && this.standoff <= 0 && !waits && t.hittable && Math.abs(dz) < 9 && inReach(this, m, t)) {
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

  // In a Boss round the others go in a few at a time and the rest hold off in a ring round the boss,
  // as in a film: all fifteen at once would beat any boss down in one pile (issue #936)
  waitsTurn(t) {
    if (!t.boss) return false;
    let n = 0;
    for (const o of fighters) if (o !== this && !o.boss && o.state === 'attack' && ++n >= RAID_AT_ONCE) return true;
    return false;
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
    if (this.dash > 0) {
      if ((this.dash -= dt) <= 0) { this.trailOn = false; this.vx = afterDash(this.vx, this.rushing); }
      return;
    }
    if (!t) return;
    const dx = t.x - this.x;
    if (Math.abs(dx) > 1) this.facing = sgn(dx);
    this.vx = approach(this.vx, this.facing * 90, 200 * dt);
    if (this.cool > 0) return;
    const r = rand(0, 1);
    if (!this.dashed && r < 0.3 && Math.abs(dx) > 80) {
      // Air dash, no farther than 40 short of the target (#1065)
      this.dashed = true; this.vx = this.facing * 560; this.va = Math.max(this.va, 60);
      this.dash = Math.min(0.25, (Math.abs(dx) - 40) / 560); this.trailOn = true; this.cool = rand(0.1, 0.3); this.rushing = false;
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
    this.md = { ph: INIT_PHASE[m.type], next: 0.05, fired: 0, wait: 0, turn: 0, warns: !m.type && !surprise };
    stats.att[m.id] = (stats.att[m.id] || 0) + 1;
    if (toolOf(m) && this.held) this.held.n--;
  }

  // Warns of a strike or throw begun in this step, once every fighter has taken the step
  // (update(), main.js), so that a strike thrown to meet it starts level with it. Warned as it
  // began, an enemy later in the list took the step after that: its own strike was a step ahead and
  // landed first, and that side won up to 77% of the rounds (#965)
  warnStrike() {
    if (this.state !== 'attack' || !this.md.warns) return;
    this.md.warns = false;
    this.warn(this.move.range[1] + 15, !!this.move.grab);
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
    this.rest();
  }
  // The wait before its next move, after one of its own has ended or clashed
  rest() { this.cool = rand(0.15, 0.7) * musicDelay(); }

  updAttack(dt) {
    const m = this.move;
    if (m.type) {
      // A special holds its depth as a strike does, instead of gliding on at the walking speed
      // (#246); the dive and the wall run steer their depth themselves
      if (m.type !== 'dive' && m.type !== 'wallrun') this.vz = approach(this.vz, 0, 300 * dt);
      SPECIAL_RUN[m.type](this, dt); return;
    }
    const st = this.st, T1 = m.wind, T2 = T1 + m.act, T3 = T2 + m.rec;
    // Once the impact has carried through, a combo cuts the recovery short with its next strike
    if (this.chain && st >= T2 + m.rec * FOLLOW && this.chainOn()) return;
    if (st < T1) lerpVia(this.from, m.V, m.W, ease(st / T1), this.pose);
    else if (st < T2) lerpPose(m.W, m.A, easeOut(Math.min(1, (st - T1) / (m.act * 0.5))), this.pose);
    else if (st < T2 + m.rec * FOLLOW) lerpPose(m.A, m.F, easeOut((st - T2) / (m.rec * FOLLOW)), this.pose);
    else if (st < T3) lerpVia(m.F, m.V, GUARD, ease((st - T2 - m.rec * FOLLOW) / (m.rec * (1 - FOLLOW))), this.pose);
    else { this.endMove(); return; }
    this.spin = !!m.spin && st >= T1 && st < T2 + m.rec * 0.5;
    if (m.spin && st < T1) this.spinRoom(m, dt / (T1 - st + dt));
    this.handRoom(m, dt / (Math.max(0, T1 / 2 - st) + dt));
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

  // Of the enemies within R's depth and height band, the one touched first by the points sweeping
  // from those in from to those in to, the nearer along x when two are touched at once: the first in
  // the list took the hit before, through a nearer body (#966). As [enemy, zone, the point that hit it]
  sweepHit(from, to, pad = 0, R = REACH.strike) {
    let best = null, first = Infinity, near = Infinity;
    for (const e of fighters) {
      if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > R.depth || !inBand(R, e.alt - this.alt) || !e.W) continue;
      const d = Math.abs(e.x - this.x);
      to.forEach((P, i) => {
        const h = hitOnPath(from[i], P, e.W, pad);
        if (h && (h.u < first || (h.u === first && d < near))) { best = [e, h.zone, P]; first = h.u; near = d; }
      });
    }
    return best;
  }
  bodyPoint() { return this.W ? mid(this.W.sh, this.W.hip) : { x: this.x, y: groundY(this.z) - this.alt - 50 }; }

  // ---- What specials need from the fighter (the specials themselves are in specials.js, #743) ----
  // The beam's aim from the hands (H) at t's body, as it is set when the charge ends
  beamAim(t, H = mid(this.W.hF, this.W.hB)) {
    if (!t || !t.W) return 0;
    const c = mid(t.W.sh, t.W.hip);
    return clamp(Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1), -0.7, 0.9);
  }

  // The platform this fighter stands on, or null. A move that does not hover its fighter in the
  // air uses it to stop at the platform's ends too: shield, lightning, boomerang, barrage (#505)
  standingLedge() {
    return ledgeOf(this);
  }
  keepOnLedge(ledge, dt) {
    this.vx = stopAtEnds(ledge, this.x, this.vx, dt);
  }

  // Moves right behind t, facing it; with its back to a wall there is no room behind, so in front.
  // On a ledge, with its back to the drop, behind is in mid-air, so in front too (#309).
  appearBehind(t) {
    const s = surfaceOf(t);
    let x = t.x - t.facing * 28;
    if (!fits(s, x)) x = t.x + t.facing * 28;
    this.x = placeOn(s, x);
    this.z = t.z; this.alt = t.alt; this.va = 0; this.face = this.gear = null; snapJoints(this);   // No turn to go on with there (#813, #815)
    this.facing = this.x !== t.x ? sgn(t.x - this.x) : -t.facing;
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

  shieldUp() { return this.state === 'attack' && this.move && this.move.type === 'shield' && this.md.ph === 'up'; }

  // The special under way hits e at H, from the side dir faces: kept for landHit(), which lands it once
  // every fighter has taken the step. Landed at once, of two who hit each other in one step the first
  // in the list cut the other's special short, and won up to 56% of the rounds (#993)
  strike(e, zone, H, o, dir = this.facing) {
    this.struck.push({ m: this.move, e, zone, H, o, dir, order: this.hitOrder(e) });
  }
  // When among the hits of a step one on e lands: before the others where a substitution waits for it
  hitOrder(e) { return e.subFrom === this ? 1 : 2; }

  // What this fighter's strike or throw meets in this step, or null, for landHit(): its move m, the
  // enemy e, and when among what the others meet it lands (order). Looked up for every fighter before any of
  // them lands, so neither of two who strike each other in one step is first (#982)
  checkHit() {
    if (this.state !== 'attack' || this.hitDone || this.move.type) return null;
    const m = this.move, T1 = m.wind;
    if (this.st > T1 + m.act * 0.85 || (m.grab && this.st < T1)) { this.prevHP = null; return null; }
    // In the wind-up the strike's point is only followed, so its first sweep starts where the
    // wind-up left it: from where its first step carried it, a body close in was passed unhit (#626)
    if (this.st < T1) { this.prevHP = this.W ? this.hitPoints(m).map(p => ({ x: p.x, y: p.y })) : null; return null; }
    if (m.grab) {
      if (this.st < T1 + m.act * 0.35) return null;
      let best = null, bd = Infinity;
      for (const e of fighters) {
        if (!isEnemy(this, e) || !e.hittable || Math.abs(e.z - this.z) > REACH.grab.depth || !inBand(REACH.grab, e.alt - this.alt)) continue;
        const dx = e.x - this.x, d = Math.abs(dx);
        if (d < m.reach && (sgn(dx) === this.facing || d < 8) && d < bd) { bd = d; best = e; }
      }
      return best && { m, e: best, order: 3 };
    }
    const pts = this.hitPoints(m);
    const prev = this.prevHP || pts, H = pts[0], P0 = prev[0];
    this.prevHP = pts.map(p => ({ x: p.x, y: p.y }));
    const R = reachOf(m), r = this.sweepHit(prev, pts, R.pad, R);
    const c = this.clashWith(P0, H, r && r[0]);
    if (c) return { m, e: c[0], H, E: c[1], order: 0 };
    return r && { m, e: r[0], zone: r[1], H: r[2], order: this.hitOrder(r[0]) };
  }

  // Lands what checkHit() or a special (strike()) found. The clashes come first, as strikes that meet land
  // on nobody, then the hits a substitution waits for, as whoever slips away strikes nobody, then the other
  // hits, and then the throws of those no strike has shaken off (order). A strike lands even when its thrower
  // was hit in this step: the two trade blows
  landHit({ m, e, zone, H, E, order, o, dir }) {
    // Away from there by a substitution
    if (!e.hittable || this.move?.type === 'substitute') return;
    if (m.type) { e.takeHit({ facing: dir, owner: this }, m, zone, H, o); return; }
    if (this.hitDone) return;   // Clashed already
    if (order === 0) { clash(this, e, H, E); return; }
    if (order === 3) {
      if (!this.move) return;
      // Each has hold of the other: neither throws, and they break apart as strikes that meet do
      if (e.move?.grab && e.checkHit()?.e === this) { clash(this, e, this.W.hF, e.W.hF); return; }
      this.hitDone = true; this.applyGrab(e);
      return;
    }
    this.hitDone = true;
    if (e.takeHit(this, m, zone, H) === 'sub' || !LANDED.has(e.state)) return;
    this.combo++;
    // Only a target still reeling on its feet can be caught by the next strike
    if (this.move && e.state === 'hit' && this.combo < COMBO_MAX && COMBO_NEXT[(m.bare || m).id] && !this.aloft() && rand(0, 1) < COMBO_CHANCE) this.chain = e;
  }

  // The points strike m hits with: its fist, foot, elbow or knee. A tool strikes with its whole
  // length, from the tip back to the hand, not with its tip alone: in the hook the forearm points
  // up and the tip passes over the head (#582)
  hitPoints(m) {
    return toolPoints(this.W, m) ?? [this.W[m.hit]];
  }

  // An enemy striking back at this one whose fist or foot (or tool's tip) is within CLASH_DIST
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
      const E = e.hitPoints(n)[0];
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
    const m = this.move, af = this.facing, keep = keepTumble(e);
    if (e.state === 'frozen') shatterIce(e.bodyPoint());   // A throw shatters the ice as a hit does (#389)
    e.loseHp(m.dmg * rand(0.9, 1.1), this); e.flash = 0.12; e.clearMove();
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
      // The surface q under a hip at x, the x that lays the body on it, and whether q holds that hip
      const lay = x => {
        const q = surfaceUnder(x, e.z, feet);
        // The feet half a unit in from the ledge's end: laid at the end itself, the body's x found
        // from the hip again on landing can round to just past it, over the floor (#634)
        if (!isFloor(q)) x = placeOn(q, x - af * lie, 0.5) + af * lie;
        return { q, x, holds: isFloor(q) || fits(q, x) };
      };
      for (let n = 0; n < 80; n++) {
        let { q, x: hx, holds } = lay(hx1);
        hx1 = hx;
        // A ledge shorter than the hip is from the feet (a side ledge at large figure sizes on a
        // portrait screen) holds no lying hip: the body lands on the surface below, beside the
        // ledge, with its feet just past the end in front or its hip just past the end behind,
        // whichever is nearer and inside the walls (issue #633). In a world so narrow that neither
        // is, or that the one inside is over the other side ledge, as short, it lands on the floor
        // in the middle, between the two (#952)
        if (!holds) {
          const [a, b] = span(q), front = af > 0 ? b : a, back = af > 0 ? a : b;
          const ok = [front + af * (lie + 4), back - af * 4].filter(x => x >= 40 && x <= worldW - 40 && lay(x).holds);
          ({ q, x: hx1 } = lay(ok.length ? ok.reduce((m, x) => (Math.abs(x - hx1) < Math.abs(m - hx1) ? x : m)) : worldW / 2));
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
    keep();   // From how a tumbling body was drawn, not upright in one step (#819)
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
  loseHp(n, by) { this.hp -= n * by.might; this.hurtBy = by; setRoundTime(0); }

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
      this.loseHp((o.dmg ?? m.dmg) * 0.15, src);
      this.vx = dir * (o.launch ? Math.abs(o.launch.vx) * 0.5 : (m.push || 30) * 1.2 + 60);
      spawnSparks(H.x, H.y, '#9fd4ff', 8); stats.blocked++; sfx('block', H.x);
      if (this.hp <= 0) this.ko(dir * 300, -250);
      return;
    }
    const dmg = (o.dmg ?? m.dmg) * (zone === 'head' ? 1.35 : zone === 'leg' ? 0.8 : 1) * rand(0.85, 1.15) * 0.85;
    this.loseHp(dmg, src); this.flash = 0.1;
    // Any hit shatters the ice; another ice shard does not freeze again, so nobody is frozen in a loop
    const wasFrozen = this.state === 'frozen';
    if (wasFrozen) shatterIce(H);
    // A boss on its feet takes most hits without so much as a flinch, or a crowd would never let it strike (#936)
    else if (this.boss && this.hp > 0 && (this.state === 'idle' || this.state === 'attack') && !this.aloft() && rand(0, 1) < BOSS_POISE) {
      stats.hits[m.id] = (stats.hits[m.id] || 0) + 1;
      impact(H.x, H.y, false);
      return;
    }
    // A hit that launches or freezes a tumbling fighter keeps its spin; only a special's own
    // rotation is dropped (#347, #389). A wall runner turned sideways in its climb keeps its turn
    // too, and is held by its hip from where it was, so it does not stand upright in one frame (#631)
    const climb = this.state === 'attack' && this.move && this.move.type === 'wallrun' && this.md.ph === 'climb';
    const spin = this.move && !climb ? 0 : this.rot, tumbling = this.state === 'launched', trail = this.trailOn;
    const J0 = climb ? this.joints() : null;
    const keep = () => { if (J0) this.holdAt(J0.hip); };
    // A body frozen in the air in a move (a dive, a leap) is held by its hip in the ice as well,
    // from where it was: its feet, in no stance, stood the move's pose on them as it came down,
    // and the next hit moved its hip up to 20 in one frame (#626). So is one launched from the air,
    // whose hip dropped by 23 in the step it was hit (#850)
    const Jair = !climb && (this.state === 'attack' || this.state === 'air' || this.state === 'hit') && this.aloft() ? this.joints() : null;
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
    if (Lv) { this.launch(Lv.vx, Lv.va); this.rot = spin; keep(); if (Jair) this.holdAt(Jair.hip); return; }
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
    this.setState('hit');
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
    this.W = takeJoints(this);
    this.stepFace(0);   // An ease just started sets how it is drawn to face (#883)
    this.V = this.viewJoints();
  }

  launch(vx, va, quiet) {
    this.setState('launched'); this.vx = vx; this.va = va;
    this.alt = Math.max(this.alt, 2);
    if (!quiet) { this.juggle++; stats.launches++; }
    this.rotV = sgn(vx) * this.facing * -rand(7, 13);
    this.trailOn = !quiet;
  }

  // Thrown by a blast that takes no health (a click, a bomb of its own side in a Boss round): it ends
  // whatever the body was doing, as a hit does (#1032)
  blow(vx, va) {
    if (this.state === 'frozen') shatterIce(this.bodyPoint());   // As a hit does (issue #354)
    const keep = keepTumble(this);
    this.clearMove();
    this.launch(vx, va);
    keep();   // From how a tumbling, lying or climbing body was drawn (#819)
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
    // is not at a side wall, which would hold x on the ledge (#952)
    if (!best) {
      const out = ends.map(side => (side > 0 ? x1 + 1 : x0 - 1));
      best = { d: (out.find(x => fits(FLOOR, x)) ?? out[0]) - this.x, s: fs };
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

  // The altitude of the surface that catches a body held by its hip, with its feet at the screen height feet
  catchAlt(feet) {
    const base = platformAlt(this.x, this.z, feet);
    // A ledge shorter than the lying hip is from the feet (a side ledge at large figure sizes on a
    // portrait screen) does not catch a tumbling body: lying on it, the body slides off an end at
    // once (offLedge, #633), and with a side wall beside the other end that took the hip across the
    // whole ledge in one step, past a body length (#625). It falls past to the floor instead.
    if (base > 0) { const [a, b] = span(surfaceUnder(this.x, this.z, feet)); if (b - a < -fk(DOWN).hip.y) return 0; }
    return base;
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
    const base = this.catchAlt(feet);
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
    this.rag = makeRag(this.W, vx, vy); ragOnLedge(this.rag, this);
    if (this.V) drawFrom(this.rag, this.V);
    stats.ko++; sfx('ko', this.x);
    this.resetLook();
    setLastKO(this);
  }
}

export { COMBO_NEXT, COMBO_MAX, Fighter };
