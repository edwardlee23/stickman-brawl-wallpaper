// The win text and the tournament bracket do not cover each other (#747), and the win text and the
// REPLAY tag fade in one tone: at less than full opacity their overlapping strokes are drawn whole
// on a canvas of their own, and that is laid down once at the alpha (#749).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, TITLES } from './load-main.mjs';

// Text width from the font size in ctx.font, as fit-banner-score.test.mjs measures it
const pxOf = font => Number(/([\d.]+)px/.exec(font)[1]);
const textW = (t, font) => Array.from(String(t)).reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 0.86 : 1) * pxOf(font), 0);
// A context that logs every call as { k, a, alpha }, alpha being its globalAlpha at the call
function recorder(log, canvas) {
  const state = { font: '10px sans-serif', globalAlpha: 1 }, saved = [];
  let m = [1, 0, 0, 1, 0, 0];
  return new Proxy({}, {
    get: (_, k) => {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return t => ({ width: textW(t, state.font) });
      if (k === 'getTransform') return () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
      if (k in state && typeof state[k] !== 'function') return state[k];
      return (...a) => {
        if (k === 'setTransform') m = a;
        if (k === 'save') saved.push([{ ...state }, m]);
        if (k === 'restore') { const [s, t] = saved.pop(); Object.assign(state, s); m = t; }
        log.push({ k, a, alpha: state.globalAlpha, m });
        return { addColorStop() {} };
      };
    },
    set: (_, k, v) => { state[k] = v; return true; },
  });
}
function load(search, props = {}, size = {}) {
  const log = [], layers = [];
  const document = {
    createElement: () => {
      const c = { width: 0, height: 0, style: {}, log: [] }, g = recorder(c.log, c);
      c.getContext = () => g; layers.push(c);
      return c;
    },
  };
  const { game, window } = loadMain({
    search, ctx: recorder(log), document, look: false, ...size,
    properties: { knockoutreplay: { value: false }, ...props },
    expose: TITLES + ' window.__in = { drawReplayTag, get S() { return S; }, get worldH() { return worldH; } };',
  });
  return { game, log, layers, inner: window.__in };
}
// Ends the round with the first fighter in it standing
function win({ game }) {
  for (const f of game.fighters) f.W = f.joints();
  for (const f of game.fighters.filter(f => f.alive && f.state !== 'wait').slice(1)) { f.hp = 0; f.ko(0, 0); f.invis = true; }   // Out of sight: it is laid down faded too (#991)
  game.checkRound(0);
  assert.ok(game.roundOver, 'the round did not end');
}

// ---------- #747 ----------
// The win text's box and the bracket's, in CSS pixels
function boxes(w) {
  w.log.length = 0; w.game.render();
  const t = w.log.find(e => e.k === '__title' && e.a[0] === w.game.winnerText), S = w.inner.S, b = t.a[4], y = t.a[2];
  const g = w.game.bracketBox();
  return {
    x: t.a[1], y, px: b.px,
    text: { l: b.x0 * S, r: b.x1 * S, t: (y - b.px) * S, b: (y + 0.3 * b.px) * S },
    bracket: g && { l: g.x, r: g.x + g.w, t: g.y, b: g.y + g.h },
  };
}
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const str = b => JSON.stringify(b, (k, v) => (typeof v === 'number' ? Math.round(v) : v));
const NAMES = { 'no names': '', '11-letter names': 'ABCDEFGHIJK', '12-letter names': 'MMMMMMMMMMMM', '12-character CJK names': '火柴人格鬥火柴人格鬥火柴' };
const tournament = { roundrules: { value: 'tournament' }, showscore: { value: true } };
for (const [width, height] of [[1920, 1080], [1920, 1200], [1280, 1024], [1080, 1920]]) {
  for (const scale of [50, 100, 200]) {
    test(`the win text and the bracket do not overlap at ${width}x${height}, ${scale}% (#747)`, () => {
      for (const n of [8, 16]) for (const [what, name] of Object.entries(NAMES)) {
        const props = { figurescale: { value: scale }, fighternames: { value: new Array(n).fill(name).join(',') } };
        const w = load('?mode=ffa&count=' + n, { ...tournament, ...props }, { width, height });
        // A match's winner, then the champion, whose text is longer
        for (const champion of [false, true]) {
          if (!champion) win(w);
          else w.game.tournament.champion = w.game.fighters.find(f => f.alive && f.state !== 'wait').id;
          const at = n + ' fighters, ' + what + ', ' + w.game.winnerText + ': ';
          const s = boxes(w);
          assert.ok(!overlap(s.text, s.bracket), at + 'text ' + str(s.text) + ' overlaps the bracket ' + str(s.bracket));
          assert.ok(s.text.l >= 0 && s.text.r <= width && s.text.t >= 0 && s.text.b <= height, at + 'text ' + str(s.text) + ' leaves the screen');
          // Moved only out of the bracket's way: it overlaps where the text would stand unmoved
          const S = w.inner.S, half = (s.text.r - s.text.l) / 2, y0 = w.inner.worldH * 0.2;
          const home = { l: width / 2 - half, r: width / 2 + half, t: (y0 - 1.1 * s.px) * S, b: (y0 + 0.45 * s.px) * S };
          home.r += 10 * S;   // The gap kept beside the bracket
          if (!overlap(home, s.bracket)) {
            assert.ok(Math.abs((s.text.l + s.text.r) / 2 - width / 2) < 1e-6 && Math.abs(s.y - y0) < 1e-6, at + 'moved with nothing in its way');
          }
        }
      }
    });
  }
}

test('the win text stays in its place with Show score off, when no bracket is drawn (#747)', () => {
  const w = load('?mode=ffa&count=8', { ...tournament, showscore: { value: false } }, { width: 1080, height: 1920 });
  win(w);
  const s = boxes(w);
  assert.equal(s.x, w.game.worldW / 2);
  assert.equal(s.y, w.inner.worldH * 0.2);
});

// ---------- #749 ----------
const INK = new Set(['stroke', 'fill', 'fillText', 'strokeText']);
// What was drawn for the title: the calls before its mark, back to the last thing drawn before it
for (const [what, name] of [['lettered', 'ann'], ['set in the font', '小明']]) {
  test(`a win text ${what} fades as one picture, its strokes at full opacity (#749)`, () => {
    const w = load('?mode=ffa&count=2', { fighternames: { value: name } });
    win(w);
    w.game.checkRound(4.1);   // 0.4 s left of 4.5
    w.log.length = 0; w.game.render();
    const end = w.log.findIndex(e => e.k === '__title');
    const faded = w.log.slice(0, end).filter(e => Math.abs(e.alpha - 0.4) < 1e-9);
    assert.deepEqual(faded.filter(e => INK.has(e.k)).map(e => e.k), [], 'strokes laid over each other at alpha 0.4');
    const laid = faded.filter(e => e.k === 'drawImage');
    assert.equal(laid.length, 1, 'the text is not laid down once');
    const layer = laid[0].a[0], ink = layer.log.filter(e => INK.has(e.k));
    assert.equal(ink.length, what === 'lettered' ? 4 : 2);
    assert.ok(ink.every(e => e.alpha === 1), 'the text on its own canvas is not at full opacity');
    // Laid down pixel for pixel, on whole pixels, so it is as sharp as before the fade
    assert.deepEqual([...laid[0].m], [1, 0, 0, 1, 0, 0]);
    assert.ok(laid[0].a.slice(1).every(Number.isInteger), laid[0].a.slice(1).join());
    // The next frame starts from an empty canvas, or the text would pile up on it
    layer.log.length = 0; w.game.render();
    const clear = layer.log.findIndex(e => e.k === 'clearRect');
    assert.ok(clear >= 0 && clear < layer.log.findIndex(e => INK.has(e.k)), 'the canvas is not cleared');
  });
}

test('the faded text covers the same place as the text before the fade (#749)', () => {
  const w = load('?mode=ffa&count=2', {}, { dpr: 1.5 });
  win(w);
  // Every point the text's lines pass through, in device pixels
  const points = (log, dx = 0, dy = 0) => log.filter(e => e.k === 'moveTo' || e.k === 'lineTo')
    .map(e => [e.a[0] * e.m[0] + e.m[4] + dx, e.a[1] * e.m[3] + e.m[5] + dy]);
  w.log.length = 0; w.game.render();
  const all = points(w.log);
  w.game.checkRound(4.1); w.log.length = 0; w.game.render();
  const { a } = w.log.find(e => e.k === 'drawImage' && w.layers.includes(e.a[0]) && e.alpha < 1);
  const now = points(a[0].log, a[5], a[6]), before = all.slice(-now.length);
  assert.ok(now.length > 50);
  now.forEach((p, i) => assert.ok(Math.hypot(p[0] - before[i][0], p[1] - before[i][1]) < 1e-6, i + ': ' + p + ' was ' + before[i]));
  for (const [x, y] of now) assert.ok(x >= a[5] && x <= a[5] + a[7] && y >= a[6] && y <= a[6] + a[8], 'cut off at ' + x + ', ' + y);
});

test('at full opacity the win text is drawn straight on the screen, as before (#749)', () => {
  const w = load('?mode=ffa&count=2');
  win(w);
  w.log.length = 0; w.game.render();
  assert.equal(w.log.filter(e => e.k === 'drawImage').length, 0);
});

test('the REPLAY tag, at alpha 0.9, is laid down as one picture too (#749)', () => {
  const w = load('?mode=ffa&count=2');
  w.log.length = 0; w.inner.drawReplayTag();
  assert.equal(w.log.filter(e => e.k === 'stroke').length, 0, 'strokes laid over each other');
  const laid = w.log.filter(e => e.k === 'drawImage');
  assert.equal(laid.length, 1);
  assert.equal(laid[0].alpha, 0.9);
  assert.equal(w.log.find(e => e.k === 'fill').alpha, 0.9, 'the red dot');
});
