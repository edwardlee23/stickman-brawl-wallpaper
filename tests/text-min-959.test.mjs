// The names in the tournament bracket and the score line are never drawn under 11 px (issue #959), as
// name tags are not (#869): a name that does not fit at that size is shortened with an ellipsis
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const MIN = 11, FAMILY = '👨‍👩‍👧';
const chars = t => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t), s => s.segment);
const pxOf = font => Number(/([\d.]+)px/.exec(font)[1]);
// 0.7 em a Latin character, 1 em any other, as wide as the ellipsis is in a Chinese font
const textW = (t, font) => chars(t).reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 0.7 : 1) * pxOf(font), 0);

// Loads a tournament with Show score on; draw(name) returns the texts that function of rounds.js
// draws, each with its x, its width and its size on the screen
function load(names, width, height, scale, props = {}) {
  const state = { font: '10px sans-serif' }, texts = [];
  let k = 1;
  const ctx = new Proxy({}, {
    get: (_, p) => p === 'measureText' ? t => ({ width: textW(t, state.font) })
      : p === 'setTransform' ? a => { k = a; }
      : p === 'fillText' ? (t, x) => texts.push({ t, x, w: textW(t, state.font), px: pxOf(state.font) * k })
      : () => ({ addColorStop() {} }),
    set: (_, p, v) => { state[p] = v; return true; },
  });
  const { game, window } = loadMain({ search: '?count=8&mode=ffa', width, height, ctx, look: false,
    expose: 'window.__in = { drawBracket, drawScore, replayTagLeft, get S() { return S; } };',
    properties: { showscore: { value: true }, roundrules: { value: 'tournament' }, figurescale: { value: scale }, fighternames: { value: names.join(',') }, ...props } });
  const draw = name => { k = window.__in.S; texts.length = 0; window.__in[name](0, 0); return texts.slice(); };
  return { game, draw, right: () => window.__in.replayTagLeft() - 8 };
}
// Whether t is name in capitals, or its first whole characters and an ellipsis
const shows = (t, name) => {
  const full = name.toUpperCase(), cs = chars(full), n = chars(t).length;
  return t === full || (n > 1 && t === cs.slice(0, n - 1).join('') + '…');
};

const NAMES = ['阿貓阿狗阿豬阿牛阿羊阿馬', 'Alexanderson', FAMILY.repeat(12), 'Bo', 'Bobbie'];
for (const [w, h] of [[1280, 720], [1920, 1080]]) for (const scale of [50, 100]) {
  const at = ' at ' + w + 'x' + h + ', Figure size ' + scale + '%';
  test('a bracket name is at least 11 px, shortened to stay in its slot' + at + ' (#959)', () => {
    const { game, draw } = load(NAMES, w, h, scale);
    const drawn = draw('drawBracket'), ids = game.tournament.rounds[0].flatMap(m => [m.a, m.b]);
    assert.equal(drawn.length, 8);
    drawn.forEach(({ t, w: width, px }, i) => {
      const name = NAMES[ids[i]];
      assert.ok(px >= MIN - 1e-9, t + ' drawn at ' + px.toFixed(1) + ' px');
      assert.ok(width <= 36 + 1e-9, t + ' is ' + width.toFixed(1) + ' wide in a slot of 36');
      if (!name) assert.equal(t, '#' + (ids[i] + 1));
      else assert.ok(shows(t, name), t + ' is not ' + name + ', whole or shortened');
      if (name === 'Bo') assert.equal(t, 'BO', 'a name that fits is shortened');
      if (name === 'Bobbie') assert.ok(t === 'BOBBIE' && Math.abs(width - 36) < 1e-6, 'a name that fits at 11 px does not fill its slot: ' + t + ', ' + width);
    });
    // As much of the name as there is room for: one more character would not fit at 11 px
    const s = drawn[ids.indexOf(0)], n = chars(s.t).length;
    assert.ok(s.t.endsWith('…') && s.w * MIN / s.px * (n + 1) / n > 36, s.t + ' could be longer');
  });
  for (const [what, names, props] of [['numbers', [], {}], ['long names', NAMES, {}], ['four teams', [], { gamemode: { value: 'teams4' } }]]) {
    test('the score line with ' + what + ' is at least 11 px and on the screen' + at + ' (#959)', () => {
      const { game, draw, right } = load(names, w, h, scale, props);
      game.score.wins.fill(9);
      const drawn = draw('drawScore'), px = Math.min(...drawn.map(d => d.px));
      assert.ok(px >= MIN - 1e-9, 'drawn at ' + px.toFixed(1) + ' px');
      assert.ok(Math.min(...drawn.map(d => d.x)) >= 14 && Math.max(...drawn.map(d => d.x + d.w)) <= right() + 1e-9, 'past the edges');
      if (names.length) NAMES.slice(0, 3).forEach((name, i) => assert.equal(drawn[i].t, name.toUpperCase() + ' ×9', 'shortened with room to spare'));
    });
  }
}

test('the champion is named a little larger than the rest of the bracket', () => {
  const { game, draw } = load([], 1920, 1080, 100);
  game.tournament.champion = 4;
  const drawn = draw('drawBracket'), { k } = game.bracketBox(), last = drawn.pop();
  assert.equal(last.t, '#5');
  assert.ok(Math.abs(last.px - 11 * k) < 1e-6, 'drawn at ' + last.px + ' px');
  assert.ok(drawn.every(d => Math.abs(d.px - 9.5 * k) < 1e-6));
});

test('the score line shrinks to the room it has before any name is shortened (#959)', () => {
  const { game, draw, right } = load(NAMES, 800, 720, 100);
  game.score.wins.fill(9);
  const drawn = draw('drawScore'), last = drawn.at(-1);
  drawn.forEach((d, i) => assert.equal(d.t, NAMES[i].toUpperCase() + ' ×9'));
  assert.ok(Math.abs(drawn[0].x - 14) < 1e-6 && Math.abs(last.x + last.w - right()) < 1e-6, 'from ' + drawn[0].x + ' to ' + (last.x + last.w) + ', not 14 to ' + right());
});

test('the score line shortens long names on a narrow screen instead of shrinking under 11 px (#959)', () => {
  const { game, draw, right } = load(NAMES, 480, 720, 100);
  game.score.wins.fill(9);
  const drawn = draw('drawScore').filter(d => / ×9$/.test(d.t));
  assert.equal(drawn.length, 3);
  drawn.forEach((d, i) => {
    assert.ok(d.px >= MIN - 1e-9, d.t + ' drawn at ' + d.px.toFixed(1) + ' px');
    assert.ok(d.t.endsWith('… ×9') && shows(d.t.slice(0, -3), NAMES[i]), d.t);
  });
  assert.ok(drawn[0].x >= 14 && drawn[2].x + drawn[2].w <= right() + 1e-9, 'past the edges');
});

test('in a window too small for two characters a name, the text is shrunk rather than cut off (#959)', () => {
  const { game, draw, right } = load(NAMES, 160, 720, 100);
  game.score.wins.fill(9);
  const drawn = draw('drawScore'), last = drawn.at(-1);
  assert.ok(last.t.endsWith('… ×9') && chars(last.t).length === 5, last.t + ' does not keep one character of the name');
  assert.ok(last.px < MIN && last.x + last.w <= right() + 1e-9);
});
