// The score line sits at the top center, clear of the desktop icons Windows puts in the top left
// corner, and of the win banner, the tournament bracket and the REPLAY tag (issue #728)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, TITLES } from './load-main.mjs';

// Text width from the font size in ctx.font: 0.86 em per Latin character, 1 em per CJK one, as
// fit-banner-score.test.mjs measures it
const pxOf = font => Number(/([\d.]+)px/.exec(font)[1]);
const textW = (t, font) => Array.from(String(t)).reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 0.86 : 1) * pxOf(font), 0);
// Loads the wallpaper with a canvas that records every fillText and arc, and every title
// drawTitle letters in strokes (the win banner and REPLAY, #731) with the box it was drawn in
function load(search, w, h, properties) {
  const texts = [], arcs = [];
  const state = { font: '10px sans-serif', textAlign: 'start' };
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'measureText') return t => ({ width: textW(t, state.font) });
      if (k === 'fillText') return (t, x, y) => { texts.push({ t, x, y, font: state.font, align: state.textAlign }); };
      if (k === '__title') return (t, x, y, col, b) => { texts.push({ t, x, y, box: b }); };
      if (k === 'arc') return (x, y, r) => { arcs.push({ x, y, r }); };
      return () => ({ addColorStop() {} });
    },
    set: (_, k, v) => { state[k] = v; return true; },
  });
  const { game, window } = loadMain({
    search, width: w, height: h, ctx, properties,
    expose: TITLES + ' window.__in = { drawScore, drawReplayTag, get worldH() { return worldH; }, get S() { return S; } };',
  });
  return { game, inner: window.__in, texts, arcs };
}
// A drawn text's box in world units: from its left end to its right, and from its ascent to its
// descent around the baseline. A lettered title reaches up to about its size above the baseline,
// with its outline and tilt.
function box(o) {
  if (o.box) return { l: o.box.x0, r: o.box.x1, t: o.y - o.box.px, b: o.y + 0.25 * o.box.px };
  const px = pxOf(o.font), w = textW(o.t, o.font);
  const l = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
  return { l, r: l + w, t: o.y - 0.8 * px, b: o.y + 0.25 * px };
}
const union = bs => ({ l: Math.min(...bs.map(b => b.l)), r: Math.max(...bs.map(b => b.r)), t: Math.min(...bs.map(b => b.t)), b: Math.max(...bs.map(b => b.b)) });
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const fmt = b => '[' + [b.l, b.r, b.t, b.b].map(v => v.toFixed(1)).join(', ') + ']';

// Draws what a won round shows with Show score on, and returns the boxes of the score line, the
// win banner, the REPLAY tag (with its red dot) and the bracket, in world units
function scene(search, w, h, props = {}) {
  const { game, inner, texts, arcs } = load(search, w, h, { showscore: { value: true }, knockoutreplay: { value: false }, ...props });
  for (const f of game.fighters) f.W = f.joints();
  const won = f => (game.cfg.mode === 'teams' ? f.team === 0 : f === game.fighters[0]);
  const tourney = game.tournament;
  if (tourney) {
    const bout = game.fighters.filter(f => f.alive && f.state !== 'wait');
    for (const f of bout.slice(1)) { f.hp = 0; f.ko(0, 0); }
  } else for (const f of game.fighters) if (!won(f)) { f.hp = 0; f.ko(0, 0); }
  game.checkRound(0);
  assert.ok(game.roundOver, 'the round did not end');
  assert.notEqual(game.winnerText, 'DRAW', 'nobody won, so the banner is not the long name it should be');
  // Every side has won some, so the score line is as long as it gets
  for (let i = 0; i < game.score.wins.length; i++) game.score.wins[i] = 9 - (i % 9);
  texts.length = 0; game.render();
  const bannerText = texts.find(o => o.t === game.winnerText);
  texts.length = 0; inner.drawScore();
  const parts = texts.slice();
  texts.length = 0; arcs.length = 0; inner.drawReplayTag();
  const dot = arcs[0];
  const replay = union([box(texts.find(o => o.t === 'REPLAY')), { l: dot.x - dot.r, r: dot.x + dot.r, t: dot.y - dot.r, b: dot.y + dot.r }]);
  const g = game.bracketBox(), S = inner.S;
  const bracket = g && { l: g.x / S, r: (g.x + g.w) / S, t: g.y / S, b: (g.y + g.h) / S };
  return { parts, score: union(parts.map(box)), banner: bannerText && box(bannerText), replay, bracket, worldW: game.worldW };
}

test('the score line is centered at the top of a 1920x1080 screen, not in the top left corner', () => {
  const s = scene('?count=2&mode=ffa', 1920, 1080);
  const mid = (s.score.l + s.score.r) / 2;
  assert.ok(Math.abs(mid - s.worldW / 2) < 0.5, 'score line ' + fmt(s.score) + ' centered at ' + mid.toFixed(1) + ', not at ' + s.worldW / 2);
  assert.match(s.parts[0].font, /\b14px/, 'the score line was shrunk');
});

test('the teams score line is centered at the top of a 1920x1080 screen', () => {
  const s = scene('?count=4&mode=teams', 1920, 1080);
  const mid = (s.score.l + s.score.r) / 2;
  assert.ok(Math.abs(mid - s.worldW / 2) < 0.5, 'score line ' + fmt(s.score) + ' centered at ' + mid.toFixed(1) + ', not at ' + s.worldW / 2);
});

const NAME = 'MMMMMMMMMMMM', CJK = '火柴人格鬥火柴人格鬥火柴';
const setups = [
  ['teams', '?count=4&mode=teams', {}],
  ['three 12-letter names', '?count=3&mode=ffa', { fighternames: { value: [NAME, NAME, NAME].join(',') } }],
  ['three 12-character CJK names', '?count=3&mode=ffa', { fighternames: { value: [CJK, CJK, CJK].join(',') } }],
  ['a tournament of 8 with 12-letter names', '?count=8&mode=ffa', { roundrules: { value: 'tournament' }, fighternames: { value: new Array(8).fill(NAME).join(',') } }],
];
for (const [w, h] of [[1920, 1080], [1280, 1024], [1080, 1920]]) {
  for (const scale of [50, 100, 200]) {
    for (const [what, search, props] of setups) {
      test('the score line with ' + what + ' at ' + w + 'x' + h + ', ' + scale + '% stays clear of the banner, the bracket and the REPLAY tag', () => {
        const s = scene(search, w, h, { figurescale: { value: scale }, ...props });
        assert.ok(s.score.l >= 14 - 1e-9 && s.score.r <= s.worldW - 14 + 1e-9, 'score line ' + fmt(s.score) + ' leaves the screen of ' + s.worldW);
        assert.ok(s.banner, 'no win banner drawn');
        assert.ok(!overlap(s.score, s.banner), 'score line ' + fmt(s.score) + ' overlaps the win banner ' + fmt(s.banner));
        assert.ok(!overlap(s.score, s.replay), 'score line ' + fmt(s.score) + ' overlaps the REPLAY tag ' + fmt(s.replay));
        if (s.bracket) assert.ok(!overlap(s.score, s.bracket), 'score line ' + fmt(s.score) + ' overlaps the bracket ' + fmt(s.bracket));
        // Centered, unless that would reach the REPLAY tag: then it ends just left of the tag
        const mid = (s.score.l + s.score.r) / 2;
        assert.ok(Math.abs(mid - s.worldW / 2) < 0.5 || Math.abs(s.score.r - (s.replay.l - 8)) < 0.5,
          'score line ' + fmt(s.score) + ' is neither centered on ' + s.worldW / 2 + ' nor next to the REPLAY tag ' + fmt(s.replay));
      });
    }
  }
}
