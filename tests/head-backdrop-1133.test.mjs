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
  const clear = () => { screen.log.length = 0; for (const c of made) if (c !== game.bg.canvas) c.log.length = 0; };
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
