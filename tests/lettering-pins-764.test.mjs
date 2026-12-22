// Pins for the largest text on screen (issue #764): the drawn letters of the win text and REPLAY
// are there, side by side, in their shape and weight; a name set in the font fits the screen,
// centered in its outline; REPLAY can be read; and every text inside a black outline keeps its
// light color on a light background.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, TITLES } from './load-main.mjs';
import { logCanvas, textWidth } from './draw-log.mjs';
import { contrast, over } from './color-math.mjs';

const v = value => ({ value });
function load(search, props = {}, size = {}) {
  const canvas = logCanvas(), layers = [];
  const document = { createElement: () => { const c = logCanvas(); layers.push(c); return c; } };
  const { game, window } = loadMain({
    search, canvas, document, look: false, ...size, properties: { knockoutreplay: v(false), ...props },
    expose: 'window.__in = { drawTitle, drawReplayTag, GLYPHS, get worldW() { return worldW; } };' + TITLES,
  });
  return { game, log: canvas.log, layers, inner: window.__in };
}
// Ends the round with fighter id (in teams, team id) as its winner; null: a draw
function winBy({ game }, id) {
  for (const f of game.fighters) f.W = f.joints();
  for (const f of game.fighters) if ((game.cfg.mode.startsWith('teams') ? f.team : f.id) !== id && f.state !== 'wait') { f.hp = 0; f.ko(0, 0); }
  game.checkRound(0);
  assert.ok(game.roundOver, 'the round did not end');
}

// ---------- The drawn letters ----------
const CAP = 100, PX = CAP / 0.75;   // The cap height the letters are drawn at here, and its font size
// text lettered alone, in cap heights: its four strokes (the outline's thick and thin halves, then
// the core's), the points of each letter, and the box drawTitle returned
const w0 = load('?count=2&mode=ffa');
function letter(text, align = 'left', x = 0) {
  w0.log.length = 0;
  const box = w0.inner.drawTitle(text, x, 0, PX, Infinity, align, '#ffffff', 6);
  const strokes = w0.log.filter(e => e.k === 'stroke');
  assert.equal(strokes.length, 4, text + ': ' + strokes.length + ' strokes');
  // Each stroke of a letter is one line in the thick half's path and one in the thin half's, in order
  let at = 0;
  const letters = Array.from(text).map(c => {
    const n = w0.inner.GLYPHS.get(c).strokes.length, from = at;
    at += n;
    return strokes.slice(2).flatMap(s => s.path.slice(from, at)).map(l => l.map(([px, py]) => [px / CAP, py / CAP + 1]));
  });
  for (const s of strokes) assert.equal(s.path.length, at, text + ': ' + s.path.length + ' lines drawn, not ' + at);
  return { strokes, letters, x0: box.x0 / CAP, x1: box.x1 / CAP };
}
const range = (lines, i) => { const p = lines.flat().map(q => q[i]); return [Math.min(...p), Math.max(...p)]; };

test('the letters stand side by side and fill the width the title is placed by', () => {
  for (const text of ['REPLAY', '#12 WINS!', 'HHHH', 'DRAW']) {
    for (const [align, share] of [['left', 0], ['center', 0.5], ['right', 1]]) {
      const t = letter(text, align, 700), at = text + ' ' + align;
      assert.ok(Math.abs(t.x0 + (t.x1 - t.x0) * share - 7) < 1e-9, at + ': the box is ' + t.x0 + ' to ' + t.x1);
      // The ink, its outline included, reaches from one end of the box to the other: letters on one
      // spot, or with no space between them, end short of it
      const half = t.strokes[0].lineWidth / CAP / 2, [l, r] = range(t.letters.flat(), 0);
      assert.ok(Math.abs(l - half - t.x0) < 0.12 && Math.abs(r + half - t.x1) < 0.12, at + ': ink from ' + (l - half) + ' to ' + (r + half) + ' in a box from ' + t.x0 + ' to ' + t.x1);
      const boxes = t.letters.filter(o => o.length).map(o => range(o, 0));
      for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] - boxes[i - 1][1] > 0.08, at + ': letter ' + i + ' starts at ' + boxes[i][0] + ', the one before ends at ' + boxes[i - 1][1]);
    }
  }
});

test('the letters have the weight of a brush line in a black outline, and tilt one way and the other', () => {
  const { strokes, letters } = letter('HHHH');
  const [edge, edgeThin, core, coreThin] = strokes.map(s => s.lineWidth / CAP);
  assert.ok(core >= 0.15 && core <= 0.25, 'the line is ' + core + ' cap heights wide');
  assert.ok(coreThin / core >= 0.6 && coreThin / core <= 0.9, 'the thin half is ' + coreThin / core + ' of the line');
  for (const side of [(edge - core) / 2, (edgeThin - coreThin) / 2]) assert.ok(side >= 0.1 && side <= 0.2, 'the outline is ' + side + ' wide');
  // An H's first stroke is its left post: the thick half from the top, the thin half to the foot
  const turns = letters.map(l => { const [x0, y0] = l[0][0], [x1, y1] = l[l.length / 2].at(-1); return Math.atan2(x0 - x1, y1 - y0) * 180 / Math.PI; });
  turns.forEach((a, i) => {
    assert.ok(Math.abs(a) >= 1.5 && Math.abs(a) <= 6, 'letter ' + i + ' tilts ' + a + ' degrees');
    if (i) assert.ok(a * turns[i - 1] < 0, 'letters ' + (i - 1) + ' and ' + i + ' tilt the same way');
  });
});

// A letter cut short, a C drawn as a short arc, does not reach the ends of its box
test('every letter and digit reaches from the cap line to the baseline and across its width', () => {
  const low = { '!': [0, 0.97], ':': [0.28, 0.82], '×': [0.3, 0.8] };
  for (const [c, g] of w0.inner.GLYPHS) {
    if (c === ' ') continue;
    const { letters: [lines], x0 } = letter(c), [l, r] = range(lines, 0), [t, b] = range(lines, 1);
    const [top, foot] = low[c] ?? [0, 1];
    assert.ok(Math.abs(t - top) < 0.08 && Math.abs(b - foot) < 0.08, c + ' reaches from ' + t.toFixed(2) + ' to ' + b.toFixed(2) + ', not ' + top + ' to ' + foot);
    if (c !== '!' && c !== ':') assert.ok(r - l > g.w - 0.12, c + ' is ' + (r - l).toFixed(2) + ' wide in a box of ' + g.w + ' from ' + x0);
  }
  // A C is open to the right only: its line passes the left of the box and ends right of the middle
  const { letters: [c] } = letter('C'), pts = c.flat(), [l, r] = range(c, 0), mid = (l + r) / 2;
  assert.ok(pts.some(([x, y]) => x < l + 0.05 && Math.abs(y - 0.5) < 0.1), 'the C has no back');
  assert.ok(!pts.some(([x, y]) => x > mid && Math.abs(y - 0.5) < 0.2), 'the C is closed');
});

// ---------- A text in the system's font ----------
const CJK = '火柴人格鬥火柴人格鬥火柴';   // 12 characters, the longest name
// The outline and the fill of text as they reach the screen: drawn there, or on a canvas of their own
const inFont = (w, text) => [w, ...w.layers].flatMap(o => o.log).filter(e => (e.k === 'strokeText' || e.k === 'fillText') && e.a[0] === text);
// A drawn text's left and right x, from where it was put, its alignment and its font
function sides(e) {
  const w = textWidth(e.a[0], e.font), x = e.a[1];
  const l = e.textAlign === 'center' ? x - w / 2 : e.textAlign === 'right' ? x - w : x;
  return [l, l + w];
}
for (const fading of [false, true]) {
  test('a long Chinese name\'s win text fits a portrait screen, centered in a black outline' + (fading ? ', as it fades' : ''), () => {
    for (const score of [true, false]) {
      const w = load('?count=3&mode=ffa', { fighternames: v(CJK), showscore: v(score) }, { width: 1080, height: 1920 });
      winBy(w, 0);
      if (fading) w.game.checkRound(4.1);   // 0.4 s left of 4.5
      w.log.length = 0; w.game.render();
      const text = CJK + ' WINS!', drawn = inFont(w, text), W = w.inner.worldW;
      assert.deepEqual(drawn.map(e => e.k), ['strokeText', 'fillText']);
      for (const e of drawn) {
        const [l, r] = sides(e);
        assert.ok(l >= 14 - 1e-6 && r <= W - 14 + 1e-6, 'the text runs from ' + l.toFixed(1) + ' to ' + r.toFixed(1) + ' on a screen ' + W + ' wide');
        // Too wide at full size, it is shrunk to just fit, not set in whatever font was used last
        assert.match(e.font, /^900 /);
        assert.ok(r - l > W - 28 - 0.5, 'the text is only ' + (r - l).toFixed(1) + ' wide on a screen ' + W + ' wide');
        assert.ok(Math.abs((l + r) / 2 - W / 2) < 1e-6, 'the text is centered at ' + (l + r) / 2 + ', not ' + W / 2);
      }
      const [edge, core] = drawn;
      assert.equal(edge.strokeStyle, '#000000');
      assert.ok(edge.lineWidth >= 4, 'an outline ' + edge.lineWidth + ' wide');
      assert.equal(core.fillStyle, w.log.find(e => e.k === '__title' && e.a[0] === text).a[3]);
      assert.ok(contrast([0, 0, 0], over(core.fillStyle, 1, [0, 0, 0])) >= 4.5);
    }
  });
}

test('a text in the font is aligned as asked, and the box returned is where it is drawn', () => {
  for (const alpha of [1, 0.5]) {
    for (const align of ['right', 'center', 'left']) {
      const w = load('?count=2&mode=ffa');
      w.log.length = 0;
      const b = w.inner.drawTitle('小明', 300, 50, 20, 400, align, '#ffffff', 6, alpha), drawn = inFont(w, '小明');
      assert.equal(drawn.length, 2);
      for (const e of drawn) assert.match(e.font, /^900 20px /);
      for (const e of drawn) sides(e).forEach((x, i) => assert.ok(Math.abs(x - [b.x0, b.x1][i]) < 1e-6, align + ' at ' + alpha + ': drawn at ' + sides(e) + ', box ' + b.x0 + ' to ' + b.x1));
    }
  }
});

// ---------- REPLAY ----------
test('the REPLAY tag stands out from its outline on a dark backdrop and on a white one', () => {
  const w = load('?count=2&mode=ffa');
  w.log.length = 0;
  w.inner.drawReplayTag();
  const laid = w.log.filter(e => e.k === 'drawImage');
  assert.equal(laid.length, 1);
  const strokes = laid[0].a[0].log.filter(e => e.k === 'stroke');
  assert.equal(strokes.length, 4);
  const [edge, core] = [strokes[0], strokes[2]].map(e => [e.strokeStyle, e.globalAlpha * laid[0].globalAlpha]);
  for (const bg of [[17, 19, 24], [255, 255, 255]]) {
    const r = contrast(over(...core, bg), over(...edge, bg));
    assert.ok(r >= 7, core + ' in ' + edge + ' on ' + bg + ': ' + r.toFixed(2) + ':1');
  }
});

// ---------- Colors inside a black outline ----------
// They stand on the outline, not on the backdrop, so a light background must not darken them
test('the win text, the score and the bracket keep on white the colors they have on the dark default', () => {
  const LINE = { colorful: v(false) };
  const cases = [['ffa', 3, 0, {}], ['ffa', 3, 1, {}], ['ffa', 3, 2, {}], ['teams', 4, 0, {}], ['teams', 4, 1, {}], ['teams4', 4, 2, {}], ['teams4', 4, 3, {}], ['ffa', 3, 1, LINE], ['ffa', 3, null, {}],
    ['ffa', 8, null, { roundrules: v('tournament') }], ['ffa', 8, null, { roundrules: v('tournament'), ...LINE }]];
  for (const [mode, n, winner, props] of cases) {
    const [dark, white] = [null, '1 1 1'].map(bg => {
      const w = load('?count=' + n + '&mode=' + mode, { showscore: v(true), ...(bg && { backgroundcolor: v(bg) }), ...props });
      // In a tournament the first of the two in the match wins it
      winBy(w, w.game.tournament ? w.game.fighters.find(f => f.state !== 'wait').id : winner);
      w.game.score.wins.fill(2);
      for (const f of w.game.fighters) f.invis = true;
      w.log.length = 0; w.game.render();
      const out = w.log.filter(e => e.k === 'fillText' || e.k === '__title').map(e => e.a[0] + ' ' + (e.k === '__title' ? e.a[3] : e.fillStyle));
      assert.ok(out.length >= (w.game.tournament ? 9 : 2), mode + ': ' + out);
      return out;
    });
    assert.deepEqual(white, dark, mode + ' ' + n + ', winner ' + winner + ' ' + JSON.stringify(props));
  }
});
