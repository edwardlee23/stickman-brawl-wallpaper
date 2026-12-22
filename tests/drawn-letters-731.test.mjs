// The win banner and the REPLAY tag are lettered in strokes drawn in code, with the figures'
// round caps and thinning line, instead of the system's font (#731). A text with a character
// the letters do not cover (a name in Chinese) is drawn whole in the font, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Every drawTitle call is recorded with what it returned, and marked in the canvas log
const WRAP = 'const __drawTitle = drawTitle; drawTitle = (...a) => { ctx.__title(a[0]); const r = __drawTitle(...a); window.__titles.push({ text: a[0], x: a[1], y: a[2], color: a[6], ...r }); return r; };'
  + ' window.__in = { drawReplayTag, replayTagLeft, GLYPHS };';
// Loads the wallpaper; log records every canvas call as [name, ...args] and every property set
// as ['=name', value]
function load(search, props = {}, size = {}) {
  const log = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (k === 'measureText' ? t => ({ width: String(t).length * 15 }) : (...a) => { log.push([k, ...a]); return { addColorStop() {} }; }),
    set: (_, k, v) => { log.push(['=' + String(k), v]); return true; },
  });
  const { game, window } = loadMain({ search, ctx, look: false, expose: WRAP, window: { __titles: [] }, ...size });
  window.wallpaperPropertyListener.applyUserProperties(props);
  for (const f of game.fighters) f.W = f.joints();
  return { game, window, log, titles: window.__titles, inner: window.__in };
}
// Lets fighter i (or team i) win the round, draws a frame, and gives its log and drawTitle calls
function winBy(w, i, teams = false) {
  for (const f of w.game.fighters) if (teams ? f.team !== i : f.id !== i) { f.hp = 0; f.ko(0, 0); }
  w.game.checkRound(0);
  w.log.length = 0; w.titles.length = 0;
  w.game.render();
  return w.game.winnerText;
}
const texts = log => log.filter(e => e[0] === 'fillText' || e[0] === 'strokeText').map(e => e[1]);
// The colors stroked, in order, each with the line cap set when it was stroked
function strokes(log) {
  const out = [];
  let col = null, cap = null;
  for (const e of log) {
    if (e[0] === '=strokeStyle') col = e[1];
    if (e[0] === '=lineCap') cap = e[1];
    if (e[0] === 'stroke') out.push({ col, cap });
  }
  return out;
}

const cases = [
  ['#3 WINS!', () => { const w = load('?count=3&mode=ffa'); return [w, winBy(w, 2)]; }],
  ['RED WINS!', () => { const w = load('?count=4&mode=teams'); return [w, winBy(w, 0, true)]; }],
  ['DRAW', () => { const w = load('?count=2&mode=ffa'); return [w, winBy(w, -1)]; }],
  ['#2 CHAMPION!', () => { const w = load('?count=2&mode=ffa', { roundrules: { value: 'tournament' } }); return [w, winBy(w, 1)]; }],
  ['ANN WINS!', () => { const w = load('?count=2&mode=ffa', { fighternames: { value: 'ann' } }); return [w, winBy(w, 0)]; }],
];
for (const [want, make] of cases) {
  test(`${want} is lettered in drawn strokes, not set in a font (#731)`, () => {
    const [w, text] = make();
    assert.equal(text, want);
    assert.ok(!texts(w.log).includes(want), 'text drawn in a font');
    const t = w.titles.find(o => o.text === want);
    assert.ok(t, 'no title drawn');
    const at = w.log.findIndex(e => e[0] === '__title' && e[1] === want);
    const s = strokes(w.log.slice(at)).filter(o => o.cap === 'round');
    const black = s.findIndex(o => o.col === '#000000'), core = s.findIndex(o => o.col === t.color);
    assert.ok(black >= 0, 'no black outline');
    assert.ok(core > black, 'no stroke in the banner color over the outline');
  });
}

test('REPLAY is lettered in drawn strokes, with its red dot left of it (#731)', () => {
  const w = load('?count=2&mode=ffa');
  w.log.length = 0;
  w.inner.drawReplayTag();
  assert.deepEqual(texts(w.log), []);
  const t = w.titles.find(o => o.text === 'REPLAY');
  assert.ok(t && t.x1 <= w.game.worldW - 12 + 1e-9, 'REPLAY reaches past its corner');
  const dot = w.log.find(e => e[0] === 'arc');
  assert.ok(dot && dot[1] < t.x0, 'the red dot is not left of REPLAY');
  // The score line keeps left of replayTagLeft() (#728): it is where the drawn tag starts, dot included
  assert.ok(Math.abs(w.inner.replayTagLeft() - (dot[1] - dot[3])) < 1e-9, 'replayTagLeft ' + w.inner.replayTagLeft() + ', dot from ' + (dot[1] - dot[3]));
});

test('a name with a character the letters do not cover is shown whole in the font (#731)', () => {
  for (const name of ['小明', 'a.b']) {
    const w = load('?count=2&mode=ffa', { fighternames: { value: name } });
    const text = winBy(w, 0);
    assert.ok(texts(w.log).filter(t => t === text).length === 2, name + ': ' + JSON.stringify(texts(w.log)));
  }
});

test('the banner stands still while it shows, so Reduce flashing needs nothing more (#731)', () => {
  const w = load('?count=2&mode=ffa');
  winBy(w, 0);
  const lines = () => { w.log.length = 0; w.game.render(); return w.log.filter(e => e[0] === 'moveTo' || e[0] === 'lineTo').slice(-200); };
  const a = lines();
  w.game.checkRound(1);
  assert.deepEqual(lines(), a);
});

// Fits the screen at every size and shape, as fitFont does for a font
for (const [w0, h0, scale] of [[1080, 1920, 1], [1080, 1920, 2], [1280, 1024, 2], [1280, 720, 1], [3840, 2160, 0.5], [600, 1400, 2]]) {
  test(`a long lettered banner fits a ${w0}x${h0} screen at ${scale * 100}% figure size (#731)`, () => {
    const w = load('?count=3&mode=ffa', { fighternames: { value: 'MMMMMMMMMMMM' }, figurescale: { value: scale * 100 } }, { width: w0, height: h0 });
    const text = winBy(w, 0);
    const t = w.titles.find(o => o.text === text);
    assert.ok(!texts(w.log).includes(text), 'text drawn in a font');
    const W = w.game.worldW;
    assert.ok(t.x0 >= 14 - 1e-9 && t.x1 <= W - 14 + 1e-9, `${t.x0} to ${t.x1} of ${W}`);
  });
}

test('a short banner keeps its full size (#731)', () => {
  const w = load('?count=2&mode=ffa', { fighternames: { value: 'Bo' } });
  winBy(w, 0);
  assert.equal(w.titles.find(o => o.text === 'BO WINS!').px, 26);
});

test('the letters cover A to Z, 0 to 9 and # ! : × and stay inside their boxes (#731)', () => {
  const { GLYPHS } = load('?count=2&mode=ffa').inner;
  const want = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#!:× '];
  assert.deepEqual([...GLYPHS.keys()].sort(), want.sort());
  for (const [c, g] of GLYPHS) {
    for (const half of g.strokes.flat()) {
      for (let k = 0; k < half.length; k += 2) {
        assert.ok(half[k] >= -1e-9 && half[k] <= g.w + 1e-9, c + ' x ' + half[k]);
        assert.ok(half[k + 1] >= -1e-9 && half[k + 1] <= 1 + 1e-9, c + ' y ' + half[k + 1]);
      }
    }
  }
});
