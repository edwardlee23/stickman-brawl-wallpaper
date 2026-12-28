// The painted backdrop is the same whatever the Background color (issue #824). The floor starts at a
// fraction of a pixel, so the sky and the floor each cover a part of that row, and what lies
// under both showed through as a thin line across the screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse } from './color-math.mjs';

const PHASES = { dojo: [12], rooftop: [12], comic: [12], daynight: [6, 12, 19, 23], arena: [12] };
const COLORS = { default: null, white: '1 1 1', cream: '0.96 0.94 0.88' };

// The painted backdrop's log under the Background color bg
function paint(theme, hour, bg, height) {
  const made = [];
  const { game, window } = loadMain({
    width: height * 16 / 9, height, document: { createElement: () => { const c = logCanvas(); made.push(c); return c; } },
  });
  game.bg.now = () => new Date(2026, 0, 1, hour, 0);
  window.wallpaperPropertyListener.applyUserProperties({ backgroundtheme: { value: theme }, ...(bg && { backgroundcolor: { value: bg } }) });
  game.render();
  // The sky's gradient is a new object each time: kept as null
  return made[0].log.map(e => ({ ...e, fillStyle: typeof e.fillStyle === 'string' ? e.fillStyle : null }));
}
// The color of the pixel row y at x, each rectangle blended by the share of the row it covers, as a
// browser does; a gradient (the sky, which ends at the floor) counts as its last color
function row(log, x, y, sky) {
  let c = [NaN, NaN, NaN];
  for (const e of log) {
    if (e.k !== 'fillRect') continue;
    const [x0, y0, w, h] = e.a, a = Math.max(0, Math.min(y + 1, y0 + h) - Math.max(y, y0));
    if (x < x0 || x >= x0 + w || !a) continue;
    const col = parse(e.fillStyle ?? sky);
    c = a === 1 ? col : c.map((v, i) => v * (1 - a) + col[i] * a);
  }
  return c;
}

test('every theme paints the same backdrop on every Background color, at a floor on a fraction of a pixel (#824)', () => {
  for (const height of [720, 1080, 1440, 2160]) {
    const floor = Math.floor(height * 0.74 - 60 * height / 540);
    for (const [theme, hours] of Object.entries(PHASES)) for (const hour of hours) {
      const [want, ...rest] = Object.entries(COLORS).map(([name, bg]) => [name, paint(theme, hour, bg, height)]);
      for (const [name, log] of rest) {
        const tag = theme + ' at ' + hour + ':00, ' + height + ' high, on ' + name;
        for (let x = 5; x < 1280; x += 85) {
          const at = l => row(l, x, floor, '#121830').map(Math.round);
          assert.ok(at(log).every(Number.isFinite), tag + ': the row at the floor is not painted');
          assert.deepEqual(at(log), at(want[1]), tag + ': the row at the floor, x ' + x);
        }
        assert.deepEqual(log, want[1], tag + ': painted differently');
      }
    }
  }
});

test('the row the floor starts in takes the color of the floor and what stands on it, and no other (#824)', () => {
  for (const [theme, floorCol, above] of [['dojo', '#17120c', '#120e0a'], ['rooftop', '#0c0d12', '#121830'], ['daynight', '#0c0d12', '#121830']]) {
    const log = paint(theme, 23, COLORS.white, 1080), got = row(log, 5, 679, '#121830');
    // What the row can hold: the floor's own colors, its edge line's and the wall's or the sky's
    const cols = [floorCol, above, '#100c08', '#16171e', '#0a0c14'].slice(0, theme === 'dojo' ? 3 : 5).map(parse);
    got.forEach((v, i) => {
      const vs = cols.map(c => c[i]);
      assert.ok(v >= Math.min(...vs) - 0.01 && v <= Math.max(...vs) + 0.01, theme + ': ' + got.map(Math.round));
    });
  }
});
