// The entrance a fighter makes as a round starts (issue #1147). Drawing only: in the game it stands on its
// place from the round's first step, and nothing here changes a field the fight reads or draws a
// random number. So a seed gives the same rounds with an entrance as without.
//
// f.entrance is all there is of it: {} as the round starts, a plan from the first step on, null once it
// is over. A plan is never changed, only replaced by the next step's, so a knockout replay keeps the one of
// each of its steps, and a frame between two steps is drawn from one between two plans. wayOf() works out
// where a plan has the body: an offset, a turn, a share of a pose and a fade, which all run out to
// nothing. Its effects are drawn from the plan as well (drawEntrance in render.js), not added to fx, so
// with the plan nothing of it is left.
import { cfg } from './config.js';
import { clamp, ease, easeOut, sgn, wrap } from './util.js';
import { L, P, AIR, CROUCH, RUN, lerpPose, walkPose } from './skeleton.js';
import { worldW, groundY, maxAlt, fighters } from './world.js';
import { roomUnder } from './platforms.js';

// The entrance each main style makes; without one a fighter's number picks, so that a round shows several
const BY_STYLE = {
  boxing: 'drop', wrestling: 'drop', judo: 'drop', sumo: 'stomp', taekwondo: 'run', muaythai: 'run',
  capoeira: 'cartwheel', super: 'streaks', magic: 'column', ninjutsu: 'smoke'
};
const BY_NUMBER = ['drop', 'run', 'cartwheel', 'streaks', 'column', 'smoke'];
// Seconds each takes, and the part of a drop that is the fall: the rest is its landing
const SECS = { drop: 0.7, stomp: 0.75, run: 0.6, cartwheel: 0.75, streaks: 0.6, column: 0.7, smoke: 0.65, fade: 0.5 };
const FALL = 0.4;
// How far up a drop starts at most, and the least worth it; how far off a run and a cartwheel start at
// most, and a step out of the smoke. OUT: how far past a side wall one starts at most
const DROP = 280, DROP_MIN = 60, RUN_IN = 260, WHEEL_IN = 190, STEP_OUT = 26, OUT = 16;
// What a body needs of room under a ledge: its own height and a little. A ledge counts in full this far to each
// side of it, and less by SLOPE for each unit farther off, so one that walks under it as it drops gets lower on its way
const TALL = 105, BESIDE = 45, SLOPE = 2;
// One cut short is over in this many seconds, or longer where the body has to come so far or turn so
// much that it would jump: at most these speeds, in units and radians a second
const CUT_SHORT = 0.08, CUT_SPEED = 1300, CUT_TURN = 12;
// That way goes on while the body strikes or falls, and the two add up (#1156): hip, head and shoulders are drawn to
// go no faster than this together, past the body's own speed. 38 in a step, where the soak test's drawn-snap allows 40
const CUT_MOST = 2280, CUT_TRIES = 8;
// Of a cartwheel, upside down: arms and legs spread as spokes
const SPOKES = P({ t: 0, aF: 2.6, eF: 0.1, aB: -2.6, eB: -0.1, lF: 0.6, kF: 0, lB: -0.6, kB: 0 });
const STRIDE = 17;   // Units run for each radian of the stride

// How far up f, which starts on the floor, can be drawn over it
const roomOver = f => Math.max(0, Math.min(maxAlt(f.z), roomUnder(groundY(f.z), f.x, BESIDE, SLOPE) - TALL));
// The plan of f's entrance, made at its first step: by then the round's rules have placed it, and the
// settings that came with the round are in
function plan(f) {
  const left = f.x < worldW / 2, edge = (left ? f.x : worldW - f.x) + OUT;
  const room = Math.min(DROP, roomOver(f));
  let kind = cfg.reduceMotion ? 'fade' : BY_STYLE[f.main] ?? BY_NUMBER[f.id % BY_NUMBER.length];
  // With a ledge over its head, or the top of the screen near, there is nowhere to drop from
  if ((kind === 'drop' || kind === 'stomp') && room < DROP_MIN) kind = 'run';
  const far = { drop: room, stomp: room, run: Math.min(RUN_IN, edge), cartwheel: Math.min(WHEEL_IN, edge), smoke: STEP_OUT }[kind];
  // dir: the way it comes, in from the nearer side; out of the smoke, the way it faces
  return { t: 0, kind, far, dir: kind === 'smoke' ? f.facing : left ? 1 : -1, x: f.x, y: groundY(f.z), room, cut: null };
}

// Where each kind has the body t seconds in, u of the way through: x and y off its place, its turn about its
// hip, its fade, and the pose it is held in to the share w
const fadeIn = (t, secs) => clamp(t / secs, 0, 1);
function dropWay({ far, room }, t, u, secs) {
  const fall = Math.min(1, t / FALL), down = Math.max(0, (t - FALL) / (secs - FALL));
  // It gives at the knees as it lands, then stands up
  return { y: -Math.min(room, far * (1 - fall * fall)), alpha: fadeIn(t, 0.12), pose: lerpPose(AIR, CROUCH, ease(Math.min(1, down * 3)), {}), w: 1 - ease(Math.max(0, down * 1.5 - 0.5)) };
}
const WAYS = {
  drop: dropWay,
  stomp: dropWay,
  run({ far, dir }, t, u) {
    const left = far * (1 - easeOut(u));
    return { x: -dir * left, alpha: fadeIn(t, 0.12), pose: walkPose({ ...RUN }, -left / STRIDE, 200), w: 1 - ease(Math.max(0, u * 2 - 1)) };
  },
  cartwheel({ far, dir }, t, u) {
    const left = 1 - easeOut(u);
    return { x: -dir * far * left, turn: -dir * Math.PI * 2 * left, alpha: fadeIn(t, 0.12), pose: SPOKES, w: 1 - ease(Math.max(0, u * 4 - 3)) };
  },
  streaks: (e, t) => ({ alpha: fadeIn(t - 0.12, 0.15) }),
  column: (e, t) => ({ alpha: fadeIn(t - 0.15, 0.3) }),
  smoke: ({ far, dir }, t, u) => ({ x: -dir * far * (1 - ease(u)), alpha: fadeIn(t - 0.12, 0.3) }),
  fade: (e, t, u) => ({ alpha: u }),
};
const IN_PLACE = { x: 0, y: 0, turn: 0, alpha: 1, pose: null, w: 0 };
// Where plan e has the body at t, its own time if not given. Before the first step nobody is there yet
function wayOf(e, t = e?.t) {
  if (!e) return IN_PLACE;
  if (!e.kind) return { ...IN_PLACE, alpha: 0 };
  const from = e.cut, secs = SECS[e.kind], at = Math.min(t, secs);   // Its last step ends past it: a fade would be over 1 (#1161)
  if (!from) return { ...IN_PLACE, ...WAYS[e.kind](e, at, at / secs, secs) };
  const k = leftOf(e);
  return { x: from.x * k, y: from.y * k, turn: from.turn * k, alpha: 1 - (1 - from.alpha) * k, pose: from.pose, w: from.w * k };
}
// How much of one cut short is left, from 1 to 0; 1 for one that is not. Its effects fade by it
const leftOf = e => Math.max(0, e.cut?.left ?? 1);

// The way back to its place, all of it still to go, of a body that is off it as from says
function cutFrom(from) {
  const turn = wrap(from.turn);
  return { ...from, turn, left: 1, secs: Math.max(CUT_SHORT, Math.hypot(from.x, from.y) / CUT_SPEED, Math.abs(turn) / CUT_TURN) };
}
// Moves f's entrance on by dt. Whatever takes the fighter out of standing and walking (a hit, a strike, a
// jump, the pointer, ice) cuts it short: from where it is then, the body comes straight to where the game has it
function stepEntrance(f, dt) {
  let e = f.entrance;
  if (!e) return;
  // One that waits at the side makes none, then or as it steps in
  if (f.state === 'wait') { f.entrance = null; return; }
  e = e.kind ? { ...e } : plan(f);
  e.t += dt;
  e.room = roomOver(f);
  // What goes with it is at the body, which may walk on meanwhile: the dust stays where it landed, the smoke where it was (#1157)
  const lands = e.kind === 'drop' || e.kind === 'stomp';
  if (e.kind === 'streaks' || e.kind === 'column' || (lands && e.t - dt < FALL)) { e.x = f.x; e.y = groundY(f.z); }
  if (e.cut) e.cut = { ...e.cut, left: e.cut.left - dt / e.cut.secs };
  else if (f.state !== 'idle') e.cut = cutFrom(wayOf(e));
  f.entrance = e.cut || e.t < SECS[e.kind] ? e : null;
}
// Cuts f's entrance short from where f.V has the hip, whatever a hit has just made of the game's body (#1156)
function cutHere(f) {
  const e = f.entrance, at = f.V.hip, from = wayOf(e);
  f.entrance = { ...e, cut: cutFrom(from) };
  const { hip } = f.viewJoints();
  f.entrance = { ...e, cut: cutFrom({ ...from, x: from.x + at.x - hip.x, y: from.y + at.y - hip.y }) };
}
// Holds back what stepEntrance() took of a way cut short, once the step's joints and offsets are in: as much of it as
// keeps the drawn body, f.V from the last step, within CUT_MOST. Where the strike alone is quicker than that, the
// share that moves it least; and where the game has just come to hold the body another way, as in a knockdown, which its
// ease starts at, it sets out again from where it is drawn. Then ends an entrance that has none left
function paceCut(f, dt) {
  const e = f.entrance;
  if (!e?.cut) return;
  const to = leftOf(e), V = f.V;
  if (V && !f.rag && !f.invis) {
    const was = Math.min(1, e.cut.left + dt / e.cut.secs), most = (CUT_MOST + Math.hypot(f.vx, f.va)) * dt;
    let least = Infinity, best = e;
    for (let i = 0; i <= CUT_TRIES && least > most; i++) {
      f.entrance = { ...e, cut: { ...e.cut, left: to + (was - to) * i / CUT_TRIES } };
      const J = f.viewJoints(), far = Math.max(...['hip', 'head', 'sh'].map(k => Math.hypot(J[k].x - V[k].x, J[k].y - V[k].y)));
      if (far < least) { least = far; best = f.entrance; }
    }
    f.entrance = best;
    if (least > most && f.ease?.t === 0) cutHere(f);
  }
  if (!leftOf(f.entrance)) f.entrance = null;
}
// Ends f's entrance with the game's body made the drawn one, where the pointer takes hold of it (#1157): its pose and
// its turn, seen the way it is drawn to face. Returns where its hip is drawn
function keepDrawn(f) {
  const { turn, w } = wayOf(f.entrance), { hip } = f.V, s = f.stance, stood = s.w;
  f.rot += turn * sgn(f.viewFacing());
  // Without its stance, which the game never has (#1167): what the entrance left of it stays drawn over the pose
  s.w = 0;
  f.pose = f.lookPose();
  s.w = stood * (1 - w);
  f.entrance = null;
  f.resetLook();   // Its offsets are in the pose now
  return hip;
}
// Ends every entrance under way, where the world is laid out anew: a resize, or other ledges
function endEntrances() {
  for (const f of fighters) {
    if (!f.entrance?.kind) continue;
    f.entrance = null;
    if (!f.rag) f.V = f.viewJoints();   // A paused frame draws it before the next step
  }
}

// The way f is seen to face as it runs or wheels in; undefined where that is the game's to say
function entranceFacing({ entrance: e }) {
  return e && !e.cut && (e.kind === 'run' || e.kind === 'cartwheel') && e.t < SECS[e.kind] * 0.75 ? e.dir : undefined;
}
// Pose p of f, as its entrance holds it: changed in place
function entrancePose(f, p) {
  const { pose, w } = wayOf(f.entrance);
  return w ? lerpPose(p, pose, w, p) : p;
}
// The drawn joints J of f, moved and turned as its entrance has them. Turned over it goes round on its hands and
// feet: its lowest joint stays as high as it is without the turn
function movedJoints(f, J) {
  if (!f.entrance) return J;
  const { x, y, turn } = wayOf(f.entrance);
  const c = Math.cos(turn), s = Math.sin(turn), W = {}, low = K => Math.max(...Object.keys(K).map(k => K[k].y + (k === 'head' ? L.head : 0)));
  for (const k in J) {
    const lx = J[k].x - J.hip.x, ly = J[k].y - J.hip.y;
    W[k] = { x: J.hip.x + x + lx * c - ly * s, y: lx * s + ly * c };
  }
  const up = y + low(J) - low(W);
  for (const k in W) W[k].y += up;
  return W;
}

export { SECS, FALL, wayOf, leftOf, stepEntrance, paceCut, cutHere, keepDrawn, endEntrances, entranceFacing, entrancePose, movedJoints };
