// Stickman Brawl: a comic-style web wallpaper for Wallpaper Engine.
// Skeleton poses interpolate between keyframes; fighters run on walls, fire energy blasts and knock each other into walls; a KO switches to a verlet ragdoll.
(() => {
'use strict';

// ---------- Settings ----------
const cfg = {
  count: 6,
  mode: 'ffa',          // 'ffa' free-for-all | 'teams' red vs blue
  speed: 1,
  scale: 1,
  showHP: true,
  colorful: true,
  showScore: false,    // running score board in a top corner
  bg: '#111318',
  bgTheme: 'plain',     // 'plain' | 'dojo' | 'rooftop' | 'comic' | 'daynight'
  line: '#ececec',
  fps: 0,               // 0 = uncapped
  reduceMotion: true,   // skip full-screen flashes and speed lines, no screen shake
  sound: false,         // sound effects, off unless turned on
  volume: 0.5,          // 0 to 1
  names: [],            // fighter names from the settings panel; '' keeps #n
  headgear: false,      // headband, ninja mask, cap or topknot per fighter
  slowmo: false,        // slow-motion finish on the knockout that ends a round
  koReplay: false,      // replay of the last seconds of a round that ends on a knockout
  audio: false,         // React to music (Wallpaper Engine's audio listener)
  audioStrength: 0.5,   // 0 to 1
  clickBlast: false,    // a click on the wallpaper launches the fighters near it
  rules: 'normal',      // Round rules: 'normal' | 'king' | 'ladder' | 'survival' | 'tournament'
  platforms: false,     // floating platforms, off by default
  moving: false,        // Moving platforms: some floating ledges drift, off by default
  props: false,         // breakable crates and barrels, off by default
  weather: 'off',       // Weather: 'off' | 'rain' | 'snow' | 'random' (rain or snow, picked each round)
  styles: { boxing: true, muaythai: true, taekwondo: true, judo: true, wrestling: true, sumo: true, super: true, magic: true, ninjutsu: true },
};
// ---------- Helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
const ease = u => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
const easeOut = u => 1 - (1 - u) * (1 - u);
const sgn = v => (v >= 0 ? 1 : -1);
// Cosmetic randomness (dust, debris, sparks, smoke puffs, crack lines) comes from a generator
// of its own, a mulberry32, so an effect added or changed never shifts the fight's random
// sequence, and with it the fight a seed gives (issue #587)
const mulberry = seed => (a, b) => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
};
const fxRand = mulberry(0x9e3779b9);
// The screen shake and sound have generators of their own too, so how many frames are drawn
// and whether sound is on never shift the fight's random sequence either (issue #546)
const shakeRand = mulberry(0x85ebca6b), sndRand = mulberry(0xc2b2ae35);
// The fight's own random numbers (issue #619): every choice the fight makes (moves, AI rolls,
// items, rounds) comes from fightRand, a mulberry32 that newRound() starts again from the seed
// (?seed=, or the clock) and the round's number, so a seed gives the same fights. The tests'
// loader puts its own generator in place of this one line.
let fightRand = mulberry(0);
const rand = (a, b) => fightRand(a, b);
const pick = a => a[Math.floor(rand(0, a.length))];
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// Query string, for a plain browser: numbers are clamped to the settings panel's ranges,
// switches take 1/true/on/yes or 0/false/off/no, and any other value keeps the default.
// Numbers must be plain decimals: Number() alone would also read 0x10, 0b10 and 1e1. A
// decimal too long for a double reads as Infinity, which is clamped too (issue #543).
const q = new URLSearchParams(location.search);
const qNum = (k, lo, hi, d) => {
  const s = (q.get(k) ?? '').trim();
  const v = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  return Number.isNaN(v) ? d : clamp(v, lo, hi);
};
const qBool = (k, d) => {
  const s = (q.get(k) ?? '').trim();
  return /^(1|true|on|yes)$/i.test(s) ? true : /^(0|false|off|no)$/i.test(s) ? false : d;
};
cfg.count = Math.round(qNum('count', 2, 16, cfg.count));
cfg.speed = qNum('speed', 0.25, 3, cfg.speed);
const qMode = (q.get('mode') ?? '').trim().toLowerCase();
if (qMode === 'ffa' || qMode === 'teams') cfg.mode = qMode;
cfg.reduceMotion = qBool('reducemotion', cfg.reduceMotion);
cfg.sound = qBool('sound', cfg.sound);
cfg.volume = qNum('volume', 0, 100, cfg.volume * 100) / 100;
// ?seed= takes a whole number from 0 to 4294967295; without one (or with any other value) the
// fights are seeded from the clock, so each load of the wallpaper plays new ones
const qSeed = (q.get('seed') ?? '').trim();
const SEED = /^\d{1,10}$/.test(qSeed) && Number(qSeed) <= 0xFFFFFFFF ? Number(qSeed) : (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
let roundNo = 0;   // Rounds started, which seeds each round's fightRand with SEED
// This round's weather ('' clear, 'rain' or 'snow'; see Weather below) and the game seconds it has
// fallen for, which move the drops and flakes
let weather = '', weatherT = 0;

// ---------- Skeleton ----------
const L = { torso: 34, neck: 5, head: 8, uarm: 17, farm: 17, thigh: 22, shin: 22 };
// The farthest a head or a shoulder reaches from the point a body is held by (issue #632)
const LEAN_REACH = L.torso + L.neck + L.head + L.thigh + L.shin;
// Angles are in local coordinates facing right: arms and legs are 0 pointing down, positive rotates forward; the torso is 0 pointing up, positive leans forward.
// Elbows and knees bend relative to the previous segment. B = back hand/foot, F = front hand/foot.
const KEYS = ['t', 'aB', 'eB', 'aF', 'eF', 'lB', 'kB', 'lF', 'kF'];
const JOINTS = ['hip', 'sh', 'head', 'eB', 'hB', 'eF', 'hF', 'kB', 'fB', 'kF', 'fF'];
const GUARD = { t: 0.12, aB: 0.45, eB: 2.25, aF: 0.95, eF: 1.6, lB: -0.38, kB: -0.22, lF: 0.35, kF: -0.3 };
const P = o => Object.assign({}, GUARD, o);
const clonePose = p => Object.assign({}, p);
function lerpPose(a, b, u, out) {
  for (const k of KEYS) out[k] = a[k] + (b[k] - a[k]) * u;
  return out;
}

const FLINCH = P({ t: -0.35, aF: 1.3, eF: 1.9, aB: 0.9, eB: 2.3, lF: 0.5, kF: -0.2, lB: -0.2, kB: -0.3 });
const BLOCK = P({ t: 0.05, aF: 1.5, eF: 2.3, aB: 1.2, eB: 2.5 });
const DOWN = P({ t: 0, aF: 0.25, eF: 0.2, aB: -0.25, eB: 0.2, lF: 0.08, kF: -0.05, lB: -0.08, kB: -0.05 });
const CROUCH = P({ t: 0.6, aF: 0.6, eF: 0.8, aB: 0.2, eB: 0.6, lF: 1.2, kF: -2.2, lB: -0.2, kB: -1.6 });
const VICTORY = P({ t: -0.05, aF: 2.9, eF: 0.2, aB: 3.0, eB: -0.2, lF: 0.25, kF: 0, lB: -0.25, kB: 0 });
// A round's winners strike one of these, chosen by the round and the fighter (victoryOf), each
// with its own motion at time t: both arms waving overhead, a fist pumped with the other hand
// on the hip, or arms folded with a slow nod of the shoulders
const FIST_PUMP = P({ t: -0.1, aF: 2.5, eF: 1.3, aB: -0.6, eB: 2.0, lF: 0.25, kF: 0, lB: -0.25, kB: 0 });
const ARMS_FOLDED = P({ t: -0.12, aF: 0.3, eF: 1.45, aB: 0.35, eB: 1.4, lF: 0.2, kF: 0, lB: -0.2, kB: 0 });
const VICTORIES = [
  (p, t) => { Object.assign(p, VICTORY); p.aF += Math.sin(t * 6) * 0.25; p.aB += Math.sin(t * 6 + 1) * 0.25; },
  (p, t) => { Object.assign(p, FIST_PUMP); const s = Math.max(0, Math.sin(t * 8)); p.aF += s * 0.35; p.eF -= s * 0.9; },
  (p, t) => { Object.assign(p, ARMS_FOLDED); p.t += Math.sin(t * 3) * 0.05; },
];
// Taunts, drawn over a fighter that stands waiting for its target to get up (Fighter.flair):
// beckoning with the front hand, a shrug, or a loose bounce on the knees
const BECKON = P({ t: -0.05, aF: 1.35, eF: 1.0, aB: 0.4, eB: 1.9 });
const SHRUG = P({ t: -0.1, aF: 0.55, eF: 1.9, aB: 0.5, eB: 1.9, lF: 0.2, kF: 0, lB: -0.2, kB: 0 });
const TAUNTS = [
  (p, t) => { Object.assign(p, BECKON); p.eF += Math.max(0, Math.sin(t * 9)) * 0.9; },
  (p, t) => { Object.assign(p, SHRUG); const s = Math.max(0, Math.sin(t * 4)); p.eF -= s * 0.4; p.eB -= s * 0.4; },
  (p, t) => { Object.assign(p, GUARD); const s = Math.abs(Math.sin(t * 7)); p.kF -= s * 0.35; p.kB -= s * 0.35; p.lF += s * 0.15; p.lB += s * 0.15; p.aF -= 0.3; p.aB -= 0.2; },
];
const FLAIR = {};   // Scratch pose for a taunt
const AIR = P({ t: 0.2, aF: 1.2, eF: 1.5, aB: 0.6, eB: 2.0, lF: 1.2, kF: -1.6, lB: 0.4, kB: -1.4 });
const TUMBLE = P({ t: 0.5, aF: 2.2, eF: 1.0, aB: -0.8, eB: 0.8, lF: 1.6, kF: -1.0, lB: 0.9, kB: -1.6 });
const SPLAT = P({ t: 0, aF: 2.3, eF: 0.1, aB: -2.3, eB: -0.1, lF: 0.5, kF: 0, lB: -0.5, kB: 0 });
const CHARGE = P({ t: 0.15, aF: -0.7, eF: 1.9, aB: -0.6, eB: 2.0, lF: 0.7, kF: -0.6, lB: -0.7, kB: -0.3 });
const FIRE = P({ t: 0.2, aF: 1.57, eF: 0, aB: 1.52, eB: 0.05, lF: 0.7, kF: -0.35, lB: -0.7, kB: -0.1 });
const RISE = P({ t: -0.1, aF: 2.5, eF: 0.2, aB: 0.6, eB: 1.8, lF: 1.4, kF: -1.9, lB: -0.2, kB: -0.1 });
const DIVE = P({ t: -0.35, lF: 1.0, kF: 0, lB: -0.4, kB: -1.6, aF: -0.5, eF: 0.5, aB: -0.9, eB: 0.5 });
const SLAM_UP = P({ t: 0.1, aF: 2.8, eF: 0.3, aB: 2.9, eB: 0.3, lF: 0.9, kF: -1.8, lB: -0.2, kB: -1.5 });
const SLAM_DN = P({ t: 0.7, aF: 1.0, eF: 0, aB: 1.1, eB: 0, lF: 0.9, kF: -1.8, lB: -0.2, kB: -1.5 });
const FLYKICK = P({ t: -0.9, lF: 1.65, kF: 0.05, lB: 0.3, kB: -1.8, aF: 0.6, eF: 1.0, aB: -0.4, eB: 0.5 });
const RUN = P({ t: 0.35, lF: 0.6, kF: -0.8, lB: -0.5, kB: -0.6, aF: 0.9, eF: 1.3, aB: -0.6, eB: 1.0 });
const CALL = P({ t: -0.1, aF: 2.95, eF: 0.1, aB: 0.9, eB: 1.6 });              // Front arm raised to call down lightning
const FLING = P({ t: -0.15, aF: -0.3, eF: 1.2, aB: 0.6, eB: 1.8, lF: 0.6, kF: -0.4 });  // Front hand drawn back to throw
const SEAL = P({ t: 0.05, aF: 1.0, eF: 2.4, aB: 1.1, eB: 2.3 });              // Hands together in a seal
const WARD = P({ t: 0.05, aF: 1.6, eF: 0.25, aB: 1.3, eB: 2.4, lF: 0.5, kF: -0.4 });  // Open palm held out for a shield

function limb(J, n1, n2, o, a, b, l1, l2) {
  const m = { x: o.x + Math.sin(a) * l1, y: o.y + Math.cos(a) * l1 };
  J[n1] = m;
  J[n2] = { x: m.x + Math.sin(a + b) * l2, y: m.y + Math.cos(a + b) * l2 };
}
// Forward kinematics: returns joints in local coordinates, with the lowest foot or knee on the ground (y = 0).
function fk(p) {
  const J = {};
  const tx = Math.sin(p.t), ty = -Math.cos(p.t);
  J.hip = { x: 0, y: 0 };
  J.sh = { x: tx * L.torso, y: ty * L.torso };
  J.head = { x: J.sh.x + tx * (L.neck + L.head), y: J.sh.y + ty * (L.neck + L.head) };
  limb(J, 'eB', 'hB', J.sh, p.aB, p.eB, L.uarm, L.farm);
  limb(J, 'eF', 'hF', J.sh, p.aF, p.eF, L.uarm, L.farm);
  limb(J, 'kB', 'fB', J.hip, p.lB, p.kB, L.thigh, L.shin);
  limb(J, 'kF', 'fF', J.hip, p.lF, p.kF, L.thigh, L.shin);
  const g = Math.max(J.fB.y, J.fF.y, J.kB.y, J.kF.y);
  for (const k in J) J[k].y -= g;
  return J;
}

// The walk cycle (livelier motion, layer 2), added to pose p at stride phase `phase` and forward
// speed sp in px/s (negative walking backward). The thighs swing; the knee of the leg swinging
// forward bends, lifting its foot; the arms swing against the legs; and the torso leans in from
// 150 px/s, smoothly, to 0.4 at 450 px/s. Everything grows with speed up to 60 px/s.
// Walking backward the phase runs backward, which plays the same stride in reverse, so the knee
// lift is not flipped for it: flipping it bent the leg on the floor, which skated (#542)
const WALK = { thigh: 0.32, knee: 0.55, arm: 0.22 };
function walkPose(p, phase, sp) {
  const s = Math.min(1, Math.abs(sp) / 60), sw = Math.sin(phase), fw = Math.cos(phase);
  p.lF += sw * WALK.thigh * s; p.lB -= sw * WALK.thigh * s;
  p.kF -= Math.max(0, fw) * WALK.knee * s; p.kB -= Math.max(0, -fw) * WALK.knee * s;
  p.aF -= sw * WALK.arm * s; p.aB += sw * WALK.arm * s;
  const u = clamp((Math.abs(sp) - 150) / 300, 0, 1);
  p.t += 0.4 * u * u * (3 - 2 * u);
  return p;
}

// ---------- Moves ----------
// Real martial arts (the strike point sweeps from W to A; F carries the impact on in the
// first FOLLOW of the recovery, before the return to guard)
const MOVES = [
  { id: 'jab', style: 'boxing', hit: 'hF', wind: 0.08, act: 0.1, rec: 0.14, dmg: 4, push: 20, lunge: 8, w: 4,
    W: { aF: 1.15, eF: 1.3, t: 0.15 }, A: { t: 0.25, aF: 1.55, eF: 0.02, aB: 0.5, eB: 2.3, lF: 0.45, kF: -0.25 },
    F: { t: 0.34, aF: 1.76, eF: 0, aB: 0.42, eB: 2.35, lF: 0.5, kF: -0.3 } },
  { id: 'cross', style: 'boxing', hit: 'hB', wind: 0.1, act: 0.1, rec: 0.18, dmg: 7, push: 35, lunge: 10, kd: 0.05, w: 3,
    W: { t: 0.05, aB: 0.55, eB: 2.1 }, A: { t: 0.45, aB: 1.58, eB: 0.02, aF: 0.7, eF: 2.0, lB: -0.55, kB: -0.05 },
    F: { t: 0.62, aB: 1.78, eB: 0, aF: 0.55, eF: 2.1, lB: -0.65, kB: -0.05, lF: 0.5 } },
  { id: 'hook', style: 'boxing', hit: 'hF', wind: 0.12, act: 0.1, rec: 0.2, dmg: 8, push: 30, lunge: 8, kd: 0.12, w: 3,
    W: { t: -0.05, aF: 1.1, eF: 1.9 }, A: { t: 0.4, aF: 1.85, eF: 1.0 },
    F: { t: 0.55, aF: 2.05, eF: 1.35, aB: 0.6, eB: 2.3 } },
  { id: 'uppercut', style: 'boxing', hit: 'hB', wind: 0.14, act: 0.1, rec: 0.22, dmg: 9, push: 25, lunge: 8, kd: 0.2, up: 1, w: 2,
    W: { t: 0.4, aB: 0.3, eB: 1.3, lF: 0.7, kF: -1.0, lB: -0.25, kB: -0.9 }, A: { t: -0.05, aB: 1.25, eB: 1.75, lF: 0.25, kF: 0, lB: -0.3, kB: 0 },
    F: { t: -0.2, aB: 1.7, eB: 1.4, aF: 0.7, eF: 2.0, lF: 0.2, kF: 0, lB: -0.25, kB: 0 } },

  { id: 'teep', style: 'muaythai', hit: 'fF', wind: 0.14, act: 0.12, rec: 0.2, dmg: 6, push: 70, lunge: 6, kd: 0.12, w: 3,
    W: { t: -0.05, lF: 1.8, kF: -2.0 }, A: { t: -0.35, lF: 1.45, kF: 0.05, aF: 1.0, eF: 1.8, aB: 0.3, eB: 2.0 },
    F: { t: -0.5, lF: 1.65, kF: 0, aF: 0.9, eF: 1.9, aB: 0.15, eB: 2.1 } },
  { id: 'roundhouse', style: 'muaythai', hit: 'fB', wind: 0.16, act: 0.12, rec: 0.26, dmg: 11, push: 45, lunge: 10, kd: 0.18, w: 3,
    W: { t: -0.1, lB: -0.7, kB: -0.9 }, A: { t: -0.6, lB: 1.9, kB: 0.15, aB: -0.5, eB: 0.4, aF: 1.1, eF: 1.9 },
    F: { t: -0.7, lB: 2.15, kB: -0.3, aB: -0.7, eB: 0.5, aF: 1.2, eF: 2.0 } },
  { id: 'elbow', style: 'muaythai', hit: 'eF', wind: 0.1, act: 0.1, rec: 0.18, dmg: 10, push: 30, lunge: 10, kd: 0.2, w: 2,
    W: { aF: 0.9, eF: 2.1, t: 0.1 }, A: { t: 0.4, aF: 2.0, eF: 2.7, aB: 0.6, eB: 2.2 },
    F: { t: 0.55, aF: 2.25, eF: 2.8, aB: 0.45, eB: 2.3 } },
  { id: 'knee', style: 'muaythai', hit: 'kF', wind: 0.12, act: 0.12, rec: 0.2, dmg: 9, push: 35, lunge: 12, up: 1, w: 2,
    W: { aF: 1.35, eF: 0.9, aB: 1.35, eB: 0.8, t: 0.15 }, A: { t: -0.15, lF: 1.75, kF: -2.2, lB: -0.1, kB: 0, aF: 1.1, eF: 1.2, aB: 1.1, eB: 1.2 },
    F: { t: -0.25, lF: 1.95, kF: -2.3, lB: -0.05, kB: 0, aF: 0.85, eF: 1.4, aB: 0.85, eB: 1.4 } },
  { id: 'lowkick', style: 'muaythai', hit: 'fB', wind: 0.13, act: 0.1, rec: 0.2, dmg: 6, push: 20, lunge: 6, kd: 0.1, w: 2,
    W: { t: -0.05, lB: -0.5, kB: -0.6 }, A: { t: -0.35, lB: 1.25, kB: 0.2, aB: -0.3, eB: 0.5 },
    F: { t: -0.45, lB: 1.5, kB: -0.15, aB: -0.5, eB: 0.6 } },

  { id: 'sidekick', style: 'taekwondo', hit: 'fF', wind: 0.16, act: 0.12, rec: 0.26, dmg: 10, push: 80, lunge: 14, kd: 0.25, w: 3,
    W: { t: -0.4, lF: 1.95, kF: -2.3, aF: 1.0, eF: 2.0 }, A: { t: -1.0, lF: 1.65, kF: 0.05, aF: 0.6, eF: 1.0, aB: -0.4, eB: 0.5 },
    F: { t: -1.2, lF: 1.85, kF: 0, aF: 0.5, eF: 1.1, aB: -0.5, eB: 0.6 } },
  { id: 'backkick', style: 'taekwondo', hit: 'fB', spin: true, wind: 0.2, act: 0.12, rec: 0.28, dmg: 13, push: 90, lunge: 10, kd: 0.35, w: 1.5,
    W: { t: 0.3, lB: -0.5, kB: -1.4, aF: 0.8, eF: 1.6 }, A: { t: 0.85, lB: -1.65, kB: 0.05, aF: -0.6, eF: 0.6, aB: 0.3, eB: 1.2, lF: 0.15, kF: -0.2 },
    F: { t: 1.05, lB: -1.88, kB: 0, aF: -0.75, eF: 0.7, aB: 0.2, eB: 1.3, lF: 0.15, kF: -0.25 } },
  { id: 'axekick', style: 'taekwondo', hit: 'fF', wind: 0.2, act: 0.1, rec: 0.24, dmg: 11, push: 30, lunge: 8, kd: 0.2, down: 1, w: 1.5,
    W: { t: -0.35, lF: 2.7, kF: 0.05, aF: 0.7, eF: 1.5 }, A: { t: 0.1, lF: 1.0, kF: 0, aF: 0.9, eF: 1.6 },
    F: { t: 0.25, lF: 0.75, kF: -0.15, aF: 0.8, eF: 1.7, lB: -0.45, kB: -0.45 } },

  { id: 'seoinage', style: 'judo', grab: 'over', spin: true, reach: 26, wind: 0.16, act: 0.25, rec: 0.35, dmg: 14, lunge: 10, w: 2,
    W: { t: 0.25, aF: 1.5, eF: 0.4, aB: 1.55, eB: 0.3, lF: 0.4, kF: -0.5 }, A: { t: 1.1, lF: 0.5, kF: -1.1, lB: -0.15, kB: -1.1, aF: 2.5, eF: 0.9, aB: 2.7, eB: 0.8 },
    F: { t: 1.25, lF: 0.55, kF: -1.0, lB: -0.1, kB: -1.0, aF: 2.1, eF: 1.0, aB: 2.3, eB: 0.9 } },
  { id: 'osotogari', style: 'judo', grab: 'reap', reach: 24, wind: 0.14, act: 0.14, rec: 0.25, dmg: 10, lunge: 12, w: 2,
    W: { t: 0.2, aF: 1.5, eF: 0.4, aB: 1.4, eB: 0.5, lB: 1.3, kB: -0.3 }, A: { t: 0.75, lB: -1.3, kB: 0.1, lF: 0.3, kF: -0.4, aF: 1.7, eF: 0.3, aB: 1.6, eB: 0.3 },
    F: { t: 0.9, lB: -1.5, kB: 0.05, lF: 0.35, kF: -0.5, aF: 1.5, eF: 0.35, aB: 1.4, eB: 0.35 } },

  { id: 'doubleleg', style: 'wrestling', grab: 'takedown', reach: 26, wind: 0.12, act: 0.2, rec: 0.45, dmg: 9, lunge: 34, w: 2,
    W: { t: 0.55, lF: 0.9, kF: -1.7, lB: -0.5, kB: -1.3, aF: 1.2, eF: 0.6, aB: 1.0, eB: 0.6 }, A: { t: 1.25, lF: 1.15, kF: -1.9, lB: -1.2, kB: -0.2, aF: 1.5, eF: 0.25, aB: 1.4, eB: 0.35 },
    F: { t: 1.35, lF: 1.2, kF: -1.95, lB: -1.4, kB: -0.15, aF: 1.65, eF: 0.3, aB: 1.55, eB: 0.4 } },
  { id: 'suplex', style: 'wrestling', grab: 'over', reach: 22, wind: 0.16, act: 0.25, rec: 0.4, dmg: 15, lunge: 8, w: 1.5,
    W: { t: 0.3, aF: 1.4, eF: 0.5, aB: 1.4, eB: 0.5, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 }, A: { t: -1.25, aF: 2.6, eF: 0.6, aB: 2.7, eB: 0.5, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 },
    F: { t: -1.4, aF: 2.85, eF: 0.5, aB: 2.95, eB: 0.4, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 } },
  // Sumo (#622): heavy and low. Open-hand thrusts and slaps (tsuppari, harite) chain into slap
  // barrages; the two-handed shove (oshidashi) and the charge (tachiai) drive a body knocked off
  // its feet out flat toward the wall or off its ledge (ring, a ring-out); the stomp (shiko)
  // shakes the floor; the belt throw (uwatenage) swings the body out the way the thrower faces
  { id: 'tsuppari', style: 'sumo', hit: 'hF', wind: 0.07, act: 0.08, rec: 0.12, dmg: 4, push: 45, lunge: 10, w: 4,
    W: { t: 0.3, aF: 1.0, eF: 1.9, aB: 0.9, eB: 1.8, lF: 0.6, kF: -0.9, lB: -0.6, kB: -0.7 }, A: { t: 0.45, aF: 1.5, eF: 0.05, aB: 0.9, eB: 2.0, lF: 0.65, kF: -0.8, lB: -0.7, kB: -0.5 },
    F: { t: 0.6, aF: 1.75, eF: 0, aB: 0.75, eB: 2.2, lF: 0.75, kF: -0.7, lB: -0.85, kB: -0.35 } },
  { id: 'harite', style: 'sumo', hit: 'hB', wind: 0.09, act: 0.09, rec: 0.16, dmg: 6, push: 40, lunge: 10, kd: 0.05, w: 3,
    W: { t: 0.15, aB: 0.6, eB: 1.6, aF: 1.1, eF: 1.8, lF: 0.6, kF: -0.9, lB: -0.6, kB: -0.7 }, A: { t: 0.5, aB: 1.6, eB: 0.1, aF: 0.9, eF: 2.0, lF: 0.65, kF: -0.8, lB: -0.7, kB: -0.5 },
    F: { t: 0.75, aB: 1.95, eB: 0, aF: 0.7, eF: 2.2, lF: 0.75, kF: -0.7, lB: -0.9, kB: -0.3 } },
  { id: 'oshidashi', style: 'sumo', hit: 'hF', wind: 0.14, act: 0.12, rec: 0.26, dmg: 7, push: 110, lunge: 18, kd: 0.35, ring: true, w: 3,
    W: { t: 0.2, aF: 1.0, eF: 2.2, aB: 1.0, eB: 2.2, lF: 0.6, kF: -1.0, lB: -0.6, kB: -0.8 }, A: { t: 0.55, aF: 1.45, eF: 0.1, aB: 1.4, eB: 0.15, lF: 0.6, kF: -0.6, lB: -0.9, kB: -0.2 },
    F: { t: 0.75, aF: 1.65, eF: 0, aB: 1.6, eB: 0.05, lF: 0.6, kF: -0.45, lB: -1.1, kB: -0.05 } },
  { id: 'tachiai', style: 'sumo', hit: 'eF', wind: 0.2, act: 0.16, rec: 0.3, dmg: 11, push: 120, lunge: 42, kd: 0.3, ring: true, w: 2,
    W: { t: 0.8, aF: 0.2, eF: 1.6, aB: 0.4, eB: 1.6, lF: 1.0, kF: -1.9, lB: -0.4, kB: -1.4 }, A: { t: 0.7, aF: 1.6, eF: 2.0, aB: 1.2, eB: 1.9, lF: 0.5, kF: -0.4, lB: -1.0, kB: -0.1 },
    F: { t: 0.6, aF: 1.9, eF: 2.0, aB: 1.4, eB: 1.9, lF: 0.45, kF: -0.3, lB: -1.2, kB: -0.1 } },
  { id: 'shiko', style: 'sumo', hit: 'fF', wind: 0.24, act: 0.1, rec: 0.3, dmg: 9, push: 30, lunge: 6, kd: 0.3, down: 1, stomp: true, w: 1.5,
    W: { t: -0.25, lF: 2.0, kF: -0.4, lB: -0.2, kB: -0.3, aF: 1.3, eF: 0.3, aB: 0.4, eB: 1.0 }, A: { t: 0.35, lF: 0.85, kF: -0.4, lB: -0.6, kB: -0.8, aF: 0.9, eF: 0.8, aB: 0.5, eB: 1.2 },
    F: { t: 0.55, lF: 0.8, kF: -0.7, lB: -0.7, kB: -1.0, aF: 0.7, eF: 1.1, aB: 0.35, eB: 1.3 } },
  { id: 'uwatenage', style: 'sumo', grab: 'belt', reach: 24, wind: 0.16, act: 0.25, rec: 0.35, dmg: 13, lunge: 10, w: 2,
    W: { t: 0.35, aF: 1.4, eF: 0.6, aB: 1.3, eB: 0.7, lF: 0.6, kF: -1.0, lB: -0.6, kB: -0.8 }, A: { t: 0.2, aF: 0.4, eF: 1.0, aB: 2.0, eB: 0.8, lF: 0.9, kF: -1.3, lB: -0.9, kB: -0.6 },
    F: { t: 0.1, aF: 0.2, eF: 1.1, aB: 2.2, eB: 0.7, lF: 1.0, kF: -1.4, lB: -1.0, kB: -0.6 } },
];
// Comic specials (each has its own update function)
const SUPER = [
  { id: 'beam', type: 'beam', range: [90, 9999], w: 3, air: true, dmg: 22, antiAir: true },
  { id: 'blast', type: 'blast', range: [100, 9999], w: 2.5, air: true, dmg: 4, antiAir: true, speed: 540 },
  { id: 'barrage', type: 'barrage', range: [14, 40], w: 3, dmg: 1.4, finDmg: 9, sameAlt: true },   // dmg per punch, finDmg for the finisher
  { id: 'rising', type: 'rising', range: [8, 42], w: 3, dmg: 10, antiAir: true },
  { id: 'dive', type: 'dive', range: [60, 480], w: 3, air: true, dmg: 12, antiAir: true },
  { id: 'slam', type: 'slam', range: [30, 240], w: 2, air: true, dmg: 12 },
  { id: 'teleport', type: 'teleport', range: [110, 9999], w: 2 },
  { id: 'wallrun', type: 'wallrun', range: [0, 9999], w: 2.5, needWall: true },
];
// Elemental spells. The shield is never picked as an attack: a fighter raises it when warned of a hit.
const MAGIC = [
  { id: 'fireball', type: 'fireball', range: [90, 9999], w: 2.5, air: true, dmg: 10, speed: 430 },
  { id: 'lightning', type: 'lightning', range: [120, 9999], w: 2, dmg: 14 },
  { id: 'ice', type: 'ice', range: [80, 9999], w: 2.5, air: true, dmg: 5, speed: 720 },
  { id: 'shield', type: 'shield', range: [0, 9999], w: 0, reactive: true },
];
// Ninja techniques. Smoke escape and substitution are reactions to a warned attack, never picked as attacks.
const NINJA = [
  { id: 'shuriken', type: 'shuriken', range: [80, 9999], w: 2.5, air: true, dmg: 3, speed: 620 },
  { id: 'clones', type: 'clones', range: [40, 220], w: 2, dmg: 5, sameAlt: true },
  { id: 'smoke', type: 'smoke', range: [0, 9999], w: 0, reactive: true },
  { id: 'substitute', type: 'substitute', range: [0, 9999], w: 0, reactive: true },
];
const SPECIALS = [...SUPER, ...MAGIC, ...NINJA];
const SHIELD_UP = 1.1;       // Seconds a shield stays up, longer against a far projectile
const SMOKE_OUT = 0.3;       // Seconds hidden in a smoke escape, longer against a far projectile
const BEAM_FIRE = 0.65;      // Seconds an energy beam fires and can hit
const BEAM_WARN = 0.3;       // Seconds before it fires that an energy beam warns those along it (#416)
const BLAST_SHOTS = 6, BLAST_GAP = 0.13;   // Shots of an energy blast, and seconds between them
const CLONES_RUSH = 0.35;    // Seconds the shadow clones rush in, from their warning to their strike
const FOLLOW = 1 / 3;   // Share of a move's recovery spent carrying the impact on to its pose F
const MOVE_BY = {};
for (const m of MOVES) {
  MOVE_BY[m.id] = m;
  m.W = P(m.W); m.A = P(m.A); m.F = P(m.F);
  if (m.grab) {
    m.range = [2, m.reach + m.lunge * 0.6];
  } else {
    // Compute this move's reach automatically: the strike point sweeps from W to A, plus the distance covered while attacking.
    const s = m.spin ? -1 : 1;
    const ra = fk(m.A)[m.hit].x * s, rw = fk(m.W)[m.hit].x * s;
    const go = m.lunge * 0.7;
    m.range = [Math.max(4, Math.min(ra, rw) + go - 4), Math.max(ra, rw) + go + 8];
  }
}
for (const m of SUPER) { m.style = 'super'; MOVE_BY[m.id] = m; }
for (const m of MAGIC) { m.style = 'magic'; MOVE_BY[m.id] = m; }
for (const m of NINJA) { m.style = 'ninjutsu'; MOVE_BY[m.id] = m; }
const ELEMENT = { fire: '#ff8a3d', ice: '#9fe8ff', bolt: '#fff3a0', star: '#d8dde6' };
const SMOKE = 'rgba(190,190,200,0.55)', WOOD = '#a0703f';

// ---------- Canvas and world ----------
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let SW = 0, SH = 0, dpr = 1, S = 1, worldW = 0, worldH = 0, floorTop = 0;
const DEPTH = 120;           // Front-to-back depth, so a crowd doesn't stand on one line
const G = 1400;              // Comic gravity: jump high, fall fast
const groundY = z => floorTop + z;
// A standing figure's health bar tops out about 110 above its feet; the highest altitude
// keeps it on screen, which matters at large figure sizes, where the screen is short
const FIG_TOP = 110;
const maxAlt = z => groundY(z) - FIG_TOP;

// ---------- Surfaces ----------
// What a point stands on, and where that surface ends (issue #627). The floor and each floating
// ledge are surfaces. The floor's top is at groundY(z), so it depends on depth, and it spans the
// side walls, WALL to worldW - WALL; a ledge's top is at one screen height y at every depth, and
// it spans x0..x1 (FLOOR, or null, stands for the floor wherever a surface is taken). Standing,
// landing and placing go through the functions in this section, for fighters, specials, items,
// ragdolls, debris, cracks, puffs and shadows alike: no code outside it reads a ledge's ends or
// height, the list of ledges, or the wall margin, so a rule fixed here holds for every move.
//
// Optional thin floating ledges (setting "Floating platforms", off by default). A platform is
// a span x0..x1 at the screen height y; a fighter stands on it with its feet at y whatever its
// depth, so its altitude there is groundY(z) - y. No top is higher on screen than FIG_TOP, so
// heads stay on screen. At large figure sizes the two side ledges sit lower, down to about 30 above
// the back of the floor at 200% (FIG_TOP, with floorTop near 140), so they always fit; the higher
// middle one is left out when it does not. add() keeps a ledge at least 25 above the back of the
// floor, a margin no figure size from 50 to 200% comes down to. The middle one also needs a world
// at least 700 wide, so a narrow world has only the two side ledges, whether a large figure size
// or the screen's shape (5:4, portrait) makes it narrow.
const WALL = 14;                 // How close to a side wall a fighter's x comes
const FLOOR = { floor: true };   // The floor, as a surface
const isFloor = s => !s || s.floor;
let platforms = [];
function layoutPlatforms() {
  const old = platforms;
  platforms = [];
  // A body at rest simulates again, so it falls if its platform moved or went away
  for (const f of fighters) if (f.rag) f.rag.age = Math.min(f.rag.age, 3.5);
  for (const it of items) if (it.alt > 0) it.rest = false;   // An item on a platform falls again too
  if (cfg.platforms) {
    // bx0, bx1, by: where the ledge is laid out; ox, oy: how far it has drifted from there (#625)
    const add = (a, b, y) => { if (y >= FIG_TOP && y <= floorTop - 25) platforms.push({ x0: worldW * a, x1: worldW * b, y, bx0: worldW * a, bx1: worldW * b, by: y, ox: 0, oy: 0, drift: null }); };
    const low = Math.max(FIG_TOP, floorTop - 60);
    add(0.1, 0.32, low); add(0.68, 0.9, low);
    if (worldW >= 700) add(0.4, 0.6, floorTop - 125);
  }
  // A drifting ledge drifts on over the new layout, from where its drift has it now; ledges
  // turned on with Moving platforms on start drifting (#625)
  platforms.forEach((p, i) => { if (old[i] && old[i].drift) redrift(p, old[i].drift); });
  if (cfg.moving && !platforms.some(p => p.drift)) pickDrifts();
  // A crack in a ledge that moved or went away would be drawn on air, so it goes with the ledge (issue #541)
  const gone = old.filter(p => !platforms.some(q => q.x0 === p.x0 && q.x1 === p.x1 && q.y === p.y));
  for (let i = fx.length - 1; i >= 0; i--) {
    const o = fx[i];
    if (o.type === 'crack' && o.kind === 'ground' && gone.some(p => o.x >= p.x0 && o.x <= p.x1 && Math.abs(o.y - p.y) <= 0.5)) fx.splice(i, 1);
  }
}
// The platform whose top is at the screen height feet (within half a unit) under x, or null
function platformAt(x, feet) {
  for (const p of platforms) if (x >= p.x0 && x <= p.x1 && Math.abs(p.y - feet) <= 0.5) return p;
  return null;
}
// The ledge whose top b (a fighter or an item: x, z and alt) stands on, or null on the floor or in the air
function ledgeOf(b) {
  return b.alt > 0 ? platformAt(b.x, groundY(b.z) - b.alt) : null;
}
// The surface b stands on: its ledge, or else the floor
function surfaceOf(b) {
  return ledgeOf(b) || FLOOR;
}
// The surface a point at x and depth z, with its feet at the screen height feet, stands on or
// would land on: the highest ledge top under x at or below feet (within half a unit), or the floor
function surfaceUnder(x, z, feet) {
  let s = FLOOR, h = 0;
  for (const p of platforms) {
    if (x >= p.x0 && x <= p.x1 && p.y >= feet - 0.5 && groundY(z) - p.y > h) { h = groundY(z) - p.y; s = p; }
  }
  return s;
}
// The screen height of surface s's top at depth z
function topY(s, z) {
  return isFloor(s) ? groundY(z) : s.y;
}
// Altitude at depth z of the surface under x for feet at the screen height feet (surfaceUnder):
// a ledge top's, or 0 for the floor
function platformAlt(x, z, feet) {
  return groundY(z) - topY(surfaceUnder(x, z, feet), z);
}
// Whether b is in the air: above the floor or, with ledges, above the top it would stand on
function inAir(b) {
  return platforms.length ? b.alt > platformAlt(b.x, b.z, groundY(b.z) - b.alt) + 0.5 : b.alt > 0;
}
// The stretch of surface s a fighter's x can be on, inside the walls
function span(s) {
  return isFloor(s) ? [WALL, worldW - WALL] : [Math.max(WALL, s.x0), Math.min(worldW - WALL, s.x1)];
}
// Whether x is on surface s, at least m in from its ends; off the end of a ledge is in mid-air,
// off the floor's is in a wall
function fits(s, x, m = 0) {
  const [a, b] = span(s);
  return x >= a + m && x <= b - m;
}
// x brought onto surface s, at least m in from its ends
function placeOn(s, x, m = 0) {
  const [a, b] = span(s);
  return clamp(x, a + m, b - m);
}
// Speed vx of something at x on ledge s held so that this step ends on the ledge, not past its
// end in mid-air (#344, #383, #505); on the floor it is left as it is, the walls stop it
function stopAtEnds(s, x, vx, dt) {
  return isFloor(s) ? vx : clamp(vx, (s.x0 - x) / dt, (s.x1 - x) / dt);
}
// Whether x is at a side wall
function atWall(x) {
  return x <= WALL || x >= worldW - WALL;
}
// The lowest ledge top above the screen height feet (by more than half a unit) over x, or over
// the stretch between xa and xb: the first one a body there going up meets. -Infinity when none.
function ceilingOver(feet, xa, xb) {
  let y = -Infinity;
  for (const p of platforms) {
    const over = xb === undefined ? xa >= p.x0 && xa <= p.x1 : p.x1 > Math.min(xa, xb) && p.x0 < Math.max(xa, xb);
    if (over && p.y < feet - 0.5) y = Math.max(y, p.y);
  }
  return y;
}
// Whether the point x, y is inside a ledge at or below the screen height feet: less than 40 under
// its top, where a body thrown onto it would come down through it (#528)
function inLedge(x, y, feet) {
  return platforms.some(p => p.y >= feet - 0.5 && x >= p.x0 && x <= p.x1 && y > p.y && y < p.y + 40);
}
// Where the segment from A to B first crosses a platform top going down, as { x, y }, or null.
// Shots and beams coming down stop at a platform, as lightning and landing fighters do; from
// below they pass up through it, as fighters jump up through it (issue #217). With a margin m,
// each platform counts as m longer at both ends (shorter for a negative m), for a reach model
// that takes a line grazing an end as stopped there, or as passing it (#626).
function firstHitDown(A, B, m = 0) {
  if (!(B.y > A.y)) return null;
  let best = null, bt = Infinity;
  for (const p of platforms) {
    if (A.y > p.y || B.y < p.y) continue;
    const t = (p.y - A.y) / (B.y - A.y), x = A.x + (B.x - A.x) * t;
    if (x >= p.x0 - m && x <= p.x1 + m && t < bt) { bt = t; best = { x, y: p.y }; }
  }
  return best;
}
// When a chip flung from x, y lands: y + vy t + G t^2 = h at the later root, on the first platform
// top it comes down onto with its x (kept inside the walls, as drawn) over that platform, or else
// on the floor at fy. A chip off a ledge end falls past it to the floor (issue #500). A chip that
// starts below a ledge top goes up past it and lands when it comes back down to it (issue #540).
function chipLand(x, y, vx, vy, fy) {
  const down = h => (-vy + Math.sqrt(vy * vy + 4 * DEBRIS_G * (h - y))) / (2 * DEBRIS_G);
  let tl = down(fy);
  for (const p of platforms) {
    if (p.y >= fy || vy * vy + 4 * DEBRIS_G * (p.y - y) < 0) continue;   // Below the floor, or above its peak
    const t = down(p.y), px = clamp(x + vx * t, 0, worldW);
    if (t < tl && px >= p.x0 && px <= p.x1) tl = t;
  }
  return tl;
}
// A ragdoll point that crossed a platform top from above this step lands on it, as on the floor
function ragPlatform(o, k) {
  for (const p of platforms) {
    const top = p.y - (k === 'head' ? L.head : 1.5);
    if (o.x >= p.x0 && o.x <= p.x1 && o.sy <= top + 0.5 && o.y > top) {
      const vy = o.y - o.py, vx = o.x - o.px;
      o.y = top; o.py = top + vy * 0.3; o.px = o.x - vx * 0.75;
    }
  }
}
// A ragdoll made from body b, standing or lying on a ledge, starts with each point inside the
// ledge that rests just under the line a point lands on put on that line, as the floor puts a
// point under it. The joints have the feet on the top, 1.5 under the line, and the lying pose
// rests a hand 6.6 below the top, so ragPlatform, which lands only a point that comes down
// onto the line from above, would let them fall through until a bone held them (issue #641).
// A point deeper in the ledge is left to pass up through it (#217, #527).
function ragOnLedge(r, b) {
  const s = ledgeOf(b);
  if (!s) return;
  for (const k in r.pts) {
    const o = r.pts[k], top = s.y - (k === 'head' ? L.head : 1.5);
    if (o.x >= s.x0 && o.x <= s.x1 && o.y > top && o.y <= top + 9) { o.py -= o.y - top; o.y = top; }
  }
}
// A ragdoll lying on a platform does not hang through it. A bone across a platform's end, with
// its end on the platform side on or above the top, is pushed off the corner. While any point
// of the body rests on the top, a point under the platform with a bone up to the top, or one
// that swings in under it from past an end, is put back out past the nearer end. Without this a
// body tipping off an end could swing in under the platform with its legs still on top.
function ragCorners(r) {
  const P = r.pts;
  for (const q of platforms) {
    const top = q.y - 1.5;
    const inside = o => o.x > q.x0 && o.x < q.x1;
    const out = o => { const x = o.x - q.x0 < q.x1 - o.x ? q.x0 - 0.5 : q.x1 + 0.5; o.px += x - o.x; o.x = x; };
    let on = false;
    for (const k in P) if (inside(P[k]) && P[k].y <= q.y - (k === 'head' ? L.head : 1.5) + 0.5) on = true;
    for (const [a, b] of r.bones) {
      const A = P[a], B = P[b];
      if (inside(A) && inside(B)) {
        const [U, D] = A.y < B.y ? [A, B] : [B, A];
        if (U.y <= top + 0.5 && D.y > top + 0.5 && D.sy <= top + 0.5 && D.y - D.py > -2) out(D);
        continue;
      }
      for (const cx of [q.x0, q.x1]) {
        if ((A.x - cx) * (B.x - cx) >= 0) continue;              // Not across this end
        const s = (cx - A.x) / (B.x - A.x), y = A.y + (B.y - A.y) * s;
        if (y <= top) continue;                                   // Over the corner
        // A bone that already crossed this end under the top before the step came up from
        // below or swung in beside it, not down onto the corner (issue #527)
        const t = (cx - A.sx) / (B.sx - A.sx);
        if (t > 0 && t < 1 && A.sy + (B.sy - A.sy) * t > top + 2) continue;
        const inner = (A.x - cx) * (q.x0 + q.x1 - 2 * cx) > 0 ? A : B;
        if (inner.y > top + 0.5) continue;                        // Under the platform, clear of it
        // A point coming out past the end from under the platform, as a body that rose up through
        // it does, is not on the corner either (issue #527)
        const outer = inner === A ? B : A;
        if (outer.sx > q.x0 && outer.sx < q.x1 && outer.sy > top + 0.5) continue;
        // Push the bone off the corner along its normal, the shortest way: a steep bone hanging
        // past the end moves sideways, not up by the whole depth it reaches below the top
        const l = Math.hypot(B.x - A.x, B.y - A.y) || 1e-6, nx = -(B.y - A.y) / l, ny = (B.x - A.x) / l;
        const m = (top - y) * ny / ((1 - s) * (1 - s) + s * s), mx = nx * m, my = ny * m;
        A.x += mx * (1 - s); A.y += my * (1 - s); B.x += mx * s; B.y += my * s;
      }
    }
    if (on) for (const k in P) {
      const o = P[k];
      if (inside(o) && o.y > top + 0.5 && (o.px <= q.x0 || o.px >= q.x1)) out(o);
    }
    // A body that rose up through the platform and came to rest on the top can leave a knee, a
    // foot or its hip under it, which ragPlatform never lands, as they did not come down onto the
    // line from above. Once such a point stops rising, with a bone to a point lying on the line,
    // it is lifted toward the line a little each pass, so the body folds up onto the top instead
    // of hanging through it (issue #647). So is one whose bone runs to a point held up just over
    // the line by points lying on it, as a shoulder between a lying head and hip is, with the arm
    // hanging from it through the top
    if (on) {
      const line = k => q.y - (k === 'head' ? L.head : 1.5);
      const lies = k => inside(P[k]) && Math.abs(P[k].y - line(k)) <= 0.5;
      const rests = new Set(Object.keys(P).filter(lies));
      for (const [a, b] of r.bones) for (const [k, n] of [[a, b], [b, a]]) {
        if (rests.has(n) && !rests.has(k) && inside(P[k]) && P[k].y <= line(k) + 0.5) rests.add(k);
      }
      for (const [a, b] of r.bones) for (const [k, n] of [[a, b], [b, a]]) {
        const o = P[k];
        if (rests.has(n) && inside(o) && o.y > line(k) + 0.5 && o.y - o.py > -0.5) { const m = Math.min(o.y - line(k), 1); o.y -= m; o.py -= m; }
      }
    }
  }
}
function drawPlatforms() {
  ctx.fillStyle = cfg.line;
  for (const p of platforms) {
    ctx.globalAlpha = 0.85; ctx.fillRect(p.x0, p.y, p.x1 - p.x0, 2.5);
    ctx.globalAlpha = 0.15; ctx.fillRect(p.x0 + 3, p.y + 2.5, p.x1 - p.x0 - 6, 4);
  }
  ctx.globalAlpha = 1;
}
// The ledges, for the debug hook
function ledges() {
  return platforms;
}

// Moving platforms (issue #625, part 2 of 3).
// With "Moving platforms" on (and Floating platforms), each round some ledges drift slowly up and
// down or side to side, each on a slow sine between two offsets from where it is laid out. A
// ledge drifts only as far as leaves it between FIG_TOP and 25 above the back of the floor (the
// heights a ledge is laid out at), DRIFT_GAP from the next ledge's end (each of two ledges takes
// half the gap between them, so two never meet, a body on one is never carried under or into
// another, and a body thrown down beside a ledge's end lies on the floor between, not on the next), and 16 in from a side wall past WALL, so nothing it carries is pushed into a wall or
// off screen. It drifts at most DRIFT_SPEED, under half a unit a step, the margin within which a
// body coming down lands on a top (platformAt, surfaceUnder), so a ledge rising to meet a falling
// body still catches it. At the start of each step (driftLedges) a drifting ledge moves, and
// carries with it whatever stands or lies on its top: fighters on their feet, lying or getting
// up, a ragdoll at rest on it, items, props, a crack in it, and a thrown body bound to land on it.
// The fighters jump at a drifting ledge where it will be at the top of the jump (chaseSurface).
// With the setting off no ledge has a drift: nothing moves and no random number is drawn.
const DRIFT_SPEED = 18;   // The fastest a ledge drifts, in units a second
const DRIFT_MAX = 36;     // The farthest a ledge drifts either way from where it is laid out
const DRIFT_GAP = 60;     // The least gap a drift leaves between the ends of two ledges: room for a body lying between
const DRIFT_MIN = 12;     // The least room, end to end, worth drifting in
let ledgeClock = 0;       // Seconds of drift this round
let ledgeGen = 0;         // Counts the steps a ledge moved, for what remembers where they were
// The offsets (from where it is laid out) ledge p can drift between on axis ('x' or 'y'), as
// [lo, hi] with lo <= 0 <= hi: a ledge laid out nearer than the margins does not drift nearer
function driftRoom(p, axis) {
  let lo, hi;
  if (axis === 'y') { lo = FIG_TOP - p.by; hi = floorTop - 25 - p.by; }
  else {
    let a = WALL + 16, b = worldW - WALL - 16;
    for (const q of platforms) {
      if (q.bx1 <= p.bx0) a = Math.max(a, (q.bx1 + p.bx0 + DRIFT_GAP) / 2);
      else if (q.bx0 >= p.bx1) b = Math.min(b, (q.bx0 + p.bx1 - DRIFT_GAP) / 2);
    }
    lo = a - p.bx0; hi = b - p.bx1;
  }
  return [clamp(lo, -DRIFT_MAX, 0), clamp(hi, 0, DRIFT_MAX)];
}
// The axes ledge p has room to drift on
const driftAxes = p => ['x', 'y'].filter(a => { const [lo, hi] = driftRoom(p, a); return hi - lo >= DRIFT_MIN; });
// Ledge p's offset on its drift's axis at the time t
function driftAt(d, t) {
  return (d.lo + d.hi) / 2 + (d.hi - d.lo) / 2 * Math.sin(2 * Math.PI * (t - d.t0) / d.period + d.phase);
}
// Sets ledge p drifting on axis from where it is now, the way dir (1 or -1) first, over a period
// of about per seconds, lengthened so it never passes DRIFT_SPEED
function setDrift(p, axis, per, dir) {
  const [lo, hi] = driftRoom(p, axis), half = (hi - lo) / 2, cur = axis === 'x' ? p.ox : p.oy;
  const a = Math.asin(clamp((cur - (lo + hi) / 2) / half, -1, 1));
  p.drift = { axis, lo, hi, period: Math.max(per, 2 * Math.PI * half / DRIFT_SPEED), t0: ledgeClock, phase: dir > 0 ? a : Math.PI - a };
}
// A ledge laid out again (a resize, Floating platforms turned off and on) takes the drift d of the
// one it replaces, over its own room, and is put where that drift has it now
function redrift(p, d) {
  if (!driftAxes(p).includes(d.axis)) return;
  const [lo, hi] = driftRoom(p, d.axis);
  p.drift = { ...d, lo, hi, period: Math.max(d.period, Math.PI * (hi - lo) / DRIFT_SPEED) };
  const o = driftAt(p.drift, ledgeClock);
  if (d.axis === 'x') { p.ox = o; p.x0 += o; p.x1 += o; } else { p.oy = o; p.y += o; }
}
// Picks which ledges drift this round, and how: each one with room drifts more often than not,
// and at least one does. Draws from fightRand only with the setting on.
function pickDrifts() {
  for (const p of platforms) p.drift = null;
  if (!cfg.moving || !platforms.length) return;
  const go = p => { const axes = driftAxes(p); setDrift(p, axes[Math.floor(rand(0, axes.length))], rand(7, 11), rand(0, 1) < 0.5 ? 1 : -1); };
  for (const p of platforms) if (driftAxes(p).length && rand(0, 1) < 0.6) go(p);
  const can = platforms.filter(p => driftAxes(p).length);
  if (can.length && !platforms.some(p => p.drift)) go(can[Math.floor(rand(0, can.length))]);
}
// Every ledge back where it is laid out, drifting no more, as a round starts
function resetDrift() {
  ledgeClock = 0;
  for (const p of platforms) {
    p.drift = null;
    if (p.ox || p.oy) { p.x0 = p.bx0; p.x1 = p.bx1; p.y = p.by; p.ox = p.oy = 0; ledgeGen++; }
  }
}
// Where ledge p will be secs from now, as { x0, x1, y }: where it is, if it does not drift
function ledgeAhead(p, secs) {
  if (!p.drift) return p;
  const d = driftAt(p.drift, ledgeClock + secs) - (p.drift.axis === 'x' ? p.ox : p.oy);
  return p.drift.axis === 'x' ? { x0: p.x0 + d, x1: p.x1 + d, y: p.y } : { x0: p.x0, x1: p.x1, y: p.y + d };
}
// Where ledge s will be at the top of a jump from the screen height feet that clears its top by
// 30, as [x0, x1, y]: its stretch inside the walls (span) and its top. A ledge that does not drift
// is where it is.
function jumpAt(s, feet) {
  const at = s.drift ? ledgeAhead(s, Math.sqrt(2 * Math.max(0, feet - s.y + 30) / G)) : s;
  return [Math.max(WALL, at.x0), Math.min(worldW - WALL, at.x1), at.y];
}
// The setting changed: turned on, the ledges start drifting from where they are; turned off,
// they stop there until the next round lays them out again
function driftSetting() {
  if (!cfg.moving) for (const p of platforms) p.drift = null;
  else if (!platforms.some(p => p.drift)) pickDrifts();
}
// keep(o, a, b, c) for each drifting ledge and each prop on one, so they are drawn on the way
// between steps as the fighters are (takeBefore)
function driftKeep(keep) {
  for (const p of platforms) {
    if (!p.drift) continue;
    keep(p, 'x0', 'x1', 'y');
    for (const q of props) if (q.s === p) keep(q, 'x', 'y');
  }
}
// Where the ledges are, for a knockout replay's record, once one has drifted (else null); and
// putting them where such a record has them, which returns where they were (null: left as they are)
function ledgeSnap() {
  return platforms.some(p => p.ox || p.oy) ? platforms.map(p => [p.x0, p.x1, p.y]) : null;
}
function ledgePut(s) {
  if (!s || s.length !== platforms.length) return null;
  const was = platforms.map(p => [p.x0, p.x1, p.y]);
  platforms.forEach((p, k) => { [p.x0, p.x1, p.y] = s[k]; });
  return was;
}
// Each drifting ledge moves on by this step's share of its drift, carrying what is on it
function driftLedges(dt) {
  ledgeClock += dt;
  for (const p of platforms) {
    if (!p.drift) continue;
    const x = p.drift.axis === 'x', d = driftAt(p.drift, ledgeClock) - (x ? p.ox : p.oy);
    if (d) carryLedge(p, x ? d : 0, x ? 0 : d);
  }
}
// Moves ledge p by dx, dy and whatever is on its top with it. A ragdoll lying across its end
// down to the floor is not carried whole: it simulates again, to slide or fall as the ledge goes.
function carryLedge(p, dx, dy) {
  const on = (x, y, r) => x >= p.x0 && x <= p.x1 && Math.abs(y - (p.y - r)) <= 1;
  const riders = [], rags = [];
  for (const f of fighters) {
    if (f.state === 'wait') continue;
    if (f.rag) {
      const P = f.rag.pts, line = k => (k === 'head' ? L.head : 1.5);
      if (!Object.keys(P).some(k => on(P[k].x, P[k].y, line(k)))) continue;
      if (Object.keys(P).some(k => P[k].y >= groundY(f.z) - line(k) - 2)) f.rag.age = Math.min(f.rag.age, 3.5);
      else rags.push(f.rag);
    } else if (f.state === 'thrown' ? f.th && f.th.on === p : f.alt > 0 && !f.aloft() && ledgeOf(f) === p) riders.push(f);
  }
  const its = items.filter(it => it.rest && it.alt > 0 && ledgeOf(it) === p);
  const marks = fx.filter(o => o.type === 'crack' && o.kind === 'ground' && on(o.x, o.y, 0));
  p.x0 += dx; p.x1 += dx; p.y += dy; p.ox += dx; p.oy += dy;
  ledgeGen++;
  for (const f of riders) {
    if (f.state === 'thrown') { f.th.hx1 += dx; f.th.hy1 += dy; } else f.x += dx;
    f.alt -= dy;
    if (f.settle) { f.settle.x += dx; f.settle.y += dy; }
  }
  for (const r of rags) {
    for (const k in r.pts) { const o = r.pts[k]; o.x += dx; o.px += dx; o.y += dy; o.py += dy; if (o.sx !== undefined) { o.sx += dx; o.sy += dy; } }
  }
  for (const it of its) { it.x += dx; it.alt -= dy; }
  for (const q of props) if (q.s === p) { q.x += dx; q.y += dy; }
  // A crack's lines may be shared with a knockout replay's record, so they are copied
  for (const o of marks) { o.x += dx; o.y += dy; o.lines = o.lines.map(l => l.map(([x, y]) => [x + dx, y + dy])); }
}

// ---------- Resize ----------
let laidOut = false;         // Whether the world has had a real (non-zero) size yet
// Set when resize() clears the canvas, or when a setting changes; a paused frame then draws
// once, so a resize while Wallpaper Engine has the wallpaper paused does not leave the screen
// blank (issue #256), and a setting changed while paused shows at once (issue #307)
let redraw = false;
function resize() {
  // A window that is 0 in either dimension (a page opened hidden, a 0-size frame) has no
  // world to lay out: dividing by it would put every fighter at NaN or Infinity. Keep the
  // last layout and wait for a real size.
  if (!(window.innerWidth > 0 && window.innerHeight > 0)) return;
  // A replay drawn from the world as it was laid out before would not fit this one (#624)
  replayClear();
  dpr = window.devicePixelRatio || 1;
  SW = window.innerWidth; SH = window.innerHeight;
  canvas.width = Math.round(SW * dpr); canvas.height = Math.round(SH * dpr);
  redraw = true;
  canvas.style.width = SW + 'px'; canvas.style.height = SH + 'px';
  S = cfg.scale * SH / 540;
  const oldW = worldW;
  worldW = SW / S; worldH = SH / S;
  floorTop = worldH * 0.74 - DEPTH / 2;
  layoutPlatforms(); placeProps();
  // Fighters placed before the first real size stood on a 0-wide floor; spread them over this one
  if (!laidOut) { laidOut = true; if (fighters.length) { newRound(); return; } }
  // Under Ladder rules the bout keeps its place across the screen and the waiting rows are laid
  // out again for the new width, or a narrower screen piles them all at the wall (issue #312)
  const ladder = ladderQueue.some(f => f.state === 'wait');
  for (const f of fighters) {
    // A fighter held to a side wall (splatted on it, running up it) stays against that wall,
    // or a wider screen leaves it hanging in mid-air (issue #388)
    const wall = f.state === 'splat' ? f.splatSide : f.md && f.md.ph === 'climb' ? f.md.dir : 0;
    if (wall > 0 && oldW > 0) f.x += worldW - oldW;
    else if (ladder && oldW > 0 && !wall && f.state !== 'wait' && !f.rag) f.x *= worldW / oldW;
    f.x = placeOn(FLOOR, f.x);
    // A body lying or getting up reaches past its x: brought whole inside the walls, as each
    // step does (update()), so a paused frame does not draw its head past a narrower wall
    if (LYING.has(f.state)) f.inWalls();
    else if (!f.rag && f.state !== 'splat' && f.state !== 'wait') f.headInWalls();
    // A thrown fighter is drawn along the throw's path, so that moves the same way (issue #388)
    if (f.state === 'thrown' && f.th) {
      for (const k of ['hx0', 'hx1', 'hx']) f.th[k] = placeOn(FLOOR, ladder && oldW > 0 ? f.th[k] * worldW / oldW : f.th[k]);
    }
    // A body at rest no longer simulates, so slide it whole back inside a narrower screen
    if (f.rag) {
      const xs = Object.values(f.rag.pts).map(o => o.x);
      const lo = Math.min(...xs), hi = Math.max(...xs);
      const dx = hi > worldW - 4 ? Math.max(worldW - 4 - hi, 4 - lo) : lo < 4 ? 4 - lo : 0;
      if (dx) for (const o of Object.values(f.rag.pts)) { o.x += dx; o.px += dx; }
    }
  }
  if (ladder) {
    const wait = ladderQueue.filter(f => f.state === 'wait');
    layoutWaiting(wait.filter(f => f.facing > 0), wait.filter(f => f.facing < 0));
  }
  // The joints drawn are taken once a step; a frame drawn before the next one (paused, or
  // in a hit stop) would show the bodies where they stood before the resize (issue #388)
  // A body settling from a landing (#630) lies where it lands at once: its eased joints are in
  // the world as it was before the resize
  for (const f of fighters) if (f.W) { f.settle = null; f.W = f.rag ? f.rag.pts : f.joints(); f.V = f.rag ? ragView(f.rag) : f.viewJoints(); }
  // Items on the floor too, or one left past the edge could never be picked up
  for (const it of items) it.x = clamp(it.x, 40, worldW - 40);
  // A crack in the right wall moves with that wall, or it floats mid-screen (issue #388), and so
  // do the chips flung off it (issue #500)
  if (oldW > 0 && worldW !== oldW) {
    for (const o of fx) {
      if (o.type === 'debris' && o.x === oldW) { o.x = worldW; continue; }
      if (o.type !== 'crack' || o.kind !== 'wall' || o.x !== oldW) continue;
      const dx = worldW - oldW;
      o.x = worldW;
      for (const pts of o.lines) for (const p of pts) p[0] += dx;
    }
  }
}

const TEAM_COLOR = ['#ff6b6b', '#4dabf7'];
const TEAM_NAME = ['RED', 'BLUE'];
// The states a strike that got through leaves its target in, rather than blocked or shielded
const LANDED = new Set(['hit', 'launched', 'frozen', 'ko']);
const HIT_STATES = new Set(['idle', 'air', 'attack', 'hit', 'block', 'launched', 'splat', 'frozen']);
const SOLID = new Set(['idle', 'attack', 'hit', 'block', 'frozen']);
// States in which a fighter lies or turns between lying and standing, kept inside the walls (issue #244)
const LYING = new Set(['fall', 'down', 'getup']);
// Seconds a body that lands lying from a tumble takes to settle onto the floor (settled(), #630)
const SETTLE = 0.15;
const SUB_STATES = new Set(['idle', 'air', 'attack', 'hit', 'block']);   // States a substitution can be made from
const isEnemy = (a, b) => a !== b && (cfg.mode === 'teams' ? a.team !== b.team : true);

let fighters = [];
const sparks = [], fx = [], shots = [];
let shake = 0, freeze = 0, freezeGap = 0;
// Hit stop: the whole fight pauses for t seconds of game time at a hit. After one ends, the
// fight runs at least FREEZE_GAP times as long before a new one can start, so with many
// fighters hit stops take at most a small share of the time and Speed is still honored.
// A hit inside a hit stop (a knockout on the same blow, say) may still lengthen it.
const FREEZE_GAP = 12;
function hitStop(t) {
  if (freeze <= 0 && freezeGap > 0) return;
  freeze = Math.max(freeze, t);
  freezeGap = Math.max(freezeGap, freeze * FREEZE_GAP);
}
let roundOver = false, roundTimer = 0, roundTime = 0, roundWinner = null;   // null: a draw
// The victory pose a winner strikes: one of VICTORIES, by the round and the fighter, so each
// round's winners vary without drawing from fightRand
const victoryOf = f => Math.floor(bgHash(stats.rounds * 37.3 + f.id * 5.7 + 0.5) * VICTORIES.length);
const BREATH = 2.4;   // Radians a second of a standing fighter's breath, about one breath in 2.6 s
// Slow-motion finish (optional, issue #90): the knockout that ends a round runs game time at a
// quarter for SLOWMO_HOLD s of real time, then eases back to full speed over SLOWMO_EASE s.
// Unless motion is reduced, the view also zooms in up to 1 + SLOWMO_ZOOM times toward the
// fighter knocked out, and back out as the slow motion ends.
const SLOWMO_HOLD = 0.8, SLOWMO_EASE = 0.4, SLOWMO_ZOOM = 0.4, SLOWMO_ZOOM_IN = 0.2;
let slowmoT = -1, slowmoOn = null, lastKO = null;   // slowmoT: real time since it began, -1 when off
// The world transform render() last drew with, in CSS pixels: screen = world * S * z + (x, y).
// A click is turned back into world units with it, zoom and screen shake included.
let view = { z: 1, x: 0, y: 0 };
// The slow motion takes the place of the knockout's hit stop: a hit stop counted in game time
// would last four times as long under it and hold the body still for most of it (issue #495)
function startSlowmo() { if (cfg.slowmo) { slowmoT = 0; slowmoOn = lastKO; freeze = 0; } }
// 1 while time is slow, easing to 0 as full speed comes back
function slowmoLevel() {
  if (slowmoT < 0) return 0;
  return slowmoT < SLOWMO_HOLD ? 1 : 1 - ease(clamp((slowmoT - SLOWMO_HOLD) / SLOWMO_EASE, 0, 1));
}
// The share of real time this frame runs as game time; moves the slow motion on by real seconds
function slowmoRate(real) {
  if (slowmoT < 0) return 1;
  const k = slowmoLevel();
  slowmoT += real;
  if (slowmoT >= SLOWMO_HOLD + SLOWMO_EASE) slowmoT = -1;
  return 1 - 0.75 * k;
}
// This frame's slow-motion zoom: the scale z and the screen point (cx, cy) it zooms about,
// which stays where it is on screen; null when there is none
function slowmoZoom() {
  if (slowmoT < 0 || cfg.reduceMotion) return null;
  const z = 1 + SLOWMO_ZOOM * ease(clamp(slowmoT / SLOWMO_ZOOM_IN, 0, 1)) * slowmoLevel();
  const f = slowmoOn, p = !f ? { x: worldW / 2, y: worldH / 2 } : f.rag ? f.rag.pts.hip : { x: f.x, y: groundY(f.z) };
  return { z, cx: clamp(p.x * S, 0, SW), cy: clamp(p.y * S, 0, SH) };
}
// Replaces the world transform with one zoomed in about the knocked-out fighter, which stays
// where it is on screen; (ox, oy) is the screen shake
function slowmoView(ox, oy) {
  const zm = viewZoom();
  if (!zm) return;
  const { z, cx, cy } = zm;
  view = { z, x: ox * z + cx * (1 - z), y: oy * z + cy * (1 - z) };
  ctx.setTransform(dpr * S * z, 0, 0, dpr * S * z, view.x * dpr, view.y * dpr);
}
const stats = { att: {}, hits: {}, whiff: 0, blocked: 0, shielded: 0, subs: 0, ko: 0, rounds: 0, throws: 0, launches: 0, combos: 0, splats: 0, clashes: 0, parries: 0, counters: 0, standoffs: 0, sfx: {} };
window.__stickmanBrawl = { seed: SEED, stats, cfg, MOVES, SUPER, MAGIC, NINJA, shots, fx, sfx, soundSetVolume, soundSetPaused, checkRound, update, pickMove, pickTarget,
  render: () => render(),
  get fighters() { return fighters; } };
Object.defineProperty(window.__stickmanBrawl, 'platforms', { get: () => ledges() });
window.__stickmanBrawl.groundY = groundY;

// ---------- Score board ----------
// Wins per side across rounds: per team in teams mode, per fighter number in free-for-all.
// Draws are not counted. The tally starts over when the fighter count or mode changes, since
// fighter numbers mean something else then; other settings keep it.
const score = { key: '', wins: [] };
window.__stickmanBrawl.score = score;
function scoreRound(n) {
  const key = cfg.mode + n;
  if (key !== score.key) { score.key = key; score.wins = new Array(cfg.mode === 'teams' ? 2 : n).fill(0); }
}
function scoreWin(w) { if (w) score.wins[cfg.mode === 'teams' ? w.team : w.id]++; }
// Sets ctx.font to the text font at size px, or smaller where the text would be wider than max
function fitFont(weight, px, text, max) {
  const font = n => weight + ' ' + n + 'px "Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
  ctx.font = font(px);
  const w = ctx.measureText(text).width;   // A test's stub canvas may give no number
  if (typeof w === 'number' && w > max) ctx.font = font(px * max / w);
}
// Draws the score line in the top left corner: "RED 5 : 3 BLUE" in teams mode, the top three
// fighters by wins ("#3 ×4  #1 ×2") in free-for-all. Text stays language-neutral.
function drawScore() {
  const parts = [];
  if (cfg.mode === 'teams') {
    parts.push([TEAM_NAME[0] + ' ' + score.wins[0], TEAM_COLOR[0]], [' : ', cfg.line], [score.wins[1] + ' ' + TEAM_NAME[1], TEAM_COLOR[1]]);
  } else {
    const top = score.wins.map((w, id) => ({ w, id })).filter(o => o.w > 0).sort((a, b) => b.w - a.w || a.id - b.id).slice(0, 3);
    for (const o of top) {
      if (parts.length) parts.push(['  ', null]);
      const f = fighters[o.id];
      parts.push([(f ? labelOf(f) : '#' + (o.id + 1)) + ' ×' + o.w, f ? colorOf(f) : cfg.line]);
    }
  }
  if (!parts.length) return;
  ctx.globalAlpha = 0.85;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  // Shrunk to fit between the margins on a narrow screen with long names (issue #249)
  fitFont('700', 14, parts.map(p => p[0]).join(''), worldW - 28);
  ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000';
  let x = 14;
  for (const [text, col] of parts) {
    if (col) { ctx.strokeText(text, x, 24); ctx.fillStyle = col; ctx.fillText(text, x, 24); }
    x += ctx.measureText(text).width;
  }
  ctx.globalAlpha = 1;
}

// ---------- Effects ----------
function spawnSparks(x, y, col, n, up, speed = 1) {
  for (let i = 0; i < n; i++) {
    const a = up ? fxRand(-Math.PI * 0.95, -Math.PI * 0.05) : fxRand(0, Math.PI * 2);
    const v = (up ? fxRand(20, 90) : fxRand(60, 200)) * speed;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col });
  }
}
// Ice sparks and the freeze sound at point H, as a frozen fighter's ice breaks
function shatterIce(H) { spawnSparks(H.x, H.y, ELEMENT.ice, 12); sfx('freeze', H.x); }
const addFx = o => { o.t = 0; fx.push(o); return o; };
function crack(x, y, kind, size) {
  // kind: 'ground' floor crack (squashed for perspective) | 'wall' radial wall crack
  const lines = [];
  const n = kind === 'ground' ? 7 : 8;
  for (let b = 0; b < n; b++) {
    let a = kind === 'ground' ? (b % 2 ? 0 : Math.PI) + fxRand(-0.9, 0.9) : fxRand(0, Math.PI * 2);
    let px = x, py = y;
    const pts = [[px, py]];
    for (let s = 0; s < 4; s++) {
      a += fxRand(-0.6, 0.6);
      const l = size * fxRand(0.2, 0.45);
      px += Math.cos(a) * l; py += Math.sin(a) * l * (kind === 'ground' ? 0.3 : 1);
      pts.push([px, py]);
    }
    lines.push(pts);
  }
  addFx({ type: 'crack', x, y, kind, size, lines, dur: 5 });
  if (kind === 'wall') sfx('wall', x);
}
function impact(x, y, big) {
  addFx({ type: 'ring', x, y, r0: 4, r1: big ? 70 : 34, dur: big ? 0.35 : 0.22, w: big ? 3 : 2 });
  spawnSparks(x, y, '#ffe28a', big ? 18 : 10, false, big ? 1.6 : 1);
  sfx(big ? 'hitBig' : 'hit', x);
  shake = Math.max(shake, big ? 9 : 4);
  hitStop(big ? 0.09 : 0.035);
  if (big) addFx({ type: 'focus', x, y, dur: 0.28 });
}
// Two strikes meeting in mid-air at Ha and Hb: neither lands, both fighters are knocked back
// off balance, and the meeting point bursts in white
function clash(a, b, Ha, Hb) {
  const M = mid(Ha, Hb);
  for (const f of [a, b]) {
    f.hitDone = true; f.chain = null; f.combo = 0; f.clearMove();
    f.setState('hit'); f.dur = CLASH_STAGGER; f.vx = -f.facing * 220;
    if (!f.aloft()) dust(f.x, groundY(f.z) - f.alt, 3, -f.facing, 0.8);
  }
  addFx({ type: 'ring', x: M.x, y: M.y, r0: 4, r1: 46, dur: 0.3, w: 3 });
  spawnSparks(M.x, M.y, '#ffffff', 16, false, 1.4);
  sfx('hitBig', M.x, 0.8);
  shake = Math.max(shake, 6); hitStop(0.08);
  stats.clashes++;
}
// Clashes and parries: two strikes that meet knock both fighters back for CLASH_STAGGER s; a
// block parries PARRY_CHANCE of the martial-arts strikes it meets, which leaves the attacker
// off balance for PARRY_STAGGER s while the blocker strikes back. Strikes meet when an enemy
// warned of one answers it with its own (warn, MEET_CHANCE)
const CLASH_DIST = 16, CLASH_STAGGER = 0.3, PARRY_CHANCE = 0.35, PARRY_STAGGER = 0.4;
// A ring-out (#622): a body a shove or charge knocks off its feet goes out flat, thrown up at
// RING_VA instead of 200 to 440, so it slides out toward the wall or off its ledge; the belt
// throw swings its body out in front at BELT_THROW's speeds
const RING_VA = 120, BELT_THROW = { vx: 420, va: 300 };
// A hit on a body in a pose whose hip is more than RISE_LOW under the flinch's (a dive's
// landing, a crouch) blends it into the flinch over FLINCH_RISE s (takeHit)
const RISE_LOW = 12, FLINCH_RISE = 0.1;
const MEET_CHANCE = 0.25;   // Share of martial-arts strikes an enemy warned of meets with a strike of its own (warn)
// How far a reeling fighter moving away at speed away slides in T s: it slows at slideDrag() (520
// a second each second, more in snow) (update()) until it stops
const SLIDE_DRAG = 520, SNOW_SLIDE = 1.5;   // Snow slows a slide this many times faster (#625)
const slideDrag = () => (weather === 'snow' ? SLIDE_DRAG * SNOW_SLIDE : SLIDE_DRAG);
const reelSlide = (away, T) => {
  const D = slideDrag();
  return Math.abs(away) / D < T ? away * Math.abs(away) / (2 * D) : away * T - D / 2 * T * T;
};
// Spacing: the chance a second, while a fighter waits with its target in reach, that it backs
// off into a standoff; how far from the target's depth it circles; the speed of the rush in
const STANDOFF_RATE = 0.7, STANDOFF_DZ = 18, RUSH_SPEED = 520;
// A cloud of smoke: a few grey balls that swell and fade
function puff(x, y, size) {
  const balls = [];
  for (let i = 0; i < 7; i++) balls.push({ dx: fxRand(-14, 14) * size, dy: fxRand(-20, 20) * size, r: fxRand(8, 15) * size });
  addFx({ type: 'puff', x, y, balls, dur: 0.5 });
}
// Dust kicked up from the floor at x, y: n flat puffs that drift out toward dir (0: both
// ways), swell and settle, drawn behind the fighters
function dust(x, y, n, dir = 0, size = 1) {
  const balls = [];
  for (let i = 0; i < n; i++) {
    const d = dir || (i % 2 ? 1 : -1);
    balls.push({ dx: fxRand(-4, 4) * size, vx: d * fxRand(25, 80) * size, vy: -fxRand(6, 18) * size, r: fxRand(3, 6) * size });
  }
  addFx({ type: 'dust', x, y, balls, dur: fxRand(0.45, 0.6) });
}
// n chips of wall or floor flung from x, y toward dir (0: both ways) that fall to the floor at
// fy, or onto a platform top they come down on, and stop there
function debris(x, y, n, dir, fy) {
  const bits = [];
  for (let i = 0; i < n; i++) {
    const vx = (dir || (i % 2 ? 1 : -1)) * fxRand(40, 220), vy = -fxRand(60, 260);
    bits.push({ vx, vy, tl: chipLand(x, y, vx, vy, fy), s: fxRand(1.5, 3.5), spin: fxRand(-12, 12) });
  }
  addFx({ type: 'debris', x, y, bits, dur: 0.9 });
}
const DEBRIS_G = 450;   // Half the pull on a chip, in world units a second per second
// fy: the floor under the quake, when it is on a platform at y
function quake(x, y, r, fy = y) {
  addFx({ type: 'ring', x, y, r0: 6, r1: r, dur: 0.4, w: 3, flat: true });
  crack(x, y, 'ground', r * 0.7);
  debris(x, y - 2, Math.round(r / 6), 0, fy);
  dust(x, y, 6, 0, r / 60);
  sfx('boom', x, r / 110);
  spawnSparks(x, y, 'rgba(210,210,210,0.75)', 22, true, 2);
  shake = Math.max(shake, 10);
}

// ---------- Sound ----------
// Every sound is synthesized from noise and oscillators, so nothing is loaded.
// The AudioContext is created on the first sound played while sound is on.
const MAX_VOICES = 6, SFX_GAP = 0.04;      // sounds at once; seconds between two of one kind
// Knockout and win sounds have priority (issue #473): they skip the gap, and at the cap
// they take the voice of the oldest minor sound, so no knockout or round end is silent.
const SFX_MAJOR = { ko: true, win: true };
const snd = { ac: null, master: null, noise: null, voices: [], last: {} };
function soundContext() {
  if (snd.ac) return snd.ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { snd.ac = new AC(); } catch (e) { return null; }
  snd.master = snd.ac.createGain();
  snd.master.gain.value = cfg.volume;
  // A limiter after the master, so several loud sounds at once do not clip
  const lim = snd.ac.createDynamicsCompressor();
  lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12;
  lim.attack.value = 0.002; lim.release.value = 0.2;
  snd.master.connect(lim);
  lim.connect(snd.ac.destination);
  const n = Math.floor(snd.ac.sampleRate * 0.5);
  snd.noise = snd.ac.createBuffer(1, n, snd.ac.sampleRate);
  const d = snd.noise.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = sndRand(-1, 1);
  return snd.ac;
}
// A gain that rises to peak in 5 ms and decays to silence by t + dur.
function envGain(ac, out, t, peak, dur) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out);
  return g;
}
// An oscillator gliding from f0 to f1 Hz.
function tone(ac, out, t, type, f0, f1, dur, peak) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(envGain(ac, out, t, peak, dur));
  o.start(t); o.stop(t + dur + 0.02);
}
// White noise through a filter whose frequency glides from f0 to f1 Hz.
function noise(ac, out, t, filter, f0, f1, dur, peak, q = 1) {
  const s = ac.createBufferSource();
  s.buffer = snd.noise;
  const f = ac.createBiquadFilter();
  f.type = filter; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  s.connect(f); f.connect(envGain(ac, out, t, peak, dur));
  s.start(t, sndRand(0, 0.2)); s.stop(t + dur + 0.02);
}
// Each recipe plays one sound at time t and returns how long it lasts.
// s scales loudness (0.3 to 1.6); v is a small random detune, so repeats differ.
const SFX = {
  hit: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 1800 * v, 1500 * v, 0.06, 0.4 * s, 1.2); tone(ac, o, t, 'sine', 160 * v, 70 * v, 0.09, 0.5 * s); return 0.1; },
  hitBig: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 1200 * v, 800 * v, 0.12, 0.55 * s, 1); tone(ac, o, t, 'sine', 120 * v, 45 * v, 0.18, 0.7 * s); return 0.2; },
  block: (ac, o, t, s, v) => { noise(ac, o, t, 'highpass', 2500 * v, 2500 * v, 0.04, 0.25 * s); tone(ac, o, t, 'triangle', 900 * v, 700 * v, 0.03, 0.2 * s); return 0.05; },
  whiff: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 600 * v, 2000 * v, 0.15, 0.12 * s, 2); return 0.16; },
  boom: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 90 * v, 35 * v, 0.4, 0.6 * s); noise(ac, o, t, 'lowpass', 400 * v, 150 * v, 0.35, 0.4 * s); return 0.4; },
  wall: (ac, o, t, s, v) => { noise(ac, o, t, 'lowpass', 1500 * v, 400 * v, 0.3, 0.5 * s); tone(ac, o, t, 'square', 70 * v, 50 * v, 0.2, 0.1 * s); return 0.3; },
  ko: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 110 * v, 30 * v, 0.45, 0.75 * s); noise(ac, o, t, 'lowpass', 600 * v, 200 * v, 0.2, 0.25 * s); return 0.45; },
  charge: (ac, o, t, s, v) => { tone(ac, o, t, 'triangle', 200 * v, 800 * v, 0.5, 0.1 * s); return 0.5; },
  fire: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 3000 * v, 500 * v, 0.25, 0.35 * s); tone(ac, o, t, 'sine', 300 * v, 80 * v, 0.2, 0.4 * s); return 0.25; },
  step: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 900 * v, 900 * v, 0.025, 0.1 * s, 1.5); return 0.03; },
  zap: (ac, o, t, s, v) => { noise(ac, o, t, 'highpass', 5000 * v, 1200 * v, 0.35, 0.5 * s); tone(ac, o, t, 'square', 1400 * v, 90 * v, 0.2, 0.12 * s); return 0.35; },
  freeze: (ac, o, t, s, v) => { tone(ac, o, t, 'triangle', 2600 * v, 1700 * v, 0.14, 0.18 * s); noise(ac, o, t, 'highpass', 6000 * v, 4000 * v, 0.12, 0.2 * s); return 0.14; },
  toss: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 4500 * v, 2500 * v, 0.09, 0.2 * s, 3); return 0.1; },
  poof: (ac, o, t, s, v) => { noise(ac, o, t, 'lowpass', 1400 * v, 250 * v, 0.3, 0.45 * s); return 0.3; },
  shield: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 520 * v, 880 * v, 0.22, 0.25 * s); tone(ac, o, t, 'triangle', 1040 * v, 1760 * v, 0.18, 0.08 * s); return 0.22; },
  win: (ac, o, t, s) => { [523, 659, 784].forEach((f, i) => tone(ac, o, t + i * 0.13, 'triangle', f, f, 0.12, 0.2 * s)); return 0.4; },
};
// Plays a sound of the given kind, panned to world x; false if it did not start.
function sfx(kind, x, strength = 1) {
  if (!cfg.sound || !SFX[kind]) return false;
  const ac = soundContext();
  // A suspended context (a browser before the first click) has its clock stopped: a sound
  // scheduled now would wait and play with every other one at once when it resumes.
  if (!ac || ac.state !== 'running') return false;
  const t = ac.currentTime;
  const major = SFX_MAJOR[kind];
  if (!major && t - (snd.last[kind] ?? -1) < SFX_GAP) return false;
  snd.voices = snd.voices.filter(v => v.end > t);
  if (snd.voices.length >= MAX_VOICES) {
    if (!major) return false;
    // Cuts the oldest minor sound off; with none, plays over the cap (the limiter holds it)
    const i = snd.voices.findIndex(v => !SFX_MAJOR[v.kind]);
    if (i >= 0) snd.voices.splice(i, 1)[0].out.disconnect();
  }
  // Each sound plays through a node of its own, so a major sound can cut it off
  let out;
  if (ac.createStereoPanner) {
    out = ac.createStereoPanner();
    out.pan.value = x === undefined || !worldW ? 0 : clamp(x / worldW * 2 - 1, -1, 1) * 0.6;
  } else out = ac.createGain();
  out.connect(snd.master);
  const dur = SFX[kind](ac, out, t, clamp(strength, 0.3, 1.6), sndRand(0.94, 1.06));
  snd.last[kind] = t; snd.voices.push({ end: t + dur, kind, out });
  stats.sfx[kind] = (stats.sfx[kind] || 0) + 1;
  return true;
}
function soundSetVolume() { if (snd.master) snd.master.gain.value = cfg.volume; }
// Suspends the context while the wallpaper is paused or sound is off, so it does not
// keep processing silence for hours; resumes it otherwise.
function soundSetPaused(v) {
  if (!snd.ac) return;
  const p = v || !cfg.sound ? snd.ac.suspend() : snd.ac.resume();
  if (p && p.catch) p.catch(() => {});
}

// ---------- ragdoll ----------
const BONES = [['hip', 'sh'], ['sh', 'head'], ['sh', 'eB'], ['eB', 'hB'], ['sh', 'eF'], ['eF', 'hF'],
  ['hip', 'kB'], ['kB', 'fB'], ['hip', 'kF'], ['kF', 'fF'], ['hip', 'head']];
const RAG_H = 1 / 120;
const UPPER = { head: 1, sh: 1, eB: 0.9, hB: 0.9, eF: 0.9, hF: 0.9, hip: 0.6, kB: 0.35, kF: 0.35, fB: 0.2, fF: 0.2 };
function makeRag(J, vx, vy) {
  const pts = {};
  for (const k in J) {
    const f = UPPER[k];
    pts[k] = { x: J[k].x, y: J[k].y, px: J[k].x - vx * f * RAG_H, py: J[k].y - vy * f * RAG_H };
  }
  const bones = BONES.map(([a, b]) => [a, b, Math.hypot(J[a].x - J[b].x, J[a].y - J[b].y)]);
  return { pts, bones, acc: 0, age: 0 };
}
// The points a ragdoll is drawn at: each moved on by the share of a step its clock has run
// past the last one, at the speed of that step. A ragdoll steps every RAG_H s of game time,
// so in slow motion or at a low Speed a frame often holds no step, and drawing the points as
// they are would hold the body still for several frames at a time (issue #495).
function ragView(r) {
  const a = r.acc / RAG_H, p = r.pts, v = r.view || (r.view = {});
  for (const k in p) {
    const o = p[k], q = v[k] || (v[k] = { x: 0, y: 0 });
    q.x = o.x + (o.x - o.px) * a; q.y = o.y + (o.y - o.py) * a;
  }
  return v;
}
function stepRag(r, gy) {
  const p = r.pts;
  for (const k in p) {
    const o = p[k];
    const vx = (o.x - o.px) * 0.998, vy = (o.y - o.py) * 0.998;
    o.px = o.x; o.py = o.y;
    o.sx = o.x; o.sy = o.y;                      // Place before this step, for platforms
    o.x += vx; o.y += vy + 900 * RAG_H * RAG_H;
  }
  for (let it = 0; it < 6; it++) {
    for (const [a, b, len] of r.bones) {
      const A = p[a], B = p[b];
      let dx = B.x - A.x, dy = B.y - A.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const k = (d - len) / d * 0.5;
      dx *= k; dy *= k;
      A.x += dx; A.y += dy; B.x -= dx; B.y -= dy;
    }
    for (const k in p) {
      const o = p[k];
      const fl = gy - (k === 'head' ? L.head : 1.5);
      if (o.y > fl) {
        const vy = o.y - o.py, vx = o.x - o.px;
        o.y = fl; o.py = fl + vy * 0.3; o.px = o.x - vx * 0.75;
      }
      ragPlatform(o, k);
      // The head is drawn as a circle round its point, so it stops its radius short (issue #265)
      const m = k === 'head' ? L.head : 4;
      if (o.y < m) { const vy = o.y - o.py; o.y = m; o.py = m + vy * 0.5; }
      if (o.x < m || o.x > worldW - m) {
        const vx = o.x - o.px, w = o.x < m ? m : worldW - m;
        o.x = w; o.px = w + vx * 0.5;          // Bounce off the wall
      }
    }
    ragCorners(r);
  }
  // The fastest point's speed, so a body still moving is not stopped
  let v = 0;
  for (const k in p) v = Math.max(v, Math.abs(p[k].x - p[k].px) + Math.abs(p[k].y - p[k].py));
  r.v = v / RAG_H;
}

// ---------- Hit detection ----------
function segDist(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy;
  const t = l ? clamp(((px - a.x) * vx + (py - a.y) * vy) / l, 0, 1) : 0;
  return Math.hypot(px - a.x - vx * t, py - a.y - vy * t);
}
// Where a straight line from O in unit direction d at depth z ends: at the screen edge, the
// floor (ground) or the first platform top it comes down onto (with margin m, see firstHitDown)
function lineEnd(O, d, z, m = 0) {
  let tt = d.x > 0 ? (worldW - O.x) / d.x : -O.x / d.x, ground = false;
  const gy = groundY(z);
  if (d.y > 0.01) { const tg = (gy - O.y) / d.y; if (tg < tt) { tt = tg; ground = true; } }
  if (d.y < -0.01) tt = Math.min(tt, -O.y / d.y);
  let E = { x: O.x + d.x * tt, y: O.y + d.y * tt };
  // A beam or shot coming down stops at the first platform top it meets (issue #217)
  const lh = firstHitDown(O, E, m);
  if (lh) { E = { x: lh.x, y: lh.y }; ground = false; }
  return { E, ground };
}
// The path of shot s, from where it is to where it bursts, as a segment for warn()
function shotPath(s) {
  const v = Math.hypot(s.vx, s.vy) || 1, O = { x: s.x, y: s.y };
  return { O, E: lineEnd(O, { x: s.vx / v, y: s.vy / v }, s.z).E };
}
// The parts of a body a hit lands on: a joint (a circle round it) or a bone between two joints,
// with its radius, in the order hitTest tries them: the head, the body, the legs
const HIT_SHAPES = [['head', 'head', null, L.head + 3], ['body', 'hip', 'sh', 7],
  ['leg', 'hip', 'kF', 5.5], ['leg', 'hip', 'kB', 5.5], ['leg', 'kF', 'fF', 4.5], ['leg', 'kB', 'fB', 4.5]];
const shapeDist = (x, y, J, [, a, b]) => b ? segDist(x, y, J[a], J[b]) : Math.hypot(x - J[a].x, y - J[a].y);
function hitTest(P0, P1, J, pad = 0) {
  for (let i = 0; i <= 4; i++) {
    const u = i / 4, x = P0.x + (P1.x - P0.x) * u, y = P0.y + (P1.y - P0.y) * u;
    for (const s of HIT_SHAPES) if (shapeDist(x, y, J, s) < s[3] + pad) return s[0];
  }
  return null;
}
// The distance between the segments a-b and c-d: 0 where they cross
function segSegDist(a, b, c, d) {
  const cr = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return 0;
  return Math.min(segDist(a.x, a.y, c, d), segDist(b.x, b.y, c, d), segDist(c.x, c.y, a, b), segDist(d.x, d.y, a, b));
}
// Whether something flying straight from O to E, hitting with pad as hitTest does, passes through
// the body with joints J
function pathHits(O, E, J, pad = 0) {
  return HIT_SHAPES.some(([, a, b, r]) => (b ? segSegDist(O, E, J[a], J[b]) : segDist(J[a].x, J[a].y, O, E)) < r + pad);
}

// ---------- Reach (#626) ----------
// Where each move can hit, in one place next to the hit code, which reads the same numbers from
// here: change one and both change. Two questions are kept apart:
//   reachable(me, m, t): can m hit t once me has walked in to the distance m.range asks for and to
//     t's depth? Everything walking does not change: heights, surfaces, a beam or shot that would
//     come down on a ledge first, a bolt stopped by a ledge over t, a slam that would land on a
//     ledge, a dive with no room to jump. pickMove picks only reachable specials; updIdle waits on
//     a queued move that is not, then picks again (reachT).
//   inReach(me, m, t): does m started now hit t? Reachable, t within m.range, within the move's
//     depth and its height band where it has one.
// Each entry of REACH: depth, how far in depth it hits (a homing move steers its depth, a teleport
// appears at the target's); alt, the band above and below its own height it hits in, for moves
// that hit at their own height; fits(me, t), what else it needs; parts, the joints warn() measures
// its line or flight against; and the numbers of its hit code. tests/reach-grid.test.mjs runs every
// move over a grid of cells and checks that inReach agrees with where it lands.
const SHOT_PARTS = ['head', 'sh', 'hip', 'kF', 'kB', 'fF', 'fB'];
const WARN_PAD = 25;   // How far from a beam's line or a shot's flight a body still reacts to it
// The move each kind of shot is thrown with (castShot); an energy blast's shots have no kind
const SHOT_MOVE = { fire: 'fireball', ice: 'ice', star: 'shuriken', boomerang: 'boomerang' };
const REACH = {
  // sweepHit's depth, and the height a strike lands at: a body more than 35 above or below is
  // out of reach of a fist or foot swung at its own height (#536). One band for picking,
  // warning, chaining, a clash and the hit itself (sweepHit), which before #626 alone took any
  // body the fist met: the feet of a fighter jumping over, a few hits in a hundred, which no
  // strike is picked or warned for
  strike: { depth: 16, alt: 35 },
  // checkHit's grab: within 14 in depth and 30 in height. A warning of a throw reaches as far
  // (#626), where it took the strikes' 16 and 35 before
  grab: { depth: 14, alt: 30 },
  // The punches land on the nearest body in front, within reach, then the finisher's (frontEnemy,
  // 45 above or below): picked as far, where the pick took 35 before #626
  barrage: { depth: 16, alt: 45, reach: 48, fin: 56 },
  // It jumps at jump after delay, drifting forward at drift, and lands on the nearest body in
  // front within reach and within band of its height as it rises: from 70 below, as its hit has
  // always landed. The pick kept to 35 below before #626 (#393), short of where it lands
  rising: { depth: 16, band: 70, reach: 46, jump: 720, drift: 150, delay: 0.1, fits: risingFits },
  // The real fighter rushes in to stop short of its target and strikes it only, within reach and
  // 45 above or below, as u_clones has it (#345, #382, #415): picked as far, 35 before #626
  clones: { depth: 16, alt: 45, reach: 60, stop: 26, only: true, fits: clonesFit },
  // Jumps at jump, drifting toward the target at carry of its distance (at most drift), until rising
  // slower than turn or cap above where it started; then dives at speed, aimed aimUp above the
  // target's feet at minA to maxA down, turning at most turnRate toward its body, its foot hitting with pad
  dive: { homing: true, depth: 16, jump: 660, turn: 120, cap: 230, speed: 860, drift: 260, carry: 0.6, aimUp: 30,
    minA: 0.3, maxA: 1.25, turnRate: 2.5, pad: 8, fits: diveFits },
  // Jumps at jump, carried forward at carry times the distance (at most maxVx), turns down at the
  // top (after at least up seconds, or after airDelay in the air) and comes down at fall, keeping
  // keep of its speed; the shockwave runs radius along the surface it lands on, up to height above it
  slam: { depth: 50, height: 40, radius: 150, jump: 720, carry: 1.1, maxVx: 320, up: 0.25, airDelay: 0.12,
    fall: 1300, keep: 0.2, fits: slamFits },
  // It appears next to the target, at its height and depth, and strikes (TELEPORT_FOLLOW)
  teleport: { homing: true },
  // The leap kicks homing in on the target, from the wall it ran up
  wallrun: { homing: true, depth: 16 },
  // The beam's half width (it flickers by 1.8 either way) and margin, and the shooter's recoil
  beam: { depth: 22, width: 11, margin: 8, recoil: 25, graze: 0, parts: ['head', 'sh', 'hip'], fits: beamFits },
  // The bolt falls where the target will be lead seconds on, at its depth, and hits within radius
  // and depth of that point
  lightning: { homing: true, depth: 20, lead: 0.25, radius: 24, fits: boltFits },
  // Shots: each aim is a throwing pose, the hand it leaves (null for both hands) and a turn off the
  // aim at the target's body; spread, the random turn; pad, hitTest's pad; graze, see shotsFit
  fireball: { depth: 16, graze: 2, pad: 7, spread: 0.05, aims: [[CHARGE, null, 0]], parts: SHOT_PARTS, fits: shotsFit },
  ice: { depth: 16, graze: 2, pad: 4, spread: 0.04, aims: [[FLING, 'hF', 0]], parts: SHOT_PARTS, fits: shotsFit },
  shuriken: { depth: 16, graze: 2, pad: 4, spread: 0.02, aims: [[FLING, 'hF', -0.16], [FLING, 'hF', 0], [FLING, 'hF', 0.16]], parts: SHOT_PARTS, fits: shotsFit },
  blast: { depth: 16, graze: 2, volley: true, pad: 4, spread: 0.12, aims: [[P({ aF: 1.6, eF: 0, t: 0.25 }), 'hF', 0], [P({ aB: 1.6, eB: 0, t: 0.3 }), 'hB', 0]],
    parts: SHOT_PARTS, fits: shotsFit },
  // Its outbound flight slows to a stop after half its speed (see steerBoomerang), so it reaches no
  // farther; the way back retraces it
  boomerang: { depth: 16, graze: 2, pad: 4, spread: 0.02, aims: [[FLING, 'hF', 0]], parts: SHOT_PARTS, fits: shotsFit, out: () => BOOMERANG.speed / 2 },
};
// The turns across a volley's spread its reach model tries, as shares of the spread
const VOLLEY = Array.from({ length: 25 }, (_, i) => i / 12 - 1);
// The joints of a pose that never changes, worked out once
const FK = new Map();
function fkOf(pose) {
  if (!FK.has(pose)) FK.set(pose, fk(pose));
  return FK.get(pose);
}
// Where joint k of pose is (both hands' middle for null) for fighter f where it stands, facing
// dir: the hand a shot leaves, as the reach model takes it. An energy blast fires from here, with
// its pose set to the aim's in the step it fires, so its hand is drawn there too (#626).
function poseJoint(f, pose, k, dir = f.facing) {
  const J = fkOf(pose), h = k ? J[k] : mid(J.hF, J.hB);
  return { x: f.x + dir * h.x, y: groundY(f.z) - f.alt + h.y };
}
// The reach of move m
function reachOf(m) {
  return m.type ? REACH[m.type] || {} : m.grab ? REACH.grab : REACH.strike;
}
// Whether a height difference d is inside reach R's band, when it has one
const inBand = (R, d) => R.alt === undefined || Math.abs(d) < R.alt;
function reachable(me, m, t) {
  // Remembered per fighter and move while nothing it reads has changed: pickMove asks for every
  // special, and updIdle asks every step for the move it has queued
  let memo = REACH_MEMO.get(me);
  if (!memo) REACH_MEMO.set(me, memo = new Map());
  const key = [me.x, me.z, me.alt, me.va, me.vx, me.facing, t.x, t.z, t.alt, t.va, t.vx, t.hover, worldW, cfg.platforms, ledgeGen].join(), c = memo.get(m);
  if (c && c.t === t && c.key === key && c.mw === me.W && c.tw === t.W) return c.v;
  const R = reachOf(m), v = inBand(R, altSeen(me, t) - me.alt) && (!R.fits || R.fits(me, t, R));
  memo.set(m, { t, key, mw: me.W, tw: t.W, v });
  return v;
}
const REACH_MEMO = new WeakMap();
function inReach(me, m, t) {
  const R = reachOf(m), dist = Math.abs(t.x - me.x);
  return dist >= m.range[0] && dist <= m.range[1] && (R.homing || Math.abs(t.z - me.z) <= R.depth) &&
    inBand(R, t.alt - me.alt) && reachable(me, m, t);
}
// The rising uppercut: from band below it up to its rise plus band above, not so high that its drift
// carries it past the target before it rises there. Its rise stops at the jump ceiling.
function risingFits(me, t, R) {
  const d = t.alt - me.alt, rise = Math.min(R.jump * R.jump / (2 * G), maxAlt(me.z) - me.alt);
  if (d < -R.band || d > rise + R.band) return false;
  const h = d - R.band, tau = h > 0 ? (R.jump - Math.sqrt(Math.max(0, R.jump * R.jump - 2 * G * h))) / G : 0;
  return Math.abs(t.x - me.x) - R.drift * tau >= -6;
}
// The dive: from a ledge at the jump ceiling (large figure sizes) there is no room to jump, and it
// lands at once (#498). It dives down at the target and stops when it would steer upward (#215),
// so the target's body must be below where the jump tops out (#339).
function diveFits(me, t, R) {
  if (!me.aloft() && me.surfaceAlt() >= maxAlt(me.z) - 1) return false;
  if (!t.W) return true;
  const air = me.aloft(), va = air ? Math.max(me.va, R.turn) : R.jump, base = air ? me.alt : me.surfaceAlt();
  const top = Math.min(base + (va * va - R.turn * R.turn) / (2 * G), base + R.cap, maxAlt(me.z));
  // Where the dive starts, seen at t's depth, which it homes in on: the jump drifts toward t
  const f = sgn(t.x - me.x) || me.facing, rise = air ? 0 : (va - R.turn) / G;
  let P = { x: me.x + f * Math.min(R.drift, Math.abs(t.x - me.x) * R.carry) * rise, y: groundY(t.z) - top };
  // Its flight, as u_dive steers it: aimed at a point above t's feet, then turning at most turnRate
  // toward t's body. It misses once it would steer upward (#215), and lands on the first surface it
  // comes down onto. Its foot, held out ahead, sweeps through t with pad, as sweepHit does.
  const c = mid(t.W.sh, t.W.hip), dt = 1 / 60;
  let a = clamp(Math.atan2(groundY(t.z) - t.alt - R.aimUp - P.y, Math.abs(t.x - P.x)), R.minA, R.maxA);
  const pose = clonePose(DIVE);
  pose.lF = Math.PI / 2 - a + 0.15;
  const J = fk(pose), from = mid(J.hip, J.fF), foot = { x: J.fF.x - from.x, y: J.fF.y - from.y };
  P = { x: P.x + f * from.x, y: P.y + from.y };
  let F0 = null;
  for (let k = 0; k < 2.5 / dt; k++) {
    const want = Math.atan2(c.y - P.y, Math.abs(c.x - P.x));
    a += clamp(want - a, -R.turnRate * dt, R.turnRate * dt);
    if (a < 0) return false;
    const Q = { x: P.x + f * Math.cos(a) * R.speed * dt, y: P.y + Math.sin(a) * R.speed * dt };
    // Its feet come down on a ledge top or the floor
    const feet = p => ({ x: p.x - f * from.x, y: p.y - from.y });
    if (firstHitDown(feet(P), feet(Q)) || feet(Q).y >= groundY(t.z)) return false;
    P = Q;
    const F = { x: P.x + f * foot.x, y: P.y + foot.y };
    if (pathHits(F0 || F, F, t.W, R.pad)) return true;
    F0 = F;
  }
  return false;
}
// The slam: where it comes down, and whether the shockwave there reaches t (see u_slam). From the
// floor or a ledge it jumps toward t and comes down from the top of the jump, onto the first
// surface under it, a ledge over where it started included; in the air it comes down where it is.
// The shockwave skips anyone more than height above that surface, now or when it lands (#539).
function slamFits(me, t, R) {
  const f = sgn(t.x - me.x) || me.facing, air = me.aloft();
  let x = me.x, top = me.alt, T;
  if (air) T = R.airDelay + (me.alt - me.surfaceAlt()) / R.fall;
  else {
    const vx = Math.min(Math.abs(t.x - me.x) * R.carry, R.maxVx);
    // The top of the jump, or the jump ceiling it stops at, and when it gets there
    top = Math.min(me.alt + R.jump * R.jump / (2 * G), maxAlt(me.z));
    const up = Math.max(R.up, (R.jump - Math.sqrt(Math.max(0, R.jump * R.jump - 2 * G * (top - me.alt)))) / G);
    const down = (top - me.surfaceAlt()) / R.fall;
    x = me.x + f * vx * (up + R.keep * down); T = up + down;
  }
  x = placeOn(FLOOR, x);
  const s = surfaceUnder(x, me.z, groundY(me.z) - top);
  // Height above the slammed surface, as u_slam measures it
  const h0 = isFloor(s) ? t.alt : topY(s, t.z) - (groundY(t.z) - t.alt);
  // A target in the air falls meanwhile; one held up does not
  const hT = t.hover || h0 <= 0.5 ? h0 : h0 + t.va * T - G * T * T / 2;
  if (h0 > R.height || hT > R.height || h0 < -1) return false;
  if (isFloor(s) ? t.surfaceAlt() > 0 : !fits(s, t.x)) return false;
  return Math.abs(t.x - x) <= R.radius;
}
// The shadow clones: the rush stops short of t, or at the end of the caster's ledge (#345), and
// strikes only from within reach
function clonesFit(me, t, R) {
  const f = sgn(t.x - me.x) || me.facing;
  return Math.abs(t.x - placeOn(surfaceOf(me), t.x - f * R.stop)) < R.reach;
}
// The bolt falls where t will be and stops at the highest surface over that point, so it does not
// reach t under a ledge (#174, #421)
function boltFits(me, t, R) {
  const x = placeOn(FLOOR, t.x + t.vx * R.lead);
  return Math.abs(t.x - x) <= R.radius && groundY(t.z) - t.alt <= topY(surfaceUnder(x, t.z, -Infinity), t.z) + 0.5;
}
// The beam: its line, aimed from the hands at t's body as the charge ends, passes within its half
// width and margin of t's head, shoulders or hips: as it starts, from the hands still in the charge
// pose while the beam is a quarter of its width; once the arms point along the aim, after its first
// 0.1 s of recoil; or at the end of the recoil, which pushes the shooter back along its surface. It
// ends at the first ledge top it comes down onto (#217), the shooter's own included (#387); one
// that comes down within graze of a ledge's end stops there too, as good as grazing its corner.
function beamFits(me, t, R) {
  if (!me.W || !t.W) return true;
  const f = sgn(t.x - me.x) || me.facing, feet = groundY(me.z) - me.alt, s = surfaceOf(me);
  const hands = (J, x) => ({ x: x + f * (J.hF.x + J.hB.x) / 2, y: feet + (J.hF.y + J.hB.y) / 2 });
  const charge = fkOf(CHARGE), aim = me.beamAim(t, hands(charge, me.x)), fire = clonePose(FIRE), d = { x: f * Math.cos(aim), y: Math.sin(aim) };
  fire.aF = 1.57 - aim; fire.aB = 1.52 - aim;
  const J = fk(fire);
  const lines = [[charge, me.x, R.width / 4], [J, placeOn(s, me.x - f * R.recoil * 0.1), R.width], [J, placeOn(s, me.x - f * R.recoil * BEAM_FIRE), R.width]];
  return lines.some(([P, x, w]) => {
    const O = hands(P, x), E = lineEnd(O, d, me.z, R.graze).E;
    return R.parts.some(k => segDist(t.W[k].x, t.W[k].y, O, E) < w + R.margin);
  });
}
// Shots: some shot, from its throwing hand along its aim at t's body (castShot), flies through
// t's body before it bursts on the floor, a ledge top (#217, #420) or the screen's edge, or before
// it turns back. One that comes down within graze of a ledge's end may pass it. A volley of many
// shots, each turned at random by up to spread either way, is taken across its spread.
function shotsFit(me, t, R) {
  if (!t.W) return true;
  const f = sgn(t.x - me.x) || me.facing, c = mid(t.W.sh, t.W.hip);
  return R.aims.some(([pose, hand, off]) => (R.volley ? VOLLEY : [0]).some(k => {
    const O = poseJoint(me, pose, hand, f);
    const a = clamp(Math.atan2(c.y - O.y, Math.abs(c.x - O.x) + 1) + off + k * R.spread, -1, 1.1);
    let E = lineEnd(O, { x: f * Math.cos(a), y: Math.sin(a) }, me.z, -R.graze).E;
    const len = Math.hypot(E.x - O.x, E.y - O.y), out = R.out ? R.out() : Infinity;
    if (len > out) E = { x: O.x + (E.x - O.x) * out / len, y: O.y + (E.y - O.y) * out / len };
    return pathHits(O, E, t.W, R.pad);
  }));
}

function pickTarget(me) {
  const forced = ruleTarget(me); if (forced !== undefined) return forced;
  let best = null, bs = Infinity;
  for (const e of fighters) {
    if (!e.alive || !isEnemy(me, e)) continue;
    // Opponents already targeted by many fighters score lower, so big crowds split into several fights instead of one pile.
    let crowd = 0;
    for (const o of fighters) if (o !== me && o.alive && o.target === e) crowd++;
    const s = crowd * 30 + Math.abs(e.x - me.x) + Math.abs(e.z - me.z) * 2 + (e.hittable ? 0 : 80) +
      (e === me.target ? -20 : 0) + rand(0, 40);
    if (s < bs) { bs = s; best = e; }
  }
  return best;
}
// The target's altitude seen from me's depth: its height above the surface it stands on or
// would land on, plus that surface's altitude at me's depth. A ledge top is at one screen height
// at every depth, so two fighters on one ledge are level whatever their depths (#350).
function altSeen(me, t) {
  return platformAlt(t.x, t.z, groundY(t.z) - t.alt) > 0 ? t.alt + me.z - t.z : t.alt;
}
function pickMove(me, t, dist) {
  let items = [];
  // Height is measured from the surface the fighter stands on, so a ledge is not the air
  const tAir = t && altSeen(me, t) - me.surfaceAlt() > 50, meAir = me.aloft();
  for (const m of MOVES) {
    if (!cfg.styles[m.style] || meAir) continue;
    items.push([m, m.w * (tAir ? 0.15 : 1)]);
  }
  for (const m of SPECIALS) {
    if (!cfg.styles[m.style] || m.reactive || (meAir && !m.air) || (t && !reachable(me, m, t))) continue;
    if (m.needWall && Math.min(me.x, worldW - me.x) > 320) continue;
    items.push([m, m.w * 1.6 * (tAir && m.antiAir ? 3 : 1) * musicSpecial()]);
  }
  // Every special of the styles that are on ruled out for this target, as from a ledge over it:
  // still one of those specials rather than a move of a style that is off (#459). On the ground it
  // waits to start until the fighter has moved to where it fits (see updIdle). Not in the air,
  // where it would start at once: the martial-arts moves below are never started there, so the
  // fighter waits instead (#338)
  if (!items.length && !meAir) {
    for (const m of SPECIALS) {
      if (!cfg.styles[m.style] || m.reactive) continue;
      if (m.needWall && Math.min(me.x, worldW - me.x) > 320) continue;
      items.push([m, m.w]);
    }
  }
  // Every style turned off: fight with all the martial-arts moves rather than stand still (see README)
  if (!items.length) for (const m of MOVES) items.push([m, m.w]);
  // Given a distance, only the moves that reach it, when any of them does
  if (dist !== undefined) {
    const near = items.filter(([m]) => dist >= m.range[0] && dist <= m.range[1]);
    if (near.length) items = near;
  }
  let r = rand(0, items.reduce((s, it) => s + it[1], 0));
  for (const [m, w] of items) { r -= w; if (r <= 0) return m; }
  return items[items.length - 1][0];
}

// ---------- Music ----------
// "React to music": Wallpaper Engine hands the listener about 30 frames a second of 128 levels
// (64 left, 64 right, low to high frequency). A smoothed level and bass beats (low bins well
// above their running average) shorten the wait between moves and favor specials for a moment;
// they never change game speed. Silence, or no frames for 3 s, brings everything back to normal.
const music = { level: 0, avg: 0, beat: 0, hold: 0, t: 0, glow: musicGlow };
function musicReset() { music.level = 0; music.avg = 0; music.beat = 0; music.hold = 0; }
function musicListener(a) {
  if (!cfg.audio || !a || !a.length) return;
  let bass = 0, all = 0;
  const half = a.length >> 1;
  for (let i = 0; i < a.length; i++) { const v = Math.min(1, +a[i] || 0); all += v; if (i % half < 6) bass += v; }
  bass /= 12; all /= a.length;
  music.level += (Math.min(1, all * 2) - music.level) * 0.1;
  music.beat *= 0.88; music.hold--;
  if (bass > 0.15 && bass > music.avg * 1.5 + 0.05 && music.hold <= 0) { music.beat = 1; music.hold = 6; }
  music.avg += (bass - music.avg) * 0.05;
  if (music.level < 0.002) music.level = 0;
  if (music.beat < 0.01) music.beat = 0;
  if (music.avg < 0.002) music.avg = 0;
  music.t = performance.now();
}
// How strongly the music drives the fight now, 0 to 1 (0 when the setting is off)
function musicDrive(beatOnly) {
  if (!cfg.audio || !cfg.audioStrength) return 0;
  if (performance.now() - music.t > 3000) musicReset();
  return cfg.audioStrength * Math.min(1, music.beat + (beatOnly ? 0 : music.level * 1.5));
}
const musicDelay = () => 1 / (1 + 2 * musicDrive());          // Scales the wait after a move
const musicTempo = () => 1 + 2 * musicDrive();                // How fast that wait runs out
const musicSpecial = () => 1 + 2 * musicDrive();              // Extra weight for specials
function musicGlow() { return cfg.reduceMotion ? 0 : musicDrive(true); }
// A shadowBlur of px device pixels as at 1280 x 720, dpr 1 and figure size 100% (a world scale
// of 4/3), scaled with the world: canvas blur is in device pixels and does not follow the
// transform, so a fixed one shrank against the figure on a high-DPI, larger or zoomed screen (issue #545)
const glowBlur = px => px * 0.75 * dpr * S * view.z;
// Clips the canvas, until the next restore(), from its top left corner to the whole device pixel
// past the world point (x, y) grown by pad (what is drawn reaches past the points it is given: a
// line's half width, an arc's radius) and by how far a glow of glowBlur(px) spreads; (x, y) is
// the bottom right corner of what is drawn. Chrome draws a shadow under a compositing mode other
// than source-over (glowOp) through a layer as large as the clip, and blends all of it:
// unclipped, the whole canvas, about 5 ms a stroke at 1080p when drawn in software (issue #621).
// The layer must still start at the top left corner: one that starts anywhere else rasterizes a
// shape's anti-aliased edge a little differently, and the picture would change. From there, the
// same pixels come out as unclipped. A blur of b device pixels reaches under 0.9 b + 2 (Skia's
// Gaussian, three sigmas), and glowBlur(px) is 0.75 px world units, so 1.5 px is more than
// enough. The clip is set in device pixels, then the world transform render() set (view) is put
// back as it was.
function glowClip(x, y, pad, px) {
  const m = pad + px * 1.5 + 2, k = dpr * S * view.z, ex = view.x * dpr, ey = view.y * dpr;
  const right = Math.ceil(k * (x + m) + ex), bottom = Math.ceil(k * (y + m) + ey);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath(); ctx.rect(0, 0, Math.max(0, right), Math.max(0, bottom)); ctx.clip();
  ctx.setTransform(k, 0, 0, k, ex, ey);
}
window.__stickmanBrawl.music = music;
if (typeof window.wallpaperRegisterAudioListener === 'function') window.wallpaperRegisterAudioListener(musicListener);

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
window.__stickmanBrawl.COMBO_NEXT = COMBO_NEXT; window.__stickmanBrawl.COMBO_MAX = COMBO_MAX;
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
          // It breaks out upright: a spin kept through the ice (#389) ends with it
          this.setState(this.aloft() ? 'air' : 'idle'); this.cool = rand(0.1, 0.3); this.rotV = 0;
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
    if (this.aloft()) { this.setState('air'); return; }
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
      const dist = Math.abs(dx);
      // As on the ground, no move starts at a target that cannot be hit (#338)
      if (m && m.type && m.air && t.hittable && dist >= m.range[0] && dist <= m.range[1] && Math.abs(t.z - this.z) < 20) this.startMove(m);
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
        // to be out as soon as the other, reaching across the gap the two lunges close
        const d = Math.abs(e.x - this.x), kind = this.move.hit[0];
        const fits = MOVES.filter(n => martialOn(n.style) && !n.grab && n.hit[0] === kind && n.wind <= this.move.wind + 0.02 &&
          d <= n.range[1] + 20);
        if (fits.length) { e.facing = sgn(this.x - e.x); e.target = this; e.startMove(withStaff(e, pick(fits)), true); }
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
        shake = Math.max(shake, 5);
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
        shake = Math.max(shake, 7);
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
      shake = Math.max(shake, 3);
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
      if (this.va < 0) this.endMove();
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
        shake = Math.max(shake, 13); hitStop(0.08);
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
    this.startMove(withStaff(this, MOVE_BY[pick(ids.length ? ids : TELEPORT_FOLLOW)], Math.abs(this.target.x - this.x)), true);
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
          // readied against this fighter takes the first hit, and the rest go to the log.
          let log = false;
          for (const c of md.clones) {
            if (!t.hittable) break;
            const pt = t.bodyPoint();
            if (t.takeHit({ facing: c.fac * this.facing, owner: this }, m, 'body', pt, { dmg: m.dmg, hold: true }) === 'sub') { log = true; break; }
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
    this.W = this.joints();   // So the other stars of a fan, tested this same step, miss the log
    puff(this.x, groundY(this.z) - this.alt - 40, 0.6);
    this.startMove(MOVE_BY.substitute, true);
    // Hidden until u_substitute fades it in: render() may draw it before its next update (#310)
    this.alpha = 0;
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
    const md = this.md, m = this.move, t = this.target, ledge = this.standingLedge();
    this.vx = approach(this.vx, 0, 700 * dt);
    this.keepOnLedge(ledge, dt);
    if (md.ph === 'cast') {
      lerpPose(this.pose, CALL, Math.min(1, dt * 14), this.pose);
      this.aura = 0.6;
      if (this.st >= 0.15) {
        if (!t || !t.alive) { this.endMove(); return; }
        // Mark where the target stands; the bolt falls there a moment later
        md.ph = 'mark'; md.x = placeOn(FLOOR, t.x + t.vx * REACH.lightning.lead); md.z = t.z;
        this.boltEnd();
        addFx({ type: 'mark', x: md.x, y: md.gy, dur: 0.6, col: ELEMENT.bolt });
      }
    } else if (md.ph === 'mark') {
      lerpPose(this.pose, CALL, Math.min(1, dt * 14), this.pose);
      this.aura = 0.8;
      if (this.st >= 0.75) {
        md.ph = 'rec'; md.t0 = this.st;
        // Found again as it falls: platforms turned off or a resize since the mark move it (issue #390)
        this.boltEnd();
        const gy = md.gy, pts = [];
        for (let y = 0, x = md.x; y < gy; y += rand(18, 32)) { pts.push([x, y]); x = md.x + rand(-12, 12); }
        pts.push([md.x, gy]);
        addFx({ type: 'bolt', pts, dur: 0.25, col: ELEMENT.bolt });
        addFx({ type: 'flash', dur: 0.12 });
        crack(md.x, gy, 'ground', 40);
        spawnSparks(md.x, gy, ELEMENT.bolt, 14, true, 1.5);
        sfx('zap', md.x, 1.3);
        shake = Math.max(shake, 8);
        for (const e of fighters) {
          if (!isEnemy(this, e) || !e.hittable || !e.W || Math.abs(e.x - md.x) > REACH.lightning.radius || Math.abs(e.z - md.z) > REACH.lightning.depth) continue;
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
    // be when the strike lands, halfway through its active time, by a margin of 10 (#583)
    const fits = MOVES.filter(n => martialOn(n.style) && !n.grab && dist >= n.range[0] &&
      dist + reelSlide(90, n.wind + n.act * 0.5) + 10 <= n.range[1]);
    if (!fits.length) return;
    if (dist > 1) this.facing = sgn(att.x - this.x);
    this.target = att; stats.counters++;
    // A surprise: the staggered attacker gets no warning to block it
    this.startMove(withStaff(this, pick(fits), dist), true);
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
    const n = pick(fits);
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
    e.hp -= m.dmg * rand(0.9, 1.1); e.flash = 0.12; e.clearMove();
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
      this.hp -= (o.dmg ?? m.dmg) * 0.15;
      this.vx = dir * (o.launch ? Math.abs(o.launch.vx) * 0.5 : (m.push || 30) * 1.2 + 60);
      spawnSparks(H.x, H.y, '#9fd4ff', 8); stats.blocked++; sfx('block', H.x);
      if (this.hp <= 0) this.ko(dir * 300, -250);
      return;
    }
    const dmg = (o.dmg ?? m.dmg) * (zone === 'head' ? 1.35 : zone === 'leg' ? 0.8 : 1) * rand(0.85, 1.15) * 0.85;
    this.hp -= dmg; this.flash = 0.1;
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
      hitStop(0.16); shake = Math.max(shake, 12);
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
        shake = Math.max(shake, 10); hitStop(0.07);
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
      if (this.va > 0) { this.va = -this.va * 0.4; shake = Math.max(shake, 5); }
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
    lastKO = this;
  }
}

// ---------- Rounds ----------
// decided: the round before ended with a winner or a draw and its banner ran out. Any other
// new round (a time-out, a reset from the settings panel, the first) restores everyone.
function newRound(decided = false) {
  // Each round starts its own sequence, so a round plays the same from its seed however long
  // the banner before it ran, in steps, at this refresh rate and Speed (#619)
  fightRand = mulberry((SEED ^ Math.imul(++roundNo, 0x9E3779B1)) >>> 0);
  const prev = fighters;
  fighters = []; sparks.length = 0; fx.length = 0; shots.length = 0;
  clearItems();
  resetDrift();
  roundOver = false; roundTime = 0; shake = 0; freeze = 0; freezeGap = 0;
  slowmoT = -1; slowmoOn = null; lastKO = null;
  replayClear();
  const n = clamp(Math.round(cfg.count), 2, 16);
  scoreRound(n);
  const per = Math.ceil(n / 2);
  for (let i = 0; i < n; i++) {
    const team = cfg.mode === 'teams' ? i % 2 : 0;
    let x;
    if (cfg.mode === 'teams') {
      // Red and blue pair off one-on-one across the whole screen instead of crowding the middle
      const k = Math.floor(i / 2);
      x = 40 + (worldW - 80) * (k + 0.5) / per + (team ? 30 : -30);
    } else {
      x = 40 + (worldW - 80) * (i + 0.5) / n + rand(-10, 10);
    }
    const f = new Fighter(i, x, rand(0, DEPTH), team, (i * 360 / n + 10) % 360);
    f.facing = cfg.mode === 'teams' ? (team ? -1 : 1) : x < worldW / 2 ? 1 : -1;
    fighters.push(f);
  }
  applyRoundRules(prev, decided);
  pickDrifts();    // Which ledges drift this round (#625)
  layoutProps();   // Broken props come back (#625)
  pickWeather();
}
// The win banner is built from the winner each frame, so a name, Unique colors or Line color
// changed while it shows is seen at once, as on the name tags and the score (issue #391)
const winnerText = () => !roundWinner ? 'DRAW' : cfg.mode === 'teams' ? TEAM_NAME[roundWinner.team] + ' WINS!'
  : labelOf(roundWinner) + (tourney && tourney.champion === roundWinner.id ? ' CHAMPION!' : ' WINS!');
const winnerColor = () => (roundWinner ? colorOf(roundWinner) : cfg.line);
// real: the real time that has passed, which the win banner counts down, like the slow-motion
// finish, so it shows for 4.5 s at any Speed (issue #472), and the round time-out counts up, so
// a stalled round ends after 150 real seconds at any Speed (issue #533). frame() counts the
// time-out itself and passes real for the banner after the steps; a test or a call without
// it counts game time as real.
function checkRound(dt, real = dt) {
  roundTime += real;
  if (roundOver) { roundTimer -= real; if (roundTimer <= 0) newRound(true); return; }
  const alive = fighters.filter(f => f.alive);
  // Ladder: after a knockout the next waiting fighters step in before the round is judged, so
  // after a double knockout the next pair fights on. One fighter left waiting then has nobody
  // to fight, and wins nothing for it: the round is a draw.
  let noBout = false;
  if (ladderQueue.length && !tourney) {
    noBout = alive.length === 1 && alive[0].state === 'wait';
    // It stays waiting: stepped in, it would strike the victory pose under the DRAW banner (#313)
    if (!noBout) ladderStepIn();
  }
  // Tournament: only the two in the match count; the fighters waiting at the sides are not in it
  const bout = tourney ? alive.filter(f => f.state !== 'wait') : alive;
  const sides = new Set(bout.map(f => (cfg.mode === 'teams' ? f.team : f.id)));
  if (sides.size <= 1) {
    roundOver = true; roundTimer = 4.5; stats.rounds++; sfx('win', worldW / 2);
    const w = noBout ? null : bout[0] ?? null;
    roundWinner = w;
    scoreWin(w);
    if (tourney && w) tourneyWin(w.id);
    // Nothing may hurt the winners now: shots still in flight, some from fighters already
    // knocked out, burst where they are
    for (const s of shots) burst(s);
    shots.length = 0;
    startSlowmo();
    startReplay();
  } else if (roundTime > 150) {
    newRound();
  }
}

// Round rules (issue #89). Normal changes nothing. King: one fighter a round has double
// health and a crown, and everyone else targets it first. Ladder: two fighters fight at a time
// while the rest wait at the sides cheering; the winner stays and the next steps in. Survival:
// a round's winners keep their health into the next round, unless below 15%. Tournament: a
// single-elimination bracket, one match a round (see tourneyNew). King, Ladder and Tournament
// are free-for-all rules: in teams mode they behave like Normal.
let ladderQueue = [], lastKing = -1, tourney = null;
function applyRoundRules(prev, decided) {
  ladderQueue = [];
  if (cfg.rules !== 'tournament' || cfg.mode === 'teams') tourney = null;
  if (cfg.rules === 'survival' && decided && prev.length === fighters.length) {
    for (const o of prev) {
      const r = o.hp / o.maxHp;
      if (o.alive && r >= 0.15) fighters[o.id].hp = Math.min(1, r) * fighters[o.id].maxHp;
    }
  }
  if (cfg.mode === 'teams') return;
  if (cfg.rules === 'king') {
    // A new king each round where there is a choice
    const k = pick(fighters.filter(f => f.id !== lastKing));
    k.king = true; k.maxHp = k.hp = 200; lastKing = k.id;
  } else if (cfg.rules === 'ladder') {
    // Fisher-Yates: a sort with a random comparator is biased toward the starting order (issue #311)
    const order = fighters.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand(0, i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const [a, b] = order;
    a.x = worldW * 0.4; b.x = worldW * 0.6; a.facing = 1; b.facing = -1;
    // The rest wait at the sides, alternating left and right, facing the middle
    const rest = order.slice(2);
    for (const f of rest) { f.setState('wait'); ladderQueue.push(f); }
    layoutWaiting(rest.filter((f, j) => j % 2 === 0), rest.filter((f, j) => j % 2));
  } else if (cfg.rules === 'tournament') {
    // A new tournament for a new Fighters count (the numbers in the bracket mean other fighters
    // then) and after a champion; any other new round plays the next match, or the one a draw,
    // a time-out or a settings change cut short again
    if (!tourney || tourney.n !== fighters.length || tourney.champion !== null) tourney = tourneyNew(fighters.length);
    const m = tourneyNext();
    const a = fighters[m.a], b = fighters[m.b];
    a.x = worldW * 0.4; b.x = worldW * 0.6; a.facing = 1; b.facing = -1;
    // The rest wait at the sides as under Ladder, those still in the bracket nearest the bout in
    // the order they fight, then those knocked out of it. Nobody steps in: the match is the round
    const out = tourneyOut();
    const order = tourney.rounds.flat().flatMap(o => [o.a, o.b]).filter(id => id !== null && id !== m.a && id !== m.b);
    const rest = [...new Set([...order.filter(id => !out.has(id)), ...order.filter(id => out.has(id))])].map(id => fighters[id]);
    for (const f of rest) { f.setState('wait'); ladderQueue.push(f); }
    layoutWaiting(rest.filter((f, j) => j % 2 === 0), rest.filter((f, j) => j % 2));
  }
}

// ---------- Tournament (issue #623) ----------
// tourney: { n, size, rounds, champion }. rounds[r] lists round r's matches { a, b, w }: the ids
// of its two fighters (null for a slot not yet decided, or a bye's empty slot) and of its winner
// (null until played). size is the bracket's width, n rounded up to a power of two; its first
// round has size - n byes, spread over the bracket so two byes meet as late as they can. The
// winner of match k moves on to match k >> 1 of the next round.
function tourneyNew(n) {
  const size = 2 ** Math.ceil(Math.log2(n)), half = size / 2;
  // Fisher-Yates, from the round's own random sequence, so a seed draws the same bracket
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand(0, i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // The byes go to the first-round matches in bit-reversed order (0, half / 2, half / 4, ...)
  const bits = Math.log2(half), rev = k => { let r = 0; for (let b = 0; b < bits; b++) r |= ((k >> b) & 1) << (bits - 1 - b); return r; };
  const bye = new Set([...Array(half).keys()].map(rev).slice(0, size - n));
  const rounds = [];
  for (let m = half; m >= 1; m /= 2) rounds.push(Array.from({ length: m }, () => ({ a: null, b: null, w: null })));
  const t = { n, size, rounds, champion: null };
  let i = 0;
  rounds[0].forEach((m, k) => { m.a = order[i++]; if (!bye.has(k)) m.b = order[i++]; });
  rounds[0].forEach((m, k) => { if (m.b === null) tourneyAdvance(t, 0, k, m.a); });
  return t;
}
// Match k of round r won by id: the winner moves on, or is the champion after the final
function tourneyAdvance(t, r, k, id) {
  t.rounds[r][k].w = id;
  if (r + 1 < t.rounds.length) t.rounds[r + 1][k >> 1][k & 1 ? 'b' : 'a'] = id;
  else t.champion = id;
}
// The match to play now: the first with both fighters and no winner, round by round
function tourneyNext() {
  for (const ms of tourney.rounds) for (const m of ms) if (m.w === null && m.a !== null && m.b !== null) return m;
  return null;
}
function tourneyWin(id) {
  const m = tourneyNext();
  if (!m || (m.a !== id && m.b !== id)) return;
  const r = tourney.rounds.findIndex(ms => ms.includes(m));
  tourneyAdvance(tourney, r, tourney.rounds[r].indexOf(m), id);
}
// The fighters a match has knocked out of the bracket
function tourneyOut() {
  const out = new Set();
  for (const m of tourney.rounds.flat()) if (m.w !== null && m.b !== null) out.add(m.w === m.a ? m.b : m.a);
  return out;
}
// The bracket drawn with Show score, in its own units: a row of BR_ROW a first-round slot, a
// column of BR_COL a round, and one more for the champion. It is sized by the screen's height,
// as a figure at 100% is, so a Figure size does not crowd the corner with it, and shrunk to at
// most 40% of the screen's width and 45% of its height. It sits in the top right corner, below
// the score line and the REPLAY tag. Returns its scale k and its box, in CSS pixels.
const BR_ROW = 12, BR_COL = 42, BR_PAD = 4;
function bracketBox() {
  if (!tourney) return null;
  const uw = BR_COL * (tourney.rounds.length + 1) + 2 * BR_PAD, uh = BR_ROW * tourney.size + 2 * BR_PAD;
  const k = Math.min(SH / 540, SW * 0.4 / uw, SH * 0.45 / uh);
  const w = uw * k, h = uh * k;
  return { k, x: SW - w - 8 * k, y: Math.min(34 * S, SH - h), w, h };
}
// Who has won and who fights next: each round's slots in a column, joined to the match they
// move on to; the two in the match being fought on bright lines, those knocked out faded.
// Lines in the Line color and names in the fighters' colors outlined in black, as the score,
// read on a light background and a dark one.
function drawBracket(ox, oy) {
  const g = bracketBox();
  if (!g) return;
  const t = tourney, R = t.rounds.length, out = tourneyOut(), now = roundOver ? null : tourneyNext();
  ctx.setTransform(dpr * g.k, 0, 0, dpr * g.k, (g.x + ox + BR_PAD * g.k) * dpr, (g.y + oy + BR_PAD * g.k) * dpr);
  // The line under slot j of column r (column R: the champion), and who is in it
  const lineY = (r, j) => (j * 2 ** r + (2 ** r - 1) / 2) * BR_ROW + BR_ROW - 0.5;
  const slot = (r, j) => (r === R ? t.champion : t.rounds[r][j >> 1][j & 1 ? 'b' : 'a']);
  const inNow = (r, j) => r < R && now === t.rounds[r][j >> 1];
  ctx.lineCap = 'round'; ctx.strokeStyle = cfg.line;
  for (let r = 0; r < R; r++) {
    const n = t.size / 2 ** r, x = r * BR_COL, xe = x + BR_COL - 4;
    for (let j = 0; j < n; j += 2) {
      const bye = r === 0 && t.rounds[0][j >> 1].b === null;
      const y1 = lineY(r, j), y2 = lineY(r, j + 1), ym = lineY(r + 1, j >> 1);
      ctx.globalAlpha = inNow(r, j) ? 1 : 0.45; ctx.lineWidth = inNow(r, j) ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y1); ctx.lineTo(xe, y1);
      if (bye) ctx.lineTo(xe, ym);
      else { ctx.moveTo(x, y2); ctx.lineTo(xe, y2); ctx.moveTo(xe, y1); ctx.lineTo(xe, y2); }
      ctx.moveTo(xe, ym); ctx.lineTo(x + BR_COL, ym);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 0.45; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(R * BR_COL, lineY(R, 0)); ctx.lineTo(R * BR_COL + BR_COL - 4, lineY(R, 0)); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  for (let r = 0; r <= R; r++) {
    const n = r === R ? 1 : t.size / 2 ** r;
    for (let j = 0; j < n; j++) {
      const id = slot(r, j);
      if (id === null) continue;
      const f = fighters.find(o => o.id === id), text = f ? labelOf(f) : '#' + (id + 1);
      fitFont('700', r === R ? 11 : 9.5, text, BR_COL - 6);
      // Faded where this slot's match knocked its fighter out
      const lost = r < R && t.rounds[r][j >> 1].w !== null && t.rounds[r][j >> 1].w !== id;
      ctx.globalAlpha = lost ? 0.35 : inNow(r, j) || r === R ? 1 : 0.85;
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#000000'; ctx.strokeText(text, r * BR_COL + 1, lineY(r, j) - 2);
      ctx.fillStyle = f ? colorOf(f) : cfg.line; ctx.fillText(text, r * BR_COL + 1, lineY(r, j) - 2);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
}
// Ladder's waiting rows, left and right, each listed from the bout outward: in queue order, so the
// next in line stands nearest the bout and does not walk through the others to step in (issue #592).
// A side's row runs from the edge to 30 short of the bout, packed tighter when it would not fit
// (issue #171).
function layoutWaiting(left, right) {
  const per = Math.max(left.length, right.length), near = Math.max(WALL, worldW * 0.4 - 30);
  const from = clamp(near - 24 * (per - 1), WALL, 30), step = per > 1 ? Math.min(24, (near - from) / (per - 1)) : 0;
  left.forEach((f, k) => { f.x = from + (left.length - 1 - k) * step; f.facing = 1; });
  right.forEach((f, k) => { f.x = worldW - from - (right.length - 1 - k) * step; f.facing = -1; });
}
// Who a fighter must target under the round rules, or undefined to pick as usual
function ruleTarget(me) {
  if (cfg.mode === 'teams') return undefined;
  if (cfg.rules === 'king') {
    const k = fighters.find(f => f.king && f.alive);
    return k && k !== me ? k : undefined;
  }
  if (cfg.rules === 'ladder' || cfg.rules === 'tournament') return fighters.find(f => f !== me && f.alive && f.state !== 'wait') ?? null;
  return undefined;
}
// Ladder: waiting fighters cheer, and the next steps in whenever fewer than two are fighting
function roundRulesStep() {
  if (!ladderQueue.length) return;
  // Only a draw ends a round with fighters still waiting (see checkRound): they stand in guard
  // until the next round, neither cheering nor stepping in (issue #313)
  if (roundOver) { for (const f of ladderQueue) Object.assign(f.pose, GUARD); return; }
  for (const f of ladderQueue) lerpPose(GUARD, VICTORY, 0.5 + 0.5 * Math.sin(f.time * 5 + f.id), f.pose);
  ladderStepIn();
}
function ladderStepIn() {
  if (tourney) return;   // A tournament's match is the round: nobody steps in after it
  let active = fighters.filter(f => f.alive && f.state !== 'wait').length;
  while (active < 2 && ladderQueue.length) {
    const f = ladderQueue.shift();
    if (!f.alive || f.state !== 'wait') continue;
    f.setState('idle'); f.cool = rand(0.3, 0.8); f.target = null; f.retarget = 0;
    active++;
    roundTime = 0;   // Each bout gets the full time before the round times out
  }
}
// Drawn at the king's alpha, so it fades with the body in a teleport or smoke escape. It sits
// on top of the head as the head is turned, along the neck, so an upside-down king (launched
// or thrown) wears it below the head rather than over the neck (issue #250)
function drawCrown(J, alpha) {
  const h = J.head, dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;   // From the neck up through the head
  const x = h.x + ux * (L.head + 1), y = h.y + uy * (L.head + 1);
  ctx.globalAlpha = alpha; ctx.fillStyle = '#ffd43b'; ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1;
  ctx.beginPath();
  // a across the head, b up it: on an upright head, along x and against y as before
  for (const [a, b] of [[-7, 0], [-7, -7], [-3.5, -3], [0, -8], [3.5, -3], [7, -7], [7, 0]]) ctx.lineTo(x - uy * a - ux * b, y + ux * a - uy * b);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.globalAlpha = 1;
}
Object.assign(window.__stickmanBrawl, { newRound, pickTarget });

// A shot's life: 3 s, or as long as it takes to cross the world when that is longer, as at a
// small Figure size, where the world is wider and a far target would be out of its reach (#537).
// It bursts on leaving the world anyway
const shotLife = vx => Math.max(3, (worldW + 40) / Math.max(1, Math.abs(vx)));

function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    if (s.kind === 'boomerang') steerBoomerang(s, dt);
    const P0 = { x: s.x, y: s.y };   // Sweep from the last position so a fast blast can't skip a body
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    let boom = s.life <= 0 || s.x < -20 || s.x > worldW + 20 || s.y < -20;
    // A shot coming down onto a platform top bursts there, as on the floor (issue #217)
    const lh = boom ? null : firstHitDown(P0, s);
    if (lh) { s.x = lh.x; s.y = lh.y; }
    if (!boom && (lh || s.y >= groundY(s.z))) {
      const gy = lh ? lh.y : groundY(s.z);
      boom = true; crack(s.x, gy, 'ground', 25);
      if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: gy, dur: 0.7 });
    }
    // A prop in the way stops the shot; a fireball or an energy blast breaks it (#625)
    const ph = boom || !props.length ? null : propOnPath(P0, s, s.z);
    if (ph) { s.x = ph.x; s.y = ph.y; boom = true; hitProp(ph.p, !s.kind || s.kind === 'fire' ? 2 : 1, sgn(s.vx)); }
    // The trail's chance is per second, not per step, so it is as dense at any step (#593)
    if (s.kind === 'fire' && fxRand(0, 1) < (weather === 'rain' ? 0.3 : 0.6) * dt * 60) spawnSparks(s.x, s.y, ELEMENT.fire, 1, true, 0.5);
    if (!boom) {
      for (const e of fighters) {
        const R = REACH[SHOT_MOVE[s.kind] || 'blast'];
        if (!isEnemy(s.owner, e) || !e.hittable || Math.abs(e.z - s.z) > R.depth || !e.W) continue;
        const zone = hitTest(P0, s, e.W, R.pad);
        if (zone) {
          // Rain dims a fireball (#625)
          const dir = sgn(s.vx), dmg = (s.dmg ?? 4) * (s.kind === 'fire' && weather === 'rain' ? RAIN_FIRE : 1);
          let o;
          if (s.kind === 'fire') o = { dmg, launch: { vx: dir * 420, va: 300 }, big: true };
          else if (s.kind === 'ice') o = { dmg, freeze: 1.1 };
          else o = e.aloft() || rand(0, 1) < 0.25 ? { dmg, launch: { vx: dir * 280, va: 200 } } : { dmg, hold: true };
          if (s.fan) o.fan = s.fan;
          e.takeHit({ facing: dir, owner: s.owner }, s.m, zone, { x: s.x, y: s.y }, o);
          if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: s.y + 10, dur: 0.5 });
          boom = true;
          break;
        }
      }
    }
    if (boom) { burst(s); shots.splice(i, 1); }
  }
}
// Whether more shots of fan are still coming at f: one still being fired, or one in flight towards it.
// f itself is left out: a shield the fan broke keeps the fan in its own md.fan.
function fanComing(fan, f) {
  if (!fan) return false;
  if (fighters.some(x => x !== f && x.state === 'attack' && x.md && x.md.fan === fan)) return true;
  return shots.some(s => s.fan === fan && sgn(f.x - s.x) === sgn(s.vx));
}
// The small ring and sparks of a shot that ends
function burst(s) {
  addFx({ type: 'ring', x: s.x, y: s.y, r0: 3, r1: 22, dur: 0.2, w: 2, col: s.col });
  spawnSparks(s.x, s.y, s.col, 6);
}

// ---------- Items ----------
// Optional pick-ups (the Items setting): every 8 to 15 s a staff, a boomerang or a heart
// drops from the top of the screen, at most two at a time. Everything is drawn with lines.
cfg.items = false;
const items = [];
let itemTimer = null;        // Seconds to the next drop; null until the setting is first on in a round
const ITEM_KINDS = ['staff', 'boomerang', 'heart'];
const ITEM_HOLD = new Set(['idle', 'air', 'attack', 'hit', 'block']);   // States an item can be picked up in
const STAFF_LEN = 26, STAFF_USES = 3, HEART_HP = 30 /* % of full health */, BOOMERANG_COL = '#d9a066';
// It slows to a stop at 1 s, so it reaches speed / 2 px out: 600 reaches the end of its range
const BOOMERANG = { id: 'boomerang', type: 'boomerang', style: 'items', range: [70, 300], dmg: 6, speed: 600 };
MOVE_BY.boomerang = BOOMERANG;
// A drop at world x and depth z, alt above the floor (from just above the top of the screen by default)
function spawnItem(kind, x, z = rand(0, DEPTH), alt = groundY(z) + 20) {
  // rest: lying on the floor or a platform top, and no longer falling
  const it = { kind, x: clamp(x, 40, worldW - 40), z, alt, va: 0, t: rand(0, 10), rest: alt <= 0 };
  if (props.length) clearOfProps(it);
  items.push(it);
  return it;
}
// Clears the field; with drop, fighters let go of what they hold too. Dropping also stops a
// boomerang throw still winding up and bursts any boomerang in flight, so none hits once the
// Items setting is off (issue #349), and turns a staff strike under way into the bare move,
// so it hits from the hand that no longer holds a staff (issue #390)
function clearItems(drop) {
  items.length = 0; itemTimer = null;
  if (!drop) return;
  for (const f of fighters) {
    f.held = null;
    if (f.state === 'attack' && f.move && f.move.type === 'boomerang' && !f.md.t0) f.endMove();
    if (f.state === 'attack' && f.move && f.move.staff) f.move = withStaff(f, f.move);
  }
  for (let i = shots.length - 1; i >= 0; i--) if (shots[i].kind === 'boomerang') { burst(shots[i]); shots.splice(i, 1); }
}
// Staff strikes: the punches, reaching farther with the staff tip and hitting harder.
// A kick, knee or elbow queued while holding a staff becomes one of them.
const STAFF_STRIKES = ['jab', 'cross', 'hook', 'uppercut'];
const STAFF_MOVE = {};
// The point k of the way along the staff from the hand (0) to its tip (1)
const staffTip = (J, hit, k = 1) => {
  const H = J[hit], E = J[hit === 'hF' ? 'eF' : 'eB'], d = Math.hypot(H.x - E.x, H.y - E.y) || 1;
  return { x: H.x + (H.x - E.x) / d * STAFF_LEN * k, y: H.y + (H.y - E.y) / d * STAFF_LEN * k };
};
// The points of the staff a staff strike hits with (checkHit), tip first, down to its butt end
// behind the hand, as drawHeld draws it (#582)
const STAFF_HITS = [1, 0.5, 0, -0.35];
for (const id of STAFF_STRIKES) {
  const b = MOVE_BY[id], s = Object.create(b);
  const ra = staffTip(fk(b.A), b.hit).x, rw = staffTip(fk(b.W), b.hit).x, go = b.lunge * 0.7;
  Object.assign(s, { staff: true, dmg: b.dmg * 1.5, push: b.push * 1.4,
    // From the tip's reach, 2 px nearer than a bare strike's 4: the staff sweeps the whole of
    // its length past the target, so it lands from there on, the cross from just under it (#582)
    range: [Math.max(4, Math.min(ra, rw) + go - 2), Math.max(ra, rw) + go + 8] });
  STAFF_MOVE[id] = s;
}
// The staff follows the style switches: it is used, and picked up, only while a striking
// style is on, or while every style is off (when fighters use every martial-arts move)
const STRIKING = ['boxing', 'muaythai', 'taekwondo'];
function staffUsable() {
  return STRIKING.some(s => cfg.styles[s]) || !Object.values(cfg.styles).some(Boolean);
}
// Whether a martial-arts move of style s may be picked outside pickMove (a combo's next strike, a
// parry counter, a strike meeting a strike): its style is on, or every style is off, when
// fighters use every martial-arts move as pickMove does (#493)
function martialOn(s) {
  return cfg.styles[s] || !Object.values(cfg.styles).some(Boolean);
}
// The move a fighter makes of a queued one: a strike becomes a staff strike while it holds
// a staff with strikes left, and a staff strike queued, or chained on in a combo (#462), once the
// staff is used up becomes the bare move again.
// A kick, knee or elbow becomes a staff swing of its own style, so no turned-off style shows;
// given the distance to the target, one of the swings that reach it from there (#582).
function withStaff(f, m, dist) {
  const staff = f.held && f.held.kind === 'staff' && f.held.n > 0 && staffUsable();
  if (staff && m && !m.type && !m.grab && !m.staff) {
    const near = dist === undefined ? [] : STAFF_STRIKES.filter(id => dist >= STAFF_MOVE[id].range[0] && dist <= STAFF_MOVE[id].range[1]);
    return STAFF_MOVE[m.id] || Object.assign(Object.create(STAFF_MOVE[pick(near.length ? near : STAFF_STRIKES)]), { style: m.style, bare: m });
  }
  if (!staff && m && m.staff) return m.bare || Object.getPrototypeOf(m);
  return m;
}
// With no enemy close, an idle fighter walks to the nearest item it can use
function seekItem(f, dt) {
  if (!cfg.items || !items.length || f.aloft()) return;
  const mine = ledgeOf(f);
  // A fighter waiting at the side under Ladder rules cannot fight, so it is no near enemy (issue #221)
  for (const e of fighters) if (e.alive && e.state !== 'wait' && isEnemy(f, e) && Math.abs(e.x - f.x) < 130 && Math.abs(e.z - f.z) < 30) return;
  let best = null, bd = 320;
  for (const it of items) {
    if (it.kind === 'heart' ? f.hp >= f.maxHp : f.held || (it.kind === 'staff' && !staffUsable())) continue;
    // One resting on another surface (a platform, or the floor below one) is out of reach
    if (it.rest && ledgeOf(it) !== mine) continue;
    const d = Math.abs(it.x - f.x) + Math.abs(it.z - f.z);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return;
  const dx = best.x - f.x;
  if (Math.abs(dx) > 1) f.facing = sgn(dx);
  f.vx = approach(f.vx, Math.abs(dx) > 4 ? f.facing * 110 : 0, 1200 * dt);
  f.vz = approach(f.vz, clamp((best.z - f.z) * 4, -45, 45), 600 * dt);
}
Fighter.prototype.u_boomerang = function (dt) {
  const md = this.md, t = this.target, ledge = this.standingLedge();
  if (t && t.alive) this.facing = sgn(t.x - this.x);
  this.vx = approach(this.vx, 0, 700 * dt);
  this.keepOnLedge(ledge, dt);
  const R = REACH.boomerang, [pose, hand] = R.aims[0];
  if (!md.t0) {
    lerpPose(this.pose, pose, Math.min(1, dt * 20), this.pose);
    if (this.st >= 0.16 && this.W) {
      md.t0 = this.st; this.held = null;
      const s = this.castShot(this.W[hand], 'boomerang', BOOMERANG.speed, R.spread);
      // Slowing to a stop at 1 s, the outbound flight rises half its upward speed. On the short
      // world of a large figure size a steep throw at a high target would leave the top of the
      // screen, where a shot bursts, so it is flattened to turn back 10 px below it (issue #348).
      // A throw toward a near side wall is slowed along its line, so it turns back 10 px inside
      // the wall and comes no lower than it would have (#423)
      s.vy = Math.max(s.vy, -2 * Math.max(0, s.y - 10));
      const room = 2 * Math.max(0, s.vx > 0 ? worldW - 10 - s.x : s.x - 10);
      if (Math.abs(s.vx) > room) { const k = room / Math.abs(s.vx); s.vx *= k; s.vy *= k; }
      Object.assign(s, { col: BOOMERANG_COL, life: 2.6, age: 0, v0x: s.vx, v0y: s.vy });
      sfx('toss', this.x);
      // Its outbound flight, from the hand to where it turns back (half its starting speed, as
      // it slows to a stop at 1 s), or to where it would burst first: only an enemy along it
      // reacts (#461). The way back retraces it toward the thrower.
      const p = shotPath(s), out = Math.min(R.out(), Math.hypot(s.vx, s.vy) / 2), len = Math.hypot(p.E.x - p.O.x, p.E.y - p.O.y);
      if (len > out) p.E = { x: p.O.x + (p.E.x - p.O.x) * out / len, y: p.O.y + (p.E.y - p.O.y) * out / len };
      this.warn(9999, false, false, [p]);
    }
  } else {
    lerpPose(this.pose, MOVE_BY.jab.A, Math.min(1, dt * 25), this.pose);
    if (this.st - md.t0 > 0.3) this.endMove();
  }
};
// A boomerang slows, turns at about 1 s and flies back; its thrower catches it. On the way
// back it heads for the thrower's front hand, at the speed it would have retracing its path:
// it leaves from the low throwing pose, and the hand it comes back to is higher (issue #211).
function steerBoomerang(s, dt) {
  s.age += dt;
  const o = s.owner;
  if (s.age > 1 && (!o.alive || !o.W || Math.hypot(o.W.hF.x - s.x, o.W.hF.y - s.y) < 24)) { s.life = 0; return; }
  if (s.age <= 1) { s.vx -= s.v0x * dt; s.vy -= s.v0y * dt; return; }
  const dx = o.W.hF.x - s.x, dy = o.W.hF.y - s.y, d = Math.hypot(dx, dy);
  const v = Math.hypot(s.v0x, s.v0y) * (s.age - 1);
  s.vx = dx / d * v; s.vy = dy / d * v;
}
function updateItems(dt) {
  if (!cfg.items) { if (items.length || itemTimer !== null) clearItems(true); return; }
  for (const f of fighters) {
    if (!f.held) continue;
    // A knockout drops it; a staff goes once its last strike ends, or once no striking style is on
    if (!f.alive || (f.held.kind === 'staff' && (f.held.n <= 0 || !staffUsable()) && !(f.move && f.move.staff))) { f.held = null; continue; }
    // A boomerang is thrown once at a target in range on the same line
    const t = f.target;
    if (f.held.kind === 'boomerang' && f.state === 'idle' && !f.aloft() && f.cool <= 0 && t && t.alive && t.hittable &&
        Math.abs(t.z - f.z) < 9 && inReach(f, BOOMERANG, t)) {
      f.facing = sgn(t.x - f.x);
      f.startMove(BOOMERANG, true);
    }
  }
  if (itemTimer === null) itemTimer = rand(8, 15);
  if (!roundOver && (itemTimer -= dt) <= 0) {
    itemTimer = rand(8, 15);
    // No staff drops while nobody can use one: it would hold an item slot all round (issue #340).
    // One resting on a ledge holds no slot: only fighters on that ledge reach it, so two there
    // could stop every drop for the rest of the round (issue #591)
    if (items.filter(it => !(it.rest && it.alt > 0)).length < 2) spawnItem(pick(staffUsable() ? ITEM_KINDS : ITEM_KINDS.filter(k => k !== 'staff')), rand(40, worldW - 40));
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    it.t += dt;
    if (!it.rest) {
      // Falls to the floor, or onto a platform top it comes down on
      const base = platformAlt(it.x, it.z, groundY(it.z) - it.alt);
      it.va -= 700 * dt; it.alt += it.va * dt;
      if (it.alt <= base) {
        it.alt = base; it.va = 0; it.rest = true;
        spawnSparks(it.x, groundY(it.z) - base, 'rgba(200,200,200,0.6)', 4, true);
      }
    }
    // Once the round is decided nobody picks one up: Survival would carry a heart taken during
    // the win banner into the next round, and items vanish with the round (issue #314)
    if (roundOver) continue;
    const y = groundY(it.z) - it.alt - 6;
    for (const f of fighters) {
      if (!f.alive || f.invis || !f.W || !ITEM_HOLD.has(f.state) || Math.abs(f.z - it.z) > 16) continue;
      if (Math.abs(f.W.hip.x - it.x) > 16 || y < f.W.head.y - 10 || y > groundY(f.z) - f.alt + 6) continue;
      // One at rest on a platform is reached only from its top or above, never through it from below
      if (it.rest && it.alt > 0 && groundY(f.z) - f.alt > groundY(it.z) - it.alt + 0.5) continue;
      if (it.kind === 'heart') {
        if (f.hp >= f.maxHp) continue;
        f.hp = Math.min(f.maxHp, f.hp + f.maxHp * HEART_HP / 100);
        spawnSparks(it.x, y, '#ff6b8a', 10, true);
      } else {
        if (f.held || (it.kind === 'staff' && !staffUsable())) continue;
        f.held = it.kind === 'staff' ? { kind: 'staff', n: STAFF_USES } : { kind: 'boomerang' };
        spawnSparks(it.x, y, '#ffe28a', 6, true);
      }
      sfx('shield', it.x, 0.4);
      items.splice(i, 1);
      break;
    }
  }
}
// A boomerang shape: two arms meeting at an angle, centred on x, y and turned by a
function boomerangPath(x, y, a, r) {
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(a - 1) * r, y + Math.sin(a - 1) * r);
  ctx.lineTo(x, y);
  ctx.lineTo(x + Math.cos(a + 1) * r, y + Math.sin(a + 1) * r);
  ctx.stroke();
}
function drawItems() {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const it of items) {
    const x = it.x, y = groundY(it.z) - it.alt - 6 - (it.rest ? Math.abs(Math.sin(it.t * 3)) * 3 : 0);
    ctx.globalAlpha = 0.12; ctx.fillStyle = cfg.line;
    // On the surface under it the whole fall, a platform top or the floor (issue #218)
    const s = it.rest ? it.alt : platformAlt(x, it.z, groundY(it.z) - it.alt);
    ctx.beginPath(); ctx.ellipse(x, groundY(it.z) - s, 8, 1.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    if (it.kind === 'heart') {
      ctx.fillStyle = '#ff6b8a'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.bezierCurveTo(x - 9, y - 1, x - 5, y - 8, x, y - 3);
      ctx.bezierCurveTo(x + 5, y - 8, x + 9, y - 1, x, y + 6);
      ctx.fill(); ctx.stroke();
    } else if (it.kind === 'staff') {
      ctx.strokeStyle = WOOD; ctx.lineWidth = 2.5;
      path({ x: x - 18, y: y + 3 }, { x: x + 18, y: y - 3 });
    } else {
      ctx.strokeStyle = BOOMERANG_COL; ctx.lineWidth = 3;
      boomerangPath(x, y, -Math.PI / 2, 9);
    }
  }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
}
// What a fighter holds: a staff along the forearm of the striking (or front) hand, or a boomerang
function drawHeld(f) {
  const J = f.V || f.W;
  if (!f.held || !J || !f.alive || f.invis) return;
  ctx.globalAlpha = f.alpha; ctx.lineCap = 'round';
  if (f.held.kind === 'staff') {
    const hit = f.move && f.move.staff ? f.move.hit : 'hF', H = J[hit], T = staffTip(J, hit);
    ctx.strokeStyle = WOOD; ctx.lineWidth = 2.5;
    path({ x: H.x - (T.x - H.x) * 0.35, y: H.y - (T.y - H.y) * 0.35 }, T);
  } else {
    ctx.strokeStyle = BOOMERANG_COL; ctx.lineWidth = 2.5;
    boomerangPath(J.hF.x, J.hF.y, -Math.PI / 2, 7);
  }
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
}
Object.assign(window.__stickmanBrawl, { items, spawnItem, withStaff, newRound });
// For the tests that pin the rules inside these (issue #355)
Object.assign(window.__stickmanBrawl, { L, fk, MOVE_BY, STAFF_MOVE, STAFF_STRIKES, staffTip, hitTest, ledgeHit: firstHitDown, ragPlatform,
  ragCorners, updateShots, updateItems, steerBoomerang, LOOK, GUARD, WALK, walkPose, FOLLOW, LAG, VICTORIES, victoryOf, TAUNTS });
Object.defineProperty(window.__stickmanBrawl, 'worldW', { get: () => worldW });

// ---------- Props (issue #625) ----------
// Optional breakable scenery (the Props setting, off by default): crates and barrels that stand
// on the floor and, with Floating platforms on, on a wide ledge. A prop stands at depth z with its
// base on its surface's top (y, a screen height) and fills a box w wide and h tall, PROP_D deep to
// either side of z. Fighters on their feet step round one in depth: one walking at a prop turns
// aside before it gets there (avoidProps), and one that comes to stand inside one anyway (a
// landing, a push, a teleport) is moved out to its front or back (standClear), so no move leaves a
// fighter in a prop. A body thrown, knocked flying, falling, lying or knocked out into one breaks
// it (bodiesBreakProps), and so does a fireball, an energy blast or an energy beam; a shuriken, an
// ice shard or a boomerang stops at one and cracks it, and a second breaks it. An item dropping
// over one lands clear of it. Every round lays them out again. All of it runs only while there are
// props, and the layout draws from fightRand only with the setting on, so with it off the fight a
// seed gives, and every picture of it, is what it was.
const props = [];
const PROP_D = 9;                 // Half a prop's depth
const PROP_STAND = PROP_D + 7;    // How near in depth to a prop's middle a standing fighter comes
const PROP_PUSH = 180;            // How fast, in depth, a fighter inside a prop is moved out
const PROP_SIZE = { crate: { w: 30, h: 28 }, barrel: { w: 24, h: 32 } };
const PROP_DARK = '#5a3d22';      // The outline, as the substitution's log has
// States a body breaks a prop in: held by the hip, falling, lying, getting up, knocked out
const BREAKING = new Set(['launched', 'splat', 'thrown', 'fall', 'down', 'getup', 'ko']);
// The screen height of prop p's base: the top of the surface it stands on
const propBase = p => topY(p.s, p.z);
// A prop of kind on surface s (li: its index among the ledges, or -1 on the floor) at x, depth z.
// u keeps its place along the surface, for a resize
function addProp(kind, s, li, x, z) {
  const [a, b] = span(s), size = PROP_SIZE[kind];
  props.push({ kind, s, li, u: (x - a) / (b - a), x, z, y: topY(s, z), w: size.w, h: size.h, hp: 2 });
}
// Lays the props of a new round out: two or three on the floor, and one on each wide ledge more
// often than not, apart from each other and clear of where fighters and items are
let propsLaid = false;   // Whether the props were last laid out with the setting on
function layoutProps() {
  props.length = 0; propsLaid = cfg.props;
  if (!cfg.props || !(worldW > 0)) return;
  const clear = (s, x, z) => !props.some(p => p.s === s && Math.abs(p.x - x) < 80) &&
    !fighters.some(f => surfaceOf(f) === s && Math.abs(f.x - x) < 20 && Math.abs(f.z - z) < PROP_STAND) &&
    !items.some(it => Math.abs(it.x - x) < 30);
  const n = worldW >= 700 ? 3 : 2;
  for (let tries = 0; tries < 40 && props.length < n; tries++) {
    const x = rand(0.15, 0.85) * worldW, z = rand(PROP_STAND, DEPTH - PROP_STAND), kind = rand(0, 1) < 0.5 ? 'crate' : 'barrel';
    if (clear(FLOOR, x, z)) addProp(kind, FLOOR, -1, x, z);
  }
  ledges().forEach((s, li) => {
    const [a, b] = span(s);
    if (b - a < 120 || rand(0, 1) < 0.4) return;
    const x = rand(a + 40, b - 40), z = rand(PROP_STAND, DEPTH - PROP_STAND), kind = rand(0, 1) < 0.5 ? 'crate' : 'barrel';
    if (clear(s, x, z)) addProp(kind, s, li, x, z);
  });
}
// After a resize or a change of the ledges: each prop keeps its place along its surface, and one
// whose ledge went goes with it, as a crack in it does (#541)
function placeProps() {
  const ls = ledges();
  for (let i = props.length - 1; i >= 0; i--) {
    const p = props[i];
    if (p.li >= 0) {
      if (!ls[p.li]) { props.splice(i, 1); continue; }
      p.s = ls[p.li];
    }
    const [a, b] = span(p.s);
    p.x = a + p.u * (b - a); p.y = topY(p.s, p.z);
  }
}
// Planks of a broken prop flung from x, y toward dir (0: both ways), landing as debris chips do
function planks(x, y, n, dir, fy) {
  const bits = [];
  for (let i = 0; i < n; i++) {
    const vx = (dir || (i % 2 ? 1 : -1)) * fxRand(30, 170) * (i % 3 ? 1 : -0.5), vy = -fxRand(80, 240);
    bits.push({ vx, vy, tl: chipLand(x, y, vx, vy, fy), len: fxRand(7, 13), spin: fxRand(-10, 10) });
  }
  addFx({ type: 'planks', x, y, bits, dur: 1.6 });
}
function breakProp(p, dir) {
  const i = props.indexOf(p);
  if (i < 0) return;
  props.splice(i, 1);
  const base = propBase(p), y = base - p.h / 2, fy = groundY(p.z);
  planks(p.x, y, p.kind === 'crate' ? 6 : 5, dir, fy);
  debris(p.x, y, 5, 0, fy);
  dust(p.x, base, 5, 0, 0.8);
  sfx('boom', p.x, 0.5);
  stats.props = (stats.props || 0) + 1;
}
// A hit of dmg on prop p (it has 2): a crack, or the break
function hitProp(p, dmg, dir) {
  p.hp -= dmg;
  if (p.hp <= 0) { breakProp(p, dir); return; }
  const base = propBase(p);
  spawnSparks(p.x - dir * p.w / 2, base - p.h / 2, 'rgba(200,160,110,0.8)', 5);
  sfx('block', p.x, 0.5);
}
// Where the segment from A to B, at depth z, first enters a prop (each side pad farther out), as
// { x, y, p }, or null. A prop stops what passes within PROP_D + 4 of its middle in depth, less
// than PROP_STAND, so a fighter standing beside one shoots past it.
function propOnPath(A, B, z, pad = 0) {
  let best = null, bt = Infinity;
  for (const p of props) {
    if (Math.abs(z - p.z) >= PROP_D + 4) continue;
    const base = propBase(p);
    let t0 = 0, t1 = 1;
    for (const [a, d, lo, hi] of [[A.x, B.x - A.x, p.x - p.w / 2 - pad, p.x + p.w / 2 + pad], [A.y, B.y - A.y, base - p.h - pad, base + pad]]) {
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) t0 = 2; continue; }
      const u0 = (lo - a) / d, u1 = (hi - a) / d;
      t0 = Math.max(t0, Math.min(u0, u1)); t1 = Math.min(t1, Math.max(u0, u1));
    }
    if (t0 <= t1 && t0 < bt) { bt = t0; best = { x: A.x + (B.x - A.x) * t0, y: A.y + (B.y - A.y) * t0, p }; }
  }
  return best;
}
// Fighters on their feet (and those waiting their turn) are moved out of any prop on the surface
// they stand on, in depth, to the side of its middle they are on; one on a ledge keeps its feet on
// the top. The props stand at least PROP_STAND from the front and back of the floor, so there is
// room on either side.
function standClear(dt) {
  for (const f of fighters) {
    if (BREAKING.has(f.state) || f.invis || f.aloft()) continue;
    const s = surfaceOf(f);
    for (const p of props) {
      if (p.s !== s || Math.abs(f.x - p.x) >= p.w / 2 + 5 || Math.abs(f.z - p.z) >= PROP_STAND) continue;
      const dz = clamp(p.z + (f.z >= p.z ? 1 : -1) * PROP_STAND - f.z, -PROP_PUSH * dt, PROP_PUSH * dt);
      f.z += dz;
      if (!isFloor(s)) f.alt += dz;
    }
  }
}
// A fighter walking (or dashing) at a prop on its surface turns aside in depth before it gets
// there, to the side of the prop's middle it is on, so it walks round the prop
function avoidProps(f, dt) {
  if (!props.length || Math.abs(f.vx) < 20) return;
  const s = surfaceOf(f), dir = sgn(f.vx);
  for (const p of props) {
    const ahead = (p.x - f.x) * dir;
    if (p.s !== s || ahead < -p.w / 2 - 5 || ahead > p.w / 2 + 10 + Math.abs(f.vx) * 0.3 || Math.abs(f.z - p.z) >= PROP_STAND) continue;
    f.vz = approach(f.vz, (f.z >= p.z ? 1 : -1) * 110, 1500 * dt);
  }
}
// A body thrown, tumbling, falling, lying or knocked out with a joint in a prop breaks it
function bodiesBreakProps() {
  for (const f of fighters) {
    if (!f.W || f.invis || !BREAKING.has(f.state)) continue;
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (Math.abs(f.z - p.z) >= PROP_D + 6) continue;
      const base = propBase(p);
      for (const k in f.W) {
        const j = f.W[k], r = k === 'head' ? L.head : 1;
        if (j.x + r <= p.x - p.w / 2 || j.x - r >= p.x + p.w / 2 || j.y + r <= base - p.h || j.y - r >= base) continue;
        const h = f.rag && f.rag.pts.hip;
        breakProp(p, sgn(h ? h.x - h.px : f.vx || p.x - f.x));
        if (f.state === 'launched') f.vx *= 0.7;   // The crate takes some of the flight
        break;
      }
    }
  }
}
// An item dropping over a prop is moved in depth to land clear of it
function clearOfProps(it) {
  for (const p of props) {
    if (Math.abs(it.x - p.x) < p.w / 2 + 8 && Math.abs(it.z - p.z) < PROP_D + 4) it.z = p.z + (it.z >= p.z ? 1 : -1) * (PROP_D + 4);
  }
}
// A crate (a frame of planks and a brace) or a barrel (bulging staves and two hoops), in wood with
// a dark outline, which reads on a dark or a light backdrop and on every theme; a cracked one shows it
function drawProp(p) {
  const b = propBase(p), l = p.x - p.w / 2, t = b - p.h;
  ctx.globalAlpha = 0.12; ctx.fillStyle = cfg.line;
  ctx.beginPath(); ctx.ellipse(p.x, b, p.w * 0.6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = WOOD; ctx.strokeStyle = PROP_DARK; ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
  if (p.kind === 'crate') {
    ctx.fillRect(l, t, p.w, p.h); ctx.strokeRect(l, t, p.w, p.h);
    ctx.lineWidth = 1;
    ctx.strokeRect(l + 3, t + 3, p.w - 6, p.h - 6);
    path({ x: l + 3, y: b - 3 }, { x: l + p.w - 3, y: t + 3 });
  } else {
    const k = p.w * 0.12;
    ctx.beginPath(); ctx.moveTo(l + k, t); ctx.lineTo(l + p.w - k, t);
    ctx.quadraticCurveTo(l + p.w + k, t + p.h / 2, l + p.w - k, b);
    ctx.lineTo(l + k, b); ctx.quadraticCurveTo(l - k, t + p.h / 2, l + k, t); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.6;
    for (const v of [0.25, 0.75]) path({ x: l + 1, y: t + p.h * v }, { x: l + p.w - 1, y: t + p.h * v });
  }
  if (p.hp < 2) {
    ctx.lineWidth = 1.2;
    path({ x: p.x - 2, y: t + 2 }, { x: p.x + 3, y: t + p.h * 0.35 }, { x: p.x - 1, y: t + p.h * 0.55 }, { x: p.x + 4, y: t + p.h * 0.8 });
  }
  ctx.lineJoin = 'miter';
}
Object.assign(window.__stickmanBrawl, { props, breakProp, layoutProps });

// ---------- Weather (issue #625) ----------
// Optional rain or snow (the Weather setting, off by default; Random picks one of the two for each
// round from the round's own fightRand, and with any other value nothing draws a random number),
// drawn over the backdrop and behind the fight, with small effects on it: rain dims a fireball
// (RAIN_FIRE of its damage, RAIN_GLOW of its glow, half its trail) and snow slows a slide
// (SNOW_SLIDE). Each drop and flake is placed from its index (bgHash) and weatherT, the game
// seconds the weather has fallen for, so there is no state to keep: the weather stops with a pause
// and slows with the slow-motion finish, a paused redraw draws the same picture, and a replay
// draws the rain of its own moment. It flashes nothing, and it moves with the screen shake only
// as the world does, so Reduce flashing and screen shake keeps it steady.
const RAIN_FIRE = 0.7, RAIN_GLOW = 0.55;
const RAIN_AREA = 3500, SNOW_AREA = 5000, WEATHER_MAX = 400;   // World area per drop and per flake, and the most drawn
const RAIN_SLANT = 0.2;   // How far a drop drifts across for each unit it falls
let weatherPicked = 'off';   // The setting this round's weather was picked under
function pickWeather() {
  weatherPicked = cfg.weather;
  weather = cfg.weather === 'random' ? (rand(0, 1) < 0.5 ? 'rain' : 'snow') : cfg.weather === 'rain' || cfg.weather === 'snow' ? cfg.weather : '';
}
// A drop falls from above the screen to the floor at a depth of its own, and a flake does too,
// swaying; light on a dark backdrop (every theme, Day and night included) and dark on a light
// Background color, so it reads on either. Each is one path, stroked or filled once.
function drawWeather() {
  const light = lightBackdrop(), t = weatherT, wide = worldW + 60;
  const wrap = x => ((x % wide) + wide) % wide - 30;
  ctx.beginPath();
  if (weather === 'rain') {
    const n = Math.min(WEATHER_MAX, Math.round(worldW * worldH / RAIN_AREA));
    for (let i = 0; i < n; i++) {
      const v = 560 + bgHash(i) * 240, len = 9 + bgHash(i + 7000) * 9;
      const span = floorTop + bgHash(i + 3000) * DEPTH + len;
      const p = (bgHash(i + 1000) * span + v * t) % span;   // How far it has fallen, from len above the top
      const x = wrap(bgHash(i + 2000) * wide - RAIN_SLANT * p), y = p - len;
      ctx.moveTo(x + RAIN_SLANT * len, y); ctx.lineTo(x, y + len);
    }
    ctx.strokeStyle = light ? 'rgba(60,80,110,0.5)' : 'rgba(170,190,225,0.45)'; ctx.lineWidth = 0.8;
    ctx.stroke();
  } else {
    const n = Math.min(WEATHER_MAX, Math.round(worldW * worldH / SNOW_AREA));
    for (let i = 0; i < n; i++) {
      const v = 28 + bgHash(i) * 36, r = 1.1 + bgHash(i + 7000) * 1.3;
      const span = floorTop + bgHash(i + 3000) * DEPTH + r * 2;
      const p = (bgHash(i + 1000) * span + v * t) % span;
      const x = wrap(bgHash(i + 2000) * wide + 8 * t + Math.sin(t * 0.9 + i * 1.7) * 10), y = p - r;
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = light ? 'rgba(105,120,148,0.7)' : 'rgba(235,240,248,0.8)';
    ctx.fill();
  }
}

// A smear frame: through a strike's active time, the band its lead limb sweeps over the last
// SMEAR_AGE seconds is drawn as a faded fill (drawFighter), so a fast kick reads as a blur of motion
const SMEAR_AGE = 0.07;   // Seconds of the sweep a smear covers
const SMEAR_ROOT = { hF: 'eF', hB: 'eB', eF: 'sh', eB: 'sh', fF: 'kF', fB: 'kB', kF: 'hip', kB: 'hip' };
function updSmear(f) {
  const m = f.move, D = f.V || f.W;
  const on = f.state === 'attack' && m && !m.type && SMEAR_ROOT[m.hit] && !f.rag && D &&
    f.st >= m.wind && f.st < m.wind + m.act;
  if (!on) { f.smear.length = 0; return; }
  const e = D[m.hit], r = D[SMEAR_ROOT[m.hit]];
  // A step that took no time adds nothing, so the list only ever holds SMEAR_AGE seconds
  if (f.smear.length && f.time <= f.smear[f.smear.length - 1].t) return;
  f.smear.push({ t: f.time, ex: e.x, ey: e.y, rx: r.x, ry: r.y });
  while (f.time - f.smear[0].t > SMEAR_AGE) f.smear.shift();
}
function update(dt, real = dt) {
  if (weather) weatherT += dt;
  driftLedges(dt);   // Moving platforms (#625): nothing drifts with the setting off
  roundRulesStep();
  for (const f of fighters) f.update(dt);
  // Avoid overlap. A fighter standing on a ledge is pushed no further than its end: 1-2 px past
  // it, each step it turned to air, its walk brought it back to land and the push moved it off
  // again (#503)
  // A wall runner on its way to the wall runs past whoever stands in the way: pushed back by a
  // target between it and the wall, it ran in place until the move timed out (#530)
  const passing = f => f.state === 'attack' && f.move && f.move.type === 'wallrun' && f.md.ph === 'run';
  for (let i = 0; i < fighters.length; i++) {
    const a = fighters[i];
    // Height above the floor or ledge it stands on, so fighters on one ledge are pushed apart too
    if (!SOLID.has(a.state) || a.alt - a.surfaceAlt() > 20 || passing(a)) continue;
    for (let j = i + 1; j < fighters.length; j++) {
      const b = fighters[j];
      const dz = b.z - a.z, adz = Math.abs(dz);
      if (!SOLID.has(b.state) || b.alt - b.surfaceAlt() > 20 || Math.abs(b.alt - a.alt) > 20 || adz > 10 || passing(b)) continue;
      const dx = b.x - a.x, ad = Math.abs(dx);
      if (ad < 16) {
        const s = dx !== 0 ? sgn(dx) : (a.id < b.id ? 1 : -1), push = (16 - ad) * 0.5;
        const ka = span(ledgeOf(a)), kb = span(ledgeOf(b));
        a.x = clamp(a.x - s * push, ka[0], ka[1]); b.x = clamp(b.x + s * push, kb[0], kb[1]);
        // Teammates bunched together also spread front to back
        if (!isEnemy(a, b)) {
          const sz = dz !== 0 ? sgn(dz) : (a.id < b.id ? 1 : -1), pz = (10 - adz) * 0.08;
          a.z = clamp(a.z - sz * pz, 0, DEPTH); b.z = clamp(b.z + sz * pz, 0, DEPTH);
        }
      }
    }
  }
  if (props.length) standClear(dt);
  for (const f of fighters) {
    // Here, once for every way into these states (a fall, a landing from a launch or a throw),
    // and before the joints are taken, so a ragdoll made from them starts where the body lay
    if (LYING.has(f.state)) f.inWalls();
    else if (!f.rag && f.state !== 'splat' && f.state !== 'wait') f.headInWalls();
    f.stepLook(dt);
    f.W = f.rag ? f.rag.pts : f.settled(f.joints());
    f.V = f.rag ? ragView(f.rag) : f.viewJoints();
    updSmear(f);
    if (f.koPending) { f.koPending = false; f.ko(0, -40); f.W = f.V = f.rag.pts; }
    // Afterimages
    if (f.trailOn && !f.invis) {
      f.trailT -= dt;
      if (f.trailT <= 0) {
        f.trailT = 0.03;
        const snap = {};
        const D = f.V || f.W;
        for (const k of JOINTS) snap[k] = { x: D[k].x, y: D[k].y };
        f.trail.push({ p: snap, life: 1 });
        if (f.trail.length > 10) f.trail.shift();
      }
    }
    for (let i = f.trail.length - 1; i >= 0; i--) {
      f.trail[i].life -= dt * 3.5;
      if (f.trail[i].life <= 0) f.trail.splice(i, 1);
    }
  }
  if (props.length) bodiesBreakProps();
  for (const f of fighters) f.checkHit();
  updateShots(dt);
  updateItems(dt);
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 300 * dt; s.life -= dt * 2.5;
    if (s.life <= 0) sparks.splice(i, 1);
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    fx[i].t += dt;
    if (fx[i].t >= fx[i].dur) fx.splice(i, 1);
  }
  checkRound(dt, real);
}

// ---------- Rendering ----------
function colorOf(f) {
  if (cfg.mode === 'teams') return TEAM_COLOR[f.team];
  if (cfg.colorful) return `hsl(${f.hue},80%,66%)`;
  return cfg.line;
}
// ---------- Name tags and head gear ----------
// Names come from the owner as one comma-separated text (an ASCII comma, or the full-width
// ， or 、 a Chinese keyboard types): trimmed, cut to 12 characters,
// given to fighters in order; an empty entry leaves that fighter as #n.
// A character is what the reader sees as one (a grapheme), so an emoji joined from several code
// points is never split and a flag counts once (issue #252); code points where there is no
// Intl.Segmenter.
const graphemes = typeof Intl === 'object' && Intl.Segmenter
  ? (seg => t => Array.from(seg.segment(t), s => s.segment))(new Intl.Segmenter(undefined, { granularity: 'grapheme' }))
  : t => Array.from(t);
const parseNames = s => String(s ?? '').split(/[,，、]/).map(t => graphemes(t.trim()).slice(0, 12).join(''));
const nameOf = f => cfg.names[f.id] || '';
const labelOf = f => nameOf(f).toUpperCase() || '#' + (f.id + 1);
// The joints a health bar and a name tag are placed from: the drawn ones, which the crown and the
// head gear are drawn on, so breathing, a taunt or the head's lag lifting the drawn head above the
// game head does not slide the crown or the bun under the bar (issue #589)
const tagJoints = f => f.V || f.W;
// Where a health bar starts: centred on the head, kept inside the side walls (issue #352)
const hpBarX = f => clamp(tagJoints(f).head.x - 13, 0, worldW - 26);
// How far above the head (or 30 above the hip, if higher) a health bar's top is: clear of the
// King's crown and the topknot's bun, which reach 17.3 above the head (issue #544), while at the
// jump ceiling, the head about 20.7 below the screen top, the bar still starts on screen
const HP_BAR_UP = 20.5;
// The y a health bar's top is HP_BAR_UP above: the head, or 30 above the hip if higher. Never
// less than HP_BAR_UP, so a drawn head lifted at the jump ceiling keeps the bar on screen
const hpBarY = f => { const J = tagJoints(f); return Math.max(Math.min(J.head.y, J.hip.y - 30), HP_BAR_UP); };
function drawNameTags(list) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = '700 9px sans-serif';
  for (const f of list) {
    const name = nameOf(f);
    if (!name || !f.alive || !f.W || f.invis) continue;
    const hx = tagJoints(f).head.x, hy = hpBarY(f);
    ctx.globalAlpha = 0.85 * f.alpha; ctx.fillStyle = colorOf(f);
    // Near the top of a high jump the tag above the health bar would leave the screen:
    // there it moves beside the bar instead, its 9 px text kept below the top edge
    // Either way it is kept inside the side walls (issue #248): centred on the head but moved in,
    // or by the right wall put left of the bar instead of right of it
    const m = ctx.measureText(name).width, w = typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
    if (hy - HP_BAR_UP - 12 >= 0) ctx.fillText(name, clamp(hx, w / 2, worldW - w / 2), hy - HP_BAR_UP - 3);
    else {
      ctx.textAlign = 'left';
      // Placed from the bar, which a wall may have moved in from the head
      const bx = hpBarX(f), x = bx + 29 + w <= worldW ? bx + 29 : Math.max(0, bx - 3 - w);
      ctx.fillText(name, x, Math.max(hy - HP_BAR_UP + 5, 9)); ctx.textAlign = 'center';
    }
  }
  ctx.globalAlpha = 1;
}
// Chosen by index, so a fighter keeps the same gear every round
const GEAR = ['headband', 'mask', 'cap', 'topknot'];
const gearOf = f => GEAR[f.id % GEAR.length];
Object.assign(window.__stickmanBrawl, { nameOf, gearOf, newRound, render });
Object.defineProperty(window.__stickmanBrawl, 'winnerText', { get: winnerText });
Object.defineProperty(window.__stickmanBrawl, 'tournament', { get: () => tourney });
Object.defineProperty(window.__stickmanBrawl, 'roundOver', { get: () => roundOver });
window.__stickmanBrawl.bracketBox = bracketBox;
// fac is the way the face looks: the body's, or a mirrored shadow clone's (issue #590)
function drawHeadgear(f, J, col, alpha, fac = f.drawFacing()) {
  const h = J.head, r = L.head;
  // u points from the neck up through the head; v points the way the face looks, which is the
  // way the body is drawn, reversed in a spinning move (issue #250)
  const dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d, vx = -uy * fac, vy = ux * fac;
  const at = (a, b) => ({ x: h.x + (vx * a + ux * b) * r, y: h.y + (vy * a + uy * b) * r });
  const wave = Math.sin(f.time * 9) * 0.25;
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
  switch (gearOf(f)) {
    case 'headband':   // a band across the forehead, two tails flying from a knot at the back
      path(at(-1, 0.4), at(1, 0.4));
      path(at(-1, 0.4), at(-1.9, 0.5 + wave), at(-2.6, 0.2 + wave));
      path(at(-1, 0.4), at(-1.8, 0 - wave), at(-2.4, -0.3 - wave));
      break;
    case 'mask':       // an eye slit over the face and a short knot at the back
      path(at(0, 0.4), at(1, 0.4)); path(at(0, -0.1), at(1, -0.1));
      path(at(-1, 0.2), at(-1.7, 0.1 + wave));
      break;
    case 'cap':        // a band with a brim to the front and a button on top
      path(at(-1, 0.3), at(1.9, 0.3)); path(at(0, 1), at(0, 1.3));
      break;
    default:           // topknot: a small bun on a short stalk at the top of the head
      path(at(-0.2, 1), at(-0.3, 1.3));
      ctx.beginPath(); const k = at(-0.35, 1.65); ctx.arc(k.x, k.y, r * 0.35, 0, Math.PI * 2); ctx.stroke();
  }
}
function path(...pts) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}
const LIMB_UPPER = 0.9, LIMB_LOWER = 0.72;
function drawSkeleton(J, col, alpha, width, headFill) {
  ctx.strokeStyle = col; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const glow = musicGlow(); if (glow) { ctx.shadowColor = col; ctx.shadowBlur = glowBlur(10 * glow); }
  // Line weight thins from the torso out, as a brush stroke does toward the hands and feet:
  // upper arms and thighs at LIMB_UPPER of the width, forearms and shins at LIMB_LOWER
  const limb = (a, b, c) => {
    ctx.lineWidth = width * LIMB_UPPER; path(a, b);
    ctx.lineWidth = width * LIMB_LOWER; path(b, c);
  };
  ctx.globalAlpha = alpha * 0.55;
  limb(J.sh, J.eB, J.hB); limb(J.hip, J.kB, J.fB);
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  path(J.hip, J.sh, J.head);
  ctx.beginPath(); ctx.arc(J.head.x, J.head.y, L.head, 0, Math.PI * 2);
  if (headFill) { ctx.fillStyle = headSky ? bg.dayNightAt(headSky, J.head.x, J.head.y) : headCol; ctx.fill(); }
  ctx.stroke();
  limb(J.hip, J.kF, J.fF); limb(J.sh, J.eF, J.hF);
  if (glow) ctx.shadowBlur = 0;
}
// Glows add light on a dark backdrop. On a light Background color added light saturates to
// white, so there they darken it as ink would ('multiply'), and a white core takes the glow's
// own color (issue #532). Set by render() from the backdrop.
let glowOp = 'lighter';
const glowCore = col => (glowOp === 'lighter' ? '#ffffff' : col);
// Whether the Plain backdrop's color is light: its luma ('#rrggbb' or 'rgb(r,g,b)') over half
function lightBackdrop() {
  if (cfg.bgTheme !== 'plain') return false;
  const c = cfg.bg, v = c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).map(Number);
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 127.5;
}
function drawAura(f, col) {
  const J = f.V || f.W;
  ctx.save();
  // The wisps stray up to 16 to a side of a joint and 6 below it (below), each 2 wide
  let x1 = -Infinity, y1 = -Infinity;
  for (const k of JOINTS) { x1 = Math.max(x1, J[k].x); y1 = Math.max(y1, J[k].y); }
  glowClip(x1, y1, 18, 12);
  ctx.globalCompositeOperation = glowOp;
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.shadowColor = col; ctx.shadowBlur = glowBlur(12);
  // Places come from drawRand and the fighter's clock, so a paused redraw draws the same wisps
  const k = Math.floor(f.time * 30);
  for (let i = 0; i < 12; i++) {
    const s = f.id * 977 + k * 61 + i * 13;
    const j = J[JOINTS[Math.floor(bgHash(s) * JOINTS.length)]];
    const x = j.x + drawRand(s + 0.1, -9, 9), y = j.y + drawRand(s + 0.2, -6, 6);
    ctx.globalAlpha = drawRand(s + 0.3, 0.2, 0.6) * f.aura;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + drawRand(s + 0.4, -7, 7), y - drawRand(s + 0.5, 8, 16), x + drawRand(s + 0.6, -4, 4), y - drawRand(s + 0.7, 18, 32));
    ctx.stroke();
  }
  ctx.restore();
}
function drawFighter(f) {
  const J = f.V || f.W;
  if (!J || f.invis) return;
  const col = colorOf(f);
  for (const tr of f.trail) drawSkeleton(tr.p, col, tr.life * 0.3 * f.alpha, 2, false);
  // Speed lines streaming behind a dashing fighter; their places come from bgHash and the
  // fighter's clock, so a paused redraw draws the same lines
  if (f.dash > 0 && Math.abs(f.vx) > 300 && !cfg.reduceMotion) {
    const back = -sgn(f.vx), top = J.head.y, bot = Math.max(J.fF.y, J.fB.y), k = Math.floor(f.time * 30);
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const h = bgHash(f.id * 97 + k * 7 + i), y = top + (bot - top) * (i + 0.2 + h * 0.6) / 5;
      const x = f.x + back * (10 + h * 8), len = 25 + bgHash(f.id * 53 + k * 5 + i) * 35;
      ctx.globalAlpha = (0.2 + h * 0.25) * f.alpha;
      path({ x, y }, { x: x + back * len, y });
    }
    ctx.globalAlpha = 1;
  }
  // The smear of a strike (updSmear): the tip's path out and the root's path back
  if (f.smear.length > 1) {
    const s = f.smear, a = s[0], b = s[s.length - 1];
    if (Math.hypot(b.ex - a.ex, b.ey - a.ey) > 8) {
      ctx.globalAlpha = 0.35 * f.alpha; ctx.fillStyle = col;
      ctx.beginPath();
      for (const p of s) ctx.lineTo(p.ex, p.ey);
      for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(s[i].rx, s[i].ry);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  if (f.aura > 0 && f.alive) drawAura(f, col);
  if (f.move && f.move.type === 'clones' && f.md && f.md.clones) {
    // Shadow clones: faded copies in the fighter's pose; fac -1 mirrors one to face the other way.
    // They wear the caster's head gear, faded as they are (issue #590)
    for (const c of f.md.clones) {
      const C = {};
      for (const k of JOINTS) C[k] = { x: c.x + (J[k].x - f.x) * c.fac, y: J[k].y - c.alt };
      drawSkeleton(C, col, 0.5 * c.a, 3, true);
      if (cfg.headgear) drawHeadgear(f, C, col, 0.5 * c.a, f.drawFacing() * c.fac);
    }
  }
  const base = (f.alive ? 1 : 0.5) * f.alpha;
  const frozen = f.state === 'frozen';
  drawSkeleton(J, f.flash > 0 ? '#ffffff' : frozen ? ELEMENT.ice : col, base, 3.2, true);
  if (cfg.headgear) drawHeadgear(f, J, col, base);
  if (f.king && f.alive) drawCrown(J, f.alpha);
  if (frozen) {
    // A block of ice around the body
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of JOINTS) { const p = J[k]; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    x0 -= 8; y0 -= L.head + 4; x1 += 8; y1 += 4;
    ctx.globalAlpha = 0.18; ctx.fillStyle = ELEMENT.ice; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 0.6; ctx.strokeStyle = ELEMENT.ice; ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    path({ x: x0 + 4, y: y0 + 10 }, { x: x0 + 12, y: y0 + 2 });
  }
  ctx.globalAlpha = 1;
  const m = f.move;
  if (m && f.md && m.type === 'fireball' && f.md.ph === 'charge') {
    // The fireball growing between the hands
    const H = mid(J.hF, J.hB), r = 3 + Math.min(1, f.st / 0.4) * 8 + Math.sin(f.time * 40);
    ctx.save(); ctx.globalCompositeOperation = glowOp;
    const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.6);
    g.addColorStop(0, '#ffe28a'); g.addColorStop(0.5, ELEMENT.fire); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(H.x, H.y, r * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (m && f.md && m.type === 'shield' && f.md.ph === 'up') {
    // A curved barrier in front of the open palm
    const c = mid(J.sh, J.hip), fac = f.facing, flick = 0.85 + Math.sin(f.time * 30) * 0.1;
    ctx.save(); glowClip(c.x, c.y, 42, 12); ctx.globalCompositeOperation = glowOp;
    ctx.shadowColor = col; ctx.shadowBlur = glowBlur(12); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (fac > 0) ctx.arc(c.x - 6, c.y, 34, -1, 1); else ctx.arc(c.x + 6, c.y, 34, Math.PI - 1, Math.PI + 1);
    ctx.globalAlpha = 0.18 * flick; ctx.fill();
    ctx.globalAlpha = 0.8 * flick; ctx.stroke();
    ctx.restore();
  }
  if (f.ghost) {
    // Rapid punches: several afterimage fists, placed by drawRand and the fighter's clock
    ctx.strokeStyle = col; ctx.lineWidth = 2.5;
    const k = Math.floor(f.time * 30);
    for (let i = 0; i < 7; i++) {
      const s = f.id * 769 + k * 59 + i * 17;
      const p = { x: J.sh.x + f.facing * drawRand(s, 16, 38), y: J.sh.y + drawRand(s + 0.1, -16, 10) };
      ctx.globalAlpha = drawRand(s + 0.2, 0.25, 0.6);
      path(J.sh, p);
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (m && m.type === 'beam' && f.md) {
    const md = f.md, H = mid(J.hF, J.hB);
    ctx.save();
    ctx.globalCompositeOperation = glowOp; ctx.lineCap = 'round';
    if (md.ph === 'charge') {
      const r = 3 + Math.min(1, f.st / 0.75) * 8 + Math.sin(f.time * 50);
      const g = ctx.createRadialGradient(H.x, H.y, 0, H.x, H.y, r * 1.8);
      g.addColorStop(0, glowCore(col)); g.addColorStop(0.4, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(H.x, H.y, r * 1.8, 0, Math.PI * 2); ctx.fill();
    } else if (md.ph === 'fire' && md.w > 0 && md.O) {
      // Its widest line is 2.8 w across and its end 2.8 w in radius
      glowClip(Math.max(md.O.x, md.E.x), Math.max(md.O.y, md.E.y), 3 * md.w, 25);
      ctx.shadowColor = col; ctx.shadowBlur = glowBlur(25);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.lineWidth = md.w * 2.8; path(md.O, md.E);
      ctx.globalAlpha = 0.85; ctx.lineWidth = md.w * 1.7; path(md.O, md.E);
      ctx.strokeStyle = glowCore(col); ctx.globalAlpha = 1; ctx.lineWidth = md.w * 0.8; path(md.O, md.E);
      ctx.fillStyle = glowCore(col);
      ctx.beginPath(); ctx.arc(md.O.x, md.O.y, md.w * 1.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(md.E.x, md.E.y, md.w * drawRand(f.id * 397 + Math.floor(f.time * 30) * 53, 1.8, 2.8), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawFx(o, layer) {
  // Full-screen effects that flash or flicker; Reduce motion hides them
  if (cfg.reduceMotion && (o.type === 'flash' || o.type === 'focus')) return;
  const u = o.t / o.dur;
  if (o.type === 'crack' && layer === 0) {
    const a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
    if (o.kind === 'ground') {
      ctx.globalAlpha = 0.35 * a; ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.ellipse(o.x, o.y, o.size * 0.35, o.size * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.55 * a; ctx.strokeStyle = cfg.line; ctx.lineWidth = 0.9;
    for (const pts of o.lines) {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  } else if (o.type === 'dust' && layer === 0) {
    const k = easeOut(u);
    ctx.fillStyle = cfg.line;
    for (const b of o.balls) {
      ctx.globalAlpha = 0.22 * (1 - u);
      ctx.beginPath();
      ctx.ellipse(o.x + b.dx + b.vx * o.dur * k, o.y + b.vy * o.dur * k, b.r * (0.7 + u), b.r * (0.4 + u * 0.5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (o.type === 'debris' && layer === 1) {
    ctx.fillStyle = cfg.line; ctx.globalAlpha = 0.8 * (1 - u * u);
    for (const b of o.bits) {
      const t = Math.min(o.t, b.tl);
      const x = clamp(o.x + b.vx * t, 0, worldW), y = o.y + b.vy * t + DEBRIS_G * t * t;
      ctx.save(); ctx.translate(x, y); ctx.rotate(b.spin * t);
      ctx.fillRect(-b.s / 2, -b.s / 2, b.s, b.s);
      ctx.restore();
    }
  } else if (o.type === 'planks' && layer === 1) {
    // A broken prop's planks tumble, land flat as debris chips do, and fade (#625)
    ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
    ctx.fillStyle = WOOD; ctx.strokeStyle = PROP_DARK; ctx.lineWidth = 0.8;
    for (const b of o.bits) {
      const t = Math.min(o.t, b.tl);
      const x = clamp(o.x + b.vx * t, 0, worldW), y = o.y + b.vy * t + DEBRIS_G * t * t;
      ctx.save(); ctx.translate(x, y - 1.5); ctx.rotate(o.t < b.tl ? b.spin * t : 0);
      ctx.fillRect(-b.len / 2, -1.5, b.len, 3); ctx.strokeRect(-b.len / 2, -1.5, b.len, 3);
      ctx.restore();
    }
  } else if (o.type === 'puff' && layer === 1) {
    ctx.fillStyle = SMOKE;
    for (const b of o.balls) {
      ctx.globalAlpha = 1 - u;
      ctx.beginPath(); ctx.arc(o.x + b.dx * (1 + u), o.y + b.dy * (1 + u) - u * 10, b.r * (0.6 + u * 0.8), 0, Math.PI * 2); ctx.fill();
    }
  } else if (o.type === 'log' && layer === 0) {
    // The log left in the fighter's place topples over, then fades
    const fall = Math.min(1, o.t / 0.35), a = o.dir * Math.PI / 2 * ease(fall);
    const H = 46, R = 6;
    ctx.save();
    ctx.translate(o.x, o.y); ctx.rotate(a);
    ctx.globalAlpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
    ctx.fillStyle = WOOD; ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 1.2;
    ctx.fillRect(-R, -H, R * 2, H); ctx.strokeRect(-R, -H, R * 2, H);
    ctx.beginPath(); ctx.moveTo(-R, -H * 0.6); ctx.lineTo(0, -H * 0.55); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -H, R, 2.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#c99a63'; ctx.fill(); ctx.stroke();
    ctx.restore();
  } else if (o.type === 'mark' && layer === 0) {
    // Where lightning will strike: a pulsing ring on the floor
    const p = 0.6 + Math.sin(o.t * 30) * 0.4;
    ctx.globalAlpha = 0.7 * p; ctx.strokeStyle = o.col; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(o.x, o.y, 24, 5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 0.15 * p; ctx.fillStyle = o.col; ctx.fill();
  } else if (o.type === 'bolt' && layer === 1) {
    let x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of o.pts) { x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    ctx.save(); glowClip(x1, y1, 4, 18); ctx.globalCompositeOperation = glowOp; ctx.lineJoin = 'round';
    ctx.shadowColor = o.col; ctx.shadowBlur = glowBlur(18);
    for (const [w, col, a] of [[7, o.col, 0.5], [2.5, glowCore(o.col), 1]]) {
      ctx.globalAlpha = a * (1 - u); ctx.strokeStyle = col; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(o.pts[0][0], o.pts[0][1]);
      for (let i = 1; i < o.pts.length; i++) ctx.lineTo(o.pts[i][0], o.pts[i][1]);
      ctx.stroke();
    }
    ctx.restore();
  } else if (o.type === 'flame' && layer === 1) {
    // A few flickering tongues of fire that shrink away
    // Their flicker comes from drawRand and the effect's clock, so a paused redraw keeps it
    ctx.save(); ctx.globalCompositeOperation = glowOp;
    const k = Math.floor(o.t * 30);
    for (let i = 0; i < 5; i++) {
      const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
      const x = o.x + (i - 2) * 5, h = (14 + drawRand(s, 0, 8)) * (1 - u) * (i % 2 ? 0.7 : 1);
      ctx.globalAlpha = 0.7 * (1 - u); ctx.fillStyle = i % 2 ? '#ffe28a' : ELEMENT.fire;
      ctx.beginPath(); ctx.moveTo(x - 4, o.y); ctx.quadraticCurveTo(x + drawRand(s + 0.1, -3, 3), o.y - h * 1.4, x + 4, o.y); ctx.fill();
    }
    ctx.restore();
  } else if (o.type === 'ring' && layer === 1) {
    const r = o.r0 + (o.r1 - o.r0) * easeOut(u);
    ctx.globalAlpha = 1 - u; ctx.strokeStyle = o.col || '#ffffff'; ctx.lineWidth = o.w * (1 - u * 0.6);
    ctx.beginPath();
    if (o.flat) ctx.ellipse(o.x, o.y, r, r * 0.22, 0, 0, Math.PI * 2);
    else ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (o.type === 'focus' && layer === 2) {
    // Speed lines, placed by drawRand and the effect's clock like the flames above
    const R = Math.hypot(worldW, worldH), k = Math.floor(o.t * 30);
    ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = cfg.line;
    for (let i = 0; i < 46; i++) {
      const s = o.x * 3.1 + o.y * 1.7 + k * 61 + i * 13;
      const a = drawRand(s, 0, Math.PI * 2), w = drawRand(s + 0.1, 0.004, 0.014), rin = drawRand(s + 0.2, 70, 130);
      ctx.beginPath();
      ctx.moveTo(o.x + Math.cos(a) * rin, o.y + Math.sin(a) * rin);
      ctx.lineTo(o.x + Math.cos(a - w) * R, o.y + Math.sin(a - w) * R);
      ctx.lineTo(o.x + Math.cos(a + w) * R, o.y + Math.sin(a + w) * R);
      ctx.fill();
    }
  } else if (o.type === 'flash' && layer === 3) {
    ctx.globalAlpha = 0.35 * (1 - u); ctx.fillStyle = '#ffffff';
    ctx.fillRect(-50, -50, worldW + 100, worldH + 100);
  }
  ctx.globalAlpha = 1;
}
// ---------- Background themes ----------
// Drawn in code with a few dark, low-contrast shapes, so the figures stay readable. A theme
// is painted once into an offscreen canvas and copied each frame; the copy is repainted only
// when the size, the device pixel ratio, the figure size, the theme or (for Day and night)
// the time-of-day phase changes. Plain is the flat background color, as before, and makes
// no canvas.
const bg = {
  now: () => new Date(),   // Replaced in tests to set the clock
  builds: 0,               // Times the cache was painted, for tests
  canvas: null, key: '',
  // Sky gradient, top to bottom, for each time of day
  SKY: {
    night: ['#04060d', '#0b1020', '#121830'],
    dawn: ['#141a33', '#2a2440', '#4a3040'],
    day: ['#18283e', '#22364e', '#2e4458'],
    dusk: ['#1a1430', '#3a2034', '#4c2a26'],
  },
  skyPhase(d) {
    const h = d.getHours() + d.getMinutes() / 60;
    return h < 5 || h >= 20.5 ? 'night' : h < 7.5 ? 'dawn' : h < 18 ? 'day' : 'dusk';
  },
  // The fill inside a head: the backdrop behind the fighters' heads (the wall or the sky), so a
  // head reads as an outline over the theme rather than a dark disc. Day and night has none
  // here: its heads stand over a bright sky, near-black buildings or the floor, so each head
  // takes the color at its own place (dayNightAt, issue #497)
  headFill(theme, date) {
    if (theme === 'dojo') return '#1a1510';
    if (theme === 'rooftop') return bg.SKY.night[1];
    if (theme === 'comic') return '#16141d';
    return cfg.bg;
  },
  // The color bgPaint gives Day and night at the world point (x, y) under the sky stops given:
  // the floor, a skyline building (its lit windows aside) or the sky gradient at that height
  dayNightAt(stops, x, y) {
    const px = x * S, py = y * S, floorY = floorTop * S;
    if (py >= floorY) return '#0c0d12';
    for (const b of bgBuildings(floorY)) {
      if (b.x > px) break;
      if (px < b.x + b.w + 1 && py >= floorY - b.h) return '#0a0c14';
    }
    const t = clamp(py / floorY, 0, 1) * (stops.length - 1), i = Math.min(Math.floor(t), stops.length - 2);
    const c0 = stops[i], c1 = stops[i + 1], k = t - i;
    let out = '#';
    for (let j = 1; j < 7; j += 2) {
      const a = parseInt(c0.slice(j, j + 2), 16), b = parseInt(c1.slice(j, j + 2), 16);
      out += Math.round(a + (b - a) * k).toString(16).padStart(2, '0');
    }
    return out;
  },
};
let headCol = cfg.bg;      // This frame's head fill, set by render()
let headSky = null;        // This frame's Day and night sky stops, or null under any other theme
// A fixed pseudo-random value in [0, 1) for an index, so the drawing never touches
// fightRand and looks the same every time it is repainted
const bgHash = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// A number from a to b that bgHash picks for the key s: effects drawn each frame take their
// flicker from it, never from fightRand, so a paused redraw draws the same picture and
// drawing never shifts the fight's random sequence (issue #501)
const drawRand = (s, a, b) => a + bgHash(s) * (b - a);
function bgSky(c, top, bottom, colors) {
  const g = c.createLinearGradient(0, top, 0, bottom);
  colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
  c.fillStyle = g; c.fillRect(0, 0, SW, bottom);
}
// The skyline's buildings, left to right, as { i, x, w, h } in screen pixels
function* bgBuildings(floorY) {
  for (let x = -10, i = 0; x < SW; i++) {
    const w = 40 + bgHash(i) * 90, h = floorY * (0.18 + bgHash(i + 50) * 0.32);
    yield { i, x, w, h };
    x += w + 4 + bgHash(i + 99) * 14;
  }
}
function bgSkyline(c, floorY, lit) {
  for (const { i, x, w, h } of bgBuildings(floorY)) {
    c.fillStyle = '#0a0c14'; c.fillRect(x, floorY - h, w + 1, h);
    c.fillStyle = '#3a3420';
    for (let wy = floorY - h + 10; wy < floorY - 12; wy += 16)
      for (let wx = x + 7, j = 0; wx < x + w - 10; wx += 13, j++)
        if (bgHash(i * 131 + wy * 7 + j) < lit) c.fillRect(wx, wy, 5, 7);
  }
}
function bgPaint(c, theme, date) {
  const floorY = floorTop * S;
  c.fillStyle = cfg.bg; c.fillRect(0, 0, SW, SH);
  if (theme === 'dojo') {
    c.fillStyle = '#1a1510'; c.fillRect(0, 0, SW, floorY);
    const pw = Math.max(80, SW / 7), top = SH * 0.08, bottom = floorY - SH * 0.05;
    for (let x = pw * 0.2; x + pw * 0.8 < SW; x += pw) {
      c.fillStyle = '#29231a'; c.fillRect(x, top, pw * 0.8, bottom - top);
      c.fillStyle = '#1a1510';
      for (let k = 1; k < 3; k++) c.fillRect(x + pw * 0.8 * k / 3 - 1, top, 2, bottom - top);
      for (let y = top + (bottom - top) / 4; y < bottom - 4; y += (bottom - top) / 4) c.fillRect(x, y - 1, pw * 0.8, 2);
    }
    c.fillStyle = '#120e0a'; c.fillRect(0, floorY - 6, SW, 6);
    c.fillStyle = '#17120c'; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#100c08';
    const bh = Math.max(14, (SH - floorY) / 8);
    for (let y = floorY, r = 0; y < SH; y += bh, r++) {
      c.fillRect(0, y, SW, 1.5);
      for (let x = (r % 2) * 90; x < SW; x += 180) c.fillRect(x, y, 1.5, bh);
    }
  } else if (theme === 'rooftop') {
    bgSky(c, 0, floorY, bg.SKY.night);
    c.fillStyle = '#353a4c'; c.beginPath(); c.arc(SW * 0.8, SH * 0.16, SH * 0.055, 0, Math.PI * 2); c.fill();
    bgSkyline(c, floorY, 0.22);
    c.fillStyle = '#0c0d12'; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#16171e'; c.fillRect(0, floorY, SW, 3);
  } else if (theme === 'comic') {
    c.fillStyle = '#16141d'; c.fillRect(0, 0, SW, SH);
    const cx = SW / 2, cy = SH / 2, r = Math.hypot(SW, SH);
    c.fillStyle = '#1c1a25';
    for (let i = 0; i < 48; i += 2) {
      const a = i / 48 * Math.PI * 2, b = (i + 1) / 48 * Math.PI * 2;
      c.beginPath(); c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.lineTo(cx + Math.cos(b) * r, cy + Math.sin(b) * r);
      c.fill();
    }
    c.fillStyle = '#24212f';
    for (let y = 7; y < SH; y += 14) for (let x = 7 + ((y - 7) / 14) % 2 * 7; x < SW; x += 14) {
      const d = Math.hypot(x - cx, y - cy) / (r / 2);
      if (d > 0.35) { c.beginPath(); c.arc(x, y, Math.min(4, d * 3.2), 0, Math.PI * 2); c.fill(); }
    }
  } else if (theme === 'daynight') {
    const phase = bg.skyPhase(date);
    bgSky(c, 0, floorY, bg.SKY[phase]);
    if (phase === 'night') {
      c.fillStyle = '#5a6078';
      for (let i = 0; i < 90; i++) c.fillRect(bgHash(i) * SW, bgHash(i + 300) * floorY * 0.7, 1.5, 1.5);
    }
    bgSkyline(c, floorY, phase === 'day' ? 0 : phase === 'night' ? 0.22 : 0.1);
    c.fillStyle = '#0c0d12'; c.fillRect(0, floorY, SW, SH - floorY);
  }
}
// Called from render() for any theme but Plain, after the flat fill; (ox, oy) is the screen shake
function drawBackground(ox, oy) {
  // Before the window has a real size the cache would be 0 x 0, which drawImage refuses
  if (!(SW > 0 && SH > 0)) return;
  const date = bg.now();
  // Day and night's picture depends only on the phase, so the cache is rebuilt when the phase
  // changes, not each minute (issue #266)
  const phase = cfg.bgTheme === 'daynight' ? bg.skyPhase(date) : '';
  // No cfg.bg: every theme paints over the whole backdrop, so the color never shows in it
  const key = [cfg.bgTheme, SW, SH, dpr, S, phase].join();
  if (!bg.canvas && typeof document.createElement === 'function') bg.canvas = document.createElement('canvas');
  // The slow-motion finish zooms the backdrop with the world, about the same point, so its
  // painted floor line stays on the world floor (issue #219). Zoomed in about a point on the
  // screen, the backdrop drawn larger still covers the whole screen. Screen shake offsets it
  // as it does the world, so the painted floor does not slide under the fighters (issue #254);
  // for the few frames a shake lasts, it can uncover a strip as wide as the shake at an edge.
  const zm = viewZoom(), z = zm ? zm.z : 1;
  const tx = ox * z + (zm ? zm.cx * (1 - z) : 0), ty = oy * z + (zm ? zm.cy * (1 - z) : 0);
  if (zm || tx || ty) ctx.setTransform(dpr * z, 0, 0, dpr * z, tx * dpr, ty * dpr);
  if (!bg.canvas) { bgPaint(ctx, cfg.bgTheme, date); return; }   // No offscreen canvas: paint every frame
  if (key !== bg.key) {
    bg.key = key; bg.builds++;
    bg.canvas.width = Math.round(SW * dpr); bg.canvas.height = Math.round(SH * dpr);
    const c = bg.canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgPaint(c, cfg.bgTheme, date);
  }
  ctx.drawImage(bg.canvas, 0, 0, SW, SH);
}
window.__stickmanBrawl.bg = bg;
// A shot in flight, with its glow; render() sets the compositing mode and clips it
function drawShot(s) {
  ctx.shadowColor = s.col; ctx.shadowBlur = glowBlur(14);
  if (s.kind === 'ice') {
    // A thin diamond pointing where it flies
    const a = Math.atan2(s.vy, s.vx), c = Math.cos(a), sn = Math.sin(a);
    const pt = (f, w) => ({ x: s.x + c * f - sn * w, y: s.y + sn * f + c * w });
    ctx.fillStyle = s.col; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (const p of [pt(9, 0), pt(-2, 3), pt(-12, 0), pt(-2, -3)]) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill();
    return;
  }
  if (s.kind === 'boomerang') { ctx.strokeStyle = s.col; ctx.lineWidth = 3; ctx.lineCap = 'round'; boomerangPath(s.x, s.y, s.age * 20, 8); return; }
  if (s.kind === 'star') {
    // A spinning four-pointed star
    const a0 = s.life * 25;
    ctx.fillStyle = s.col; ctx.globalAlpha = 0.95; ctx.shadowBlur = glowBlur(6);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = a0 + i * Math.PI / 4, r = i % 2 ? 2 : 6.5;
      ctx.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    return;
  }
  const r = s.kind === 'fire' ? 11 + Math.sin(s.life * 40) * 1.5 : 7;
  const dim = s.kind === 'fire' && weather === 'rain' ? RAIN_GLOW : 1;   // A fireball burns paler in rain (#625)
  ctx.fillStyle = s.col; ctx.globalAlpha = 0.6 * dim;
  ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = s.kind === 'fire' ? '#ffe28a' : glowCore(s.col); ctx.globalAlpha = dim;
  ctx.beginPath(); ctx.arc(s.x, s.y, r / 2, 0, Math.PI * 2); ctx.fill();
}
function render() {
  if (replay.phase === 'play' && replay.buf.length) renderReplay();
  else drawScene();
}
// Draws the fight as it stands, or the replay's frame that renderReplay() has put in its place
function drawScene() {
  redraw = false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = cfg.bg; ctx.fillRect(0, 0, SW, SH);
  // Shake only decays in a running step, so a paused redraw (a setting changed) draws without
  // it instead of moving the picture by a new random offset each time (issue #424)
  const sk = cfg.reduceMotion || paused ? 0 : shake;
  const ox = sk ? shakeRand(-sk, sk) : 0, oy = sk ? shakeRand(-sk, sk) : 0;
  if (cfg.bgTheme !== 'plain') drawBackground(ox, oy);
  else if (bg.canvas) {
    // Back to Plain: free the cache's pixels (about 33 MB at 4K) instead of holding them
    bg.canvas.width = bg.canvas.height = 0; bg.canvas = null; bg.key = '';
  }
  headCol = bg.headFill(cfg.bgTheme, bg.now());
  glowOp = lightBackdrop() ? 'multiply' : 'lighter';
  headSky = cfg.bgTheme === 'daynight' ? bg.SKY[bg.skyPhase(bg.now())] : null;
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
  view = { z: 1, x: ox, y: oy };
  slowmoView(ox, oy);
  if (weather) drawWeather();
  ctx.fillStyle = cfg.line;
  ctx.globalAlpha = 0.035; ctx.fillRect(-20, floorTop - 6, worldW + 40, DEPTH + 12);
  ctx.globalAlpha = 0.12; ctx.fillRect(-20, floorTop + DEPTH + 6, worldW + 40, 0.7);
  ctx.globalAlpha = 1;
  drawPlatforms();
  for (const o of fx) drawFx(o, 0);
  drawItems();

  const list = fighters.slice().sort((a, b) => (a.alive - b.alive) || (a.z - b.z));
  for (const f of list) {
    if (f.invis) continue;
    const x = f.rag ? f.rag.pts.hip.x : f.state === 'thrown' ? f.th.hx : f.x;
    // On the surface under it, the floor or a platform top, as an item's shadow is (issue #173)
    const s = platformAlt(x, f.z, f.rag ? f.rag.pts.hip.y : groundY(f.z) - f.alt);
    // A ragdoll's height is that of its lowest point now, since ko() leaves f.alt as it was (issue #218)
    // A thrown body's is that of its flying hip, less the 14 a launched hip is drawn above f.alt,
    // since f.alt is already its landing altitude (issue #353)
    const h = f.rag ? groundY(f.z) - 1.5 - Math.max(...Object.values(f.rag.pts).map(o => o.y))
      : f.state === 'thrown' ? Math.max(f.alt, groundY(f.z) - 14 - f.th.hy) : f.alt;
    const k = 1 - Math.min(0.7, Math.max(0, h - s) / 300);
    // Fades with the fighter, as its health bar and crown do (issue #218)
    ctx.globalAlpha = 0.12 * k * f.alpha; ctx.fillStyle = cfg.line;
    ctx.beginPath(); ctx.ellipse(x, groundY(f.z) - s, 14 * k, 2.5 * k, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // A held item is drawn with its holder, so a fighter in front covers it (issue #251)
  // Props stand among the living by depth, so a fighter in front of one covers it (#625)
  const ps = props.length > 1 ? props.slice().sort((a, b) => a.z - b.z) : props;
  let pi = 0;
  for (const f of list) {
    while (f.alive && pi < ps.length && ps[pi].z <= f.z) drawProp(ps[pi++]);
    drawFighter(f); drawHeld(f);
  }
  while (pi < ps.length) drawProp(ps[pi++]);

  ctx.save();
  ctx.globalCompositeOperation = glowOp;
  for (const s of shots) {
    // Each shot is clipped to its own box (glowClip; the largest, a fireball, is 12.5 in
    // radius). The boomerang draws with the alpha the shot before it left, so that carries over.
    ctx.save(); glowClip(s.x, s.y, 14, 14);
    drawShot(s);
    const alpha = ctx.globalAlpha;
    ctx.restore(); ctx.globalAlpha = alpha;
  }
  ctx.restore();

  for (const o of fx) drawFx(o, 1);
  ctx.lineWidth = 1.2;
  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, s.life); ctx.strokeStyle = s.col;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (cfg.showHP) {
    for (const f of list) {
      if (!f.alive || !f.W || f.invis) continue;
      const hy = hpBarY(f);
      // Kept inside the side walls, so a fighter lying at one shows all its fill (issue #352)
      const bx = hpBarX(f);
      ctx.globalAlpha = 0.25 * f.alpha; ctx.fillStyle = cfg.line; ctx.fillRect(bx, hy - HP_BAR_UP, 26, 2.5);
      ctx.globalAlpha = 0.9 * f.alpha; ctx.fillStyle = colorOf(f); ctx.fillRect(bx, hy - HP_BAR_UP, 26 * clamp(f.hp / f.maxHp, 0, 1), 2.5);
    }
  }
  drawNameTags(list);
  for (const o of fx) drawFx(o, 2);
  for (const o of fx) drawFx(o, 3);
  // The score and the win text stay where they are while the slow-motion finish zooms the fight
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
  if (cfg.showScore) { drawScore(); drawBracket(ox, oy); }
  if (replay.phase === 'play') drawReplayTag();
  // The win banner waits for a knockout replay to end (#624)
  else if (roundOver && !replay.phase) {
    ctx.globalAlpha = clamp(roundTimer, 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const text = winnerText();
    fitFont('900', 26, text, worldW - 28);
    ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000';
    ctx.strokeText(text, worldW / 2, worldH * 0.2);
    ctx.fillStyle = winnerColor(); ctx.fillText(text, worldW / 2, worldH * 0.2);
  }
  ctx.globalAlpha = 1;
}

// ---------- Main loop ----------
// The fight runs in steps of exactly STEP s of game time (issue #619). Each frame adds its share
// of game time to acc, as the real time since the last frame times Speed and the slow-motion
// rate, and the steps (and hit stops) spend it; what is left carries over to the next frame,
// so the steps, and with them the fight a seed gives, are the same at any refresh rate and
// Speed. A step is taken as soon as acc is above 0, so acc is never more than a step below 0
// after the steps: the fight runs up to one step ahead of the frame, and render() draws the
// bodies, shots, sparks and items that share of a step back between the last two steps.
// real is capped at 0.2 s, so 300% needs at most 36 steps.
const STEP = 1 / 60;
let paused = false, last = performance.now(), next = 0, acc = 0;
// The fight is held (paused) while Wallpaper Engine pauses the wallpaper (setPaused) or while
// the page is hidden, as a browser tab in the background is: nothing is stepped or drawn and
// sound is suspended. Chrome also stops a hidden page's frames, but not every browser does
// (issue #621).
let wePaused = false, hidden = document.visibilityState === 'hidden';
paused = hidden;   // A page opened in a background tab starts held
function holdFight() { paused = wePaused || hidden; soundSetPaused(paused); }
if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { hidden = document.visibilityState === 'hidden'; holdFight(); });
}
// Where the things drawn between steps stood before the last step: [object, key, value, ...]
const before = [];
const copyJoints = J => { const o = {}; for (const k in J) o[k] = { x: J[k].x, y: J[k].y }; return o; };
function takeBefore() {
  before.length = 0;
  const keep = (o, a, b, c) => { before.push(o, a, o[a], o, b, o[b]); if (c) before.push(o, c, o[c]); };
  for (const f of fighters) {
    keep(f, 'x', 'z', 'alt');
    // From the joints the last step ended with, or those something else set since (a resize)
    const from = f.V === f.Vd ? f.V1 : f.V;
    f.V0 = from ? copyJoints(from) : null;
  }
  for (const s of shots) keep(s, 'x', 'y');
  for (const s of sparks) keep(s, 'x', 'y');
  for (const it of items) keep(it, 'x', 'alt');
  driftKeep(keep);   // A drifting ledge, and a prop on it, are drawn on the way too (#625)
}
// A thing that moved farther than this in one step jumped (a teleport, a substitution, a new
// round): it is drawn where it is, not on the way
const LERP_JUMP = 60;
// Draws the frame u of the way from the last step's start to its end (1: where it ended)
function renderBetween(u) {
  const now = [];
  for (const f of fighters) {
    // Something other than a step (a resize, a knockout between frames) set the drawn joints
    if (f.V !== f.V1 && f.V !== f.Vd) { f.V1 = f.V; f.V0 = null; }
    const A = f.V0, B = f.V1;
    if (u >= 1 - 1e-9 || !A || !B || !A.hip || Math.hypot(B.hip.x - A.hip.x, B.hip.y - A.hip.y) > LERP_JUMP) { f.V = B; continue; }
    const D = {};
    for (const k in B) D[k] = A[k] ? { x: A[k].x + (B[k].x - A[k].x) * u, y: A[k].y + (B[k].y - A[k].y) * u } : B[k];
    f.V = f.Vd = D;
  }
  if (u < 1 - 1e-9) {
    for (let i = 0; i < before.length; i += 3) {
      const o = before[i], k = before[i + 1], v = before[i + 2], c = o[k];
      if (typeof c !== 'number' || Math.abs(c - v) > LERP_JUMP) continue;
      now.push(o, k, c);
      o[k] = v + (c - v) * u;
    }
  }
  try { render(); }
  finally { for (let i = now.length - 3; i >= 0; i -= 3) now[i][now[i + 1]] = now[i + 2]; }
}
function frame(now) {
  requestAnimationFrame(frame);
  // A round started since the last step (a setting, the first frame, a banner that ran out
  // between steps) has fighters no step has posed yet: take their joints, as update() would, so
  // they are drawn standing (issue #351)
  const pose = () => { for (const f of fighters) if (!f.W) { f.W = f.joints(); f.V = f.viewJoints(); f.V1 = f.V; f.V0 = null; } };
  if (paused) {
    last = now; next = 0;
    if (redraw) { pose(); render(); }
    return;
  }
  if (cfg.fps > 0) {
    // Draw on the first refresh at or after the due time, then move the due time on by one
    // interval rather than from now, so the time a refresh lands late is not lost each frame
    // and the rate averages out at the limit. 2 ms of slack absorbs timer jitter, so a limit
    // equal to the display rate does not drop a refresh that comes slightly early.
    const interval = 1000 / cfg.fps;
    if (now < next - 2) return;
    next += interval;
    if (next < now) next = now + interval;   // Fell behind (first frame, a stall): start over
  }
  // Real time per frame follows the actual frame interval, so game time keeps up with real
  // time at any frame rate, slow machines included. Only a stall (or a page coming back from a
  // hidden tab) is capped, at 0.2 s, so it does not jump the fight ahead. A step is never
  // negative: in Chrome the first frame's timestamp can be a few ms earlier than the
  // performance.now() read at load, which would run every timer backwards (issue #255).
  const real = clamp((now - last) / 1000, 0, 0.2);
  last = now;
  // A knockout replay draws what was recorded and runs no step until it ends (#624)
  if (replay.phase === 'play' && replayRun(real)) { render(); return; }
  shake = shake > 0.3 ? shake * Math.pow(0.0015, real) : 0;
  const sim = real * cfg.speed * slowmoRate(real);
  // The round time-out counts real time, like the win banner (issue #533)
  if (!roundOver) roundTime += real;
  acc += sim;
  while (acc > 1e-9 && replay.phase !== 'play') {
    // Hit stop is counted in game time, so it is shortened by Speed, and it spends exactly the
    // game time asked: the fight pauses at the hit, then the steps run on within the same frame
    if (freeze > 0) {
      const f = Math.min(freeze, acc);
      freeze -= f; acc -= f;
      continue;
    }
    takeBefore();
    const dt = STEP;
    update(dt, 0);
    freezeGap -= dt;
    acc -= dt;
    for (const f of fighters) f.V1 = f.V;
    if (cfg.koReplay && (!roundOver || replay.phase === 'tail')) recordReplay();
  }
  // The win banner counts real time, so it shows for 4.5 s at any Speed; a paused wallpaper
  // returns above, which holds it (issue #472). It starts once a knockout replay has ended (#624).
  if (roundOver && !replay.phase) checkRound(0, real);
  pose();
  renderBetween(clamp(1 + acc / STEP, 0, 1));
}

// ---------- Knockout replay ----------
// Knockout replay (optional, issue #624). While it is on, each step frame() takes records what
// render() draws (the bodies' drawn joints and what is drawn with them, shots, sparks, effects,
// items, the screen shake) into a buffer of the last REPLAY_STEPS steps, 2.5 s of game time.
// When a round ends on a knockout, the fight runs on for REPLAY_TAIL more steps, recorded too,
// with the win banner held back; then the buffer plays again through render() at REPLAY_RATE of
// real time (5 s for a full buffer, at any Speed), zooming toward the knockout and marked REPLAY,
// and the fight goes on from where it stood, under the win banner. No step runs during the
// replay, so the fight's random sequence, and the fight a seed gives, are those without it.
// A pause holds it; a resize or a settings change ends it at once and drops the buffer. With
// "Reduce flashing and screen shake" on it has no zoom and no shake, and drawFx() leaves out the
// flashes as it always does.
// Memory: a step's record holds a copy of each body's drawn joints and of the fields drawFighter()
// reads, and shallow copies of the shots, sparks, effects and items, whose point lists it shares.
// Nothing is kept with the setting off. At 16 fighters the full buffer (150 steps of 16 bodies)
// measured about 10 MB of heap in Node, the most it holds at any fighter count.
const REPLAY_STEPS = 150, REPLAY_TAIL = 45, REPLAY_RATE = 0.5, REPLAY_ZOOM = 0.3;
// phase: null, 'tail' (the steps after the knockout) or 'play'; pos: the step drawn, from 0;
// at: the world point the view zooms toward, where the body knocked out lay as the round ended
const replay = { buf: [], phase: null, tail: 0, pos: 0, at: null };
Object.defineProperty(window.__stickmanBrawl, 'replay', { get: () => ({ phase: replay.phase, pos: replay.pos, frames: replay.buf.length }) });
function replayClear() { replay.buf.length = 0; replay.phase = null; replay.tail = 0; replay.pos = 0; replay.at = null; }
// Called by checkRound() as a round ends: a replay follows if one is on and there was a knockout
function startReplay() {
  if (!cfg.koReplay || !lastKO || !replay.buf.length) return;
  const f = lastKO, p = f.rag ? f.rag.pts.hip : { x: f.x, y: groundY(f.z) - f.alt };
  replay.at = { x: p.x, y: p.y }; replay.phase = 'tail'; replay.tail = REPLAY_TAIL;
}
// The fields of a fighter that drawing reads as they are; the rest are copied below
const SNAP_KEYS = ['id', 'team', 'hue', 'x', 'z', 'alt', 'state', 'invis', 'alpha', 'dash', 'vx', 'time', 'aura', 'move',
  'flash', 'king', 'facing', 'spin', 'st', 'ghost', 'hp', 'maxHp'];
// A copy of what drawing a fighter reads, as a Fighter, so its methods and getters still work
function snapFighter(f) {
  const s = Object.create(Fighter.prototype);
  for (const k of SNAP_KEYS) s[k] = f[k];
  const J = f.V || f.W;
  s.V = s.W = J ? copyJoints(J) : null;
  s.rag = f.rag && s.V ? { pts: s.V } : null;
  s.th = f.th ? { hx: f.th.hx, hy: f.th.hy } : null;
  s.held = f.held ? { kind: f.held.kind } : null;
  s.trail = f.trail.map(t => ({ p: t.p, life: t.life }));   // A trail's joints are never changed
  s.smear = f.smear.slice();                                 // Nor a smear's points
  const md = f.md, pt = o => o && { x: o.x, y: o.y };
  s.md = md && { ph: md.ph, w: md.w, O: pt(md.O), E: pt(md.E), clones: md.clones && md.clones.map(c => ({ x: c.x, alt: c.alt, fac: c.fac, a: c.a })) };
  return s;
}
function recordReplay() {
  replay.buf.push({ fighters: fighters.map(snapFighter), shots: shots.map(s => ({ ...s })), sparks: sparks.map(s => ({ ...s })),
    fx: fx.map(o => ({ ...o })), items: items.map(it => ({ ...it })), props: props.map(p => ({ ...p })), shake, wt: weatherT,
    // Where the ledges were, once one has drifted (#625)
    ledges: ledgeSnap() });
  if (replay.buf.length > REPLAY_STEPS) replay.buf.shift();
  if (replay.phase === 'tail' && --replay.tail <= 0) { replay.phase = 'play'; replay.pos = 0; }
}
// Moves the replay on by real seconds; false once it has ended. A frame that passes the last
// step draws it, so the replay ends on the step the fight goes on from.
function replayRun(real) {
  const last = replay.buf.length - 1;
  if (replay.pos < last) { replay.pos = Math.min(replay.pos + real * REPLAY_RATE / STEP, last); return true; }
  replayClear();
  return false;
}
// The replay's zoom: in over the first 30% of it, out again over the last 15%, so it ends on the
// view the fight goes on with; null with Reduce motion on
function replayZoom() {
  if (cfg.reduceMotion || !replay.at) return null;
  const u = replay.pos / Math.max(1, replay.buf.length - 1);
  const z = 1 + REPLAY_ZOOM * ease(clamp(u / 0.3, 0, 1)) * (1 - ease(clamp((u - 0.85) / 0.15, 0, 1)));
  return { z, cx: clamp(replay.at.x * S, 0, SW), cy: clamp(replay.at.y * S, 0, SH) };
}
// This frame's zoom: the replay's while it plays, else the slow-motion finish's
const viewZoom = () => (replay.phase === 'play' ? replayZoom() : slowmoZoom());
// A body u of the way from its record a to its record b, as renderBetween() draws between steps
function lerpSnap(a, b, u) {
  if (!b || b.id !== a.id || !a.V || !b.V || Math.hypot(b.V.hip.x - a.V.hip.x, b.V.hip.y - a.V.hip.y) > LERP_JUMP) return a;
  const s = Object.assign(Object.create(Fighter.prototype), a), V = {};
  for (const k in a.V) V[k] = b.V[k] ? { x: a.V[k].x + (b.V[k].x - a.V[k].x) * u, y: a.V[k].y + (b.V[k].y - a.V[k].y) * u } : a.V[k];
  s.V = s.W = V;
  if (a.rag) s.rag = { pts: V };
  if (Math.abs(b.x - a.x) <= LERP_JUMP) s.x = a.x + (b.x - a.x) * u;
  return s;
}
// Draws the replay's frame: the recorded fight put in place of the live one for drawScene()
function renderReplay() {
  const n = replay.buf.length, i = clamp(Math.floor(replay.pos), 0, n - 1), u = replay.pos - i;
  const A = replay.buf[i], B = replay.buf[Math.min(i + 1, n - 1)];
  const bodies = u > 1e-9 && B !== A ? A.fighters.map((f, k) => lerpSnap(f, B.fighters[k], u)) : A.fighters;
  const lists = [[shots, A.shots], [sparks, A.sparks], [fx, A.fx], [items, A.items], [props, A.props]].map(([live, rec]) => [live, live.splice(0, live.length, ...rec)]);
  const liveFighters = fighters, liveShake = shake, liveWT = weatherT;
  fighters = bodies; shake = A.shake; weatherT = A.wt;   // The rain falls again with the replay
  const ledgesNow = ledgePut(A.ledges);
  try { drawScene(); }
  finally {
    ledgePut(ledgesNow);
    fighters = liveFighters; shake = liveShake; weatherT = liveWT;
    for (const [live, keep] of lists) live.splice(0, live.length, ...keep);
  }
}
// "REPLAY" with a red dot, in the top right corner, unzoomed
function drawReplayTag() {
  const text = 'REPLAY', x = worldW - 12, y = 26;
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  fitFont('900', 16, text, worldW / 3);
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, x, y);
  const m = ctx.measureText(text).width, w = typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
  ctx.fillStyle = '#ff4d4d'; ctx.beginPath(); ctx.arc(x - w - 9, y - 6, 4, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

// ---------- Wallpaper Engine settings ----------
const weColor = v => 'rgb(' + v.split(' ').map(c => Math.round(clamp(+c, 0, 1) * 255)).join(',') + ')';
window.wallpaperPropertyListener = {
  applyUserProperties(p) {
    let reset = false;
    if (p.fightercount) { cfg.count = p.fightercount.value; reset = true; }
    if (p.gamemode) { cfg.mode = p.gamemode.value; reset = true; }
    if (p.roundrules) { cfg.rules = p.roundrules.value; reset = true; }
    if (p.gamespeed) cfg.speed = p.gamespeed.value / 100;
    if (p.platforms) { cfg.platforms = p.platforms.value; layoutPlatforms(); placeProps(); }
    if (p.movingplatforms) { cfg.moving = p.movingplatforms.value; driftSetting(); }
    // Turned on mid-round, the props are laid out at once; sent again unchanged, the broken ones stay broken
    if (p.props) { cfg.props = p.props.value; if (cfg.props !== propsLaid) layoutProps(); }
    // Changed mid-round, the weather changes at once; sent again unchanged, Random keeps this round's pick
    if (p.weather) { cfg.weather = p.weather.value; if (cfg.weather !== weatherPicked) pickWeather(); }
    if (p.figurescale) { cfg.scale = p.figurescale.value / 100; resize(); reset = true; }
    if (p.showhealth) cfg.showHP = p.showhealth.value;
    if (p.colorful) cfg.colorful = p.colorful.value;
    if (p.showscore) cfg.showScore = p.showscore.value;
    if (p.backgroundcolor) { cfg.bg = weColor(p.backgroundcolor.value); document.body.style.background = cfg.bg; }
    if (p.linecolor) cfg.line = weColor(p.linecolor.value);
    if (p.backgroundtheme) cfg.bgTheme = p.backgroundtheme.value;
    if (p.reducemotion) cfg.reduceMotion = p.reducemotion.value;
    if (p.soundeffects) { cfg.sound = p.soundeffects.value; soundSetPaused(paused); }
    if (p.fighternames) cfg.names = parseNames(p.fighternames.value);
    if (p.headgear) cfg.headgear = p.headgear.value;
    if (p.soundvolume) { cfg.volume = p.soundvolume.value / 100; soundSetVolume(); }
    if (p.slowmofinish) { cfg.slowmo = p.slowmofinish.value; if (!cfg.slowmo) slowmoT = -1; }
    if (p.knockoutreplay) cfg.koReplay = p.knockoutreplay.value;
    if (p.audioreactive) { cfg.audio = p.audioreactive.value; musicReset(); }
    if (p.audiostrength) cfg.audioStrength = p.audiostrength.value / 100;
    if (p.clickblast) cfg.clickBlast = p.clickblast.value;
    if (p.items) { cfg.items = p.items.value; if (!cfg.items) clearItems(true); }
    let styles = false;
    for (const s of Object.keys(cfg.styles)) if (p['style' + s]) { cfg.styles[s] = p['style' + s].value; styles = true; }
    // Drop moves queued from a style just turned off, so nobody starts one; a move in progress finishes
    if (styles) for (const f of fighters) if (f.nextMove && !cfg.styles[f.nextMove.style]) f.nextMove = null;
    // A readied substitution is unseen until the hit, so it goes too
    if (styles && !cfg.styles.ninjutsu) for (const f of fighters) f.subFrom = null;
    if (reset) newRound();
    // A settings change ends a knockout replay at once, and what was recorded goes (#624)
    replayClear();
    redraw = true;   // A paused frame draws once to show the change (issue #307)
  },
  applyGeneralProperties(p) { if (p.fps !== undefined) cfg.fps = p.fps; },
  setPaused(v) { wePaused = v; holdFight(); },
};

window.addEventListener('resize', resize);
// A plain browser keeps audio suspended until the page is clicked; Wallpaper Engine does not.
window.addEventListener('pointerdown', () => { if (!paused && cfg.sound && snd.ac && snd.ac.state === 'suspended') soundSetPaused(false); });
// Click to blast: a click makes an impact and a crack where it lands and launches the fighters
// within BLAST_R of it away from it, harder the closer they are; knocked-out bodies are pushed
// too. It deals no damage. After one, clicks are ignored for BLAST_COOL seconds, so a stream of
// clicks cannot juggle everyone forever. impact() already obeys "Reduce flashing and screen shake".
const BLAST_R = 150, BLAST_COOL = 0.5;
let blastAt = -Infinity;
function clickBlast(e) {
  if (!cfg.clickBlast || paused || replay.phase === 'play' || e.button > 0) return;
  const now = (e.timeStamp ?? performance.now()) / 1000;
  if (now - blastAt < BLAST_COOL) return;
  blastAt = now;
  const x = (e.clientX - view.x) / (S * view.z), y = (e.clientY - view.y) / (S * view.z);   // Screen to world, as render() last drew it
  impact(x, y, true);
  // The dojo, rooftop and day-and-night themes paint floor from the floor's back edge to the
  // bottom of the screen, so there a click anywhere below that edge cracks the floor (issue #257)
  const paintedFloor = cfg.bgTheme === 'dojo' || cfg.bgTheme === 'rooftop' || cfg.bgTheme === 'daynight';
  const onFloor = y >= floorTop - 6 && (paintedFloor || y <= floorTop + DEPTH + 6);
  crack(x, y, onFloor ? 'ground' : 'wall', 60);
  for (const f of fighters) {
    if (f.rag) {
      for (const o of Object.values(f.rag.pts)) {
        const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1;
        if (d >= BLAST_R) continue;
        const v = 300 + 600 * (1 - d / BLAST_R);
        o.px = o.x - dx / d * v * RAG_H; o.py = o.y - (dy / d * v - 250) * RAG_H;
      }
      f.rag.age = Math.min(f.rag.age, 3.5);   // A body at rest simulates again
      continue;
    }
    if (!f.alive || f.invis || f.state === 'thrown' || f.state === 'wait') continue;
    const c = f.bodyPoint(), dx = c.x - x, dy = c.y - y, d = Math.hypot(dx, dy);
    if (d >= BLAST_R) continue;
    const k = 1 - d / BLAST_R, uy = d ? dy / d : 0;
    if (f.state === 'frozen') shatterIce(c);   // The blast shatters the ice as a hit does (issue #354)
    f.clearMove();
    f.launch(sgn(dx) * (260 + 540 * k), (220 + 480 * k) * clamp(0.5 - uy, 0.3, 1.5));
  }
}
window.addEventListener('pointerdown', clickBlast);
resize();
newRound();
requestAnimationFrame(frame);
})();
