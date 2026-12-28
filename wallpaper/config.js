// Settings: the defaults, and what a plain browser's query string changes of them (issue #620)
import { clamp } from './util.js';

// ---------- Settings ----------
const cfg = {
  count: 6,
  mode: 'ffa',          // 'ffa' free-for-all | 'teams' red vs blue | 'teams3' | 'teams4'
  speed: 1,
  scale: 1,
  showHP: true,
  colorful: true,
  showScore: false,    // running score board at the top center (#728)
  bg: '#111318',
  bgTheme: 'plain',     // 'plain' | 'dojo' | 'rooftop' | 'comic' | 'daynight' | 'arena' | 'picture'
  picture: '',          // the Picture background's file, as Wallpaper Engine names it; '' for none
  pictureLight: 1,      // 0 to 1, a share of the lightest its veil lets it be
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
  signature: false,     // Signature styles: each fighter has a main style it picks more often
  rules: 'normal',      // Round rules: 'normal' | 'king' | 'boss' | 'ladder' | 'survival' | 'tournament'
  platforms: false,     // floating platforms, off by default
  moving: false,        // Moving platforms: some floating ledges drift, off by default
  props: false,         // breakable crates and barrels, off by default
  weather: 'off',       // Weather: 'off' | 'rain' | 'snow' | 'random' (rain or snow, picked each round)
  styles: { boxing: true, muaythai: true, taekwondo: true, judo: true, wrestling: true, sumo: true, capoeira: true, super: true, magic: true, ninjutsu: true },
};

// The teams each mode of Mode has (issue #742); free-for-all has none
const TEAM_MODES = new Map([['teams', 2], ['teams3', 3], ['teams4', 4]]);
const teamCount = () => TEAM_MODES.get(cfg.mode) ?? 0;
// Whether the fighters are on sides (f.team) rather than everyone for itself: in teams, and in a
// Boss round of a free-for-all, one against all the others (issue #936)
const onSides = () => teamCount() > 0 || cfg.rules === 'boss';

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
if (qMode === 'ffa' || TEAM_MODES.has(qMode)) cfg.mode = qMode;
cfg.reduceMotion = qBool('reducemotion', cfg.reduceMotion);
cfg.sound = qBool('sound', cfg.sound);
cfg.volume = qNum('volume', 0, 100, cfg.volume * 100) / 100;
// ?seed= takes a whole number from 0 to 4294967295; without one (or with any other value) the
// fights are seeded from the clock, so each load of the wallpaper plays new ones
const qSeed = (q.get('seed') ?? '').trim();
const SEED = /^\d{1,10}$/.test(qSeed) && Number(qSeed) <= 0xFFFFFFFF ? Number(qSeed) : (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;

export { cfg, teamCount, onSides, SEED };
