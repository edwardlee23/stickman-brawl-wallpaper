// The Picture background (issue #988): the owner's own picture behind the fight. It covers the screen,
// a screen shake included, under a veil that keeps every picture, a white one too, darker than one
// tone the fight's colors stand 3:1 from. Until the picture has loaded, and whenever there is none,
// the wallpaper is the one Plain draws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, source } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse, contrast, over } from './color-math.mjs';

const v = value => ({ value });
const FILE = 'C%3A/Pictures/my%20photo.jpg';

// Loads the wallpaper with a stand-in for the browser's Image: images lists each one asked for, and
// arrive(img, w, h) is the browser having read its file, fail(img) not having found it
function load({ props = {}, search = '?count=2&mode=ffa', offscreen = true, ...size } = {}) {
  const screen = logCanvas(), made = [], images = [], listeners = {};
  let next = null, t = 0;
  const { game, window } = loadMain({
    search, canvas: screen, ...size,
    document: offscreen ? { createElement: () => { const c = logCanvas(); made.push(c); return c; } } : {},
    window: { addEventListener: (k, f) => { (listeners[k] ??= []).push(f); } },
    globals: {
      performance: { now: () => 0 }, requestAnimationFrame: f => { next = f; },
      Image: function () { Object.assign(this, { complete: false, naturalWidth: 0, naturalHeight: 0 }); images.push(this); },
    },
    expose: 'window.__in = { lineInk, setShake, WOOD, PROP_DARK, woodEdge, glowOpFor, ink, inkOn };',
  });
  const w = {
    game, window, made, images, inner: window.__in, listeners,
    set: p => window.wallpaperPropertyListener.applyUserProperties(p),
    pause: () => window.wallpaperPropertyListener.setPaused(true),
    frame: () => { t += 1000 / 60; screen.log.length = 0; next(t); return screen.log.slice(); },
    arrive: (img = images.at(-1), naturalWidth = 1600, naturalHeight = 900) => { Object.assign(img, { complete: true, naturalWidth, naturalHeight }); img.onload?.(); },
    fail: (img = images.at(-1)) => { img.complete = true; img.onerror?.(); },
  };
  w.set({ backgroundtheme: v('picture'), picturefile: v(FILE), ...props });
  return w;
}
const drawn = log => log.filter(e => e.k === 'drawImage').map(e => ({ img: e.a[0], x: e.a[1], y: e.a[2], w: e.a[3], h: e.a[4], m: e.m }));
// The picture as it was last painted into the cache
const painted = w => drawn(w.game.bg.canvas.log).at(-1);
// The color a pixel of the picture, [r, g, b], has on the screen: under what was painted over it
function under(w, pixel) {
  const log = w.game.bg.canvas.log, at = log.findLastIndex(e => e.k === 'drawImage');
  assert.equal(log[at].globalAlpha, 1);
  return log.slice(at + 1).filter(e => e.k === 'fillRect').reduce((c, e) => {
    const [r, g, b, a] = e.fillStyle.match(/[\d.e-]+/g).map(Number);   // rgba()
    return over(`rgb(${r},${g},${b})`, a * e.globalAlpha, c);
  }, pixel);
}
const WHITE = [255, 255, 255], black = c => c.every(x => x === 0);

test('the picture is loaded from its file, only while Picture is chosen, and drawn once it is there (#988)', () => {
  const w = load();
  assert.deepEqual(w.images.map(i => i.src), ['file:///' + FILE]);
  w.arrive();
  const [d] = drawn(w.frame());
  assert.equal(d.img, w.game.bg.canvas);
  assert.equal(painted(w).img, w.images[0]);
  w.frame();
  assert.equal(w.game.bg.builds, 1, 'painted again with nothing changed');
  const plain = load({ props: { backgroundtheme: v('dojo') } });
  assert.equal(plain.images.length, 0, 'a picture nobody sees was loaded');
  plain.set({ backgroundtheme: v('picture') });
  assert.equal(plain.images.length, 1, 'the file chosen before is not loaded');
});

test('with none chosen, while it loads and when it cannot be read, the wallpaper is the one Plain draws (#988)', () => {
  const LIGHT = { backgroundcolor: v('0.94 0.92 0.86'), colorful: v(false), props: v(true) };
  // What the frames draw, without the images' identities, which there are none of
  const look = w => { const out = []; for (let i = 0; i < 5; i++) out.push(w.frame().map(({ k, a, m, fillStyle, strokeStyle, globalAlpha, globalCompositeOperation }) => [k, a, m, fillStyle, strokeStyle, globalAlpha, globalCompositeOperation])); return JSON.stringify(out); };
  const want = look(load({ props: { ...LIGHT, backgroundtheme: v('plain') } }));
  const same = (w, why) => assert.ok(look(w) === want, why + ': not the picture Plain draws');
  same(load({ props: { ...LIGHT, picturefile: v('') } }), 'none chosen');
  same(load({ props: LIGHT }), 'loading');
  const failed = load({ props: LIGHT });
  failed.fail();
  same(failed, 'cannot be read');
  // Its size is known before all of it is there
  const half = load({ props: LIGHT });
  half.images[0].naturalWidth = 1600; half.images[0].naturalHeight = 900;
  same(half, 'half loaded');
});

test('a picture that loads after another was chosen is ignored (#988)', () => {
  const w = load();
  w.set({ picturefile: v('C%3A/b.png') });
  const [a, b] = w.images;
  w.arrive(a);
  assert.equal(drawn(w.frame()).length, 0, 'the picture chosen before is drawn');
  w.arrive(b);
  w.frame();
  assert.equal(painted(w).img, b);
  w.set({ picturefile: v('') });
  assert.equal(drawn(w.frame()).length, 0, 'the picture taken away is still drawn');
  const gone = load();
  gone.set({ backgroundtheme: v('comic') });
  gone.arrive(gone.images[0]);
  gone.frame();
  assert.equal(drawn(gone.game.bg.canvas.log).length, 0, 'the picture is drawn into another theme');
});

test('another picture after the first is painted in its place (#988)', () => {
  const w = load();
  w.arrive(); w.frame();
  w.set({ picturefile: v('C%3A/b.png') });
  w.arrive();   // Before any frame has shown Plain between the two
  w.frame();
  assert.equal(painted(w).img, w.images[1]);
});

test('a paused wallpaper draws once when its picture has loaded (#988)', () => {
  const w = load();
  w.pause(); w.frame();
  assert.equal(w.frame().length, 0);
  w.arrive();
  assert.equal(drawn(w.frame()).length, 1);
  assert.equal(w.frame().length, 0);
});

test('the picture keeps its shape and covers a wide, a tall and a 4K window, centered (#988)', () => {
  for (const [width, height, dpr] of [[3440, 1440, 1], [1080, 1920, 1], [3840, 2160, 1], [1536, 864, 1.25]]) for (const [iw, ih] of [[1600, 900], [900, 1600], [1, 1], [8000, 1000]]) {
    const w = load({ width, height, dpr }), tag = [width, height, dpr, iw, ih].join(' ');
    w.arrive(undefined, iw, ih); w.frame();
    const d = painted(w), W = w.game.bg.canvas.width / dpr, H = w.game.bg.canvas.height / dpr;
    assert.ok(Math.abs(d.w / d.h - iw / ih) < 1e-6 * iw / ih, tag + ': stretched');
    assert.ok(d.x <= 1e-6 && d.y <= 1e-6 && d.x + d.w >= W - 1 && d.y + d.h >= H - 1, tag + ': a gap');
    assert.ok(Math.abs(d.x + d.w / 2 - W / 2) < 1 && Math.abs(d.y + d.h / 2 - H / 2) < 1, tag + ': off center');
    assert.ok(Math.abs(d.w - W) < 1 || Math.abs(d.h - H) < 1, tag + ': larger than it has to be');
  }
});

test('no edge shows beside the picture during the strongest shake, zoomed in or not (#988)', () => {
  for (const zoomed of [false, true]) for (const [width, height, dpr] of [[1280, 720, 1], [1080, 1920, 1], [3840, 2160, 1], [1536, 864, 1.25]]) {
    const w = load({ width, height, dpr, props: { reducemotion: v(false), slowmofinish: v(true) } }), tag = [zoomed, width, height, dpr].join(' ');
    w.arrive(); w.frame();
    if (zoomed) { const f = w.game.fighters[1]; f.hp = 0; f.ko(0, -40); }
    let most = 0, zoom = 1;
    for (let i = 0; i < 60; i++) {
      w.inner.setShake(1000);   // More than any move asks for
      const { x, y, w: dw, h: dh, m } = drawn(w.frame())[0];
      assert.ok(m[0] * x + m[4] <= 1e-6 && m[3] * y + m[5] <= 1e-6, tag + ': a gap at the left or the top');
      assert.ok(m[0] * (x + dw) + m[4] >= width * dpr - 1e-6 && m[3] * (y + dh) + m[5] >= height * dpr - 1e-6, tag + ': a gap at the right or the bottom');
      most = Math.max(most, Math.abs(m[4])); zoom = Math.max(zoom, m[0] / dpr);
    }
    assert.ok(most > 5, tag + ': no shake');
    assert.equal(zoom > 1.05, zoomed, tag);
  }
});

test('the picture reaches as far past the screen as the strongest shake in the fight goes (#988)', () => {
  const asked = [...source.matchAll(/setShake\(Math\.max\(shake, (?:big \? )?(\d+)/g)].map(m => +m[1]);
  assert.ok(asked.length > 8, 'the shakes are not found');
  assert.equal(Number(/const SHAKE_MOST = (\d+);/.exec(source)[1]), Math.max(...asked));
});

test('the cached picture is copied pixel for pixel while nothing shakes (#988)', () => {
  for (const [width, height, dpr] of [[1280, 720, 1], [1920, 1080, 1], [3840, 2160, 1], [1536, 864, 1.25]]) {
    const w = load({ width, height, dpr });
    w.arrive();
    const { img, x, y, w: dw, h: dh } = drawn(w.frame())[0];
    for (const at of [x * dpr, y * dpr]) assert.ok(Math.abs(at - Math.round(at)) < 1e-6, 'it starts between two pixels: ' + at);
    assert.ok(Math.abs(x + dw / 2 - width / 2) < 1e-6 && Math.abs(y + dh / 2 - height / 2) < 1e-6, 'it reaches farther past one edge than past the other');
    assert.ok(Math.abs(dw * dpr - img.width) < 1e-6 && Math.abs(dh * dpr - img.height) < 1e-6, 'it is scaled');
  }
});

test('over a white picture every fighter color, the Line color and a crate stand 3:1 or more, on the floor too (#988)', () => {
  const lines = ['0.925 0.925 0.925', '0 0 0', '1 1 1', '0.5 0.5 0.5', '0.2 0.1 0.6', '0.6 0.1 0.1'];
  for (const [search, props] of [['?count=16&mode=ffa', {}], ['?count=4&mode=teams4', {}], ...lines.map(l => ['?count=2&mode=ffa', { colorful: v(false), linecolor: v(l) }])]) {
    const w = load({ search, props });
    w.arrive(); w.frame();
    const wall = under(w, WHITE);
    for (const on of [wall, over(w.inner.lineInk(0.035), 0.035, wall)]) {
      // As over Plain, a Line color that is moved stands out from the backdrop, the floor's faint band aside
      if (on === wall || !props.linecolor) for (const f of w.game.fighters) {
        const c = contrast(over(w.game.colorOf(f), 0.85, on), on);   // A name tag, the faintest a fighter's color is drawn
        assert.ok(c >= 3, `fighter ${f.id} ${w.game.colorOf(f)} ${JSON.stringify(props)}: ${c.toFixed(2)}`);
      }
      const c = contrast(parse(w.inner.WOOD), on);
      assert.ok(c >= 3, 'a crate: ' + c.toFixed(2));
    }
    assert.equal(w.inner.woodEdge(), w.inner.PROP_DARK);
    assert.equal(w.inner.glowOpFor('#ff8a3d'), 'lighter');
  }
});

test('nothing in a picture ends lighter than the tone the Line color stands out from (#988)', () => {
  const w = load();
  w.arrive(); w.frame();
  const tone = parse(w.game.bg.LIGHTEST);
  assert.deepEqual(under(w, WHITE).map(Math.round), [...tone]);
  assert.ok(black(under(w, [0, 0, 0])), 'the veil is not black');
  // A see-through picture has black behind it, whatever the Background color
  w.set({ backgroundcolor: v('1 1 1') });
  const [base] = w.frame();
  assert.equal(base.k, 'fillRect');
  assert.ok(black(parse(base.fillStyle)));
  assert.deepEqual(base.a, [0, 0, 1280, 720]);
  // The veil lies over all of the picture
  const { width, height, log } = w.game.bg.canvas;
  assert.deepEqual(log.at(-1).a, [0, 0, width, height]);
  assert.equal(log.at(-2).imageSmoothingQuality, 'high', 'a large photo is scaled down roughly');
});

test('Picture brightness only darkens: 100 is the veil\'s limit, 0 black (#988)', () => {
  const w = load();
  w.arrive(); w.frame();
  const full = under(w, WHITE)[0], seen = [];
  for (const p of [100, 50, 0]) { w.set({ picturebrightness: v(p) }); w.frame(); seen.push(under(w, WHITE)[0]); }
  assert.equal(w.game.bg.builds, 3, 'the default painted again, or a change not painted');
  [full, full / 2, 0].forEach((x, i) => assert.ok(Math.abs(seen[i] - x) < 1e-6, seen.join()));
  assert.equal(w.images.length, 1, 'the file was read again');
});

test('a head is filled with a tone inside the picture\'s range, at every brightness (#988)', () => {
  for (const p of [100, 50, 0]) {
    const w = load({ props: { picturebrightness: v(p) } });
    w.arrive();
    const log = w.frame(), lightest = under(w, WHITE)[0], heads = log.filter((e, i) => e.k === 'fill' && log[i - 1]?.k === 'arc' && log[i - 1].a[2] === 8);   // Not a back limb's round ends
    assert.ok(heads.length >= 2);
    for (const h of heads) for (const x of parse(h.fillStyle)) assert.ok(Math.abs(x - lightest / 2) <= 0.5, p + ': ' + h.fillStyle);
  }
});

test('the floor\'s band lies over the picture, and rain falls in front of it (#988)', () => {
  const w = load({ props: { weather: v('rain') } });
  w.arrive();
  const log = w.frame(), at = log.findIndex(e => e.k === 'drawImage');
  const band = log.findIndex(e => e.k === 'fillRect' && e.a[0] === -20);
  assert.ok(band > at, 'no floor');
  assert.ok(log.slice(at, band).some(e => e.k === 'stroke'), 'no rain between the picture and the floor');
});

test('a resize paints the picture again, and switching away frees it (#988)', () => {
  for (const theme of ['plain', 'dojo']) {
    const w = load();
    w.arrive(); w.frame();
    w.window.innerWidth = 1600; w.window.innerHeight = 900;
    for (const f of w.listeners.resize) f();
    w.frame();
    assert.equal(w.game.bg.builds, 2);
    assert.ok(painted(w).w >= 1600);
    const cache = w.game.bg.canvas;
    w.set({ backgroundtheme: v(theme) });
    w.frame();
    assert.equal(w.game.bg.picture, null, theme + ' holds the picture');
    if (theme === 'plain') assert.deepEqual([cache.width, cache.height], [0, 0]);
    else assert.deepEqual([w.game.bg.canvas.width, w.game.bg.canvas.height], [1600, 900]);
    w.set({ backgroundtheme: v('picture') });
    w.arrive();
    assert.equal(drawn(w.frame()).length, 1, 'after ' + theme + ' the picture is not back');
  }
});

test('where no offscreen canvas can be made the picture is drawn on the screen, in the same place (#988)', () => {
  const direct = load({ offscreen: false }), cached = load();
  direct.arrive(); cached.arrive();
  const d = drawn(direct.frame()).find(e => e.img === direct.images[0]), copy = drawn(cached.frame())[0], p = painted(cached);
  assert.ok(Math.abs(d.x + d.m[4] - (copy.x + p.x)) < 1e-9 && Math.abs(d.y + d.m[5] - (copy.y + p.y)) < 1e-9 && d.w === p.w);
});

test('with a picture on, a seeded fight is the one Plain has (#988)', () => {
  const run = theme => {
    const w = load({ search: '?count=4&mode=ffa', props: { backgroundtheme: v(theme) } });
    if (theme === 'picture') w.arrive();
    for (let i = 0; i < 600; i++) w.frame();
    return JSON.stringify(w.game.fighters.map(f => [f.x, f.z, f.alt, f.hp, f.state]));
  };
  assert.equal(run('picture'), run('plain'));
});

test('the panel shows the picture\'s file and brightness only with Picture (#988)', () => {
  const { properties } = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8')).general;
  assert.equal(properties.picturefile.type, 'file');
  assert.equal(properties.picturefile.fileType, 'image');
  assert.equal(properties.picturefile.value, '');
  for (const k of ['picturefile', 'picturebrightness']) assert.equal(properties[k].condition, 'backgroundtheme.value == "picture"');
});
