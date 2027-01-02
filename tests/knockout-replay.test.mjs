// Runs main.js in a node:vm sandbox and checks the optional knockout replay (issue #624): when a
// round ends on a knockout, the last 2.5 s of the fight, the knockout and a moment after it
// included, play again at half speed before the win banner, drawn from what was recorded each
// step, without running the fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, source, TITLES } from './load-main.mjs';

const FRAME = 1000 / 60;
// A copy of main.js that lists, in window.__drawn, the joints of each body it draws, and in
// window.__steps, those each step frame() takes ends with, as drawFighter() would draw them
const DRAW_ANCHOR = '  const J = f.V || f.W;\n  if (!J || f.invis) return;\n';
const STEP_ANCHOR = '    for (const f of fighters) f.V1 = f.V;\n';
for (const a of [DRAW_ANCHOR, STEP_ANCHOR]) assert.ok(source.includes(a), 'main.js no longer has ' + JSON.stringify(a));
const BODY = '[f.id, ...Object.keys(J).sort().flatMap(k => [J[k].x, J[k].y])]';
const patched = source
  .replace(DRAW_ANCHOR, () => DRAW_ANCHOR + '  if (window.__drawn) window.__drawn.push(' + BODY + ');\n')
  .replace(STEP_ANCHOR, () => STEP_ANCHOR + '    window.__steps.push(fighters.filter(f => (f.V || f.W) && !f.invis).map(f => { const J = f.V || f.W; return ' + BODY + '; }));\n');

// Loads the wallpaper with the knockout replay set as given. The context records the text drawn
// each frame, the largest world scale it was drawn at and how many bright lines the bracket has.
function load({ replay = true, reduce = false, count = 2, seed = 10 } = {}) {
  let scale = 0, most = 0;
  let bright = 0;
  const texts = [];
  const stub = new Proxy(function () {}, { get: () => stub, set: () => true, apply: () => stub });
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'setTransform' ? a => { if (a !== 1) { scale = a; most = Math.max(most, a); } }
      : k === 'fillText' || k === '__title' ? t => texts.push(String(t))
      : k === 'measureText' ? t => ({ width: String(t).length * 8 }) : stub,
    set: (_, k, v) => { if (window.__bracket && k === 'lineWidth' && v === 1.8) bright++; return true; },   // The match being fought
  });
  let next = null, resize = null;
  const { window } = loadMain({
    search: `?count=${count}&mode=ffa&seed=${seed}&reducemotion=${reduce ? 1 : 0}`, ctx, patch: () => patched, expose: TITLES + '\nconst bracket = drawBracket; drawBracket = (...a) => { window.__bracket = true; bracket(...a); window.__bracket = false; };', random: null,
    window: { __drawn: null, __steps: [], addEventListener: (type, fn) => { if (type === 'resize') resize = fn; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Math, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
  });
  const we = window.wallpaperPropertyListener;
  we.applyUserProperties({ knockoutreplay: { value: replay } });
  let t = 0;
  const stepsAt = [];   // Steps taken by the end of each frame
  return {
    game: window.__stickmanBrawl, we, window,
    stepsAt: i => stepsAt[i],
    // Runs one frame; returns the bodies it drew, the text it drew and whether it drew the replay
    frame() {
      window.__drawn = []; texts.length = 0; most = 0; bright = 0;
      next(t += FRAME);
      const drawn = window.__drawn;
      window.__drawn = null;
      stepsAt.push(window.__steps.length);
      return { drawn, texts: texts.slice(), replay: window.__stickmanBrawl.replay.phase === 'play', scale: most, bright };
    },
    resize: () => resize(),
  };
}

// Runs the fight for secs seconds, knocks out the last fighter between two frames, and runs
// frames until the round is over. Returns the frames drawn so far.
function knockout(w, secs = 3) {
  const out = [];
  for (let i = 0; i < secs * 60; i++) out.push(w.frame());
  const f = w.game.fighters[w.game.fighters.length - 1];
  if (f.alive) { f.hp = 0; f.ko(0, -40); }
  for (const g of w.game.fighters) if (g !== f && !g.alive) throw new Error('a fighter was knocked out in the fight before the test knocked one out');
  out.push(w.frame());
  return out;
}

// Runs frames until the replay has started and ended (or max frames); returns them all
function untilReplayEnds(w, max = 60 * 12) {
  const out = [];
  let seen = false;
  for (let i = 0; i < max; i++) {
    const fr = w.frame();
    out.push(fr);
    if (fr.replay) seen = true;
    else if (seen) break;
  }
  return out;
}

// Bodies in order of their number, as drawn in order of depth
const byId = d => d.slice().sort((a, b) => a[0] - b[0]);
const same = (a, b) => a.length === b.length && a.every((body, i) => body.length === b[i].length && body.every((v, k) => Math.abs(v - b[i][k]) < 1e-6));

test('a round ending on a knockout replays the joints of the steps that led to it, in order (#624)', () => {
  const w = load();
  const frames = [...knockout(w), ...untilReplayEnds(w)];
  const first = frames.findIndex(fr => fr.replay);
  assert.ok(first > 0, 'no replay');
  const shown = frames.slice(first).filter(fr => fr.replay).map(fr => byId(fr.drawn));
  // The steps taken before the replay began: it holds the last 150, 2.5 s, the knockout among them
  const steps = w.window.__steps.slice(0, w.stepsAt(first)).map(byId);
  const window = steps.slice(-150);
  assert.equal(window.length, 150);
  assert.equal(w.game.replay.frames, 0, 'the recording is let go once the replay ends');
  // Each frame the replay draws is one of those steps or between two of them; those drawn on a
  // step come in order, from the first to the last, none skipped
  let at = 0;
  const hit = new Set();
  for (const d of shown) {
    let k = at;
    while (k < window.length && !same(d, window[k])) k++;
    if (k < window.length) { hit.add(k); at = k; }
  }
  assert.equal(hit.size, window.length, `the replay drew ${hit.size} of the ${window.length} steps; missing ${window.map((_, k) => k).filter(k => !hit.has(k))}, ${shown.length} frames, pos ${w.game.replay.pos}`);
  assert.ok(same(shown[0], window[0]) && same(shown.at(-1), window.at(-1)), 'the replay starts on the first step and ends on the last');
  // At half speed: two frames a step
  assert.ok(Math.abs(shown.length - 2 * window.length) <= 2, `the replay ran ${shown.length} frames`);
});

test('the fight does not run during the replay, and the win banner waits for its end (#624)', () => {
  const w = load();
  const frames = knockout(w);
  const live = w.game.fighters, rounds = w.game.stats.rounds;
  const at = () => JSON.stringify(live.map(f => [f.x, f.z, f.alt, f.state, f.st, f.time]));
  let before = null, replayed = 0;
  for (let i = 0; i < 60 * 12; i++) {
    const fr = w.frame();
    frames.push(fr);
    if (!fr.replay) { if (replayed) break; continue; }
    if (before === null) before = at();
    replayed++;
    assert.equal(at(), before, 'the fight moved during the replay');
    assert.ok(fr.texts.includes('REPLAY'), 'the replay is marked REPLAY');
  }
  assert.ok(replayed > 200, 'the replay ran ' + replayed + ' frames');
  const firstBanner = frames.findIndex(fr => fr.texts.some(t => t.endsWith('WINS!')));
  const lastReplay = frames.findLastIndex(fr => fr.replay);
  assert.ok(firstBanner > lastReplay, 'the win banner showed before the replay ended');
  assert.equal(w.game.stats.rounds, rounds);
  // Then the banner shows for its 4.5 s, and the next round starts
  let n = 0;
  while (w.game.fighters === live && n < 60 * 10) { w.frame(); n++; }
  assert.ok(Math.abs(n / 60 - 4.5) < 0.1, 'the banner showed ' + (n / 60).toFixed(2) + ' s after the replay');
});

for (const rules of ['normal', 'tournament']) for (const replay of [true, false]) {
  test('the score' + (rules === 'tournament' ? ' and the bracket' : '') + (replay ? ' stand as before the knockout until the replay has ended' : ' change at the knockout with the replay off') + ' (#867)', () => {
    const w = load({ replay, count: rules === 'tournament' ? 4 : 2 });
    w.we.applyUserProperties({ showscore: { value: true }, roundrules: { value: rules } });
    for (let i = 0; i < 60; i++) w.frame();
    const [a, b] = w.game.fighters.filter(f => f.state !== 'wait'), name = '#' + (a.id + 1);
    w.game.score.wins[a.id] = 2;
    // How often the winner's name stands in the bracket, and the winner's score
    const board = ({ texts }) => [texts.filter(t => t === name).length, texts.find(t => t.startsWith(name + ' ×'))];
    const before = board(w.frame()), slots = rules === 'tournament' ? 1 : 0;
    assert.deepEqual(before, [slots, name + ' ×2']);
    // One match lit, until the board changes; none under the banner (#887)
    assert.equal(w.frame().bright, slots);
    b.hp = 0; b.ko(0, -40);
    let held = 0, fr;
    for (let i = 0; i < 60 * 12; i++) {
      fr = w.frame();
      if (fr.texts.some(t => t.endsWith('WINS!'))) break;
      held++;
      assert.deepEqual(board(fr), before, 'frame ' + i + ' after the knockout');
      assert.equal(fr.bright, slots, 'matches lit in frame ' + i + ' after the knockout');
    }
    assert.ok(replay ? held > 200 : held <= 1, 'the banner came after ' + held + ' frames');
    assert.deepEqual(board(fr), [slots * 2, name + ' ×3'], 'as the banner shows');
    assert.equal(fr.bright, 0, 'a match is lit under the banner');
  });
}

test('the replay changes neither the fight before it nor the round after it (#624)', () => {
  const runs = [true, false].map(replay => {
    const w = load({ replay });
    knockout(w);
    const before = JSON.stringify(w.window.__steps);
    const first = w.game.fighters;
    let n = 0;
    while (w.game.fighters === first && n < 60 * 20) { w.frame(); n++; }
    for (let i = 0; i < 120; i++) w.frame();
    return { before, after: JSON.stringify(w.game.fighters.map(f => [f.x, f.z, f.alt, f.state, f.hp])), n };
  });
  assert.equal(runs[0].before, runs[1].before, 'recording changed the fight');
  assert.equal(runs[0].after, runs[1].after, 'the round after the replay plays another fight');
  assert.ok(runs[0].n > runs[1].n + 60 * 5, 'the replay did not run');
});

test('with the setting off there is no replay and nothing is recorded (#624)', () => {
  const w = load({ replay: false });
  const frames = [...knockout(w), ...untilReplayEnds(w, 60 * 3)];
  assert.ok(frames.every(fr => !fr.replay && !fr.texts.includes('REPLAY')));
  assert.equal(w.game.replay.frames, 0);
  assert.ok(frames.at(-1).texts.some(t => t.endsWith('WINS!')), 'the win banner shows at once');
});

test('the recording holds at most 2.5 s of steps, at 16 fighters too (#624)', () => {
  const w = load({ count: 16 });
  for (let i = 0; i < 60 * 4 && w.game.stats.rounds === 0; i++) {
    w.frame();
    assert.ok(w.game.replay.frames <= 150, 'holds ' + w.game.replay.frames);
  }
  assert.equal(w.game.replay.frames, 150);
});

test('a pause holds the replay, and a resize or a settings change ends it at once (#624)', () => {
  // Pause: the replay is where it was after 2 s paused
  let w = load();
  knockout(w);
  while (!w.frame().replay);
  for (let i = 0; i < 20; i++) w.frame();
  const pos = w.game.replay.pos;
  w.we.setPaused(true);
  for (let i = 0; i < 120; i++) assert.ok(w.frame().replay);
  assert.equal(w.game.replay.pos, pos);
  w.we.setPaused(false);
  assert.ok(w.frame().replay && w.game.replay.pos > pos);
  // Resize, and a settings change: the next frame is the fight under the win banner
  for (const end of [v => v.resize(), v => v.we.applyUserProperties({ showhealth: { value: false } })]) {
    w = load();
    knockout(w);
    while (!w.frame().replay);
    end(w);
    const fr = w.frame();
    assert.ok(!fr.replay && w.game.replay.phase === null && w.game.replay.frames === 0);
    assert.ok(fr.texts.some(t => t.endsWith('WINS!')));
  }
});

test('the replay zooms gently toward the knockout, and not at all with Reduce motion on (#624)', () => {
  for (const reduce of [false, true]) {
    const w = load({ reduce });
    const base = knockout(w)[0].scale;
    let most = 0;
    for (const fr of untilReplayEnds(w)) if (fr.replay) most = Math.max(most, fr.scale / base);
    if (reduce) assert.equal(most, 1);
    else assert.ok(most > 1.2 && most <= 1.3 + 1e-9, 'zoomed to ' + most.toFixed(3) + 'x');
  }
});

test('the knockout replay is off by default (#624)', () => {
  const { game } = loadMain({ search: '?count=2' });
  assert.equal(game.cfg.koReplay, false);
  const project = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8'));
  assert.equal(project.general.properties.knockoutreplay.value, false);
});

test('a body in the replay is drawn from its record alone, head gear of its main style included (#1186)', () => {
  const SNAP = 'function snapFighter(f) {\n', DONE = '  return s;\n}\n// Copies of the things in a list';
  for (const a of [SNAP, DONE]) assert.ok(source.includes(a), 'main.js no longer has ' + JSON.stringify(a));
  // Notes each field drawing reads that a fighter has and its record does not
  const probe = '  for (const k of Object.keys(f)) if (!(k in s)) Object.defineProperty(s, k, { get() { if (window.__drawing) window.__lacks.add(k); } });\n';
  let next = null, t = 0, gears = [];
  const { window, game } = loadMain({
    search: '?count=8&mode=ffa&seed=1', seed: 1, patch: (src) => src.replace(DONE, () => probe + DONE),
    window: { __lacks: new Set(), __gear: (id, kind) => gears.push(id + ' ' + kind) },
    globals: { performance: { now: () => t }, requestAnimationFrame: (cb) => { next = cb; } },
    properties: Object.fromEntries(['signaturestyles', 'headgear', 'knockoutreplay', 'platforms', 'items', 'props'].map((k) => [k, { value: true }])),
    expose: 'const gear = drawHeadgear; drawHeadgear = (f, ...a) => { window.__gear(f.id, gearOf(f)); gear(f, ...a); };'
      + 'const replayed = renderReplay; renderReplay = () => { window.__drawing = true; replayed(); window.__drawing = false; };',
  });
  const wearing = (f) => f.id + ' ' + game.gearOf(f), wrong = new Set();
  let frames = 0;
  for (let i = 0; i < 60 * 60 && (!frames || game.replay.phase === 'play'); i++) {
    if (i === 300) for (const f of game.fighters) f.hp = 1;   // Soon over
    const own = new Set(game.fighters.map(wearing));
    gears = [];
    next(t += FRAME);
    if (game.replay.phase !== 'play') continue;
    frames++;
    assert.ok(gears.length, 'gear is drawn');
    for (const g of gears) if (!own.has(g)) wrong.add(g);
  }
  assert.ok(frames > 200, 'a replay of ' + frames + ' frames');
  assert.ok(game.fighters.some((f) => game.gearOf(f) !== game.gearOf({ id: f.id })), 'a main style decides the gear of some');
  assert.deepEqual([...wrong], [], 'gear in the replay that is not worn in the fight');
  assert.deepEqual([...window.__lacks], [], 'fields the replay draws by and does not record');
});
