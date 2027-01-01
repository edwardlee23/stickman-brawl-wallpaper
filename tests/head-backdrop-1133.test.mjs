// What shows inside a head's ring is the backdrop behind it, of however many colors (issue #1133): the
// head was filled with the one color behind its center, so it blinked as it passed a gap between two
// buildings of Day and night narrower than itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';

const v = x => ({ value: x });
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

class Picture {
  set src(s) { this.naturalWidth = 1600; this.naturalHeight = 900; this.complete = true; }
}
function load({ search = '?count=6&mode=ffa&seed=1', width = 1920, height = 1080, hour = 12, props = {} } = {}) {
  const screen = logCanvas(), made = [], on = {};
  let next = null, t = 0;
  const { game, window } = loadMain({
    search, width, height, canvas: screen, random: null,
    document: { createElement: () => { const c = logCanvas(); made.push(c); return c; } },
    window: { addEventListener: (k, f) => { on[k] = f; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: f => { next = f; }, Image: Picture },
    expose: 'window.__in = { scene, music, setShake, startSlowmo, replay, get S() { return S; }, get view() { return view; } };',
  });
  game.bg.now = () => new Date(2026, 0, 1, hour);
  window.wallpaperPropertyListener.applyUserProperties({ backgroundtheme: v('daynight'), reducemotion: v(false), ...props });
  const clear = () => { screen.log.length = 0; for (const c of made) if (c !== game.bg.canvas && !tileOf(game, c)) c.log.length = 0; };
  return {
    game, window, screen, made, on, inner: window.__in,
    draw: () => { clear(); game.render(); return screen.log.slice(); },
    frame: () => { t += 1000 / 60; clear(); next(t); return screen.log.slice(); },
  };
}

// The heads a canvas's log fills, each as { at, r (in its pixels), x, y (in the world), over: the copies
// laid inside it, next: the drawing after them }
function headsIn(log, R) {
  const heads = [];
  log.forEach((e, i) => {
    if (e.k !== 'arc' || e.a[2] !== R || log[i + 1]?.k !== 'fill' || log[i + 1].globalCompositeOperation !== 'source-over') return;
    let j = i + 2;
    const over = [];
    while (log[j]?.k === 'drawImage' && log[j].clip) over.push(log[j++]);
    heads.push({ x: e.a[0], y: e.a[1], m: e.m, fill: log[i + 1].fillStyle, over, next: log.slice(j, j + 2) });
  });
  return heads;
}
// The cache a canvas is a tile of (issue #1151), if it is one
const tileOf = (game, c) => [...game.bg.caches.values()].find(h => [...h.tiles?.values() ?? []].includes(c));
// A copy of a tile in the head h as the copy of its whole canvas that it stands for; any other as it is. The
// tile is a cut of that canvas, pixel for pixel, with all of the head in it that is on the canvas
function wholeOf(w, h, e) {
  const cache = tileOf(w.game, e.a[0]);
  if (!cache) return e;
  const { canvas } = cache, [tile, x, y, tw, th] = e.a, cuts = tile.log.filter(c => c.k === 'drawImage');
  assert.equal(cuts.length, 1, 'a tile painted again');
  const [from, cx, cy, ...size] = cuts[0].a, kx = tile.width / tw, ky = tile.height / th, S = w.inner.S, r = (w.game.L.head * S) + 1 / kx;
  assert.ok(from === canvas && size.length === 0 && Number.isInteger(cx) && Number.isInteger(cy), 'not a cut of the backdrop');
  assert.ok(cx <= 0 && cy <= 0 && tile.width - cx <= canvas.width && tile.height - cy <= canvas.height, 'a tile past the backdrop');
  assert.ok((x <= h.x * S - r || cx === 0) && (y <= h.y * S - r || cy === 0), 'the head is cut at its left or top');
  assert.ok((x + tw >= h.x * S + r || tile.width - cx === canvas.width) && (y + th >= h.y * S + r || tile.height - cy === canvas.height), 'the head is cut at its right or bottom');
  const px = n => Math.round(n * 1e6) / 1e6 + 0;
  return { ...e, a: [canvas, px(x + cx / kx), px(y + cy / ky), px(canvas.width / kx), px(canvas.height / ky)] };
}
// The copies the backdrop is made of on the screen: all before anything else but the first fill
const backdropOf = log => { const out = []; for (const e of log.slice(1)) { if (e.k !== 'drawImage') break; out.push(e); } return out; };
// What is told of a copy: its canvas by its place in the list back, as a failure would print a whole canvas
const laid = back => e => [back.findIndex(b => b.a[0] === e.a[0]), ...e.a.slice(1), e.globalAlpha, ...e.m.slice(0, 4)];
// Checks each head of the frame just drawn, on the screen and on the canvases of faded bodies: the same
// copies as the screen's backdrop, in the same place, inside its circle and with no shadow. Returns how many
// heads there were on each
function checkHeads(w, log, name) {
  const R = w.game.L.head, back = backdropOf(log), seen = [0, 0];
  assert.ok(back.length, name + ': no backdrop');
  for (const [k, c] of [log, ...w.made.map(m => m.log)].entries()) for (const h of headsIn(c, R)) {
    seen[k ? 1 : 0]++;
    h.over = h.over.map(e => wholeOf(w, h, e));
    assert.deepEqual(h.over.map(laid(back)), back.map(laid(back)), name + ': not the backdrop in the head');
    h.over.forEach((e, i) => {
      assert.equal(e.shadowBlur, 0, name + ': a shadow of the backdrop');
      assert.deepEqual([e.clip.arc.slice(0, 3), e.clip.m], [[h.x, h.y, R], h.m], name + ': not in the circle');
      // On the screen in its very place; on a faded body's canvas moved by whole pixels
      const [dx, dy] = [e.m[4] - back[i].m[4], e.m[5] - back[i].m[5]];
      if (!k) assert.deepEqual([dx, dy], [0, 0], name + ': moved');
      assert.ok(near(dx, Math.round(dx)) && near(dy, Math.round(dy)), name + ': moved by a part of a pixel');
      assert.ok(near(h.m[4] - e.m[4], 0) && near(h.m[5] - e.m[5], 0), name + ': not where the world is');
    });
    // The ring after it, unclipped, on the head's own circle
    const [arc, ring] = h.next;
    assert.deepEqual([arc.k, arc.a[0], arc.a[1], ring.k, ring.clip], ['arc', h.x, h.y, 'stroke', null], name + ': the ring');
  }
  return seen;
}

// The color the Day and night cache painted at (px, py): the last flat fill there, or 'sky'
function paintedAt(cache, px, py) {
  let under = null;
  for (const e of cache.log) if (e.k === 'fillRect') {
    const [x, y, w, h] = e.a;
    if (px >= x && px < x + w && py >= y && py < y + h) under = typeof e.fillStyle === 'string' ? e.fillStyle : 'sky';
  }
  return under;
}

// The cases of the issue: the seed, the hour, the fighter (its f.id, from 0) and the frames, from 1, its
// whole head was lit in. The moves of #1131 changed the third's fight: another head over a gap at its hour
for (const [seed, hour, id, from, to] of [[1, 12, 2, 19, 23], [2, 12, 1, 53, 57], [3, 19, 5, 24, 27]]) {
  test(`a head passing a gap between the buildings shows both, not one color: seed ${seed} at ${hour}:00 (#1133)`, () => {
    const w = load({ search: '?count=6&mode=ffa&seed=' + seed, hour }), S = () => w.inner.S, R = w.game.L.head;
    const f = w.game.fighters[id];
    for (let n = 1; n <= to; n++) {
      const log = w.frame();
      if (n < from) continue;
      checkHeads(w, log, 'frame ' + n);
      const { x, y } = f.V.head, across = new Set();
      for (let a = -0.9; a <= 0.9; a += 0.1) across.add(paintedAt(w.game.bg.canvas, (x + a * R) * S(), y * S()));
      assert.ok(across.has('sky') && across.size > 1, 'frame ' + n + ': only ' + [...across] + ' behind the head');
      assert.ok(headsIn(log, R).some(h => h.x === x && h.y === y && h.over.length === 1), 'frame ' + n + ': the head is not drawn');
    }
  });
}

test('the dojo is its wall, its windows with bars of the wall, and its floor', () => {
  const w = load({ props: { backgroundtheme: v('dojo') } });
  w.frame();
  // The first window: x0, a third of its width on is a bar
  const pane = w.game.bg.canvas.log.find(e => e.k === 'fillRect' && e.fillStyle === '#29231a').a;
  const at = (x, y) => paintedAt(w.game.bg.canvas, x, y);
  assert.deepEqual([at(2, 2), at(pane[0] + 9, pane[1] + 9), at(pane[0] + pane[2] / 3, pane[1] + 9), at(200, 1070)], ['#1a1510', '#29231a', '#1a1510', '#17120c']);
});

const themes = { dojo: {}, rooftop: {}, comic: {}, daynight: {}, arena: {}, picture: { picturefile: v('C:/a.png') } };
for (const [theme, more] of Object.entries(themes)) {
  test(`${theme}: every head shows the backdrop as it lies on the screen, with the zoom, the shake, in smoke and after a resize (#1133)`, () => {
    const w = load({ props: { backgroundtheme: v(theme), slowmofinish: v(true), audioreactive: v(true), ...more } });
    for (let i = 0; i < 30; i++) w.frame();
    const [a, b] = w.game.fighters;
    const both = name => { const [solid, faded] = checkHeads(w, w.draw(), name); assert.ok(solid > 0 && faded > 0, name + ': ' + solid + ' and ' + faded); };
    b.alpha = 0.5;
    both('level');
    w.inner.setShake(9);
    both('shaken');
    w.inner.startSlowmo();
    for (let i = 0; i < 20; i++) w.frame();
    a.alpha = 1; b.alpha = 0.5; a.invis = b.invis = false;
    w.inner.setShake(9);
    both('zoomed');
    assert.ok(w.inner.view.z > 1.05, 'no zoom');
    w.window.innerWidth = 1080; w.window.innerHeight = 1920; w.on.resize();
    b.alpha = 0.5;
    both('resized');
  });
}

test('in a fade of Random a head shows the two backdrops as they mix (#1133)', () => {
  const w = load({ props: { backgroundtheme: v('random') } });
  w.frame();
  for (const [old, theme, copies] of [['dojo', 'comic', 2], ['daynight', 'arena', 8]]) {
    Object.assign(w.inner.scene, { old, theme, t: 0.15 });
    const log = w.draw();
    assert.equal(backdropOf(log).length, copies);
    assert.ok(checkHeads(w, log, old + ' to ' + theme)[0] > 0);
  }
});

test('a knockout replay shows the backdrop in the heads, under its own zoom (#1133)', () => {
  const w = load({ search: '?count=2&mode=ffa&seed=1', props: { knockoutreplay: v(true) } });
  let played = 0, zoomed = 0;
  for (let n = 0; n < 60 * 120 && played < 40; n++) {
    const log = w.frame();
    if (w.inner.replay.phase !== 'play') continue;
    played++;
    checkHeads(w, log, 'replay');
    if (w.inner.view.z > 1.02) zoomed++;
  }
  assert.ok(played === 40 && zoomed > 0, played + ' frames of a replay, ' + zoomed + ' zoomed');
});

test('the music\'s glow is of the head, not of the backdrop in it (#1133)', () => {
  const w = load({ props: { audioreactive: v(true), audiostrength: v(100) } });
  w.frame();
  w.inner.music.beat = 1;
  const log = w.draw(), heads = headsIn(log, w.game.L.head);
  assert.ok(checkHeads(w, log, 'music')[0] > 0);
  for (const h of heads) assert.ok(h.next[1].shadowBlur > 0, 'the ring does not glow');
});

test('on Plain a head is the Background color alone (#1133)', () => {
  const w = load({ props: { backgroundtheme: v('plain') } });
  w.frame();
  const heads = headsIn(w.draw(), w.game.L.head);
  assert.ok(heads.length >= 6);
  for (const h of heads) assert.deepEqual([h.fill, h.over.length], ['#111318', 0]);
});

// ---------- What it costs (issue #1151) ----------
// Drawn through a clip, a canvas costs the graphics card by its own size, so a head is drawn from a tile
const tilesOf = w => [...w.game.bg.caches.values()].flatMap(c => [...c.tiles.values()]);
// Moves a fighter's head, as it is drawn, to (x, y) in screen pixels, and draws that frame
function headAt(w, x, y) {
  const f = w.game.fighters[0], S = w.inner.S, { head } = f.V, at = { ...head };
  Object.assign(head, { x: x / S, y: y / S });
  const log = w.draw();
  Object.assign(head, at);
  return log;
}

test('no head copies a canvas of the screen\'s size: 4K, every theme (#1151)', () => {
  for (const [theme, more] of Object.entries(themes)) {
    const w = load({ width: 3840, height: 2160, props: { backgroundtheme: v(theme), ...more } });
    w.frame();
    const back = w.game.bg.canvas, heads = headsIn(w.draw(), w.game.L.head);
    assert.ok(heads.length >= 6);
    for (const h of heads) {
      assert.ok(h.over.length > 0 && h.over.every(e => e.a[0] !== back), theme + ': the whole backdrop in a head');
      assert.ok(h.over[0].a[0].width < 400 && h.over[0].a[0].height < 400, theme + ': a large tile');
    }
  }
});

test('a tile is cut once, and heads near each other share it (#1151)', () => {
  const w = load({ props: { backgroundtheme: v('dojo') } });
  w.frame();
  headAt(w, 300, 300);
  const made = w.made.length, tiles = tilesOf(w).length;
  headAt(w, 300, 300); headAt(w, 340, 330);
  assert.deepEqual([w.made.length, tilesOf(w).length], [made, tiles]);
  headAt(w, 900, 300);
  assert.equal(tilesOf(w).length, tiles + 1);
});

test('a head shows the backdrop on a tile\'s seam, at every edge of the screen and past it (#1151)', () => {
  for (const props of [{ backgroundtheme: v('dojo') }, { backgroundtheme: v('picture'), ...themes.picture }]) {
    const w = load({ width: 1368, height: 768, props });
    w.window.devicePixelRatio = 1.25; w.on.resize();
    w.frame();
    assert.deepEqual([w.game.bg.canvas.width >= 1710, tilesOf(w).length > 0], [true, true]);
    for (const x of [-5, 0, 3, 204, 205, 409, 700, 1360, 1368, 1373]) for (const y of [-5, 0, 204, 410, 765, 768]) checkHeads(w, headAt(w, x, y), x + ', ' + y);
    // Past the right or the bottom edge nothing of the backdrop is there to draw
    for (const [x, y] of [[1700, 300], [300, 1100]]) {
      const log = headAt(w, x, y), h = headsIn(log, w.game.L.head).find(h => near(h.x * w.inner.S, x) && near(h.y * w.inner.S, y));
      assert.equal(h.over.length, 0);
    }
  }
});

test('where the backdrop is smoothed, zoomed or a part of a pixel off the screen, a head draws the whole of it (#1151)', () => {
  const w = load({ props: { backgroundtheme: v('dojo'), slowmofinish: v(true) } });
  const whole = log => { const h = headsIn(log, w.game.L.head); assert.ok(h.length > 0); return h.every(({ over: [e] }) => e.a[0] === w.game.bg.canvas); };
  w.frame();
  assert.ok(!whole(w.draw()));
  w.inner.startSlowmo();
  for (let i = 0; i < 20; i++) w.frame();
  assert.ok(w.inner.view.z > 1.05 && whole(w.draw()), 'zoomed');
  const size = (width, height) => { Object.assign(w.window, { innerWidth: width, innerHeight: height, devicePixelRatio: 1.25 }); w.on.resize(); w.game.fighters.forEach(f => { f.invis = false; }); };
  while (w.inner.view.z !== 1) w.frame();
  size(1368, 768); assert.ok(!whole(w.draw()), 'whole pixels');
  size(1366, 768); assert.ok(whole(w.draw()), 'too wide');
  size(1368, 769); assert.ok(whole(w.draw()), 'too high');
});

test('a head just past a screen that ends where a tile does copies no empty tile, which a browser refuses (#1151)', () => {
  const w = load({ width: 1280, height: 768, props: { backgroundtheme: v('dojo') } });
  w.frame();
  for (const [x, y] of [[1310, 300], [300, 798]]) {
    const h = headsIn(headAt(w, x, y), w.game.L.head).find(h => near(h.x * w.inner.S, x) && near(h.y * w.inner.S, y));
    assert.equal(h.over.length, 0);
  }
  assert.ok(tilesOf(w).every(c => c.width > 0 && c.height > 0));
});

test('the tiles go with the backdrop they are cut from (#1151)', () => {
  const w = load({ props: { backgroundtheme: v('dojo') } });
  w.frame();
  let old = tilesOf(w);
  assert.ok(old.length > 0 && old.every(c => c.width > 0));
  w.window.innerWidth = 1280; w.window.innerHeight = 720; w.on.resize();   // Painted again
  w.draw();
  assert.ok(old.every(c => c.width === 0 && c.height === 0), 'a tile of the old size is held');
  old = tilesOf(w);
  assert.ok(old.length > 0 && old.every(c => c.width > 0));
  w.window.wallpaperPropertyListener.applyUserProperties({ backgroundtheme: v('plain') });
  w.draw();
  assert.ok(old.every(c => c.width === 0 && c.height === 0), 'a tile of another theme is held');
});
