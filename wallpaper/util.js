// Helpers: clamps, easing, and the random number generators (issue #620)


// ---------- Helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
const ease = u => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
const easeOut = u => 1 - (1 - u) * (1 - u);
const sgn = v => (v >= 0 ? 1 : -1);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));   // The angle a, the short way round (#848)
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
function setFightRand(v) { fightRand = v; }
const rand = (a, b) => fightRand(a, b);
const pick = a => a[Math.floor(rand(0, a.length))];
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export {
  clamp, approach, ease, easeOut, sgn, wrap, mulberry, fxRand, shakeRand, sndRand, setFightRand, rand,
  pick, mid
};
