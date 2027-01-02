// The stickman: the Fighter class, its states, footwork, moves and launches (issue #620). The specials
// are in specials.js (issue #743), its strikes and the hits it takes in hits.js, and what keeps it
// inside the walls and on its ledge in walls.js (issue #1084)
import { cfg } from './config.js';
import { clamp, approach, ease, easeOut, sgn, wrap, rand, pick, mid } from './util.js';
import {
  L, GUARD, clonePose, lerpPose, FLINCH, BLOCK, DOWN, LAID, SWEPT, CROUCH, VICTORIES, AIR, TUMBLE, SPLAT, fk, walkPose
} from './skeleton.js';
import {
  MOVES, SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS, BLAST_GAP, CLONES_RUSH, FOLLOW,
  MOVE_BY, ELEMENT
} from './moves.js';
import {
  worldW, DEPTH, G, groundY, maxAlt, HIT_STATES, isEnemy, fighters, shots, shake, setShake, hitStop,
  victoryOf, setLastKO, stats
} from './world.js';
import {
  FLOOR, platformAt, ledgeOf, surfaceOf, surfaceUnder, topY, platformAlt, catchAlt, inAir, span, fits, placeOn,
  ragOnLedge, jumpAt
} from './platforms.js';
import {
  spawnSparks, shatterIce, addFx, crack, impact, MEET_CHANCE, slideDrag, STANDOFF_RATE, STANDOFF_DZ,
  RUSH_SPEED, puff, dust, debris, quake
} from './fx.js';
import { sfx } from './sound.js';
import { RAG_H, makeRag, drawFrom, stepRag } from './ragdoll.js';
import { segDist, WARN_PAD, reachOf, inBand, reachable, inReach, afterDash, rushDepth, passBy } from './reach.js';
import { pickTarget, letAct, altSeen, pickMove, favored } from './ai.js';
import { musicDelay, musicTempo } from './music.js';
import { roundOver, lastTwo } from './rounds.js';
import { shotLife } from './shots.js';
import { toolOf, martialOn, withStaff, staffForms, seekItem } from './items.js';
import { avoidProps } from './props.js';
import { FLINCH_HELD, HittingBody } from './hits.js';
import { INIT_PHASE, SPECIAL_RUN } from './specials.js';
import { takeJoints, stepEase, snapJoints, keepTumble } from './ease.js';
import { hang } from './drag.js';
import { cutHere } from './entrance.js';

// ---------- Stickman ----------
// From pose a to pose b, through via halfway where a move has one
function lerpVia(a, via, b, u, out) {
  if (!via) return lerpPose(a, b, u, out);
  return u < 0.5 ? lerpPose(a, via, u * 2, out) : lerpPose(via, b, u * 2 - 1, out);
}
// The share of its wind-up in which a tornado kick has its back turned: the drawn body needs TURN_VIEW (motion.js)
// for each half of the turn, and is round again before the leg goes out
const WHIRL = [0.2, 0.65];
const TMP = clonePose(GUARD);
// Attacks a dodge steps aside from in depth instead of backing off (#416)
const SIDESTEP = new Set(['beam', 'blast', 'fireball', 'ice', 'shuriken', 'clones', 'whirlwind', 'spikes', 'chain', 'flash']);
// ---------- State changes (#628) ----------
// Every change of a fighter's state goes through Fighter.setState, which starts the new state as
// STATE_ENTER says, and every end of a move goes through Fighter.clearMove, which resets what
// MOVE_FIELDS lists. Each field set for one state or move is reset in one place here, so it does
// not carry into the next: an afterimage trail, a dash or its speed (#30, #169, #246, #342, #502,
// #586), a special's look cut short (#3, #120, #170, #353). The turn
// of its body is not one: a tumble or a throw takes it on (tumbleOn, #1107), and standing up ends it.
// tests/soak.mjs (state-fields) checks after every step of its fights that none is left over,
// and tests/state-table.test.mjs that it notices each entry here taken away.
//
// The fields a move sets for its look and its motion, back to these when the move ends, whatever
// ends it: its own end (endMove), a hit, a knockdown, a throw, a clash or a parry cutting it
// short, the next strike of a combo or a follow-up starting, or any other change of state. A hit
// that sets a tumbling body tumbling on keeps its spin (takeHit, #347, #389)
const MOVE_FIELDS = { move: null, md: null, spin: false, hover: false, ghost: false, invis: false, alpha: 1, aura: 0, trailOn: false };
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
  hit: { ...DASH_ENDS, flinch: FLINCH },   // A blow to the body doubles it over instead (takeHit, #1117)
  attack: DASH_ENDS, block: DASH_ENDS, frozen: DASH_ENDS, launched: DASH_ENDS,
  thrown: DASH_ENDS, grabbed: DASH_ENDS, fall: DASH_ENDS,
  splat: { trailOn: false },          // A wall stops the tumble's afterimages
  down: { trailOn: false },           // So does a landing that does not bounce
  getup: {},
  ko: { dash: 0, trailOn: true },
  wait: {},
};
// How much sooner than others a boss strikes again; how many of the others go for it at once, and how far off
// the rest wait
const BOSS_PACE = 2, RAID_AT_ONCE = 2, RAID_RING = 110;
// How many times as fast the last two of a round go through their waits: between moves, in a standoff and on
// the floor (#1168). Found by simulation: at 3, a tenth of the gaps between two hits were still over 2.5 s
const PRESS_PACE = 4;
const pace = () => (lastTwo ? PRESS_PACE : 1);
// From this many fighters left, the fight is a crowd (#1170): a target and the one at it hold SPOT to each side of
// the target, one that waits or rests keeps out of ROOM of the others, and one that has waited PATIENCE seconds
// picks another target, or goes in when there is none. Fewer fighters have room enough as they are
const CROWD = 7, SPOT = 50, ROOM = 110, PATIENCE = 2.5;
// A body is on its back once its shoulders are within this of the surface under it: a thrower that kicks its
// legs up has them 22 over it (#1100), and no move that keeps its feet brings them below 31
const LAID_SH = 25;
// A body whose back is farther than this from upright (radians) is nearer to lying than to standing
const TIPPED = Math.PI / 4;
// No target: none, knocked out, or held by the pointer, however it became the target (#1063, #1114)
const outOfReach = t => !t?.alive || t.state === 'grabbed';
class Fighter extends HittingBody {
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
    this.th = null; this.swept = false; this.flinch = FLINCH; this.rag = null; this.hipH = 44; this.W = null; this.downDur = 1; this.koPending = false;
    this.ease = null; this.drawn = null;  // The ease of its joints under way, and how the last step left it (ease.js)
    this.contact = null;                  // The pose its strike landed in, drawn only (contact.js)
    this.jolt = 0;                        // How hard a hit of this step shakes it while its hit stop lasts, drawn only
    this.aura = 0; this.alpha = 1; this.invis = false; this.ghost = false;
    this.trail = []; this.trailOn = false; this.trailT = 0;
    this.smear = [];   // Where a strike's lead limb was over its last SMEAR_AGE seconds (updSmear)
    this.subFrom = null; this.subT = 0;   // A substitution readied against this attacker, for subT seconds
    this.reachT = 0;                      // Seconds the queued move has been out of reach
    this.seek = null;                     // The height a wall run leaps from, as it is looked for (seekLeap)
    this.standoff = 0; this.standoffD = 0; this.circle = 1;   // Spacing: seconds left, distance held, way round in depth
    this.waited = 0;                      // Seconds it has held off from its target in a crowd (waitsTurn)
    this.V = null; this.resetLook(); this.face = this.gear = null;   // The drawn joints, and the offsets they are drawn with
    this.entrance = {};                   // How it comes on as the round starts, drawn only (entrance.js)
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
  // Laid on its back by its own move, which goes on: from then on it lies as one that is down (#1100)
  get laid() {
    return this.state === 'attack' && !this.aloft() && fk(this.pose).sh.y > -LAID_SH;
  }
  get hittable() {
    if (this.invis || this.laid) return false;
    // A fighter fading in behind its attacker from a substitution is not there to strike until it
    // has faded in (u_substitute): a strike crossing the spot it appeared at would flinch it there
    // in the same step, moving its body 60 or so in one step with no log to show for it (#643)
    if (this.state === 'attack' && this.move && this.move.type === 'substitute' && this.alpha < 1) return false;
    if (this.state === 'launched' || this.state === 'splat') return this.juggle < 4;
    return HIT_STATES.has(this.state);
  }
  // How far its back is from upright, by its turn and its lean together
  get tilt() { return wrap(this.rot + this.pose.t); }
  // Off its feet: in the air, or in a throw, whose altitude is that of its landing
  get borne() { return this.state === 'thrown' || this.aloft(); }
  // Off them and tipped over, as in a dropkick or a tumble: stood up there, its head would jump (#1099, #1107)
  get tipped() { return this.borne && Math.abs(this.tilt) > TIPPED; }
  drawFacing() { return this.spin ? -this.facing : this.facing; }

  // Standing still: true while its target lies on the floor or gets up, and it waits
  taunting() {
    const t = this.target;
    return this.state === 'idle' && this.alive && !roundOver && !this.aloft() && Math.abs(this.vx) < 30 &&
      !!t && (t.laid || t.state === 'down' || t.state === 'getup');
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
      const fy = groundY(this.z) - (this.state === 'thrown' ? this.alt : this.state === 'grabbed' ? catchAlt(this.x, this.z, groundY(this.z) - this.alt) : this.surfaceAlt());   // A held one as hang() limits it (#1086)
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
        const u = clamp((this.st / this.dur - FLINCH_HELD) / (1 - FLINCH_HELD), 0, 1);
        lerpPose(this.flinch, GUARD, ease(u), this.pose);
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
        lerpVia(this.from, this.swept && SWEPT, DOWN, ease(u), this.pose);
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
        if (this.st >= this.downDur / pace()) this.setState('getup');
        break;
      case 'frozen':
        // Held in its pose inside the ice; it still falls if frozen in the air
        if (this.st >= this.dur) {
          // It breaks out upright: a spin kept through the ice (#389) ends with it. Thawed in the
          // air it goes straight to 'air': 'idle' would spend a step only switching to it (#691).
          // One tipped over there drops as it is (#1107)
          if (this.tipped) this.drop(0); else this.setState(this.aloft() ? 'air' : 'idle');
          this.cool = rand(0.1, 0.3);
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
        const th = this.th;
        // Held up by a thrower, which moves it (carry()): let go of, it drops from where it is
        if (th.by) { if (th.by.md?.held !== this) this.slip(); return false; }
        // Slammed down it lands at its fastest; an arc slows into the ground
        const u = Math.min(1, this.st / th.dur), e = th.slam ? u * u : ease(u);
        th.hx = th.hx0 + (th.hx1 - th.hx0) * e;
        th.hy = th.hy0 + (th.hy1 - th.hy0) * e - Math.sin(Math.PI * u) * th.arc;
        this.rot = th.rot0 + (th.turn - th.rot0) * e;
        lerpPose(this.from, DOWN, Math.min(1, u * 1.5), this.pose);
        if (u >= 1) {
          quake(th.hx, groundY(this.z) - this.alt, th.slam ? 140 : 90, groundY(this.z));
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
    this.retarget -= dt; this.cool -= dt * musicTempo() * (this.boss ? BOSS_PACE : 1) * pace();
    let t = this.target;
    if (outOfReach(t) || this.retarget <= 0) {
      const last = t;
      t = this.target = pickTarget(this, this.waited >= PATIENCE ? 300 : undefined); this.retarget = rand(1.2, 3);
      if (t !== last) this.waited = 0;
    }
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
      // With nobody to go for, the speed left of a dodge, a walk or a dash takes it off no ledge (#1082)
      this.keepOnLedge(this.standingLedge(), dt);
      if (roundOver) {
        VICTORIES[victoryOf(this)](tp, this.time);
        this.aura = 0.6;
      }
    } else {
      if (!this.nextMove) this.nextMove = pickMove(this, t, lastTwo ? Math.abs(t.x - this.x) : undefined);   // The last two: one that reaches from here (#1168)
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
      const crowded = this.inCrowd(t), waits = this.waitsTurn(t);
      if (crowded && waits && (this.waited += dt) >= PATIENCE) this.retarget = 0;
      if (!t.hittable) dir = dist < 60 ? -1 : dist > 90 ? 1 : 0;
      else if (waits) dir = dist < RAID_RING - 15 ? -1 : dist > RAID_RING + this.id * 6 ? 1 : Math.sin(this.time * 2.3 + this.id) * 0.35;
      else if (this.standoff > 0) {
        dir = dist < this.standoffD - 8 ? -1 : dist > this.standoffD + 8 ? 1 : Math.sin(this.time * 2.3 + this.id) * 0.35;
        this.standoff -= dt * pace();
        if (this.standoff <= 0) this.rush(m, dist);
      }
      else if (dist > m.range[1] - 2) dir = 1;
      else if (dist < m.range[0] + 2) dir = -1;
      else dir = Math.sin(this.time * 2.3 + this.id) * 0.35;   // Footwork shuffle
      // In a crowd, one with nothing to strike yet steps to where it has room, not through the others (#1170)
      if (crowded && (waits || this.cool > 0 || !t.hittable)) dir = this.wayClear() * this.facing || dir;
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
        // The last two do not walk in: ready to strike, they rush (#1168)
        if (lastTwo && dir > 0 && this.cool <= 0 && this.standoff <= 0 && t.hittable && dist > m.range[1] + 15 && reachable(this, m, t)) this.rush(m, dist);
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
      // Jump at random, the last two only after one over them (#1168); jump more often when the opponent is airborne. Its height is seen from
      // this depth, so a target on the same ledge is level whatever its depth (#386)
      if (rand(0, 1) < dt * (altSeen(this, t) - this.alt > 60 ? 1.2 : lastTwo ? 0 : 0.22)) {
        this.va = rand(480, 640); this.alt += 1; this.vx = this.facing * rand(100, 260);
        this.setState('air'); this.cool = rand(0.1, 0.35);
        return;
      }
      // In reach from here (#626), and close to the target's depth, so a step in depth does not take it out
      // In a crowd, a special that reaches from the ring needs no turn
      const turn = !waits || (crowded && m.type && dist > RAID_RING - 20);
      if (this.cool <= 0 && this.standoff <= 0 && turn && t.hittable && Math.abs(dz) < 9 && inReach(this, m, t)) {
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
  // In a crowd it waits likewise while another stands at its target, nearer than it does, whomever that one
  // fights: most knots were of fighters with targets elsewhere (#1170)
  waitsTurn(t) {
    if (this.inCrowd(t)) {
      if (this.waited >= PATIENCE) return false;
      const near = Math.min(SPOT, Math.abs(t.x - this.x));
      return fighters.some(o => o !== this && o !== t && o.inWay(t) && Math.abs(o.x - t.x) < near);
    }
    if (!t.boss) return false;
    let n = 0;
    for (const o of fighters) if (o !== this && !o.boss && o.state === 'attack' && ++n >= RAID_AT_ONCE) return true;
    return false;
  }
  // Whether the fight for target t is one in a crowd. Boss and King keep their own rules: everyone goes for the one
  inCrowd(t) {
    if (t.boss || t.king || this.boss || this.king) return false;
    let n = 0;
    for (const o of fighters) if (o.alive && o.state !== 'wait') n++;
    return n >= CROWD;
  }
  // On its feet or in the air at f's height, so that the two would stand on one spot
  inWay(f) { return this.alive && this.state !== 'down' && this.state !== 'wait' && Math.abs(this.alt - f.alt) < 60; }
  // The way to where fewer stand around it, and how briskly (-1 to 1), or 0 where it has room: each one within
  // ROOM pushes it off, the nearer the more
  wayClear() {
    let push = 0;
    for (const o of fighters) {
      const d = o.x - this.x;
      if (o !== this && Math.abs(d) < ROOM && o.inWay(this)) push -= sgn(d) * (1 - Math.abs(d) / ROOM);
    }
    return Math.abs(push) > 0.15 ? clamp(push * 2, -1, 1) : 0;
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
    if (outOfReach(t)) t = this.target = pickTarget(this);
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
    if (this.dash > 0) {
      this.vx = 0;
      if (this.rushing && this.target) this.vz = rushDepth(this.vz, this.target.z - this.z);
    }
    if (this.move) this.clearMove();
    this.setState('attack'); this.move = m; this.nextMove = null; this.reachT = 0; this.waited = 0;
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
    const R = reachOf(this.move), { again } = this.move;
    // Until its last strike is through
    const out = (this.move.wind || 0.3) + (this.move.act || 0.4) + (again ? again.wind + again.act : 0);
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
      if (R.jumped && r < 0.12) {
        // What comes out of the ground is jumped over, and is through before it lands (#1131)
        if (e.dash > 0) e.vx = 0;
        e.va = rand(560, 640); e.alt += 1; e.setState('air'); e.cool = rand(0.4, 0.6);
      } else if (guard && r < 0.25) {
        // A block ends a dash, so its speed and afterimages do not carry the blocker on (#169)
        if (e.dash > 0) e.vx = 0;
        e.setState('block'); e.dur = out + rand(0.05, 0.2) + fly;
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
        e.subFrom = this; e.subT = out + 0.3 + fly;
      } else if (guard && !this.move.type && r >= 0.63 && r < 0.63 + MEET_CHANCE) {
        // Meets the strike with one of its own, thrown with the same kind of limb (fist, foot,
        // elbow or knee) so the two can clash: a strike of a style that is on, quick enough
        // to be out as soon as the other, reaching across the gap the two lunges close and not
        // from too near, nor carried past it before the two are out (#1109). Each as it is thrown:
        // with a staff held, a staff swing, with the swing's own limb, reach and wind-up (#689)
        const d = Math.abs(e.x - this.x), kind = this.move.hit[0];
        const fits = MOVES.filter(n => martialOn(n.style) && !n.grab).flatMap(n => staffForms(e, n))
          .filter(n => n.hit[0] === kind && n.wind <= this.move.wind + 0.02 && d >= n.range[0] && d <= n.range[1] + 20
            && !passBy(d, this.move, n));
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
    const lies = this.move && this.move.lies;
    this.clearMove(true);
    this.vz = 0;
    if (lies) { this.lie(-1, lies); return; }   // On its back, its hip where LAID has it
    this.setState(this.aloft() ? 'air' : 'idle');
    this.rest();
  }
  // The wait before its next move, after one of its own has ended or clashed
  rest() { this.cool = rand(0.15, 0.7) * musicDelay(); }

  // A double kick (#1102): the move goes on as m.again, its second strike, which hits and misses on its own. So
  // do a clinch's knees and shove, while it holds its target (#1117)
  strikeAgain() {
    this.st -= this.move.wind + this.move.act; this.move = this.move.again;
    this.from = clonePose(this.pose); this.hitDone = false;
  }

  updAttack(dt) {
    if (this.md.clasp) this.checkClasp();
    if (this.move.again && this.st >= this.move.wind + this.move.act && (!this.move.holds || this.md.clasp)) this.strikeAgain();
    const m = this.move;
    if (m.type) {
      // A special holds its depth as a strike does, instead of gliding on at the walking speed
      // (#246); the dive and the wall run steer their depth themselves
      if (m.type !== 'dive' && m.type !== 'wallrun') this.vz = approach(this.vz, 0, 300 * dt);
      SPECIAL_RUN[m.type](this, dt); return;
    }
    const st = this.st, T1 = m.wind, T2 = T1 + m.act, T3 = T2 + m.rec;
    // Once the impact has carried through, a combo cuts the recovery short with its next strike
    if (this.chain && st >= T2 + m.rec * FOLLOW && !this.aloft() && this.chainOn()) return;
    if (st < T1) lerpVia(this.from, m.U || m.V, m.W, ease(st / T1), this.pose);
    else if (st < T2) lerpPose(m.W, m.A, easeOut(Math.min(1, (st - T1) / (m.act * 0.5))), this.pose);
    else if (st < T2 + m.rec * FOLLOW) lerpPose(m.A, m.F, easeOut((st - T2) / (m.rec * FOLLOW)), this.pose);
    else if (st < T3 || (m.lies && this.aloft())) lerpVia(m.F, this.hitDone ? m.V : m.miss || m.V, m.lies ? LAID : GUARD, ease(Math.min(1, (st - T2 - m.rec * FOLLOW) / (m.rec * (1 - FOLLOW)))), this.pose);
    else { this.endMove(); return; }
    if (this.md.held) this.carry(this.md.held);
    this.spin = m.whirl ? st >= T1 * WHIRL[0] && st < T1 * WHIRL[1] : !!m.spin && !this.md.turned && st >= T1 && st < T2 + m.rec * 0.5;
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
    if (m.hop && this.md.hopAlt === undefined && st >= T1 * 0.6) {
      this.md.hopAlt = this.alt; this.va = m.hop;
      dust(this.x, groundY(this.z) - this.alt, 4);
    }
    if (st < T2) this.vx = this.facing * m.lunge * 1.4 / T2;
    else this.vx = approach(this.vx, 0, 500 * dt);
    this.vz = approach(this.vz, 0, 300 * dt);
    if (this.md.clasp) this.clasp(dt);
    // The lunge stops at its ledge's ends, as the casts' leftover speed does (#383, #505), or it
    // carries the fighter off the end in mid-strike (#629). Over it in a hop too, which comes down on it
    this.keepOnLedge(m.hop ? surfaceUnder(this.x, this.z, groundY(this.z) - this.alt) : this.standingLedge(), dt);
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
  // turned by offset radians plus a random spread. The hand is drawn back beside the thrower's own body, where an
  // enemy behind it may lean in: the shot passes whoever is behind as it leaves (behind, #1149). Returns the shot.
  castShot(H, kind, speed, spread, offset = 0) {
    const t = this.target;
    let a = 0;
    if (t && t.W) { const c = mid(t.W.sh, t.W.hip); a = Math.atan2(c.y - H.y, Math.abs(c.x - H.x) + 1); }
    a = clamp(a + offset + rand(-spread, spread), -1, 1.1);
    const s = { x: H.x, y: H.y, vx: this.facing * Math.cos(a) * speed, vy: Math.sin(a) * speed, z: this.z,
      owner: this, m: this.move, life: shotLife(Math.cos(a) * speed), col: ELEMENT[kind], kind, dmg: this.move.dmg,
      behind: fighters.filter(e => (e.x - this.x) * this.facing < 0) };
    shots.push(s);
    return s;
  }

  shieldUp() { return this.state === 'attack' && this.move && this.move.type === 'shield' && this.md.ph === 'up'; }

  // Shadow clones still out when their technique stops early (the caster hit, the target gone)
  // vanish in a puff each, as they do at its end (#259)
  poofClones() {
    const md = this.md;
    if (!md || !md.clones || !this.move || this.move.type !== 'clones') return;
    if (md.ph !== 'vanish') for (const c of md.clones) puff(c.x, groundY(this.z) - this.alt - c.alt - 40, 0.8);   // Vanishing ones have puffed
    md.clones = null;
  }

  // Drops the current move and every visual state a special leaves behind (afterimage fists,
  // fade, invisibility, aura, trail), as MOVE_FIELDS lists them. ran: the move ran
  // to its end (endMove), which keeps what MOVE_END_KEEPS lists
  clearMove(ran) {
    this.poofClones();
    for (const k in MOVE_FIELDS) if (!ran || !MOVE_END_KEEPS.has(k)) this[k] = MOVE_FIELDS[k];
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
    // One hit in its entrance stays where it is drawn, which the way it now lies or is held would move (#1156)
    if (this.entrance?.kind && this.ease?.t === 0) cutHere(this);
    this.V = this.viewJoints();
  }

  launch(vx, va, quiet) {
    this.setState('launched'); this.vx = vx; this.va = va;
    this.alt = Math.max(this.alt, 2);
    if (!quiet) { this.juggle++; stats.launches++; }
    this.rotV = sgn(vx) * this.facing * -rand(7, 13);
    this.trailOn = !quiet;
  }
  // Launches the body from how it is: whatever hits, throws, drops or blasts one that may be in the air or turned
  // (#819, #1107). flip: it turns over the other way than a launch has it (a lariat)
  tumbleOn(vx, va, quiet, flip) {
    const keep = keepTumble(this);
    this.clearMove();
    this.launch(vx, va, quiet);
    if (flip) this.rotV = -this.rotV;
    keep();
  }
  // Lets the body fall from the air as it is, with no spin
  drop(vx) { this.tumbleOn(vx, Math.min(this.va, 0), true); this.rotV = 0; }

  // Thrown by a blast that takes no health (a click, a bomb of its own side in a Boss round): it ends
  // whatever the body was doing, as a hit does (#1032)
  blow(vx, va) {
    if (this.state === 'frozen') shatterIce(this.bodyPoint());   // As a hit does (issue #354)
    this.tumbleOn(vx, va);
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
    const base = catchAlt(this.x, this.z, feet);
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
        this.lie(fs, rand(0.6, 1.2));
        spawnSparks(this.x, gy, 'rgba(200,200,200,0.6)', 8, true);
        if (this.hp <= 0) this.koPending = true;
      }
    }
  }

  // Lies down where its hip is, on the side fs (1: on its front, -1: on its back), for secs seconds
  lie(fs, secs) {
    this.fallSign = fs; this.rot = fs * Math.PI / 2; this.pose = clonePose(DOWN);
    // Sliding on landing, stays on the platform it landed on rather than slide off its end lying down
    this.x = placeOn(ledgeOf(this), this.x - fs * this.facing * 44);
    this.vx = 0; this.va = 0; this.setState('down'); this.downDur = secs;
  }

  // A body held up falls out of its thrower's hands, from where it hangs and turned as it is, or is thrown
  // out of a whirlwind at vx, va (#1131)
  slip(vx = 0, va = 0) {
    this.tumbleOn(vx, va, !va);
    this.th = null;
  }

  // swept: a foot is taken from under it, and flies up as it falls
  knockDown(dir, dur, swept = false) {
    // One in the air falls from how it is (#1107): tipped over, as it lies there, and held by its hip in a tumble
    // or in the ice, tumbling on, as this fall would stand it on its feet first
    if (this.tipped) { this.drop(dir * 60); return; }
    if (this.aloft() && (this.state === 'launched' || this.state === 'frozen')) { this.tumbleOn(dir * 60, 0, true); return; }
    this.clearMove(); this.setState('fall'); this.rot = 0; this.dur = dur; this.swept = swept; this.from = clonePose(this.pose);
    this.fallSign = this.facing === -dir ? -1 : 1;     // Facing the attacker means falling backward
  }

  ko(vx, vy) {
    this.clearMove(); this.setState('ko'); this.rot = 0;   // From here the ragdoll's points hold its turn
    this.rag = makeRag(this.W, vx, vy); ragOnLedge(this.rag, this);
    if (this.V) drawFrom(this.rag, this.V);
    stats.ko++; sfx('ko', this.x);
    this.resetLook();
    setLastKO(this);
  }
}

export { Fighter };
