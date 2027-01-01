// A seeded soak test (issue #629): runs simulated fights over a matrix of settings and checks,
// after every step, physical rules that hold for every move, each written once against the
// fighter, ragdoll, item and effect lists. Most bugs the per-issue tests caught broke one of
// these rules in one move or setting; the sibling case in the next move broke the same rule.
//
// A stressor adds, at random moments, the hits, grabs and launches the fight itself makes
// (from a fighter that could make them), so states the fight reaches only once an hour come up
// within seconds: a hold hit on a body splatted against a wall, a reap of a fighter rising
// beside a ledge.
//
// A failure names the case, the seed, the step and the time, so it replays with
//   node scripts/soak.mjs --case <name> --seed <n>
// tests/soak.test.mjs runs a fast subset in npm run check; scripts/soak.mjs runs the full
// matrix (nightly, .github/workflows/soak.yml).
import { loadMain } from './load-main.mjs';

export const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
export const RULES = ['normal', 'king', 'boss', 'ladder', 'survival', 'tournament', 'random'];
export const SIZES = { landscape: [1280, 720], '5:4': [1280, 1024], portrait: [720, 1280], ultrawide: [2560, 720], upright: [1440, 3440] };   // upright: an ultrawide turned, the narrowest world at 200% (#1038)

// Seconds of game time a step covers: the fixed step frame() takes (#619)
export const DT = 1 / 60;

// Tolerances, in world units
export const TOL = {
  surface: 0.5,     // A fighter lying or getting up is on a surface: aloft() allows half a unit
  mark: 1,          // A landing ring, a floor crack or a chip is on a surface
  crack: 0.01,      // A point of a floor crack's lines is within its surface
  ledgeEnd: 2,      // A lying body's hip and head are over its ledge
  sink: 4,          // A joint of a body the fight lifts onto the floor is no deeper below it: a lying head rests 3 into it
  ledgeSink: 8,     // A joint over a ledge is no deeper below its top: the lying pose rests a hand 6.6 below it
  through: 4,       // A bone of a body draped over a ledge's end crosses its top no farther in from the end
  screen: 1,        // A head or a joint is inside the walls, and below the top of the screen
  jump: 99,         // One body length (torso, neck, head and leg): the hip moves no farther in a step past its speed
  flinch: 20,       // A flinch on the feet moves the hip no farther past its speed (pose changes reach about 19)
  turn: 20,         // A lying body's head moves no farther along x from its hip in a step
  land: 24,         // A landing body's head moves no farther round its hip in a step: 30 degrees of a whole body, half a turn taking the 9 steps of its ease (ease.js) while its pose eases. Not the angle itself: a body turning round is edge on for a step, its head a few units from its hip, and the 5 the head moves then swing that line by up to 80 degrees (#1081)
  snap: 45,         // The hip, head and shoulders move no farther in a step past the body's speed: half a turn eased over 5 steps swings a head 36
  drawn: 40,        // The same of the drawn body while no ease runs, knockouts included (#962)
  stuck: 12,        // Seconds a fighter may hold one state and spot (outside waiting and the banner)
};

const LYING = new Set(['fall', 'down', 'getup']);
// States the fight moves a body in without its feet: held by the hip, thrown, knocked out
const HELD = new Set(['launched', 'splat', 'thrown', 'grabbed']);
// Moves that leave a spot and appear at another in one step, by design
const BLINK = new Set(['teleport', 'substitute', 'smoke']);
// Moves that leave the surface by design: leaps, and the wall run to its wall. The rising
// uppercut only once it leaps: its crouch before the leap stays on its ledge, as the teleport's
// fade-out and the clones' split and rush do (#688)
const LEAPS = new Set(['wallrun', 'slam', 'dive']);
const leaping = (f) => LEAPS.has(f.move.type) || f.md?.hopAlt !== undefined || (f.move.type === 'rising' && f.md.ph !== 0);

// The hip's move from the last step to this one past what the body's speed carries it, or null
// where there is nothing to compare: a new fighter, a teleport, smoke escape or substitution.
// A substitution whose move a hit ended in the same step shows only by the log it left this
// step where the body stood (fresh: the effects added this step), which its speed may have carried
// on from where it was the step before: walking at 110, 1.8 on (#626)
export function hipStep(f, p, fresh) {
  if (!p || !p.J || !f.W || p.state === 'wait' || f.state === 'wait') return null;
  if ((f.move && BLINK.has(f.move.type)) || (p.move && BLINK.has(p.move.type))) return null;
  const carry = Math.hypot(f.vx, f.va, p.vx, p.va) * DT;
  if (fresh.some((o) => o.type === 'log' && Math.abs(o.x - p.x) < 0.5 + carry)) return null;
  const J = f.rag ? f.rag.pts : f.W;
  return Math.hypot(J.hip.x - p.J.hip.x, J.hip.y - p.J.hip.y) - carry;
}
// Whether the pointer took f out of its entrance this step: the game's body comes to where it is drawn, and drawn-snap
// sees that the drawn one stays there (#1157)
const takenIn = (f, p) => p.entrance && !f.entrance && (f.state === 'grabbed' || (f.state === 'air' && p.state !== 'air'));
// Moves that leave afterimages of their own (the rising strike, the dive, the slam, the teleport,
// the wall run, the dash through), and moves that hide their fighter (the teleport, the smoke escape)
const TRAIL_MOVES = new Set(['rising', 'dive', 'slam', 'teleport', 'wallrun', 'flash']);
const UNSEEN_MOVES = new Set(['teleport', 'smoke']);
// States on the feet or in the air, where a dash runs; and the guard states, which stand upright
const FOOTWORK = new Set(['idle', 'air']);
const UPRIGHT = new Set(['idle', 'air', 'block', 'hit']);
// States a special's glow fades out in: on the feet, in the air, in a move, behind a block
const GLOW = new Set(['idle', 'air', 'attack', 'block']);
// The fields of fighter f that a state or move before the current one left behind (#628)
export function carried(f) {
  const out = [], s = f.state, att = s === 'attack', type = f.move && f.move.type;
  if (!att) {
    if (f.move) out.push('move ' + f.move.id);
    if (f.md) out.push('md');
    for (const k of ['spin', 'hover', 'ghost']) if (f[k]) out.push(k);
    if (f.alpha !== 1) out.push('alpha ' + f.alpha.toFixed(2));
  }
  if (f.invis && !(att && UNSEEN_MOVES.has(type))) out.push('invis');
  if (f.dash > 0 && !FOOTWORK.has(s)) out.push('dash');
  if (f.trailOn && !(f.dash > 0 && FOOTWORK.has(s)) && !(att && TRAIL_MOVES.has(type)) && s !== 'launched' && s !== 'ko') out.push('trailOn');
  if (f.rot !== 0 && UPRIGHT.has(s)) out.push('rot ' + f.rot.toFixed(2));
  // A fall turns the body from upright to lying, toward fallSign
  if (s === 'fall' && (Math.abs(f.rot) > Math.PI / 2 + 1e-9 || f.rot * f.fallSign < 0)) out.push('rot ' + f.rot.toFixed(2) + ' in a fall');
  if (f.aura > 0 && !GLOW.has(s)) out.push('aura');
  return out;
}
// The share of fighter f's ease that is still to go
const easeLeft = (f) => 1 - f.ease.t / f.ease.secs;
const moveOf = (p) => (p.move ? p.move.id : '-');
// States a body breaks a prop in, and the steps each fighter on its feet has stood inside one (#625)
const PROP_BREAKING = new Set(['launched', 'splat', 'thrown', 'grabbed', 'fall', 'down', 'getup', 'ko']);
const propSteps = new WeakMap();
// The steps in a row each ragdoll has had a bone through a ledge (#802)
const throughSteps = new WeakMap();
// Where each shot was, and how high each ledge's top, at the end of the last step (#820)
const lastShot = new WeakMap(), lastTop = new WeakMap();
// Whether the bone [a, b] of ragdoll r goes down through the top of ledge q, more than m in from its ends
const boneThrough = (r, [a, b], q, m) => {
  const [U, D] = r.pts[a].y < r.pts[b].y ? [r.pts[a], r.pts[b]] : [r.pts[b], r.pts[a]];
  if (U.y > q.y || D.y - q.y <= TOL.ledgeSink) return false;
  const x = U.x + (D.x - U.x) * (q.y - U.y) / (D.y - U.y);
  return x > q.x0 + m && x < q.x1 - m;
};
// Whether an ease f started this step took joint k, of radius r, from over the top of ledge q, where the last step p left it
const tookFrom = (f, p, k, r, q) => !!(p && p.ease !== f.ease && p.J && p.J[k]) && p.J[k].x > q.x0 && p.J[k].x < q.x1 && p.J[k].y + r <= q.y + 1;
const EXPOSE = 'window.__soak = { get roundOver() { return roundOver; }, get floorTop() { return floorTop; },' +
  ' get worldH() { return worldH; }, get scale() { return S; }, DEPTH, DEBRIS_G, platformAt, catchAlt, isEnemy, SHIELD_UP, SMOKE_OUT, props, propBase, PROP_D,' +
  ' get weather() { return weather; }, get weatherT() { return weatherT; } };';

// Every case of the full matrix: each axis varied alone from a base fight, plus the corners
// where axes meet (many fighters on ledges, items in a portrait world, ...)
export function matrix() {
  const base = { count: 8, platforms: true, items: true, styles: 'all', scale: 100, size: 'landscape', rules: 'normal', mode: 'ffa', change: null, props: false, weather: 'off', moving: false, signature: false, drag: false };
  const cases = [];
  const add = (o) => {
    const c = { ...base, ...o };
    c.name = caseName(c);
    if (!cases.some((d) => d.name === c.name)) cases.push(c);
  };
  for (const count of [2, 8, 16]) for (const platforms of [true, false]) for (const items of [true, false]) add({ count, platforms, items });
  for (const s of STYLES) for (const platforms of [true, false]) add({ styles: [s], platforms });
  // Muay Thai holds its target on its feet (#1117), Taekwondo leaps (#1102), Judo and Wrestling hold, lift and lie down by their own moves (#1092), and
  // Magic and Ninjutsu hold one in a whirlwind and on a chain (#1131), at the figure sizes too
  for (const s of ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'magic', 'ninjutsu']) for (const scale of [50, 200]) add({ styles: [s], scale });
  // Each end of such a hold: a resize, the ledges and Magic turned off and on, the pointer, a boss that takes hits on its feet, a crate in the way
  const wind = { styles: ['magic', 'ninjutsu'], props: true, moving: true };
  for (const change of ['resize', 'settings']) add({ ...wind, change }); add({ ...wind, drag: true }); add({ ...wind, rules: 'boss' }); add({ ...wind, size: 'portrait', scale: 150 });
  for (const scale of [50, 100, 200]) for (const size of Object.keys(SIZES)) for (const platforms of [true, false]) add({ scale, size, platforms });
  for (const rules of RULES) for (const platforms of [true, false]) add({ rules, platforms });
  add({ mode: 'teams' }); add({ mode: 'teams', platforms: false }); add({ mode: 'teams', rules: 'king' });
  // Three and four teams (#742), and fewer fighters than teams
  add({ mode: 'teams3' }); add({ mode: 'teams4' }); add({ mode: 'teams4', count: 16 }); add({ mode: 'teams4', count: 2 });
  add({ mode: 'teams4', change: 'settings' });
  // A tournament with byes and with the most fighters, in a portrait world, and in teams (as Normal)
  add({ rules: 'tournament', count: 5 }); add({ rules: 'tournament', count: 16 }); add({ rules: 'tournament', size: 'portrait', scale: 200 });
  add({ mode: 'teams', rules: 'tournament' });
  add({ rules: 'tournament', change: 'resize' }); add({ rules: 'tournament', change: 'settings' });
  // Boss (#936): one against the rest at each fighter count and figure size, in a portrait world, in teams
  // (as Normal), and with a resize and a settings change
  for (const count of [2, 16]) add({ rules: 'boss', count }); for (const scale of [50, 200]) add({ rules: 'boss', scale });
  add({ rules: 'boss', size: 'portrait' }); add({ mode: 'teams', rules: 'boss' });
  add({ rules: 'boss', change: 'resize' }); add({ rules: 'boss', change: 'settings' });
  // Random round rules (#1030): one rule after another, in teams, and with a resize and a settings change
  add({ mode: 'teams', rules: 'random' });
  for (const change of ['resize', 'settings']) add({ rules: 'random', change });
  for (const change of ['resize', 'settings']) for (const size of Object.keys(SIZES)) add({ change, size });
  // Props (#625): crates and barrels at each fighter count, on the floor alone and with ledges, with the
  // shots and beams that break them, at the figure sizes and world shapes, under the round rules
  // that lay fighters out by the walls, in teams, and with a resize and a settings change
  for (const count of [2, 8, 16]) for (const platforms of [true, false]) add({ count, platforms, props: true });
  for (const s of ['super', 'magic', 'ninjutsu', 'judo']) add({ styles: [s], props: true });
  for (const scale of [50, 200]) add({ scale, props: true });
  add({ size: 'portrait', props: true }); add({ size: '5:4', scale: 200, props: true });
  for (const rules of ['ladder', 'survival', 'tournament']) add({ rules, props: true });
  add({ mode: 'teams', props: true });
  for (const change of ['resize', 'settings']) add({ change, props: true });
  // Weather (#625): random (rain and snow by turns) with props at each fighter count, rain with the
  // fireballs it dims, snow with the throws and shoves whose slides it slows, at a figure size and
  // world shape, under a round rule, in teams, and with a resize and a settings change
  for (const count of [2, 8, 16]) add({ count, props: true, weather: 'random' });
  add({ styles: ['magic'], weather: 'rain' });
  for (const s of ['judo', 'sumo']) add({ styles: [s], weather: 'snow' });
  add({ platforms: false, weather: 'snow' }); add({ scale: 50, weather: 'rain' }); add({ size: 'portrait', weather: 'snow' });
  add({ rules: 'ladder', weather: 'random' }); add({ mode: 'teams', weather: 'random' });
  for (const change of ['resize', 'settings']) add({ change, props: true, weather: 'random' });
  // Moving platforms (#625): drifting ledges at each fighter count, with and without items and props,
  // with each style (the leaps, throws and shots that land on a ledge or stop at one), at the figure
  // sizes and world shapes that give the ledges more or less room to drift, under every round rule,
  // in teams, and with a resize and a settings change
  for (const count of [2, 8, 16]) for (const items of [true, false]) add({ count, items, moving: true });
  for (const count of [2, 8, 16]) add({ count, props: true, moving: true });
  for (const s of STYLES) add({ styles: [s], moving: true });
  for (const scale of [50, 200]) for (const size of Object.keys(SIZES)) add({ scale, size, moving: true });
  add({ scale: 150, moving: true });   // Where a body landed edge on (#1081)
  add({ size: 'portrait', moving: true }); add({ size: '5:4', moving: true });
  for (const rules of RULES) add({ rules, moving: true });
  add({ mode: 'teams', moving: true });
  for (const change of ['resize', 'settings']) { add({ change, moving: true }); add({ change, size: 'portrait', moving: true }); add({ change, props: true, moving: true }); }
  // Signature styles (#741): a main style each, at each fighter count, on the floor alone, in a
  // portrait world, in teams, and dealt again as a settings change turns a style off and on
  for (const count of [2, 8, 16]) add({ count, signature: true });
  add({ platforms: false, signature: true }); add({ size: 'portrait', signature: true }); add({ mode: 'teams', signature: true });
  add({ mode: 'teams4', signature: true });
  add({ change: 'settings', signature: true });
  // Drag to throw (#1063): a pointer that grabs, drags and throws at random, at each fighter count, on the
  // floor alone, at the figure sizes and in the narrow worlds, among props and on drifting ledges, under
  // the rules that choose whom to fight, in teams, and with a resize and the setting turned off and on
  for (const count of [2, 8, 16]) add({ count, drag: true });
  add({ platforms: false, drag: true });
  for (const scale of [50, 200]) add({ scale, drag: true });
  add({ size: 'portrait', drag: true }); add({ size: 'portrait', scale: 175, drag: true }); add({ size: '5:4', scale: 200, drag: true }); add({ size: 'upright', scale: 200, drag: true });
  add({ props: true, moving: true, drag: true });
  for (const rules of ['king', 'boss', 'ladder', 'tournament']) add({ rules, drag: true });
  add({ mode: 'teams', drag: true });
  for (const change of ['resize', 'settings']) add({ change, props: true, drag: true });
  return cases;
}

// The fast subset npm run check runs: cases picked to cover every axis at least once (ledges,
// items, each figure size and world shape, the round rules, teams, a resize and a settings change),
// with the base fight and the crowded one, which between them break each rule above when a fix
// for one of #505, #529, #540, #584 or #585 is reverted
export const FAST = {
  seconds: 60,
  cases: [
    '8f ledges items all 100% landscape normal ffa steady',
    '16f ledges items all 100% landscape normal ffa steady',
    '2f flat noitems all 100% landscape normal ffa steady',
    '8f ledges items all 100% portrait normal ffa steady',
    '8f flat items all 200% 5:4 normal ffa steady',
    '8f ledges items all 50% landscape normal ffa steady',
    '8f ledges items all 100% landscape king teams steady',
    '8f ledges items all 100% landscape normal teams4 steady',
    '8f ledges items all 100% landscape boss ffa steady',
    '8f flat items all 100% landscape ladder ffa steady',
    '8f ledges items all 100% landscape survival ffa steady',
    '5f ledges items all 100% landscape tournament ffa steady',
    '8f ledges items all 100% landscape normal ffa resize',
    '8f ledges items all 100% 5:4 normal ffa settings',
    '8f ledges items muaythai 100% landscape normal ffa steady',
    '8f flat items judo 100% landscape normal ffa steady',
    '8f ledges items wrestling 100% landscape normal ffa steady',
    '8f flat items all 100% portrait normal ffa steady',
    '8f ledges items all 100% landscape normal ffa steady props',
    '8f ledges items all 100% landscape normal ffa settings props',
    '8f ledges items all 100% landscape normal ffa settings props random',
    '8f ledges items all 100% landscape normal ffa steady moving',
    '16f ledges items all 100% landscape normal ffa steady props moving',
    '8f ledges items all 100% landscape normal ffa settings moving',
    '8f ledges items all 100% landscape normal ffa settings signature',
    '8f ledges items all 100% landscape normal ffa steady props moving drag',
  ],
};

export function caseName(c) {
  return [
    c.count + 'f', c.platforms ? 'ledges' : 'flat', c.items ? 'items' : 'noitems',
    c.styles === 'all' ? 'all' : c.styles.join('+'), c.scale + '%', c.size, c.rules, c.mode, c.change || 'steady',
    ...(c.props ? ['props'] : []), ...(c.weather && c.weather !== 'off' ? [c.weather] : []), ...(c.moving ? ['moving'] : []), ...(c.signature ? ['signature'] : []), ...(c.drag ? ['drag'] : []),
  ].join(' ');
}

export function load(c, seed, patch, look = false) {   // look: with the drawn bodies, and the entrances they make (#1147)
  const listeners = {};
  const [width, height] = SIZES[c.size];
  const properties = {
    fightercount: { value: c.count }, gamemode: { value: c.mode }, roundrules: { value: c.rules },
    figurescale: { value: c.scale }, platforms: { value: c.platforms }, items: { value: c.items },
  };
  for (const s of STYLES) properties['style' + s] = { value: c.styles === 'all' || c.styles.includes(s) };
  if (c.props) properties.props = { value: true };
  if (c.weather && c.weather !== 'off') properties.weather = { value: c.weather };
  if (c.moving) properties.movingplatforms = { value: true };
  if (c.signature) properties.signaturestyles = { value: true };
  if (c.drag) properties.dragthrow = { value: true };
  if (look) properties.reducemotion = { value: false };   // Only a fade with it on, and it changes what is drawn alone
  const { game, window, context } = loadMain({
    search: '?count=' + c.count + '&mode=' + c.mode + '&seed=' + seed,   // The seed deals the signature styles (#741)
    width, height, seed, expose: EXPOSE, properties, patch,
    entrance: look, look,   // Only the drawn-snap rule reads the drawn pose, and the fight runs a third faster without (#637)
    window: { addEventListener: (t, f) => (listeners[t] ||= []).push(f) },
  });
  const resize = (w, h) => { window.innerWidth = w; window.innerHeight = h; for (const f of listeners.resize || []) f(); };
  game.window = window;
  // A pointer event at a place in the world, with the button down until it is released. Nothing is
  // drawn here, so the view has neither zoom nor shake
  const point = (type, x, y) => { const k = window.__soak.scale; for (const f of listeners[type] || []) f({ clientX: x * k, clientY: y * k, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, timeStamp: 0 }); };
  return { game, window, context, S: window.__soak, resize, point };
}

// A random number for the stressor and the mid-fight change, apart from the fight's own
// Math.random, so they do not shift the fight's sequence
function stream(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// ---------- Stressor ----------
// One of the fight's own actions, made by a fighter that could make it: a strike (plain, a hold
// hit as the barrage and the clones make, a freeze as the ice makes, a launch), a grab with the
// reach and height the grab's own check allows, or a launch as the click blast makes
function stress(game, rnd) {
  const all = game.fighters.filter((f) => f.alive && f.state !== 'wait' && f.W);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const enemies = (a) => all.filter((e) => game.window.__soak.isEnemy(a, e) && e.hittable);
  if (all.length < 2) return null;
  const a = pick(all), es = enemies(a);
  if (!es.length) return null;
  const k = rnd();
  if (k < 0.25) return act(game, a, es, rnd, pick);
  if (k < 0.6) {
    const e = pick(es);
    // Moves that deal damage themselves; the reactive ones (shield, smoke, ...) have none to deal
    const m = pick([...game.MOVES.filter((m) => !m.grab), ...game.SUPER, ...game.MAGIC, ...game.NINJA].filter((m) => m.dmg > 0));
    const o = pick([{}, {}, { hold: true }, { hold: true }, { freeze: 0.5 + rnd() }, { big: true },
      { launch: { vx: a.facing * (200 + 500 * rnd()), va: 200 + 500 * rnd() } }, { launch: { vx: a.facing * 900, va: 100 } }]);
    // A stand-in for the attacker, facing the victim, as a shot or a clone strikes with
    const by = { facing: Math.sign(e.x - a.x) || a.facing, owner: a };
    e.takeHit(by, m, pick(['head', 'body', 'leg']), e.bodyPoint(), o);
    return 'hit ' + m.id + ' ' + JSON.stringify(o) + ' on #' + e.id + ' (' + e.state + ')';
  }
  if (k < 0.85) {
    const m = pick(game.MOVES.filter((m) => m.grab));
    // The grab's own check (checkHit): an enemy within reach, 14 in depth and 30 in height
    const near = es.filter((e) => takes(a, m, e) && Math.abs(e.z - a.z) <= 14 && Math.abs(e.alt - a.alt) <= 30 && Math.abs(e.x - a.x) < m.reach);
    if (!near.length || a.state !== 'idle' || a.aloft()) return null;
    const e = pick(near);
    a.facing = Math.sign(e.x - a.x) || a.facing;
    grab(a, m, e);
    return 'grab ' + m.id + ' by #' + a.id + ' on #' + e.id;
  }
  const e = pick(es);
  e.clearMove();
  e.launch((rnd() < 0.5 ? -1 : 1) * (260 + 540 * rnd()), (220 + 480 * rnd()) * (0.3 + 1.2 * rnd()));
  return 'launch #' + e.id;
}

// Whether a's grab m can take hold of e at all: a clinch holds only one that stands (#1117)
const takes = (a, m, e) => !m.holds || a.mayClasp(e);
// Fighter a, standing, takes hold of e in its grab m, and goes on with that move: a lift or a drop onto its own back
// is the rest of it (#1092)
function grab(a, m, e) {
  a.startMove(m, true);
  a.hitDone = true;
  a.applyGrab(e);
}

// A fighter standing idle (walking, say, toward a ledge's end) acts now, as the fight has it act:
// it starts the move the fight would pick against an enemy, or answers an attack it was warned
// of with a shield or a smoke escape, as warn() does
function act(game, a, es, rnd, pick) {
  if (a.state !== 'idle' || a.aloft() || !es.length) return null;
  const e = pick(es), S = game.window.__soak, k = rnd();
  if (k < 0.25 && game.cfg.styles.magic) {
    a.facing = Math.sign(e.x - a.x) || a.facing;
    a.startMove(game.MOVE_BY.shield, true);
    a.md.from = e; a.md.hold = S.SHIELD_UP;
    return 'shield by #' + a.id;
  }
  if (k < 0.4 && game.cfg.styles.ninjutsu) {
    a.startMove(game.MOVE_BY.smoke, true);
    a.md.from = e.x; a.md.hold = S.SMOKE_OUT;
    return 'smoke by #' + a.id;
  }
  // With Items on, now and then one gets a bomb or a hammer, which drop too seldom for a run this short to
  // see many (#1014): the fight itself throws the bomb, and the hammer turns a strike into a swing
  if (game.cfg.items && !a.held && rnd() < 0.3) {
    a.held = rnd() < 0.5 ? { kind: 'bomb' } : { kind: 'hammer', n: 2 };
    if (a.held.kind === 'bomb') { a.target = e; a.cool = 0; return 'a bomb for #' + a.id; }
  }
  const m = game.withStaff(a, game.pickMove(a, e, Math.abs(e.x - a.x)));
  if (!m) return null;
  a.target = e; a.facing = Math.sign(e.x - a.x) || a.facing;
  a.startMove(m);
  return m.id + ' by #' + a.id + ' at #' + e.id;
}

// The hand of a Drag to throw case: once or twice a second it presses on a fighter, moves for up to 6 s (past
// the longest hold), each stretch a flick, a slow pull, a wait or a way out of the window, and lets go. Called once a
// step; returns what it did, or null. It has random numbers of its own, so the cases without it are as they were
function dragger(point, S, rnd) {
  let left = 0, x = 0, y = 0, vx = 0, vy = 0;
  return (game) => {
    if (left <= 0) {
      const all = game.fighters.filter((f) => f.alive && f.state !== 'wait' && f.W);
      if (!all.length || rnd() > 0.03) return null;
      const f = all[Math.floor(rnd() * all.length)], was = f.state;
      const J = Object.values(f.W);
      ({ x, y } = J[Math.floor(rnd() * J.length)]);   // By any part of it (#1087)
      left = Math.ceil(rnd() < 0.1 ? 360 : 4 + 90 * rnd()); vx = vy = 0;
      point('pointerdown', x, y);
      return 'press on #' + f.id + ' (' + was + ')';
    }
    if (rnd() < 0.12) {
      const v = [0, 150, 1000, 3000][Math.floor(rnd() * 4)], a = rnd() * 2 * Math.PI;
      vx = Math.cos(a) * v; vy = Math.sin(a) * v;
    }
    x += vx * DT; y += vy * DT;
    // Mostly inside the window: past its edge the hold ends
    if (rnd() < 0.9) { x = Math.min(Math.max(x, 0), game.worldW); y = Math.min(Math.max(y, 0), S.worldH); }
    point('pointermove', x, y);
    if (--left > 0) return null;
    point('pointerup', x, y);
    return 'release at ' + x.toFixed(0) + ', ' + y.toFixed(0);
  };
}

// Where the rules break most, the fight's own actions come more often than they would: a
// knockout of a teleport's target while its fighter is unseen; at the
// ends of a ledge (#383, #505), a fighter walking off one, as it does to chase a target below
// (chaseSurface), acts there; and at the edge of a grab's height window (#46, #585), a fighter on
// its feet grabs an enemy in the air beside it, as a grabber on a ledge does one jumping past
export function hotspots(game, rnd) {
  const S = game.window.__soak;
  const enemies = (a) => game.fighters.filter((e) => S.isEnemy(a, e) && e.alive && e.state !== 'wait' && e.hittable);
  // A teleport whose target goes down while its fighter is unseen ends where it vanished (#260):
  // another fighter's finishing blow knocks the target out then
  for (const a of game.fighters) {
    const t = a.target;
    if (!a.invis || !a.move || a.move.type !== 'teleport' || !t || !t.alive || !t.hittable || rnd() > 0.2) continue;
    const by = game.fighters.find((b) => S.isEnemy(b, t) && b !== a && b.alive && b.state !== 'wait') || a;
    t.takeHit({ facing: Math.sign(t.x - by.x) || 1, owner: by }, game.MOVES[0], 'head', t.bodyPoint(), { dmg: 1e4 });
    return 'knock out #' + t.id + ', the target of #' + a.id + "'s teleport";
  }
  // One that holds another in a whirlwind or on a chain is hit, or the one it holds is struck, frozen or launched (#1131)
  for (const a of game.fighters) {
    const e = (a.move?.type === 'whirlwind' && a.md.held) || (a.move?.type === 'chain' && a.md.clasp?.e);
    if (!e || rnd() > 0.02) continue;
    const at = rnd() < 0.5 || !e.hittable ? a : e, by = at === a ? e : a, k = rnd(), held = a.move.id;
    if (!at.hittable) continue;
    at.takeHit({ facing: Math.sign(at.x - by.x) || 1, owner: by }, game.MOVES[0], 'body', at.bodyPoint(), k < 0.4 ? {} : k < 0.7 ? { freeze: 0.5 } : { launch: { vx: 400, va: 300 } });
    return 'hit #' + at.id + (at === a ? ', which holds #' : ', held by #') + by.id + ' (' + held + ')';
  }
  // A body tumbling high in the air, frozen for as short as the stressor freezes (0.5 s), thaws
  // before it lands, with the spin it was frozen with
  for (const e of game.fighters) {
    if (e.state !== 'launched' || e.alt < 200 || rnd() > 0.05) continue;
    const by = game.fighters.find((b) => S.isEnemy(b, e) && b.alive && b.state !== 'wait');
    if (!by) continue;
    e.takeHit({ facing: Math.sign(e.x - by.x) || 1, owner: by }, game.MAGIC.find((m) => m.type === 'ice') || game.MOVES[0], 'body', e.bodyPoint(), { freeze: 0.5 });
    return 'freeze #' + e.id + ' tumbling high';
  }
  const grabs = game.MOVES.filter((m) => m.grab && !m.holds);   // A clinch takes nobody in the air (#1117)
  for (const a of game.fighters) {
    if (a.state !== 'idle' || a.aloft() || rnd() > 0.3) continue;
    const m = grabs[Math.floor(rnd() * grabs.length)];
    const e = enemies(a).find((e) => e.aloft() && Math.abs(e.z - a.z) <= 14 && Math.abs(e.alt - a.alt) <= 30 && Math.abs(e.x - a.x) < m.reach);
    if (!e) continue;
    a.facing = Math.sign(e.x - a.x) || a.facing;
    grab(a, m, e);
    return 'grab ' + m.id + ' by #' + a.id + ' on #' + e.id + ' in the air';
  }
  for (const a of game.fighters) {
    if (a.state !== 'idle' || a.alt <= 0 || a.aloft() || Math.abs(a.vx) < 30 || rnd() > 0.5) continue;
    const p = S.platformAt(a.x, game.groundY(a.z) - a.alt);
    if (!p || (a.vx > 0 ? p.x1 - a.x : a.x - p.x0) > 6) continue;
    const es = enemies(a);
    const pick = (l) => l[Math.floor(rnd() * l.length)];
    const what = act(game, a, es, rnd, pick);
    if (what) return what + ' at a ledge end';
  }
  return null;
}

// ---------- Invariants ----------
// Each takes the step's view and returns a list of failures, as strings
const LEDGE_H = 6.5;   // How thick a ledge is drawn (drawPlatforms)
const onFloor = (S, y, tol) => y >= S.floorTop - tol && y <= S.floorTop + S.DEPTH + tol;
const onLedgeTop = (p, x, y, tol) => Math.abs(y - p.y) <= tol && x >= p.x0 - tol && x <= p.x1 + tol;
const onSurface = (S, platforms, x, y, tol) => onFloor(S, y, tol) || platforms.some((p) => onLedgeTop(p, x, y, tol));

// Adds to bad each number of o that is not finite, those in its lists too (a crack's lines, the
// chips of debris, a bolt's points), but not of the other things it names (a shot's owner, a prop's ledge)
function notFinite(o, at, bad) {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(at + k + ' ' + v); }
    else if (Array.isArray(v) || (Array.isArray(o) && v && typeof v === 'object')) notFinite(v, at + k + '.', bad);
  }
}

export const INVARIANTS = [
  {
    id: 'finite',
    about: "Every fighter's position, speed, health and joints, and every number of an item, a prop, a shot and an effect, are finite: the rules below compare with >, which is false for NaN, so none of them sees one (#757, #791)",
    check({ fighters, game }) {
      const out = [];
      for (const [what, list, keys] of [['an item', game.items, ['x', 'z', 'alt', 'va', 't']], ['a prop', game.props, ['x', 'y', 'z', 'w', 'h']],
        ['a shot', game.shots, ['x', 'y', 'z', 'vx', 'vy', 'life']], ['an effect', game.fx, ['t', 'dur']]]) {
        for (const o of list) {
          // Every effect but a flash and a bolt, which has its points, is drawn at a place, a ring between two radii (#913)
          const more = what !== 'an effect' || o.type === 'flash' || o.type === 'bolt' ? [] : o.type === 'ring' ? ['x', 'y', 'r0', 'r1'] : ['x', 'y'];
          const bad = [...keys, ...more].filter((k) => typeof o[k] !== 'number').map((k) => k + ' ' + o[k]);   // Missing
          notFinite(o, '', bad);
          if (bad.length) out.push(what + ' (' + (o.kind || o.type || 'blast') + ') has ' + bad.slice(0, 5).join('; '));
        }
      }
      for (const f of fighters) {
        const bad = ['x', 'z', 'alt', 'vx', 'va', 'vz', 'hp'].filter((k) => !Number.isFinite(f[k])).map((k) => k + ' ' + f[k]);
        for (const [k, j] of Object.entries((f.rag ? f.rag.pts : f.W) || {})) {
          if (!Number.isFinite(j.x) || !Number.isFinite(j.y)) bad.push(k + ' at ' + j.x + ', ' + j.y);
        }
        if (bad.length) out.push('#' + f.id + ' ' + f.state + ' ' + moveOf(f) + ' has ' + bad.join('; '));
      }
      return out;
    },
  },
  {
    id: 'state-fields',
    about: 'A field one state or move sets does not carry into the next (#628): a move and its look only in attack, afterimages only while dashing, in a move that leaves them, tumbling or knocked out, a dash only on the feet or in the air, no turn of the body on guard',
    check({ fighters, prev }) {
      const out = [];
      for (const f of fighters) {
        const bad = carried(f), p = prev.get(f);
        // Landing ends an air dash's afterimages, though the dash runs on
        if (p && p.state === 'air' && f.state === 'idle' && f.trailOn) bad.push('trailOn after landing');
        if (bad.length) out.push('#' + f.id + ' ' + (p ? p.state : '?') + '->' + f.state + ' ' + moveOf(p || f) + ' keeps ' + bad.join(', '));
      }
      return out;
    },
  },
  {
    id: 'lying-on-air',
    about: 'A fighter lying or getting up lies on the floor or a ledge, not above it',
    check({ fighters, displaced }) {
      const out = [];
      for (const f of fighters) {
        if (f.state !== 'down' && f.state !== 'getup') continue;
        // A resize or Floating platforms moved its ledge from under it: it drops lying
        if (displaced.has(f)) continue;
        const gap = f.alt - f.surfaceAlt();
        if (gap > TOL.surface) out.push('#' + f.id + ' ' + f.state + ' ' + gap.toFixed(1) + ' above the surface');
      }
      return out;
    },
  },
  {
    id: 'lying-past-ledge',
    about: "A body falling, lying or getting up on a ledge keeps its hip and head over the ledge's span",
    check({ fighters, game, S, prev }) {
      const out = [];
      for (const f of fighters) {
        if (!LYING.has(f.state) || f.alt <= 0 || !f.W) continue;
        // Knocked down after its joints were taken this step (a grab, a hit): the next step lays it along
        if (!prev.get(f) || !LYING.has(prev.get(f).state)) continue;
        const p = S.platformAt(f.x, game.groundY(f.z) - f.alt);
        if (!p) continue;
        // A ledge shorter than a lying body (a side ledge in a portrait world) holds the hip only (#529)
        const keys = p.x1 - p.x0 < 100 ? ['hip'] : ['hip', 'head'];
        for (const k of keys) {
          const j = f.W[k];
          const past = Math.max(p.x0 - j.x, j.x - p.x1);
          // One that lands or is slid past the end comes in over it by what is left of its ease (ease.js, #846)
          if (past - Math.abs(f.ease ? f.ease.dx * easeLeft(f) : 0) > TOL.ledgeEnd) out.push('#' + f.id + ' ' + f.state + ' ' + k + ' ' + past.toFixed(1) + ' past the ledge ' + p.x0.toFixed(0) + '..' + p.x1.toFixed(0));
        }
      }
      return out;
    },
  },
  {
    id: 'lying-turn',
    about: 'A body lying or getting up does not turn head for feet in one step (#790), and one landing from a tumble turns onto its side over the settle (#817)',
    check({ fighters, prev, still, displaced }) {
      const out = [];
      if (still) return out;
      for (const f of fighters) {
        const p = prev.get(f);
        // A resize or Floating platforms moved its ledge from under it: it lies along what is there now
        if (!p || !p.J || !f.W || !LYING.has(f.state) || displaced.has(f)) continue;
        // Launched at the very end of the last step (st 0), its joints are still those of the state
        // before, a spinning kick drawn turned round, say
        if (f.state === 'down' && ((p.state === 'launched' && p.st > 0) || (p.state === 'down' && p.st <= 0.1))) {
          const d = Math.hypot((f.W.head.x - f.W.hip.x) - (p.J.head.x - p.J.hip.x), (f.W.head.y - f.W.hip.y) - (p.J.head.y - p.J.hip.y));
          if (d > TOL.land) out.push('#' + f.id + ' ' + p.state + '->' + f.state + ' turned at once as it landed at x ' + f.x.toFixed(1) + ', its head moving ' + d.toFixed(1) + ' round its hip');
          continue;
        }
        if (p.state !== 'getup' && p.state !== 'down') continue;
        // How far the head is along x from the hip: getting up moves it a few units a step at most
        const a = p.J.head.x - p.J.hip.x, b = f.W.head.x - f.W.hip.x;
        if (a * b < 0 && Math.abs(b - a) > TOL.turn) out.push('#' + f.id + ' ' + p.state + '->' + f.state + ' turned round at x ' + f.x.toFixed(1) + ', its head from ' + p.J.head.x.toFixed(1) + ' to ' + f.W.head.x.toFixed(1));
      }
      return out;
    },
  },
  {
    id: 'move-off-ledge',
    about: 'A move started on a ledge, or a dodge, does not carry its fighter off the end into mid-air while it runs',
    check({ fighters, prev, still }) {
      const out = [];
      if (still) return out;
      for (const f of fighters) {
        const p = prev.get(f);
        if (!p) continue;
        // A dodge's back-step stops at a ledge end, as a wall (#418, #688)
        // (still dodging after the step: one that ends in it walks on, as to a target below)
        const dodge = f.state === 'idle' && p.state === 'idle' && p.evade > 0 && f.evade > 0;
        if (!dodge && (f.state !== 'attack' || p.state !== 'attack' || f.move !== p.move || !f.move)) continue;
        // A leap leaves its ledge on purpose, and a wall run runs off it to its wall
        if (!dodge && leaping(f)) continue;
        // One that hovers through a cast began it in the air: a drifting ledge may pass its feet (#1010)
        if (f.hover) continue;
        // On a ledge last step, standing; in the air now, dropping, with no jump of its own
        if (p.alt > 0 && !p.aloft && f.aloft() && f.va <= 0 && f.alt < p.alt) {
          out.push('#' + f.id + ' ' + (dodge ? 'dodge' : f.move.id) + ' walked off a ledge at x ' + f.x.toFixed(1));
        }
      }
      return out;
    },
  },
  {
    id: 'sunk',
    about: 'No joint of a body on a ledge hangs below the ledge top inside its span (one resting on the floor under it, with no bone through the ledge, does not hang), and no body the fight lifts onto the floor sinks below it',
    check({ fighters, game, S, prev }) {
      const out = [];
      for (const f of fighters) {
        if (!f.W || f.state === 'wait') continue;
        const L = game.L, floor = game.groundY(f.z);
        if (f.rag) {
          // A ragdoll starts from the joints it was made from; the floor holds it from its first step on
          if (!prev.get(f) || !prev.get(f).rag) continue;
          for (const [k, o] of Object.entries(f.rag.pts)) {
            const d = o.y - (floor - (k === 'head' ? L.head : 1.5));
            if (d > TOL.sink) out.push('#' + f.id + ' ragdoll ' + k + ' ' + d.toFixed(1) + ' below the floor');
          }
          // A ragdoll resting on a ledge top, made on it (#641) or risen up through it (#647), hangs no point through it
          const pts = Object.entries(f.rag.pts);
          if (f.rag.v < 5) for (const q of game.platforms) {
            if (!pts.some(([k, o]) => o.x > q.x0 && o.x < q.x1 && Math.abs(o.y + (k === 'head' ? L.head : 1.5) - q.y) <= 3)) continue;
            // The floor can be less than 40 under a ledge at large figure sizes. A point resting on it is
            // held up by the floor, as a foot of a body draped round the ledge's end is, unless a bone
            // of the body goes down through the ledge (#773)
            const through = f.rag.bones.some((b) => boneThrough(f.rag, b, q, 1));
            for (const [k, o] of pts) {
              const d = o.y + (k === 'head' ? L.head : 0) - q.y;
              if (!through && Math.abs(o.y - (floor - (k === 'head' ? L.head : 1.5))) <= 1) continue;
              if (o.x > q.x0 + 1 && o.x < q.x1 - 1 && d > TOL.ledgeSink && d < 40) out.push('#' + f.id + ' ragdoll ' + k + ' ' + d.toFixed(1) + ' below the top of the ledge it rests on');
            }
          }
          continue;
        }
        // Held by the hip or turned on its side, the body is lifted onto the surface under it (#496, #534, #908, #926)
        const lifted = HELD.has(f.state) || f.state === 'getup' || f.state === 'fall' || (f.state === 'frozen' && f.iceHip);
        // A thrown body follows its arc, held by the hip, which clears the ledges itself (#528)
        // One held by the pointer hangs past a ledge too short to catch it (catchAlt(), #1086)
        const past = f.state === 'thrown' || (f.state === 'grabbed' && !S.catchAlt(f.x, f.z, floor - f.alt));
        const ledge = f.alt > 0 && !f.aloft() && !past ? S.platformAt(f.x, floor - f.alt) : null;
        for (const [k, j] of Object.entries(f.W)) {
          const r = k === 'head' ? L.head : 0;
          if (lifted && !ledge && j.y + r - floor > TOL.sink) out.push('#' + f.id + ' ' + f.state + ' ' + k + ' ' + (j.y + r - floor).toFixed(1) + ' below the floor');
          // A tumbling body come over a ledge's top is lifted onto it over a few steps: until then
          // it may hang under it by what is left of the lift (ease.js, #818), but an ease
          // that starts pulls no joint that was over the top down through it (#938)
          if (ledge && j.x > ledge.x0 && j.x < ledge.x1 && j.y + r - ledge.y - (f.ease && !tookFrom(f, prev.get(f), k, r, ledge) ? f.ease.lift * easeLeft(f) : 0) > TOL.ledgeSink) {
            out.push('#' + f.id + ' ' + f.state + ' ' + k + ' ' + (j.y + r - ledge.y).toFixed(1) + ' below the top of its ledge');
          }
        }
      }
      return out;
    },
  },
  {
    id: 'bone-through-ledge',
    about: 'No knocked-out body that has stopped rising keeps a bone down through a ledge for more than half a second, however fast its points read (#802)',
    check({ fighters, game }) {
      const out = [];
      for (const f of fighters) {
        if (!f.rag) continue;
        let bone = null;
        for (const q of game.platforms) bone ||= f.rag.bones.find((b) => boneThrough(f.rag, b, q, TOL.through));
        // A body still going up passes through a ledge (#217): only one that has stopped rising counts
        const pts = Object.values(f.rag.pts), rising = pts.reduce((s, o) => s + o.y - o.py, 0) / pts.length <= -0.5;
        const n = bone && !rising ? (throughSteps.get(f.rag) || 0) + 1 : 0;
        throughSteps.set(f.rag, n);
        if (n === 31) out.push('#' + f.id + ' ragdoll ' + bone[0] + '-' + bone[1] + ' through a ledge for half a second');
      }
      return out;
    },
  },
  {
    id: 'shot-through-ledge',
    about: 'No shot comes down through a ledge top, one that rises to meet it included (#820)',
    check({ game }) {
      const out = [];
      for (const s of game.shots) {
        const a = lastShot.get(s);
        lastShot.set(s, { x: s.x, y: s.y });
        if (!a || s.y <= a.y) continue;
        for (const q of game.platforms) {
          // Over the top as the last step left it (a ledge laid out again since has none), and under it now
          if (!(a.y <= lastTop.get(q)) || s.y <= q.y) continue;
          const x = a.x + (s.x - a.x) * Math.max(0, (q.y - a.y) / (s.y - a.y));
          if (x > q.x0 + 1 && x < q.x1 - 1) out.push('a shot (' + (s.kind || 'blast') + ') came down through a ledge top at ' + x.toFixed(1) + ', ' + q.y.toFixed(1) + ', from y ' + a.y.toFixed(2) + ' to ' + s.y.toFixed(2));
        }
      }
      for (const q of game.platforms) lastTop.set(q, q.y);
      return out;
    },
  },
  {
    id: 'marks-on-air',
    about: 'Every point of a floor crack is on the floor or in the ledge under it (#989), a quake is on one, a chip that comes to rest is on the floor or a ledge top, a stone spike or a whirlwind stands on one (#1131), and a resize or Floating platforms leaves no chip, log, flame, dust, spike or whirlwind where a ledge was (#961)',
    check({ fresh, game, S, still, moved }) {
      const out = [];
      for (const o of fresh) {
        // A quake's ring too (3 wide; a double jump's is thinner): the wallpaper makes no crack where
        // there is no surface, so a landing on air shows in its ring
        const crack = o.type === 'crack' && o.kind === 'ground';
        if (!crack && !(o.type === 'ring' && o.flat && o.w === 3)) continue;
        const at = 'a ' + (crack ? 'floor crack' : 'quake') + ' at ' + o.x.toFixed(1) + ', ' + o.y.toFixed(1);
        const p = game.platforms.find((q) => onLedgeTop(q, o.x, o.y, TOL.mark));
        if (!p && !onFloor(S, o.y, TOL.mark)) { out.push(at + ' on no surface'); continue; }
        const off = crack && o.lines.flat().find(([x, y]) => (p
          ? x < p.x0 - TOL.crack || x > p.x1 + TOL.crack || y < p.y - TOL.crack || y > p.y + LEDGE_H + TOL.crack
          : y < S.floorTop - TOL.crack));
        if (off) out.push(at + ' reaches ' + off[0].toFixed(1) + ', ' + off[1].toFixed(1) + ', off its surface');
      }
      if (!still) for (const o of game.fx) if ((o.type === 'wind' || o.type === 'spike') && !onSurface(S, game.platforms, o.x, o.y, TOL.mark)) out.push('a ' + o.type + ' at ' + o.x.toFixed(1) + ', ' + o.y.toFixed(1) + ' on no surface');
      // A chip lands by the ledges there are now, so the ones before a change are no excuse. In the step
      // of a change the effects from before it are looked at too, a drift's carry (dx, dy) included
      for (const o of still ? game.fx : fresh) {
        if (o.type === 'debris' || o.type === 'planks') {
          for (const b of o.bits) {
            const x = Math.min(Math.max(o.x + b.vx * b.tl, 0), game.worldW) + (b.dx || 0), y = o.y + b.vy * b.tl + S.DEBRIS_G * b.tl * b.tl + (b.dy || 0);
            if (!onSurface(S, game.platforms, x, y, TOL.mark)) out.push('a chip comes to rest at ' + x.toFixed(1) + ', ' + y.toFixed(1) + ' on no surface');
          }
        } else if (still && moved && !fresh.includes(o) && ['log', 'flame', 'dust', 'wind', 'spike'].includes(o.type)) {
          // One in the air stays there, as a substitution's log does, so only where a ledge was
          const was = moved.some((p) => Math.abs(o.y - p.y) <= TOL.mark && o.x >= p.x0 && o.x <= p.x1);
          if (was && !onSurface(S, game.platforms, o.x, o.y, TOL.mark)) out.push('a ' + o.type + ' hangs at ' + o.x.toFixed(1) + ', ' + o.y.toFixed(1) + ' where a ledge was');
        }
      }
      return out;
    },
  },
  {
    id: 'in-prop',
    about: 'No body thrown, tumbling, lying or knocked out has a joint in a prop still standing, and no fighter on its feet stays inside one for more than half a second (#625)',
    check({ fighters, game, S, prev }) {
      const out = [];
      for (const f of fighters) {
        const J = f.rag ? f.rag.pts : f.W;
        if (!J || f.invis) continue;
        // A body knocked flying or down after its joints were taken this step breaks a prop it reaches
        // into in the next step, as it moves
        const p0 = prev.get(f);
        if (PROP_BREAKING.has(f.state) && (!p0 || !PROP_BREAKING.has(p0.state))) continue;
        const body = PROP_BREAKING.has(f.state), feet = game.groundY(f.z) - f.alt;
        let inside = null;
        for (const p of S.props) {
          if (Math.abs(f.z - p.z) >= S.PROP_D) continue;
          const base = S.propBase(p), l = p.x - p.w / 2, r = p.x + p.w / 2;
          if (body) {
            for (const [k, j] of Object.entries(J)) {
              const rr = k === 'head' ? game.L.head : 1;
              if (j.x + rr > l && j.x - rr < r && j.y + rr > base - p.h && j.y - rr < base) out.push('#' + f.id + ' ' + f.state + ' ' + k + ' inside a ' + p.kind + ' at x ' + p.x.toFixed(1));
            }
            continue;
          }
          // The prop's surface under the fighter's feet: the floor at the fighter's depth, or the ledge top
          const top = Math.abs(base - game.groundY(p.z)) < 1e-9 ? game.groundY(f.z) : base;
          if (!f.aloft() && Math.abs(feet - top) <= 0.5 && f.x > l && f.x < r) inside = p;
        }
        const n = inside ? (propSteps.get(f) || 0) + 1 : 0;
        propSteps.set(f, n);
        if (n === 31) out.push('#' + f.id + ' ' + f.state + ' ' + moveOf(f) + ' stood inside a ' + inside.kind + ' at x ' + inside.x.toFixed(1) + ' for half a second');
      }
      return out;
    },
  },
  {
    id: 'weather',
    about: "The round's weather is the Weather setting's (none when off, rain or snow by turns when random), and it falls with game time (#625)",
    check({ game, S }) {
      const w = game.cfg.weather, ok = w === 'random' ? ['rain', 'snow'] : w === 'rain' || w === 'snow' ? [w] : [''];
      const out = [];
      if (!ok.includes(S.weather)) out.push('weather ' + JSON.stringify(S.weather) + ' with the setting ' + w);
      if (!Number.isFinite(S.weatherT)) out.push('weather clock at ' + S.weatherT);
      return out;
    },
  },
  {
    id: 'off-screen',
    about: 'No hip of a body, no head or shoulders of a body lying, splatted or knocked out, and no item at rest, is past a side wall or above the top of the screen',
    check({ fighters, game, S, prev }) {
      const out = [];
      const W = game.worldW, t = TOL.screen;
      for (const f of fighters) {
        if (!f.W || f.state === 'wait') continue;
        const p = prev.get(f);
        // Knocked down or out after its joints were taken this step: the next step brings it inside
        if ((f.rag && (!p || !p.rag)) || (LYING.has(f.state) && (!p || !LYING.has(p.state)))) continue;
        const J = f.rag ? f.rag.pts : f.W;
        for (const k of ['head', 'sh', 'hip']) {
          // A head is off screen once it is wholly past the wall: its centre one head radius past
          const j = J[k], r = k === 'head' ? -game.L.head : 0;
          if (j.x - r < -t || j.x + r > W + t) out.push('#' + f.id + ' ' + (f.rag ? 'ragdoll' : f.state) + ' ' + moveOf(f) + ' ' + k + ' at x ' + j.x.toFixed(1));
          if (j.y - r < -t) out.push('#' + f.id + ' ' + f.state + ' ' + k + ' at y ' + j.y.toFixed(1));
        }
      }
      for (const it of game.items) {
        if (!it.rest) continue;
        const y = game.groundY(it.z) - it.alt;
        if (it.x < -t || it.x > W + t || y < -t || y > S.worldH + t) out.push('a ' + it.kind + ' at rest at ' + it.x.toFixed(1) + ', ' + y.toFixed(1));
      }
      return out;
    },
  },
  {
    id: 'jump',
    about: 'No body moves farther in one step than one body length past what its speed explains, outside a teleport, smoke escape or substitution',
    check({ fighters, prev, still, fresh }) {
      const out = [];
      if (still) return out;
      for (const f of fighters) {
        const p = prev.get(f), d = hipStep(f, p, fresh);
        if (d === null || takenIn(f, p)) continue;
        if (d > TOL.jump) out.push('#' + f.id + ' ' + p.state + '->' + f.state + ' ' + moveOf(p) + ' hip moved ' + d.toFixed(1) + ' past its speed in one step');
      }
      return out;
    },
  },
  {
    id: 'flinch-jump',
    about: 'A hit that leaves its target flinching on its feet moves its body no farther than the push explains',
    check({ fighters, prev, still, fresh }) {
      const out = [];
      if (still) return out;
      for (const f of fighters) {
        const p = prev.get(f);
        if (f.state !== 'hit' || !p) continue;
        // The ice round a body held by its hip broke by itself this step, before the hit, and
        // stood the body on its feet, by design (#389): the jump rule judges that move (#626)
        if (p.iceOut) continue;
        const d = hipStep(f, p, fresh);
        if (d !== null && d > TOL.flinch) out.push('#' + f.id + ' ' + p.state + '->hit ' + moveOf(p) + ' hip moved ' + d.toFixed(1) + ' past its speed in one step');
      }
      return out;
    },
  },
];

INVARIANTS.push({
  id: 'snap',
  about: "No change of state moves a body's hip, head or shoulders at once, farther in a step than its speed and an ease explain (#846): not a teleport, smoke escape or substitution, nor a spin, which a strike winds up with",
  check({ fighters, prev, still, fresh, displaced }) {
    const out = [];
    if (still) return out;
    for (const f of fighters) {
      const p = prev.get(f);
      if (hipStep(f, p, fresh) === null || f.rag || p.rag || f.invis || displaced.has(f) || takenIn(f, p) ||
        ((f.spin || (f.drawn && f.drawn.spin)) && !p.spin)) continue;   // A spin a hit ended in the step it started too: its joints were taken before (#877)
      // A thrown body is carried along its throw's path
      const by = f.state === 'thrown' && p.th ? Math.hypot(f.th.hx - p.th.x, f.th.hy - p.th.y) : Math.hypot(f.vx, f.va, p.vx, p.va) * DT;
      for (const k of ['hip', 'head', 'sh']) {
        const d = Math.hypot(f.W[k].x - p.J[k].x, f.W[k].y - p.J[k].y) - by;
        if (d > TOL.snap) out.push('#' + f.id + ' ' + p.state + '->' + f.state + ' ' + moveOf(p) + ' ' + k + ' moved ' + d.toFixed(1) + ' past its speed in one step');
      }
    }
    return out;
  },
});

INVARIANTS.push({
  id: 'drawn-snap',
  about: "The drawn body's hip, head and shoulders move no farther in a step than its speed and an ease explain, a knockout included (#962): not a teleport, smoke escape or substitution, nor out of sight",
  check({ fighters, prev, still, fresh, displaced }) {
    const out = [];
    if (still) return out;
    for (const f of fighters) {
      const p = prev.get(f);
      // A ragdoll is judged up to its first step of its own (flown), where it is first drawn: later its points move by themselves
      if (hipStep(f, p, fresh) === null || !f.V || !p.V || p.flown || f.invis || p.invis || displaced.has(f)) continue;
      let by = f.state === 'thrown' && p.th ? Math.hypot(f.th.hx - p.th.x, f.th.hy - p.th.y) : Math.hypot(f.vx, f.va, p.vx, p.va) * DT;
      if (f.rag) for (const k of ['hip', 'head', 'sh']) by = Math.max(by, Math.hypot(f.rag.pts[k].x - f.rag.pts[k].px, f.rag.pts[k].y - f.rag.pts[k].py) * 2);   // Two of its steps in one
      const most = f.ease ? TOL.snap : TOL.drawn;
      for (const k of ['hip', 'head', 'sh']) {
        const d = Math.hypot(f.V[k].x - p.V[k].x, f.V[k].y - p.V[k].y) - by;
        if (d > most) out.push('#' + f.id + ' ' + p.state + '->' + f.state + ' ' + moveOf(p) + ' drawn ' + k + ' moved ' + d.toFixed(1) + ' past its speed in one step');
      }
    }
    return out;
  },
});

INVARIANTS.push({
  id: 'held-up',
  about: 'A body held up by a thrower or in a whirlwind falls within a step of its holder letting go (#1092, #1131)',
  check({ fighters, prev }) {
    const out = [];
    for (const f of fighters) {
      const by = f.th?.by, p = prev.get(f);
      if (by && by.md?.held !== f && p?.loose) out.push('#' + f.id + ' hangs in the air, held by nobody');
    }
    return out;
  },
});

// The seconds each fighter has been held by the pointer
const heldFor = new WeakMap();
INVARIANTS.push({
  id: 'held',
  about: 'A fighter held by the pointer is dragged no faster than 1100, with its whole head under the top of the screen, for no more than 5 s, and nobody goes for it a step later (#1063)',
  check({ fighters, game }) {
    const out = [];
    for (const f of fighters) {
      const secs = f.state === 'grabbed' ? (heldFor.get(f) || 0) + DT : 0;
      heldFor.set(f, secs);
      if (!secs) continue;
      if (Math.hypot(f.vx, f.va) > 1100 + 1e-6) out.push('#' + f.id + ' dragged at ' + Math.hypot(f.vx, f.va).toFixed(0));
      if (secs > 5 + 2 * DT) out.push('#' + f.id + ' held for ' + secs.toFixed(2) + ' s');
      if (f.W.head.y < game.L.head) out.push('#' + f.id + ' held with its head at y ' + f.W.head.y.toFixed(1));
      for (const e of fighters) if (secs > 2.5 * DT && e.state === 'idle' && e.target === f && !e.aloft() && e.st > 2.5 * DT) out.push('#' + e.id + ' goes for #' + f.id + ', which the pointer holds');
    }
    return out;
  },
});

// The stuck check spans many steps, so it keeps its own record of each fighter. A fighter on a
// drifting ledge is placed on the ledge, from where the ledge was laid out: carried along, it has
// not moved (#625)
export function stuckCheck(fighters, S, memo, time, game) {
  const out = [];
  for (const f of fighters) {
    if (!f.alive || f.state === 'wait' || S.roundOver) { memo.delete(f); continue; }
    const m = memo.get(f);
    const p = f.alt > 0 ? S.platformAt(f.x, game.groundY(f.z) - f.alt) : null;
    const x = p ? f.x - p.ox : f.x, alt = p ? f.alt + p.oy : f.alt;
    const moved = !m || m.state !== f.state || Math.hypot(x - m.x, alt - m.alt, f.z - m.z) > 2;
    if (moved) { memo.set(f, { state: f.state, x, z: f.z, alt, t: time }); continue; }
    if (time - m.t > TOL.stuck && !m.told) {
      m.told = true;
      out.push('#' + f.id + ' held ' + f.state + ' at x ' + f.x.toFixed(1) + ', alt ' + f.alt.toFixed(1) + ' for ' + (time - m.t).toFixed(1) + ' s');
    }
  }
  return out;
}
INVARIANTS.push({ id: 'stuck', about: 'No fighter holds one state and spot for ' + TOL.stuck + ' s while not waiting or knocked out' });

// Runs case c from seed for the given seconds of game time and returns every failure, as
// { id, step, time, what, last }: last is the stressor's last action before it. With
// stressRate 0 the fight runs untouched.
export function soak(c, { seed = 1, seconds = 60, stressRate = 3, only, max = 20, trace, patch } = {}) {
  const { game, S, resize, window, point } = load(c, seed, patch, !only || only.includes('drawn-snap'));
  const rnd = stream(seed), hand = c.drag ? dragger(point, S, stream(seed + 1063)) : () => null;
  const fails = [];
  const seen = new WeakSet(Array.from(game.fx));
  // displaced: each body a mid-fight change moved its ledge from under, with where a throw under way lands it
  const prev = new Map(), memo = new Map(), displaced = new Map();
  let moved = null;   // The ledges before the last mid-fight change, for 1.5 s after it
  const [w0, h0] = SIZES[c.size];
  const steps = Math.round(seconds / DT);
  let last = null, fighters = game.fighters;
  for (let i = 0; i < steps && fails.length < max; i++) {
    let still = false;
    // A mid-fight change at a third and two thirds of the way: a resize, or settings that do
    // not start a new round (Floating platforms, Items, a style)
    if (c.change && (i === Math.floor(steps / 3) || i === Math.floor(2 * steps / 3))) {
      still = true;
      for (const f of game.fighters) if ((LYING.has(f.state) || f.state === 'thrown') && f.alt > 0) displaced.set(f, f.x);
      moved = { ledges: game.platforms.map((p) => ({ ...p })), until: i + 90 };
      if (c.change === 'resize') {
        const k = i === Math.floor(steps / 3);
        resize(k ? Math.round(w0 * 0.7) : w0, k ? Math.round(h0 * 1.1) : h0);
      } else {
        const on = i !== Math.floor(steps / 3);
        const p = { platforms: { value: on ? c.platforms : !c.platforms }, items: { value: on ? c.items : !c.items }, stylemagic: { value: on } };
        if (c.props) p.props = { value: on };   // Off, then on again: laid out anew in mid-fight
        if (c.weather && c.weather !== 'off') p.weather = { value: on ? c.weather : 'off' };   // Cleared, then back
        if (c.moving) p.movingplatforms = { value: on };   // Off, then on again: the ledges stop, then drift on from there
        if (c.drag) p.dragthrow = { value: on };   // Off, which ends a hold, then on again
        window.wallpaperPropertyListener.applyUserProperties(p);
      }
    }
    last = hand(game) ?? last;
    if (stressRate > 0 && rnd() < stressRate * DT) last = stress(game, rnd) ?? last;
    if (stressRate > 0 && game.platforms.length) last = hotspots(game, rnd) ?? last;
    game.update(DT);
    // A new round puts new fighters at their marks: nothing is compared across it
    if (game.fighters !== fighters) { fighters = game.fighters; prev.clear(); memo.clear(); displaced.clear(); still = true; }
    const fresh = [];
    for (const o of game.fx) if (!seen.has(o)) { seen.add(o); fresh.push(o); }
    for (const f of [...displaced.keys()]) {
      if (!LYING.has(f.state) && f.state !== 'thrown') displaced.delete(f);
      else if (f.th) displaced.set(f, f.th.hx1);
    }
    if (moved && i > moved.until) moved = null;
    const view = { game, S, fighters, prev, fresh, still, displaced, moved: moved && moved.ledges };
    const time = (i + 1) * DT;
    if (trace) trace(view, i + 1);
    for (const inv of INVARIANTS) {
      if (!inv.check || (only && !only.includes(inv.id))) continue;
      for (const what of inv.check(view)) fails.push({ id: inv.id, step: i + 1, time, what, last, seconds });
    }
    if (!only || only.includes('stuck')) for (const what of stuckCheck(fighters, S, memo, time, game)) fails.push({ id: 'stuck', step: i + 1, time, what, last, seconds });
    prev.clear();
    for (const f of fighters) {
      const J = f.rag ? f.rag.pts : f.W;
      prev.set(f, {
        state: f.state, st: f.st, move: f.move, x: f.x, alt: f.alt, aloft: f.aloft(), vx: f.vx, va: f.va, rag: !!f.rag, spin: f.spin, loose: !!f.th?.by && f.th.by.md?.held !== f, th: f.th && { x: f.th.hx, y: f.th.hy }, fallSign: f.fallSign, evade: f.evade, ease: f.ease,
        // Ice round a body held by its hip that breaks by itself in the next step
        iceOut: f.state === 'frozen' && !!f.iceHip && f.st + DT >= f.dur,
        entrance: !!f.entrance, invis: f.invis, flown: !!f.rag && f.rag.age > 0, V: f.V && { hip: { ...f.V.hip }, head: { ...f.V.head }, sh: { ...f.V.sh } },
        J: J ? Object.fromEntries(Object.entries(J).map(([k, j]) => [k, { x: j.x, y: j.y }])) : null,
      });
    }
  }
  return fails;
}

// One line naming a failure, so it can be replayed: with the run's length too, as a mid-fight change
// comes at a third and two thirds of it (#830)
export const describe = (c, seed, f) =>
  '[' + f.id + '] ' + c.name + ', seed ' + seed + ', --seconds ' + f.seconds + ', step ' + f.step + ' (t ' + f.time.toFixed(2) + ' s): ' + f.what +
  (f.last ? '; last stressor action: ' + f.last : '');
