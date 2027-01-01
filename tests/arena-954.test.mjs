// The Arena background (issue #954): an open-air arena whose crowd jumps up at a knockout. The
// scenery and the crowd, two groups to each of its three tiers, are painted once and copied each frame; the crowd's
// excitement is stepped with the fight, is read by the drawing alone and draws no random number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse, contrast } from './color-math.mjs';

const v = x => ({ value: x });
const DT = 1 / 60;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

function load({ theme = 'arena', props = {}, search = '?count=4&mode=ffa&seed=3', width = 1280, height = 720, offscreen = true } = {}) {
  const screen = logCanvas(), made = [];
  let next = null, t = 0;
  const { game, window } = loadMain({
    search, width, height, canvas: screen, random: null,
    document: offscreen ? { createElement: () => {
      const c = logCanvas();
      c.addEventListener = (k, f) => { c.on = { ...c.on, [k]: f }; };
      made.push(c);
      return c;
    } } : {},
    globals: { performance: { now: () => 0 }, requestAnimationFrame: f => { next = f; } },
    expose: 'window.__in = { crowd, crowdStep, bgPaint, paintGroup, inkOn, lineInk };',
    properties: { backgroundtheme: v(theme), reducemotion: v(false), ...props },
  });
  const draw = () => { screen.log.length = 0; game.render(); return screen.log.slice(); };
  return {
    game, window, screen, made, draw, crowd: window.__in.crowd, inner: window.__in,
    set: p => window.wallpaperPropertyListener.applyUserProperties(p),
    frame: (ms = 1000 / 60) => { t += ms; screen.log.length = 0; next(t); return screen.log.slice(); },
  };
}
// The images drawn, as { img, x, y, w, h, m }: the backdrop first, then the crowd's groups back to front
// (a faded body, laid down from a canvas of its own, takes a source box too: #991), without their copies
// clipped to the heads (#1133)
const images = log => log.filter(e => e.k === 'drawImage' && e.a.length === 5 && !e.clip).map(e => ({ img: e.a[0], x: e.a[1], y: e.a[2], w: e.a[3], h: e.a[4], m: e.m }));
// Nobody moves or strikes, so nothing but what a test does excites the crowd
const hold = game => { for (const f of game.fighters) if (f.alive) Object.assign(f, { state: 'hit', st: 0, dur: 999, alt: 0, va: 0, vx: 0 }); };
const steps = (w, s, each = () => {}) => { for (let i = 0; i < Math.round(s / DT); i++) { hold(w.game); w.game.update(DT); each(); } };
const knockOut = f => { f.hp = 0; f.ko(0, -40); };

// ---------- The fight ----------
test('with Arena on a seeded fight is the one Plain has (#954)', () => {
  const run = theme => {
    const w = load({ theme, props: { knockoutreplay: v(true) } }), out = [];
    for (const f of w.game.fighters) f.hp = 30;   // Knockouts come soon
    for (let i = 0; i < 1500; i++) { w.frame(); if (i % 50 === 0) out.push(w.game.fighters.map(f => [f.x, f.z, f.alt, f.hp, f.state])); }
    assert.ok(w.game.stats.ko > 0, 'no knockout in the fight');
    return JSON.stringify([out, w.game.stats]);
  };
  assert.equal(run('arena'), run('plain'));
});

// ---------- The excitement ----------
test('a knockout raises the excitement to 1 without a jump, and it is back at rest within 3 s (#954)', () => {
  const w = load();
  assert.deepEqual({ ...w.crowd }, { heat: 0, t: 0 });
  steps(w, 1);
  assert.equal(w.crowd.heat, 0);
  knockOut(w.game.fighters[0]);
  let most = 0, last = 0, rise = 0;
  steps(w, 0.2, () => { rise = Math.max(rise, w.crowd.heat - last); last = w.crowd.heat; most = Math.max(most, last); });
  assert.ok(most > 0.95, 'the excitement rose to ' + most);
  assert.ok(rise < 0.2, 'it rose by ' + rise + ' in one step');
  steps(w, 0.8);
  assert.ok(w.crowd.heat > 0.4 && w.crowd.heat < 0.8, 'a second after the knockout it is ' + w.crowd.heat);
  steps(w, 2);
  assert.ok(w.crowd.heat < 0.05, 'three seconds after the knockout it is ' + w.crowd.heat);
});

test('a launch and a wall slam excite the crowd less than a knockout does (#954)', () => {
  for (const state of ['launched', 'splat']) {
    const w = load();
    let most = 0;
    for (let i = 0; i < 60; i++) {
      hold(w.game);
      Object.assign(w.game.fighters[0], { state, st: i * DT });
      w.inner.crowdStep(DT, false);
      most = Math.max(most, w.crowd.heat);
    }
    assert.ok(near(most, 0.5), state + ' raises it to ' + most);
    assert.ok(w.crowd.heat < 0.15, state + ' goes on exciting the crowd: ' + w.crowd.heat);
  }
});

test('the win banner holds the excitement up, and the next round lets it fall (#954)', () => {
  const w = load();
  steps(w, 0.1);
  for (const f of w.game.fighters.slice(1)) knockOut(f);
  steps(w, 4);
  assert.ok(w.game.roundOver, 'the round goes on');
  assert.ok(near(w.crowd.heat, 0.6), 'under the banner it is ' + w.crowd.heat);
  w.game.newRound();
  steps(w, 2);
  assert.equal(w.crowd.heat, 0);
});

// ---------- The drawing ----------
test('the backdrop and the six groups of the crowd are painted once per size and theme, and only copied each frame (#954)', () => {
  const w = load();
  w.frame();
  const drawn = images(w.frame());
  assert.equal(drawn.length, 7);
  assert.equal(new Set(drawn.map(d => d.img)).size, 7, 'a canvas is drawn twice');
  assert.equal(drawn[0].img, w.game.bg.canvas);
  assert.equal(w.game.bg.builds, 1);
  for (const { img } of drawn) { assert.ok(img.log.length > 0, 'an empty canvas'); img.log.length = 0; }
  knockOut(w.game.fighters[0]);
  for (let i = 0; i < 30; i++) w.frame();
  for (const { img } of drawn) assert.equal(img.log.length, 0, 'painted again');
  w.window.innerWidth = 1600;
  w.set({ figurescale: v(120) });
  assert.equal(images(w.frame()).length, 7);
  assert.equal(w.game.bg.builds, 2);
});

test('the crowd\'s pixels are freed when another background takes over (#954)', () => {
  for (const theme of ['plain', 'dojo']) {
    const w = load();
    w.frame();
    const groups = images(w.frame()).slice(1).map(d => d.img);
    assert.ok(groups.every(c => c.width > 0));
    w.set({ backgroundtheme: v(theme) });
    assert.equal(images(w.frame()).length, theme === 'plain' ? 0 : 1);
    assert.deepEqual(groups.map(c => [c.width, c.height]), Array(6).fill([0, 0]), theme);
    assert.equal(w.game.bg.crowd.length, 0, theme);
    w.set({ backgroundtheme: v('arena') });
    assert.equal(images(w.frame()).length, 7, 'after ' + theme + ' the arena is not back');
  }
});

test('a group whose pixels a graphics reset empties is painted again (#954, #822)', () => {
  const w = load();
  w.frame();
  images(w.frame())[2].img.on.contextrestored();
  const group = images(w.frame())[2].img;
  assert.ok(group.log.some(e => e.k === 'fill'));
  assert.equal(w.game.bg.builds, 2);
});

test('where no offscreen canvas can be made the crowd is painted on the screen (#954)', () => {
  const w = load({ offscreen: false }), cached = load();
  const fills = log => log.filter(e => e.k === 'fill' && e.path !== undefined);
  const groups = images(cached.draw()).slice(1), want = groups.flatMap(d => fills(d.img.log).map(e => e.fillStyle));
  assert.equal(want.length, 24);   // A rim and a row, twice a group
  const log = w.draw(), direct = fills(log), at = direct.map(e => e.fillStyle).join().indexOf(want.join());
  assert.ok(at >= 0, 'the crowd is not on the screen');
  assert.equal(log.filter(e => e.k === 'fillRect' && e.fillStyle === '#05070d').length, 3, 'the stands are not on the screen');
  assert.equal(direct.filter(e => want.includes(e.fillStyle)).length, 24, 'more is painted than the six groups');
  // Each where its canvas is drawn otherwise
  const first = direct.findIndex((_, i) => want.every((c, j) => direct[i + j]?.fillStyle === c));
  groups.forEach((d, g) => {
    for (const e of direct.slice(first + g * 4, first + g * 4 + 4)) assert.ok(near(e.m[4], d.x) && near(e.m[5], d.y), 'group ' + g + ' is painted at ' + e.m.slice(4));
  });
});

test('paused redraws are the same picture (#954)', () => {
  const w = load();
  steps(w, 0.1);
  knockOut(w.game.fighters[0]);
  steps(w, 0.4);
  const at = () => images(w.draw()).map(({ x, y, w, h, m }) => [x, y, w, h, m]);
  const first = at();
  assert.deepEqual(at(), first);
  assert.ok(first[1][1] !== first[2][1]);
});

// How far each group is from its place at rest over s seconds at an excitement, in units of 1/720 of the height
function moved(w, heat, s = 12) {
  const u = w.window.innerHeight / 720, out = Array.from({ length: 6 }, () => []);
  Object.assign(w.crowd, { heat: 0, t: 0 });
  const rest = images(w.draw()).slice(1).map(d => d.y);
  for (let t = 0; t < s; t += DT) {
    Object.assign(w.crowd, { heat, t });
    images(w.draw()).slice(1).forEach((d, i) => out[i].push([d.x / u, (rest[i] - d.y) / u]));
  }
  return out;
}
const span = xs => Math.max(...xs) - Math.min(...xs);

test('at rest the crowd sways by a pixel or so; excited it jumps, neighbors out of step (#954)', () => {
  const w = load();
  for (const group of moved(w, 0)) {
    assert.ok(group.every(([, y]) => near(y, 0)), 'a group at rest jumps');
    const sway = span(group.map(([x]) => x));
    assert.ok(sway > 1 && sway <= 2.01, 'the sway spans ' + sway);
  }
  const up = moved(w, 1).map(group => group.map(([, y]) => y));
  for (const ys of up) assert.ok(Math.min(...ys) > -1e-6 && near(Math.max(...ys), 12, 0.51), 'a group jumps ' + Math.max(...ys));
  // The two groups of a tier, side by side, and any two others
  for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) {
    const apart = Math.max(...up[a].map((y, i) => Math.abs(y - up[b][i])));
    assert.ok(apart > (a % 2 === 0 && b === a + 1 ? 8 : 2), 'groups ' + a + ' and ' + b + ' jump as one: ' + apart);
  }
  // A launch or a wall slam
  for (const ys of moved(w, 0.5)) assert.ok(near(Math.max(...ys.map(([, y]) => y)), 6, 0.51));
});

test('with Reduce flashing and screen shake on, the default, the crowd jumps lower and slower (#954)', () => {
  const jumps = props => {
    const w = load({ props });
    return moved(w, 1).map(group => ({
      high: Math.max(...group.map(([, y]) => y)),
      // Times it leaves the ground
      hops: group.filter(([, y], i) => i > 0 && y >= 1 && group[i - 1][1] < 1).length,
    }));
  };
  const full = jumps({}), low = jumps({ reducemotion: v(true) });
  low.forEach((g, i) => {
    assert.ok(near(g.high, 4.8, 0.51), 'group ' + i + ' jumps ' + g.high);
    assert.ok(g.hops > 8 && near(g.hops, full[i].hops / 2, 2), 'group ' + i + ' hops ' + g.hops + ' times, not half of ' + full[i].hops);
  });
});

test('the picture is the same at 720p, 1080p and 4K (#954, #726)', () => {
  const picture = height => {
    const w = load({ width: height * 16 / 9, height });
    Object.assign(w.crowd, { heat: 0.8, t: 1.3 });
    return images(w.draw()).map(d => ({ at: [d.x, d.y].map(n => n / height), painted: [d.w, d.h, ...d.img.log.flatMap(e => [...e.a, ...(e.path ?? []).flat(2)])
      .filter(n => typeof n === 'number')].map(n => n / height) }));
  };
  const want = picture(720);
  for (const height of [1080, 2160]) {
    picture(height).forEach(({ at, painted: nums }, i) => {
      // Placed on a whole pixel at each size
      at.forEach((n, j) => assert.ok(near(n, want[i].at[j], 0.5 / 720 + 0.5 / height), 'canvas ' + i + ' at ' + height + ' is at ' + at));
      assert.equal(nums.length, want[i].painted.length, 'canvas ' + i + ' at ' + height);
      // An arc's angles are not sizes, so they are left out by their value
      nums.forEach((n, j) => assert.ok(near(n, want[i].painted[j]) || near(n * height, want[i].painted[j] * 720), 'canvas ' + i + ' at ' + height + ', number ' + j));
    });
  }
});

test('the crowd reaches past both sides of the screen however they sway, on any screen (#954)', () => {
  for (const [width, height] of [[1280, 720], [3440, 1440], [1080, 1920]]) {
    const w = load({ width, height });
    for (let t = 0; t < 8; t += 0.1) {
      w.crowd.t = t;
      for (const d of images(w.draw())) assert.ok(d.x <= 0 && d.x + d.w >= width, width + 'x' + height + ': ' + d.x + ' to ' + (d.x + d.w));
    }
  }
});

test('a head stands out from what is behind it, and the fighters from the crowd (#954)', () => {
  const w = load(), { ROWS, STAND, SKY } = w.game.bg;
  const drawn = new Set(images(w.draw()).slice(1).flatMap(d => d.img.log.map(e => e.fillStyle)));
  assert.deepEqual([...drawn].sort(), [STAND, ...ROWS].sort());
  const over = (a, b) => contrast(parse(a), parse(b));
  // The dark of the stands, which the rim around each head has too, so also over another head
  for (const row of ROWS) assert.ok(over(row, STAND) >= 1.5, row + ' over the stands: ' + over(row, STAND));
  // Darker toward the front
  ROWS.slice(1).forEach((row, i) => assert.ok(over(row, STAND) < over(ROWS[i], STAND), row));
  for (const tone of [...ROWS, STAND, ...SKY.night]) assert.ok(over('#ececec', tone) >= 7, 'the default line on ' + tone + ': ' + over('#ececec', tone));
});

test('a dark Line color is lightened against the crowd\'s lightest row (#954, #783)', () => {
  const w = load({ props: { linecolor: v('0 0 0') } }), { ROWS } = w.game.bg, { inkOn, lineInk } = w.inner;
  assert.equal(lineInk(), inkOn('#000000', ROWS[0], 0.85));
  assert.notEqual(inkOn('#000000', ROWS[0], 0.85), inkOn('#000000', ROWS[1], 0.85));
});

test('the finish\'s zoom and the shake move the crowd with the backdrop (#954, #219, #254)', () => {
  const w = load({ search: '?count=2&mode=ffa&seed=3', props: { slowmofinish: v(true) } });
  w.frame();
  knockOut(w.game.fighters[1]);
  let zoom = 1;
  for (let i = 0; i < 30; i++) {
    const [back, ...groups] = images(w.frame());
    assert.equal(groups.length, 6);
    for (const d of groups) assert.deepEqual(d.m, back.m);
    zoom = Math.max(zoom, back.m[0]);
  }
  assert.ok(zoom > 1.2, 'the view zoomed only to ' + zoom);
});

test('a knockout replay shows the crowd of its own moment and leaves the live excitement alone (#954)', () => {
  const w = load({ search: '?count=2&mode=ffa&seed=3', props: { knockoutreplay: v(true) } });
  for (let i = 0; i < 60; i++) { hold(w.game); w.frame(); }
  knockOut(w.game.fighters[1]);
  for (let i = 0; i < 200 && w.game.replay.phase !== 'play'; i++) w.frame();
  assert.equal(w.game.replay.phase, 'play');
  const live = { ...w.crowd }, lift = [];
  const front = () => images(w.screen.log)[6].y;
  while (w.game.replay.phase === 'play') {
    w.frame();
    if (w.game.replay.phase !== 'play') break;
    assert.deepEqual({ ...w.crowd }, live, 'the replay changed the crowd');
    lift.push(front());
  }
  const calm = lift.slice(0, 40), rest = Math.max(...lift);
  assert.ok(calm.every(y => near(y, rest)), 'the crowd jumps before the knockout is shown');
  assert.ok(rest - Math.min(...lift) > 8, 'the crowd does not jump at the knockout shown');
});

test('between two steps the crowd is drawn on the way (#954)', () => {
  const w = load({ width: 7680, height: 4320, props: { gamespeed: v(25) } });
  w.frame();
  Object.assign(w.crowd, { heat: 1, t: 0 });
  const ys = [];
  for (let i = 0; i < 32; i++) { hold(w.game); ys.push(images(w.frame())[1].y); }
  assert.ok(new Set(ys).size > 12, 'only ' + new Set(ys).size + ' places in 32 frames of 8 steps');
});

// ---------- What the arena is drawn with ----------
// Every call paint makes, its numbers rounded, a fill or a stroke with the style it was made in
function calls(paint) {
  const out = [], style = {};
  const ctx = new Proxy({}, {
    get: (_, k) => (...a) => {
      const e = [k, ...a.map(n => (typeof n === 'number' ? Math.round(n * 100) / 100 : n))];
      if (k === 'fillRect' || k === 'fill') e.push(style.fillStyle);
      if (k === 'stroke') e.push(style.strokeStyle, style.lineWidth);
      out.push(e);
      return /Gradient/.test(k) ? { name: 'gradient', addColorStop: (...s) => out.push(['stop', ...s]) } : undefined;
    },
    set: (_, k, s) => { style[k] = s?.name ?? s; return true; },
  });
  paint(ctx);
  return out;
}

test('the arena is its sky, two floodlights, three stands, the boards and the floor (#954)', () => {
  const w = load(), floorY = 452.8;
  const light = x => [['createRadialGradient', x, 72, 0, x, 72, 110], ['stop', 0, 'rgba(53,58,76,0.6)'], ['stop', 1, 'rgba(53,58,76,0)'],
    ['fillRect', x - 110, -38, 220, 220, 'gradient'],
    ['fillRect', x - 2, 72, 4, 380.8, '#0a0c14'], ['fillRect', x - 30, 56, 60, 32, '#0a0c14'], ['beginPath'],
    ...[65, 79].flatMap(y => [-21, -7, 7, 21].flatMap(d => [['moveTo', x + d + 5, y], ['arc', x + d, y, 5, 0, 6.28]])), ['fill', '#353a4c']];
  const stand = y => [['fillRect', 0, y, 1280, 64, '#05070d'], ['fillRect', 0, y + 62, 1280, 2, '#16171e']];
  assert.deepEqual(calls(c => w.inner.bgPaint(c, 'arena')), [
    ['fillRect', 0, 0, 1280, 720, '#0c0d12'],
    ['createLinearGradient', 0, 0, 0, floorY], ['stop', 0, '#04060d'], ['stop', 0.5, '#0b1020'], ['stop', 1, '#121830'], ['fillRect', 0, 0, 1280, floorY, 'gradient'],
    ...light(128), ...light(1152),
    ...stand(234.8), ...stand(298.8), ...stand(362.8),
    ['fillRect', 0, 426.8, 1280, 26, '#0a0c14'], ['fillRect', 0, 426.8, 1280, 2, '#16171e'],
    ...Array.from({ length: 11 }, (_, k) => ['fillRect', 60 + 120 * k, 426.8, 1.5, 26, '#16171e']),
    ['fillRect', 0, floorY, 1280, 267.2, '#0c0d12'], ['fillRect', 0, floorY, 1280, 3, '#16171e'],
    ['beginPath'], ['ellipse', 640, 586.4, 300, 60, 0, 0, 6.28], ['stroke', '#16171e', 2],
  ]);
});

test('a group is every other column of its tier, each head with its shoulders and rim, and the same each time (#954)', () => {
  const w = load(), { ROWS, STAND } = w.game.bg;
  for (let g = 0; g < 6; g++) {
    const tier = g >> 1, all = calls(c => w.inner.paintGroup(c, g)), size = all.length / 4;
    assert.deepEqual(calls(c => w.inner.paintGroup(c, g)), all);
    const parts = [0, 1, 2, 3].map(i => all.slice(i * size, (i + 1) * size));
    parts.forEach((part, i) => {
      const rim = i % 2 ? 0 : 1.5, row = i >> 1, at = 'group ' + g + ', part ' + i;
      assert.deepEqual([part[0], part.at(-1)], [['beginPath'], ['fill', rim ? STAND : ROWS[2 * tier + row]]], at);
      assert.equal(part.length, 4 * (28 - g % 2) + 2, at);   // Columns 0 to 54, a little past the right edge
      for (let j = 1, k = g % 2; j < part.length - 1; j += 4, k += 2) {
        const [[, hx, hy, R, ...head], [, sx, sy, rx, ry, ...body]] = [part[j + 1], part[j + 3]], r = R - rim, x = (k + tier / 2) * 24;
        assert.deepEqual([part[j][0], part[j + 1][0], part[j + 2][0], part[j + 3][0], head, body], ['moveTo', 'arc', 'moveTo', 'ellipse', [0, 6.28], [0, 3.14, 6.28]], at);
        assert.ok(r >= 5.99 && r <= 7.51 && Math.abs(hx - x) <= 2.51 && hy >= 9.99 + 32 * row && hy <= 13.01 + 32 * row, at + ': head ' + k + ' is ' + [hx, hy, r]);
        assert.ok(near(part[j][1], hx + R, 0.02) && part[j][2] === hy, at + ': a line to head ' + k);
        assert.ok(near(part[j + 2][1], sx - rx, 0.02) && part[j + 2][2] === sy, at + ': a line to shoulders ' + k);
        assert.ok(sx === hx && near(sy, hy + 2.2 * r, 0.03) && near(rx, 1.7 * r + rim, 0.03) && near(ry, 1.3 * r + rim, 0.03), at + ': shoulders ' + k);
        // Below the shoulders the dark shows, before the next row's heads or the tier's rail
        assert.ok(sy < 32 * (row + 1) - 1, at + ': shoulders ' + k + ' reach ' + sy);
      }
    });
    // The rim is around the very heads it is for
    for (const i of [0, 2]) parts[i].forEach((e, j) => { if (e[0] === 'arc') assert.deepEqual(e.slice(1, 3), parts[i + 1][j].slice(1, 3)); });
  }
  // The first two heads of three rows, as [x, y, radius]: they stand where their number puts them
  const heads = (g, part) => calls(c => w.inner.paintGroup(c, g)).filter(e => e[0] === 'arc').filter((_, i, a) => Math.floor(i / (a.length / 4)) === part).slice(0, 2).map(e => e.slice(1, 4));
  assert.deepEqual([heads(0, 1), heads(3, 3), heads(4, 1)], [
    [[1.04, 11.01, 7.23], [48.32, 11.96, 7.2]], [[37.42, 43.85, 7.23], [83.16, 42.57, 7.44]], [[24.05, 11.1, 7.05], [73.28, 10.54, 6.15]],
  ]);
});

test('the crowd sways 0.9 and jumps 6.5 radians a second, or half that, each group behind the next (#954)', () => {
  // Ten pixels to the unit, so a whole pixel is a tenth of one
  for (const [reduced, high, rate] of [[false, 12, 6.5], [true, 4.8, 3.25]]) {
    const w = load({ width: 12800, height: 7200, props: { reducemotion: v(reduced) } });
    for (let t = 0; t < 5; t += 0.31) {
      Object.assign(w.crowd, { heat: 1, t });
      images(w.draw()).slice(1).forEach((d, g) => {
        assert.ok(near(d.x / 10, Math.sin(0.9 * t + 2.1 * g) - 1, 0.051), 'group ' + g + ' at ' + t + ' s is at x ' + d.x / 10);
        assert.ok(near(d.y / 10, 234.8 + 64 * (g >> 1) - high * Math.abs(Math.sin(rate * t + 1.3 * g)), 0.051), 'group ' + g + ' at ' + t + ' s is at y ' + d.y / 10);
      });
    }
  }
});

test('the excitement rises in 0.12 s and falls in 2 s, for a sight younger than 0.15 s (#954)', () => {
  const w = load(), f = w.game.fighters[0];
  const after = (from, seen) => {
    hold(w.game); w.crowd.heat = from; f.rag = null;
    Object.assign(f, seen);
    const t = w.crowd.t;
    w.inner.crowdStep(DT, false);
    assert.ok(near(w.crowd.t, t + DT));
    return w.crowd.heat;
  };
  const up = DT / 0.12, down = DT / 2;
  for (const [age, d] of [[0, up], [0.14, up], [0.15, -down], [1, -down]]) {
    assert.ok(near(after(0.3, { rag: { age } }), 0.3 + d), 'a knockout ' + age + ' s ago');
    assert.ok(near(after(0.3, { state: 'launched', st: age }), 0.3 + d), 'a launch ' + age + ' s ago');
  }
  // A launch on the same step takes nothing from a knockout
  Object.assign(w.game.fighters[1], { rag: { age: 0 } });
  hold(w.game); w.crowd.heat = 0.9; Object.assign(w.game.fighters[2], { state: 'launched', st: 0 });
  w.inner.crowdStep(DT, false);
  assert.equal(w.crowd.heat, 1);
});

test('every group is copied onto whole pixels, at its own size (#954)', () => {
  for (const height of [720, 900, 1080]) {
    const w = load({ width: height * 16 / 9, height });
    for (let t = 0; t < 2; t += 0.05) {
      Object.assign(w.crowd, { heat: 1, t });
      for (const d of images(w.draw())) {
        assert.deepEqual([d.x % 1, d.y % 1].map(Math.abs), [0, 0]);
        assert.deepEqual([d.w, d.h], [d.img.width, d.img.height]);
      }
    }
  }
});
