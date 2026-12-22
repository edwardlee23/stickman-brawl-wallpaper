// The knockout replay's zoom keeps the body knocked out in the picture as it flies on after the
// knockout (issue #806): the view moves with it only as far as that takes, without a jump, and
// never shows past the picture's edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const v = value => ({ value });
const DRAW = 'function drawScene() {\n';
// Plays seed's fight in a width x height window until its round-th replay, and returns what each
// frame of that replay shows: the zoom, and how many joints of the body knocked out are in the
// picture with it and without it. Nothing is drawn, which the view does not depend on.
function replayed(width, height, seed, round) {
  let next = null, now = 1000;
  const { window } = loadMain({
    width, height, search: '?count=2&mode=ffa&seed=' + seed, random: null, look: false,
    globals: { performance: { now: () => now }, requestAnimationFrame: cb => { next = cb; } },
    patch: s => { assert.ok(s.includes(DRAW)); return s.replace(DRAW, () => DRAW + '  return;\n'); },
    properties: { knockoutreplay: v(true), reducemotion: v(false) },
    expose: 'window.__in = { replay, viewZoom, get ko() { return lastKO; }, get S() { return S; } };',
  });
  const c = window.__in, out = [];
  for (let i = 0, n = 0; i < 60 * 300; i++) {
    const playing = c.replay.phase === 'play';
    next(now += 1000 / 60);
    if (c.replay.phase !== 'play') { if (out.length) return out; continue; }
    if (!playing) n++;
    if (n < round) continue;
    const J = c.replay.buf[Math.floor(c.replay.pos)].fighters.find(f => f.id === c.ko.id).V, zoom = c.viewZoom();
    const shown = ({ z, cx, cy }) => Object.values(J).filter(p => {
      const x = p.x * c.S * z + cx * (1 - z), y = p.y * c.S * z + cy * (1 - z);
      return x >= 0 && x <= width && y >= 0 && y <= height;
    }).length;
    out.push({ pos: c.replay.pos, S: c.S, zoom, zoomed: shown(zoom), plain: shown({ z: 1, cx: 0, cy: 0 }) });
  }
  throw new Error('no replay ' + round + ' in seed ' + seed);
}

// Replays that lost the body before #806, from the knockout on or before it
const CASES = [
  [1920, 1080, 5, 1], [1920, 1080, 12, 1], [1920, 1080, 33, 1],
  [1080, 1920, 5, 1], [1080, 1920, 11, 1], [1080, 1920, 20, 1], [1080, 1920, 38, 1],
  [1080, 1920, 35, 1],   // It teleports while the view is zoomed in
];
test('the replay keeps the body knocked out in the picture, and its view neither jumps nor leaves the picture (#806)', () => {
  for (const [w, h, seed, round] of CASES) {
    const frames = replayed(w, h, seed, round), at = w + 'x' + h + ', seed ' + seed;
    assert.ok(frames.length > 200, at + ': ' + frames.length + ' frames');
    assert.ok(Math.max(...frames.map(f => f.zoom.z)) > 1.29, at + ': no zoom');
    const lost = frames.filter(f => f.plain && !f.zoomed);
    assert.equal(lost.length, 0, at + ': lost for ' + lost.length + ' frames from ' + lost[0]?.pos);
    for (const [i, { zoom: { cx, cy }, S }] of frames.entries()) {
      assert.ok(cx >= 0 && cx <= w && cy >= 0 && cy <= h, at + ': past the edge');
      // The center moves at most 40 a step, 20 a frame: at the full zoom that moves the view 6
      const p = frames[i - 1]?.zoom;
      if (p) assert.ok(Math.max(Math.abs(cx - p.cx), Math.abs(cy - p.cy)) <= 20 * S + 1e-6, at + ': the view jumped at ' + frames[i].pos);
    }
  }
});

test("the view stays on the place of the knockout while the body is well inside the picture, and starts early for one that jumps (#806)", () => {
  const { window } = loadMain({ expose: 'window.__in = { keepIn };' }), { keepIn } = window.__in;
  assert.deepEqual([...keepIn([450, 480, 520], 480, 960)], [480, 480, 480]);
  // From one end to the other in a step
  const way = [...keepIn([...Array(40).fill(100), ...Array(40).fill(860)], 480, 960)];
  assert.ok(way.every((x, i) => x >= 0 && x <= 960 && (!i || Math.abs(x - way[i - 1]) <= 40 + 1e-9)), 'jumped: ' + way);
  assert.ok(way[0] < 480 && way[79] > 480, 'did not follow: ' + way);
});
